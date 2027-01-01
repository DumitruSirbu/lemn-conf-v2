import type { Client } from "@neondatabase/serverless";
import { describe, expect, it } from "vitest";

import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
} from "./support/live-test-database.js";
import {
  MEASURED_POLICY_TEXT,
  POLICY_NAME,
} from "./support/row-security-catalogue.js";
import { rowsOf } from "./support/rows-of.js";
import {
  CHECK_VIOLATION,
  TEST_TIMEOUT_MS,
  UNIQUE_VIOLATION,
  migrationNamed,
  refusalOf,
  scratchSchemaRunner,
} from "./support/scratch-schema-migrations.js";
import type { Refusal } from "./support/scratch-schema-migrations.js";
import { holdExclusiveTestSchemaLock } from "./support/test-schema-lock.js";

// Exclusive, as the census requires of a file that names a schema alteration and a count: everything here happens in a
// private schema inside a transaction that is always rolled back, but the file reads the catalogue and is not one to
// run beside others.
holdExclusiveTestSchemaLock();

const SUITE_NAME =
  "migrations 0064 and 0065, credit_ledger_entries and credit_balances, read from the files (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * Migrations `0064` and `0065` against a real Postgres (M22 W2-B, D16): what the text test cannot show, that each table
 * is born with row security enabled and forced, one policy and a foreign key to organizations alone, that each named
 * check refuses the row that breaks only it (by SQLSTATE and constraint name), and that a second run changes no row.
 * `0036`, `0064` and `0065` are applied to private tables in a scratch schema inside one transaction that is always
 * rolled back, so `public` is never written and nothing is left behind.
 *
 * Postgres fires a table's check constraints in the alphabetical order of their names, so a row that broke two would be
 * reported under the first: every case below breaks one alone.
 */
const SCRATCH_SCHEMA = "m22_w2b_s0064_scratch";
const ORGANIZATION = 9;
const ACCOUNT_ID = "abcdefghijklmnopqrstu";
const OTHER_ACCOUNT_ID = "ABCDEFGHIJKLMNOPQRSTU";

const LEDGER = "credit_ledger_entries";
const BALANCES = "credit_balances";
const ONE_REVERSAL_PER_GRANT = "credit_ledger_entries_one_reversal_per_grant";

const ORGANIZATIONS_SQL = migrationNamed("0036_");
const LEDGER_SQL = migrationNamed("0064_");
const BALANCES_SQL = migrationNamed("0065_");

const INSERT_ORGANIZATION =
  "insert into organizations (id, slug, kind, display_name) values ($1, $2, 'manufacturer', 'qa')";
const INSERT_ENTRY = `insert into ${LEDGER}
  (organization_id, account_id, idempotency_key, kind, credits, reverses_key, effect_ref)
  values (${String(ORGANIZATION)}, $1, $2, $3, $4::int, $5, $6)`;
const INSERT_BALANCE = `insert into ${BALANCES} (organization_id, account_id, balance)
  values (${String(ORGANIZATION)}, $1, $2::bigint)`;

const inScratchSchema = scratchSchemaRunner(SCRATCH_SCHEMA);

interface Entry {
  readonly accountId: string;
  readonly key: string;
  readonly kind: string;
  readonly credits: number;
  readonly reversesKey: string | null;
  readonly effectRef: string | null;
}

const GRANT: Entry = {
  accountId: ACCOUNT_ID,
  key: "grant:mock:pay_1",
  kind: "grant",
  credits: 5,
  reversesKey: null,
  effectRef: null,
};
const SPEND: Entry = { ...GRANT, key: "spend:mint:1", kind: "spend" };
const REVERSAL: Entry = {
  ...GRANT,
  key: "reversal:mock:pay_1",
  kind: "reversal",
  reversesKey: GRANT.key,
};

function valuesOf(entry: Entry): unknown[] {
  return [
    entry.accountId,
    entry.key,
    entry.kind,
    entry.credits,
    entry.reversesKey,
    entry.effectRef,
  ];
}

/** `0036`, a second organization, and both files, with that organization's context set so its rows may be written. */
async function withTablesApplied<Result>(
  work: (client: Client) => Promise<Result>,
): Promise<Result> {
  return inScratchSchema(async (client) => {
    await client.query(ORGANIZATIONS_SQL);
    await client.query(LEDGER_SQL);
    await client.query(BALANCES_SQL);
    await client.query(INSERT_ORGANIZATION, [ORGANIZATION, "nine"]);
    await client.query(
      `select set_config('app.org_id', '${String(ORGANIZATION)}', true)`,
    );
    return work(client);
  });
}

function checkRefusal(constraint: string): Refusal {
  return { code: CHECK_VIOLATION, constraint, column: undefined };
}

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  describe("the catalogue", () => {
    it.each([LEDGER, BALANCES])(
      "holds %s with row security enabled and forced and exactly one permissive policy for all commands, to public, with the measured text in both halves",
      async (table) => {
        await withTablesApplied(async (client) => {
          const tables = await rowsOf(
            client,
            `select relrowsecurity as is_enabled, relforcerowsecurity as is_forced
             from pg_class where oid = '${SCRATCH_SCHEMA}.${table}'::regclass`,
          );
          const policies = await rowsOf(
            client,
            `select polname::text as polname, polcmd::text as polcmd, polpermissive, polroles::text as polroles,
               pg_get_expr(polqual, polrelid) as qual, pg_get_expr(polwithcheck, polrelid) as with_check
             from pg_policy where polrelid = '${SCRATCH_SCHEMA}.${table}'::regclass`,
          );

          expect(tables).toEqual([{ is_enabled: true, is_forced: true }]);
          expect(policies).toEqual([
            {
              polname: POLICY_NAME,
              polcmd: "*",
              polpermissive: true,
              polroles: "{0}",
              qual: MEASURED_POLICY_TEXT,
              with_check: MEASURED_POLICY_TEXT,
            },
          ]);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "gives the ledger its columns, only created_at with a default, and no foreign key but the organization's",
      async () => {
        await withTablesApplied(async (client) => {
          expect(await columnsOf(client, LEDGER)).toEqual([
            ["organization_id", "bigint", "NO", null],
            ["account_id", "text", "NO", null],
            ["idempotency_key", "text", "NO", null],
            ["kind", "text", "NO", null],
            ["credits", "integer", "NO", null],
            ["reverses_key", "text", "YES", null],
            ["effect_ref", "text", "YES", null],
            ["created_at", "timestamp with time zone", "NO", "now()"],
          ]);
          expect(await keysOf(client, LEDGER)).toEqual([
            {
              name: "credit_ledger_entries_organization_id_fkey",
              definition:
                "FOREIGN KEY (organization_id) REFERENCES organizations(id)",
            },
            {
              name: "credit_ledger_entries_pkey",
              definition:
                "PRIMARY KEY (organization_id, account_id, idempotency_key)",
            },
          ]);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "gives the balance table its columns, only updated_at with a default, and no foreign key but the organization's",
      async () => {
        await withTablesApplied(async (client) => {
          expect(await columnsOf(client, BALANCES)).toEqual([
            ["organization_id", "bigint", "NO", null],
            ["account_id", "text", "NO", null],
            ["balance", "bigint", "NO", null],
            ["updated_at", "timestamp with time zone", "NO", "now()"],
          ]);
          expect(await keysOf(client, BALANCES)).toEqual([
            {
              name: "credit_balances_organization_id_fkey",
              definition:
                "FOREIGN KEY (organization_id) REFERENCES organizations(id)",
            },
            {
              name: "credit_balances_pkey",
              definition: "PRIMARY KEY (organization_id, account_id)",
            },
          ]);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "holds exactly three indexes, the reversal one unique and partial over reversals alone",
      async () => {
        await withTablesApplied(async (client) => {
          const indexes = await rowsOf(
            client,
            `select indexname, indexdef from pg_indexes where schemaname = '${SCRATCH_SCHEMA}'
             and tablename in ('${LEDGER}', '${BALANCES}') order by indexname`,
          );

          expect(indexes.map((index) => index["indexname"])).toEqual([
            "credit_balances_pkey",
            ONE_REVERSAL_PER_GRANT,
            "credit_ledger_entries_pkey",
          ]);
          const reversalIndex = String(indexes[1]?.["indexdef"]);
          expect(reversalIndex).toMatch(/^CREATE UNIQUE INDEX /);
          expect(reversalIndex).toMatch(
            / USING btree \(organization_id, account_id, reverses_key\) WHERE \(kind = 'reversal'::text\)$/,
          );
        });
      },
      TEST_TIMEOUT_MS,
    );
  });

  describe("the ledger's checks", () => {
    it.each<[string, Entry, string]>([
      [
        "an account id of 20 characters",
        { ...GRANT, accountId: "a".repeat(20) },
        "credit_ledger_entries_account_id_shape",
      ],
      [
        "a key with a space",
        { ...GRANT, key: "with space" },
        "credit_ledger_entries_idempotency_key_shape",
      ],
      [
        "a key of 201 characters",
        { ...GRANT, key: "k".repeat(201) },
        "credit_ledger_entries_idempotency_key_shape",
      ],
      [
        "a kind outside the three",
        { ...GRANT, kind: "refund" },
        "credit_ledger_entries_kind_is_known",
      ],
      [
        "0 credits",
        { ...GRANT, credits: 0 },
        "credit_ledger_entries_credits_in_range",
      ],
      [
        "1000001 credits",
        { ...GRANT, credits: 1_000_001 },
        "credit_ledger_entries_credits_in_range",
      ],
      [
        "a reversed key with a space",
        { ...REVERSAL, reversesKey: "with space" },
        "credit_ledger_entries_reverses_key_shape",
      ],
      [
        "an effect with a dot",
        { ...SPEND, effectRef: "kitchen.1" },
        "credit_ledger_entries_effect_ref_shape",
      ],
      [
        "a reversal that names no key",
        { ...REVERSAL, reversesKey: null },
        "credit_ledger_entries_reverses_key_on_reversals_only",
      ],
      [
        "a grant that names a reversed key",
        { ...GRANT, reversesKey: "grant:mock:pay_2" },
        "credit_ledger_entries_reverses_key_on_reversals_only",
      ],
      [
        "a spend that names a reversed key",
        { ...SPEND, reversesKey: GRANT.key },
        "credit_ledger_entries_reverses_key_on_reversals_only",
      ],
      [
        "a grant that names an effect",
        { ...GRANT, effectRef: "kitchen:1" },
        "credit_ledger_entries_effect_ref_on_spends_only",
      ],
      [
        "a reversal that names an effect",
        { ...REVERSAL, effectRef: "kitchen:1" },
        "credit_ledger_entries_effect_ref_on_spends_only",
      ],
    ])(
      "refuses %s, by the constraint that names it",
      async (_name, entry, constraint) => {
        await withTablesApplied(async (client) => {
          expect(
            await refusalOf(client, INSERT_ENTRY, valuesOf(entry)),
          ).toEqual(checkRefusal(constraint));
        });
      },
      TEST_TIMEOUT_MS,
    );

    it.each<[string, Entry]>([
      ["a grant of 1 credit", { ...GRANT, credits: 1 }],
      ["a grant of 1000000 credits", { ...GRANT, credits: 1_000_000 }],
      ["a key of 200 characters", { ...GRANT, key: "k".repeat(200) }],
      ["a spend that names no effect", SPEND],
      ["a spend that names its effect", { ...SPEND, effectRef: "kitchen:1" }],
      ["a reversal that names its grant", REVERSAL],
    ])(
      "accepts %s",
      async (_name, entry) => {
        await withTablesApplied(async (client) => {
          expect(
            await refusalOf(client, INSERT_ENTRY, valuesOf(entry)),
          ).toBeUndefined();
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "refuses a second reversal of one grant under a new key, and accepts the same reversed key for another account",
      async () => {
        await withTablesApplied(async (client) => {
          await client.query(INSERT_ENTRY, valuesOf(GRANT));
          await client.query(INSERT_ENTRY, valuesOf(REVERSAL));
          const second = { ...REVERSAL, key: "reversal:mock:pay_1:again" };

          expect(
            await refusalOf(client, INSERT_ENTRY, valuesOf(second)),
          ).toMatchObject({
            code: UNIQUE_VIOLATION,
            constraint: ONE_REVERSAL_PER_GRANT,
          });
          expect(
            await refusalOf(
              client,
              INSERT_ENTRY,
              valuesOf({ ...second, accountId: OTHER_ACCOUNT_ID }),
            ),
          ).toBeUndefined();
        });
      },
      TEST_TIMEOUT_MS,
    );
  });

  describe("the balance table's checks", () => {
    it.each(["9007199254740992", "-9007199254740992"])(
      "refuses a balance of %s, one past the safe integers",
      async (balance) => {
        await withTablesApplied(async (client) => {
          expect(
            await refusalOf(client, INSERT_BALANCE, [ACCOUNT_ID, balance]),
          ).toEqual(checkRefusal("credit_balances_balance_is_safe"));
        });
      },
      TEST_TIMEOUT_MS,
    );

    it.each(["9007199254740991", "-9007199254740991"])(
      "stores a balance of %s exactly",
      async (balance) => {
        await withTablesApplied(async (client) => {
          await client.query(INSERT_BALANCE, [ACCOUNT_ID, balance]);

          expect(
            await rowsOf(
              client,
              `select balance::text as balance from ${BALANCES}`,
            ),
          ).toEqual([{ balance }]);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "refuses an account id of 22 characters, by the shape check",
      async () => {
        await withTablesApplied(async (client) => {
          expect(
            await refusalOf(client, INSERT_BALANCE, ["a".repeat(22), "1"]),
          ).toEqual(checkRefusal("credit_balances_account_id_shape"));
        });
      },
      TEST_TIMEOUT_MS,
    );
  });

  describe("applied a second time", () => {
    it(
      "changes no row, keeps one policy each with row security enabled and forced, and gives each policy a new oid",
      async () => {
        await withTablesApplied(async (client) => {
          await client.query(INSERT_ENTRY, valuesOf(GRANT));
          await client.query(INSERT_ENTRY, valuesOf(REVERSAL));
          await client.query(INSERT_BALANCE, [ACCOUNT_ID, "0"]);
          const rowsBefore = await storedRows(client);
          const oidsBefore = await policyOids(client);

          await client.query(LEDGER_SQL);
          await client.query(BALANCES_SQL);

          expect(rowsBefore).toHaveLength(3);
          expect(await storedRows(client)).toEqual(rowsBefore);
          const oidsAfter = await policyOids(client);
          expect(oidsAfter.map((row) => row["table_name"])).toEqual([
            BALANCES,
            LEDGER,
          ]);
          expect(
            oidsAfter.map(
              (row, index) => row["oid"] !== oidsBefore[index]?.["oid"],
            ),
          ).toEqual([true, true]);
          expect(
            await rowsOf(
              client,
              `select relname, relrowsecurity as is_enabled, relforcerowsecurity as is_forced from pg_class
               where oid in ('${SCRATCH_SCHEMA}.${LEDGER}'::regclass, '${SCRATCH_SCHEMA}.${BALANCES}'::regclass)
               order by relname`,
            ),
          ).toEqual([
            { relname: BALANCES, is_enabled: true, is_forced: true },
            { relname: LEDGER, is_enabled: true, is_forced: true },
          ]);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it.each([
      ["0064", LEDGER, LEDGER_SQL],
      ["0065", BALANCES, BALANCES_SQL],
    ] as const)(
      "stops, and changes nothing, over a policy of another name on the table of %s",
      async (number, table, sql) => {
        await withTablesApplied(async (client) => {
          await client.query(
            `create policy open_read on ${table} as permissive for select to public using (true)`,
          );

          expect(await messageRaisedBy(client, sql)).toContain(
            `${number}: ${table} holds a policy other than organization_isolation`,
          );
          expect(
            await rowsOf(
              client,
              `select polname::text as polname from pg_policy
               where polrelid = '${SCRATCH_SCHEMA}.${table}'::regclass order by polname`,
            ),
          ).toEqual([{ polname: "open_read" }, { polname: POLICY_NAME }]);
        });
      },
      TEST_TIMEOUT_MS,
    );
  });
});

/** Columns in order, as name, type, nullability and default. */
async function columnsOf(client: Client, table: string): Promise<unknown[][]> {
  const rows = await rowsOf(
    client,
    `select column_name, data_type, is_nullable, column_default from information_schema.columns
     where table_schema = '${SCRATCH_SCHEMA}' and table_name = '${table}' order by ordinal_position`,
  );
  return rows.map((row) => [
    row["column_name"],
    row["data_type"],
    row["is_nullable"],
    row["column_default"],
  ]);
}

/** The foreign and primary keys, by name: the only keys a table may hold, and none of them to `accounts`. */
async function keysOf(client: Client, table: string): Promise<unknown[]> {
  return rowsOf(
    client,
    `select conname::text as name, pg_get_constraintdef(oid) as definition from pg_constraint
     where conrelid = '${SCRATCH_SCHEMA}.${table}'::regclass and contype in ('p', 'f') order by conname`,
  );
}

/** Every row of both tables, whole, as text. */
async function storedRows(client: Client): Promise<unknown[]> {
  return rowsOf(
    client,
    `select entry::text as stored from ${LEDGER} as entry
     union all select held::text from ${BALANCES} as held order by 1`,
  );
}

async function policyOids(client: Client) {
  return rowsOf(
    client,
    `select c.relname::text as table_name, p.oid::text as oid from pg_policy p join pg_class c on c.oid = p.polrelid
     where p.polrelid in ('${SCRATCH_SCHEMA}.${LEDGER}'::regclass, '${SCRATCH_SCHEMA}.${BALANCES}'::regclass)
     order by c.relname`,
  );
}

/** What a statement raises, or `undefined` when it is accepted; either way nothing is kept. */
async function messageRaisedBy(
  client: Client,
  statement: string,
): Promise<string | undefined> {
  await client.query("savepoint probe_message");
  try {
    await client.query(statement);
    return undefined;
  } catch (failure) {
    return (failure as Error).message;
  } finally {
    await client.query("rollback to savepoint probe_message");
  }
}
