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
import {
  CHECK_VIOLATION,
  FOREIGN_KEY_VIOLATION,
  NOT_NULL_VIOLATION,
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
  "migrations 0061 and 0062, daily_allowance_usage and account_premium_passes, read from the files (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * Migrations `0061` and `0062` against a real Postgres (M21 W3, criteria W3-1b and W3-2): what the text test cannot
 * show, that each table is born with row security enabled and forced, one policy and a foreign key to organizations
 * alone, that each named check refuses the row that breaks only it (by SQLSTATE and constraint name), and that a second
 * run changes no row. `0036`, `0061` and `0062` are applied to private tables in a scratch schema inside one transaction
 * that is always rolled back, so `public` is never written and nothing is left behind.
 *
 * Postgres fires a table's check constraints in the alphabetical order of their names, so a row that broke two would be
 * reported under the first: every case below breaks one alone.
 */
const SCRATCH_SCHEMA = "m21_w3_s0061_scratch";
const OTHER_ORGANIZATION = 9;
const UNKNOWN_ORGANIZATION = 77;
const ACCOUNT_ID = "abcdefghijklmnopqrstu";
const DAY = "2026-12-30";

const USAGE = "daily_allowance_usage";
const PASSES = "account_premium_passes";
const USAGE_SHAPE = "daily_allowance_usage_account_id_shape";
const USAGE_POSITIVE = "daily_allowance_usage_used_is_positive";
const PASS_SHAPE = "account_premium_passes_account_id_shape";
const PASS_IN_RANGE = "account_premium_passes_expires_at_in_range";

const ORGANIZATIONS_SQL = migrationNamed("0036_");
const USAGE_SQL = migrationNamed("0061_");
const PASSES_SQL = migrationNamed("0062_");

const INSERT_ORGANIZATION =
  "insert into organizations (id, slug, kind, display_name) values ($1, $2, 'manufacturer', 'qa')";
const INSERT_USAGE = `insert into ${USAGE} (account_id, day, used, organization_id)
  values ($1, $2::date, $3::int, ${String(OTHER_ORGANIZATION)})`;
const INSERT_PASS = `insert into ${PASSES} (account_id, expires_at, organization_id)
  values ($1, $2::timestamptz, ${String(OTHER_ORGANIZATION)})`;

const inScratchSchema = scratchSchemaRunner(SCRATCH_SCHEMA);

/** `0036`, a second organization, and both files, with that organization's context set so its rows may be written. */
async function withTablesApplied<Result>(
  work: (client: Client) => Promise<Result>,
): Promise<Result> {
  return inScratchSchema(async (client) => {
    await client.query(ORGANIZATIONS_SQL);
    await client.query(USAGE_SQL);
    await client.query(PASSES_SQL);
    await client.query(INSERT_ORGANIZATION, [OTHER_ORGANIZATION, "nine"]);
    await setContext(client, OTHER_ORGANIZATION);
    return work(client);
  });
}

async function setContext(client: Client, organization: number): Promise<void> {
  await client.query(
    `select set_config('app.org_id', '${String(organization)}', true)`,
  );
}

function checkRefusal(constraint: string): Refusal {
  return { code: CHECK_VIOLATION, constraint, column: undefined };
}

async function rowsOf<Row extends Record<string, unknown>>(
  client: Client,
  statement: string,
): Promise<Row[]> {
  const { rows } = await client.query<Row>(statement);
  return rows;
}

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  describe("the catalogue", () => {
    it.each([USAGE, PASSES])(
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
      "gives the usage table its columns, none with a default, and the organization first in the key",
      async () => {
        await withTablesApplied(async (client) => {
          expect(await columnsOf(client, USAGE)).toEqual([
            ["organization_id", "bigint", "NO", null],
            ["account_id", "text", "NO", null],
            ["day", "date", "NO", null],
            ["used", "integer", "NO", null],
          ]);
          expect(await keysOf(client, USAGE)).toEqual([
            {
              name: "daily_allowance_usage_organization_id_fkey",
              definition:
                "FOREIGN KEY (organization_id) REFERENCES organizations(id)",
            },
            {
              name: "daily_allowance_usage_pkey",
              definition: "PRIMARY KEY (organization_id, account_id, day)",
            },
          ]);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "gives the pass table its columns, only updated_at with a default, and the organization first in the key",
      async () => {
        await withTablesApplied(async (client) => {
          expect(await columnsOf(client, PASSES)).toEqual([
            ["organization_id", "bigint", "NO", null],
            ["account_id", "text", "NO", null],
            ["expires_at", "timestamp with time zone", "NO", null],
            ["updated_at", "timestamp with time zone", "NO", "now()"],
          ]);
          expect(await keysOf(client, PASSES)).toEqual([
            {
              name: "account_premium_passes_organization_id_fkey",
              definition:
                "FOREIGN KEY (organization_id) REFERENCES organizations(id)",
            },
            {
              name: "account_premium_passes_pkey",
              definition: "PRIMARY KEY (organization_id, account_id)",
            },
          ]);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "holds exactly the indexes the plan names, the prune's on (organization_id, day) among them",
      async () => {
        await withTablesApplied(async (client) => {
          const indexes = await rowsOf<{
            tablename: string;
            indexname: string;
          }>(
            client,
            `select tablename, indexname from pg_indexes where schemaname = '${SCRATCH_SCHEMA}'
             and tablename in ('${USAGE}', '${PASSES}') order by tablename, indexname`,
          );

          expect(indexes).toEqual([
            { tablename: PASSES, indexname: "account_premium_passes_pkey" },
            {
              tablename: USAGE,
              indexname: "daily_allowance_usage_organization_day",
            },
            { tablename: USAGE, indexname: "daily_allowance_usage_pkey" },
          ]);
          const [prunesIndex] = await rowsOf<{ indexdef: string }>(
            client,
            `select indexdef from pg_indexes where schemaname = '${SCRATCH_SCHEMA}'
             and indexname = 'daily_allowance_usage_organization_day'`,
          );
          expect(prunesIndex?.indexdef).toMatch(
            / USING btree \(organization_id, day\)$/,
          );
        });
      },
      TEST_TIMEOUT_MS,
    );
  });

  describe("the usage table's checks", () => {
    it.each([
      ["a use of 0", ACCOUNT_ID, 0, USAGE_POSITIVE],
      ["a negative use", ACCOUNT_ID, -1, USAGE_POSITIVE],
      ["an account id of 20 characters", "a".repeat(20), 1, USAGE_SHAPE],
      ["an account id of 22 characters", "a".repeat(22), 1, USAGE_SHAPE],
      [
        "an account id with a character outside the alphabet",
        `${"a".repeat(20)}!`,
        1,
        USAGE_SHAPE,
      ],
    ] as const)(
      "refuses %s, by the constraint that names it",
      async (_name, accountId, used, constraint) => {
        await withTablesApplied(async (client) => {
          expect(
            await refusalOf(client, INSERT_USAGE, [accountId, DAY, used]),
          ).toEqual(checkRefusal(constraint));
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "refuses 21 valid characters followed by a line break, which a regular expression whose end anchor stopped before a final newline would let through",
      async () => {
        await withTablesApplied(async (client) => {
          const accountId = `${ACCOUNT_ID}\n`;

          expect(
            await refusalOf(client, INSERT_USAGE, [accountId, DAY, 1]),
          ).toEqual(checkRefusal(USAGE_SHAPE));
          expect(
            await refusalOf(client, INSERT_PASS, [
              accountId,
              "2031-01-01 00:00:00+00",
            ]),
          ).toEqual(checkRefusal(PASS_SHAPE));
        });
      },
      TEST_TIMEOUT_MS,
    );

    it.each([
      ["a use of 1", ACCOUNT_ID, 1],
      ["the largest use an integer holds", ACCOUNT_ID, 2_147_483_647],
      ["an account id of the whole alphabet", "Az09_-Az09_-Az09_-Az0", 1],
    ] as const)(
      "accepts %s",
      async (_name, accountId, used) => {
        await withTablesApplied(async (client) => {
          expect(
            await refusalOf(client, INSERT_USAGE, [accountId, DAY, used]),
          ).toBeUndefined();
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "refuses a row that names no organization with 23502 on that column, and a row of an organization that does not exist with 23503",
      async () => {
        await withTablesApplied(async (client) => {
          expect(
            await refusalOf(
              client,
              `insert into ${USAGE} (account_id, day, used) values ('${ACCOUNT_ID}', '${DAY}', 1)`,
            ),
          ).toEqual({
            code: NOT_NULL_VIOLATION,
            constraint: undefined,
            column: "organization_id",
          });

          await setContext(client, UNKNOWN_ORGANIZATION);
          expect(
            await refusalOf(
              client,
              `insert into ${USAGE} (account_id, day, used, organization_id)
               values ('${ACCOUNT_ID}', '${DAY}', 1, ${String(UNKNOWN_ORGANIZATION)})`,
            ),
          ).toMatchObject({ code: FOREIGN_KEY_VIOLATION });
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "refuses a second row for one organization, account and day, and accepts the same account and day for another organization",
      async () => {
        await withTablesApplied(async (client) => {
          await client.query(INSERT_USAGE, [ACCOUNT_ID, DAY, 1]);

          expect(
            await refusalOf(client, INSERT_USAGE, [ACCOUNT_ID, DAY, 2]),
          ).toMatchObject({
            code: UNIQUE_VIOLATION,
            constraint: "daily_allowance_usage_pkey",
          });
          await setContext(client, 1);
          expect(
            await refusalOf(
              client,
              `insert into ${USAGE} (account_id, day, used, organization_id)
               values ('${ACCOUNT_ID}', '${DAY}', 1, 1)`,
            ),
          ).toBeUndefined();
        });
      },
      TEST_TIMEOUT_MS,
    );
  });

  describe("the pass table's checks", () => {
    it.each([
      [
        "an end one second before the year 2000",
        "1999-12-31 23:59:59+00",
        PASS_IN_RANGE,
      ],
      [
        "an end at the first instant of year 10000",
        "10000-01-01 00:00:00+00",
        PASS_IN_RANGE,
      ],
      ["infinity", "infinity", PASS_IN_RANGE],
      ["minus infinity", "-infinity", PASS_IN_RANGE],
    ] as const)(
      "refuses %s, by the range check",
      async (_name, expiresAt, constraint) => {
        await withTablesApplied(async (client) => {
          expect(
            await refusalOf(client, INSERT_PASS, [ACCOUNT_ID, expiresAt]),
          ).toEqual(checkRefusal(constraint));
        });
      },
      TEST_TIMEOUT_MS,
    );

    it.each([
      ["the first instant of year 2000", "2000-01-01 00:00:00+00"],
      ["the last whole second before year 10000", "9999-12-31 23:59:59+00"],
      ["an instant in the middle", "2031-05-17 08:09:10.123+00"],
    ] as const)(
      "accepts %s",
      async (_name, expiresAt) => {
        await withTablesApplied(async (client) => {
          expect(
            await refusalOf(client, INSERT_PASS, [ACCOUNT_ID, expiresAt]),
          ).toBeUndefined();
        });
      },
      TEST_TIMEOUT_MS,
    );

    it.each([
      ["an account id of 20 characters", "a".repeat(20)],
      ["an account id of 22 characters", "a".repeat(22)],
      [
        "an account id with a character outside the alphabet",
        `${"a".repeat(20)}!`,
      ],
    ] as const)(
      "refuses %s, by the shape check",
      async (_name, accountId) => {
        await withTablesApplied(async (client) => {
          expect(
            await refusalOf(client, INSERT_PASS, [
              accountId,
              "2031-01-01 00:00:00+00",
            ]),
          ).toEqual(checkRefusal(PASS_SHAPE));
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "refuses a row that names no organization with 23502 on that column, and a second pass for one account with 23505",
      async () => {
        await withTablesApplied(async (client) => {
          expect(
            await refusalOf(
              client,
              `insert into ${PASSES} (account_id, expires_at) values ('${ACCOUNT_ID}', '2031-01-01 00:00:00+00')`,
            ),
          ).toEqual({
            code: NOT_NULL_VIOLATION,
            constraint: undefined,
            column: "organization_id",
          });

          await client.query(INSERT_PASS, [
            ACCOUNT_ID,
            "2031-01-01 00:00:00+00",
          ]);
          expect(
            await refusalOf(client, INSERT_PASS, [
              ACCOUNT_ID,
              "2032-01-01 00:00:00+00",
            ]),
          ).toMatchObject({
            code: UNIQUE_VIOLATION,
            constraint: "account_premium_passes_pkey",
          });
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "stamps updated_at itself, so a row that states none holds the instant it was written",
      async () => {
        await withTablesApplied(async (client) => {
          await client.query(INSERT_PASS, [
            ACCOUNT_ID,
            "2031-01-01 00:00:00+00",
          ]);

          const rows = await rowsOf<{ is_recent: boolean }>(
            client,
            `select (updated_at > now() - interval '1 minute' and updated_at <= now()) as is_recent
             from ${PASSES} where account_id = '${ACCOUNT_ID}'`,
          );

          expect(rows).toEqual([{ is_recent: true }]);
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
          await client.query(INSERT_USAGE, [ACCOUNT_ID, DAY, 2]);
          await client.query(INSERT_PASS, [
            ACCOUNT_ID,
            "2031-01-01 00:00:00+00",
          ]);
          const oidsBefore = await policyOids(client);

          await client.query(USAGE_SQL);
          await client.query(PASSES_SQL);

          expect(
            await rowsOf(
              client,
              `select used from ${USAGE} where account_id = '${ACCOUNT_ID}'`,
            ),
          ).toEqual([{ used: 2 }]);
          expect(
            await rowsOf(client, `select account_id from ${PASSES}`),
          ).toEqual([{ account_id: ACCOUNT_ID }]);
          const oidsAfter = await policyOids(client);
          expect(oidsAfter.map(({ table_name }) => table_name)).toEqual([
            PASSES,
            USAGE,
          ]);
          expect(
            oidsAfter.map(({ oid }, index) => oid !== oidsBefore[index]?.oid),
          ).toEqual([true, true]);
          expect(
            await rowsOf(
              client,
              `select relname, relrowsecurity as is_enabled, relforcerowsecurity as is_forced from pg_class
               where oid in ('${SCRATCH_SCHEMA}.${USAGE}'::regclass, '${SCRATCH_SCHEMA}.${PASSES}'::regclass)
               order by relname`,
            ),
          ).toEqual([
            { relname: PASSES, is_enabled: true, is_forced: true },
            { relname: USAGE, is_enabled: true, is_forced: true },
          ]);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it.each([
      ["0061", USAGE, USAGE_SQL],
      ["0062", PASSES, PASSES_SQL],
    ] as const)(
      "stops, and changes nothing, over a policy of another name on the table of %s",
      async (_number, table, sql) => {
        await withTablesApplied(async (client) => {
          await client.query(
            `create policy open_read on ${table} as permissive for select to public using (true)`,
          );

          const refusal = await refusalOf(client, sql);

          expect(refusal).toMatchObject({ code: "P0001" });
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
async function columnsOf(
  client: Client,
  table: string,
): Promise<(string | null)[][]> {
  const rows = await rowsOf<{
    column_name: string;
    data_type: string;
    is_nullable: string;
    column_default: string | null;
  }>(
    client,
    `select column_name, data_type, is_nullable, column_default from information_schema.columns
     where table_schema = '${SCRATCH_SCHEMA}' and table_name = '${table}' order by ordinal_position`,
  );
  return rows.map((row) => [
    row.column_name,
    row.data_type,
    row.is_nullable,
    row.column_default,
  ]);
}

/** The foreign and primary keys, by name: the only keys a table may hold, and none of them to `accounts`. */
async function keysOf(
  client: Client,
  table: string,
): Promise<{ name: string; definition: string }[]> {
  return rowsOf(
    client,
    `select conname::text as name, pg_get_constraintdef(oid) as definition from pg_constraint
     where conrelid = '${SCRATCH_SCHEMA}.${table}'::regclass and contype in ('p', 'f') order by conname`,
  );
}

async function policyOids(
  client: Client,
): Promise<{ table_name: string; oid: string }[]> {
  return rowsOf(
    client,
    `select c.relname::text as table_name, p.oid::text as oid from pg_policy p join pg_class c on c.oid = p.polrelid
     where p.polrelid in ('${SCRATCH_SCHEMA}.${USAGE}'::regclass, '${SCRATCH_SCHEMA}.${PASSES}'::regclass)
     order by c.relname`,
  );
}
