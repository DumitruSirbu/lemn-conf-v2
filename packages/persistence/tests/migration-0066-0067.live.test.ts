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
  "migrations 0066 and 0067, payment_intents and provider_events, read from the files (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * Migrations `0066` and `0067` against a real Postgres (M22 W2-D, D16): what the text test cannot show, that each table
 * is born with row security enabled and forced, one policy and a foreign key to organizations alone, that each named
 * check refuses the row that breaks only it (by SQLSTATE and constraint name), that the two global keys refuse a second
 * organization's row, and that a second run changes no row. `0036`, `0066` and `0067` are applied to private tables in
 * a scratch schema inside one transaction that is always rolled back, so `public` is never written.
 *
 * Postgres fires a table's check constraints in the alphabetical order of their names, so a row that broke two would be
 * reported under the first: every case below breaks one alone.
 */
const SCRATCH_SCHEMA = "m22_w2d_s0066_scratch";
const ORGANIZATION = 9;
const OTHER_ORGANIZATION = 10;
const ACCOUNT_ID = "abcdefghijklmnopqrstu";
const ORDER_REF = "order-000000000000001";
const OTHER_ORDER_REF = "order-000000000000002";

const INTENTS = "payment_intents";
const EVENTS = "provider_events";
const ONE_INTENT_PER_PAYMENT = "payment_intents_provider_payment_id_is_unique";

const ORGANIZATIONS_SQL = migrationNamed("0036_");
const INTENTS_SQL = migrationNamed("0066_");
const EVENTS_SQL = migrationNamed("0067_");

const INSERT_ORGANIZATION =
  "insert into organizations (id, slug, kind, display_name) values ($1, $2, 'manufacturer', 'qa')";
const INSERT_INTENT = `insert into ${INTENTS}
  (organization_id, account_id, order_ref, provider, pack_id, credits, amount_minor, currency, status, provider_payment_id)
  values ($1, $2, $3, $4, $5, $6::int, $7::bigint, $8, $9, $10)`;
const INSERT_EVENT = `insert into ${EVENTS} (organization_id, provider, dedupe_key, event_status)
  values ($1, $2, $3, $4)`;

const inScratchSchema = scratchSchemaRunner(SCRATCH_SCHEMA);

interface Intent {
  readonly organizationId: number;
  readonly accountId: string;
  readonly orderRef: string;
  readonly provider: string;
  readonly packId: string;
  readonly credits: number;
  readonly amountMinor: string;
  readonly currency: string;
  readonly status: string;
  readonly providerPaymentId: string | null;
}

const INTENT: Intent = {
  organizationId: ORGANIZATION,
  accountId: ACCOUNT_ID,
  orderRef: ORDER_REF,
  provider: "mock",
  packId: "pack-10",
  credits: 10,
  amountMinor: "5000",
  currency: "MDL",
  status: "pending",
  providerPaymentId: "pay_1",
};

interface ProviderEventRow {
  readonly organizationId: number;
  readonly provider: string;
  readonly dedupeKey: string;
  readonly eventStatus: string;
}

const EVENT: ProviderEventRow = {
  organizationId: ORGANIZATION,
  provider: "mock",
  dedupeKey: "pay_1:succeeded",
  eventStatus: "succeeded",
};

function intentValues(intent: Intent): unknown[] {
  return [
    intent.organizationId,
    intent.accountId,
    intent.orderRef,
    intent.provider,
    intent.packId,
    intent.credits,
    intent.amountMinor,
    intent.currency,
    intent.status,
    intent.providerPaymentId,
  ];
}

function eventValues(event: ProviderEventRow): unknown[] {
  return [
    event.organizationId,
    event.provider,
    event.dedupeKey,
    event.eventStatus,
  ];
}

/** `0036`, two organizations, and both files, with the first organization's context set so its rows may be written. */
async function withTablesApplied<Result>(
  work: (client: Client) => Promise<Result>,
): Promise<Result> {
  return inScratchSchema(async (client) => {
    await client.query(ORGANIZATIONS_SQL);
    await client.query(INTENTS_SQL);
    await client.query(EVENTS_SQL);
    await client.query(INSERT_ORGANIZATION, [ORGANIZATION, "nine"]);
    await client.query(INSERT_ORGANIZATION, [OTHER_ORGANIZATION, "ten"]);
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
    it.each([INTENTS, EVENTS])(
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
      "gives the intents their columns, no default but the two times, and no foreign key but the organization's",
      async () => {
        await withTablesApplied(async (client) => {
          expect(await columnsOf(client, INTENTS)).toEqual([
            ["organization_id", "bigint", "NO", null],
            ["account_id", "text", "NO", null],
            ["order_ref", "text", "NO", null],
            ["provider", "text", "NO", null],
            ["pack_id", "text", "NO", null],
            ["credits", "integer", "NO", null],
            ["amount_minor", "bigint", "NO", null],
            ["currency", "text", "NO", null],
            ["status", "text", "NO", null],
            ["provider_payment_id", "text", "YES", null],
            ["created_at", "timestamp with time zone", "NO", "now()"],
            ["updated_at", "timestamp with time zone", "NO", "now()"],
          ]);
          expect(await keysOf(client, INTENTS)).toEqual([
            {
              name: "payment_intents_organization_id_fkey",
              definition:
                "FOREIGN KEY (organization_id) REFERENCES organizations(id)",
            },
            {
              name: "payment_intents_pkey",
              definition: "PRIMARY KEY (organization_id, order_ref)",
            },
            {
              name: ONE_INTENT_PER_PAYMENT,
              definition: "UNIQUE (provider, provider_payment_id)",
            },
          ]);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "gives the events their columns, only received_at with a default, and no foreign key but the organization's",
      async () => {
        await withTablesApplied(async (client) => {
          expect(await columnsOf(client, EVENTS)).toEqual([
            ["organization_id", "bigint", "NO", null],
            ["provider", "text", "NO", null],
            ["dedupe_key", "text", "NO", null],
            ["event_status", "text", "NO", null],
            ["received_at", "timestamp with time zone", "NO", "now()"],
          ]);
          expect(await keysOf(client, EVENTS)).toEqual([
            {
              name: "provider_events_organization_id_fkey",
              definition:
                "FOREIGN KEY (organization_id) REFERENCES organizations(id)",
            },
            {
              name: "provider_events_pkey",
              definition: "PRIMARY KEY (provider, dedupe_key)",
            },
          ]);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "holds exactly three indexes, the three keys'",
      async () => {
        await withTablesApplied(async (client) => {
          const indexes = await rowsOf(
            client,
            `select indexname from pg_indexes where schemaname = '${SCRATCH_SCHEMA}'
             and tablename in ('${INTENTS}', '${EVENTS}') order by indexname`,
          );

          expect(indexes.map((index) => index["indexname"])).toEqual([
            "payment_intents_pkey",
            ONE_INTENT_PER_PAYMENT,
            "provider_events_pkey",
          ]);
        });
      },
      TEST_TIMEOUT_MS,
    );
  });

  describe("the intents' checks", () => {
    it.each<[string, Partial<Intent>, string]>([
      [
        "an account id of 20 characters",
        { accountId: "a".repeat(20) },
        "payment_intents_account_id_shape",
      ],
      [
        "an order reference of 22 characters",
        { orderRef: "a".repeat(22) },
        "payment_intents_order_ref_shape",
      ],
      [
        "a provider that starts with a digit",
        { provider: "1mock" },
        "payment_intents_provider_shape",
      ],
      [
        "a provider of 41 characters",
        { provider: "p".repeat(41) },
        "payment_intents_provider_shape",
      ],
      [
        "a pack id with an underscore",
        { packId: "pack_10" },
        "payment_intents_pack_id_shape",
      ],
      ["0 credits", { credits: 0 }, "payment_intents_credits_in_range"],
      [
        "1000001 credits",
        { credits: 1_000_001 },
        "payment_intents_credits_in_range",
      ],
      [
        "an amount of 0",
        { amountMinor: "0" },
        "payment_intents_amount_minor_in_range",
      ],
      [
        "an amount one past the safe integers",
        { amountMinor: "9007199254740992" },
        "payment_intents_amount_minor_in_range",
      ],
      [
        "a currency in lower case",
        { currency: "mdl" },
        "payment_intents_currency_shape",
      ],
      [
        "a status outside the five",
        { status: "paid" },
        "payment_intents_status_is_known",
      ],
      [
        "a payment id with a dot",
        { providerPaymentId: "pay.1" },
        "payment_intents_provider_payment_id_shape",
      ],
      [
        "a payment id of 151 characters",
        { providerPaymentId: "i".repeat(151) },
        "payment_intents_provider_payment_id_shape",
      ],
    ])(
      "refuses %s, by the constraint that names it",
      async (_name, change, constraint) => {
        await withTablesApplied(async (client) => {
          expect(
            await refusalOf(
              client,
              INSERT_INTENT,
              intentValues({ ...INTENT, ...change }),
            ),
          ).toEqual(checkRefusal(constraint));
        });
      },
      TEST_TIMEOUT_MS,
    );

    it.each<[string, Partial<Intent>]>([
      ["the base intent", {}],
      ["no payment id yet", { providerPaymentId: null }],
      [
        "a payment id of 150 characters",
        { providerPaymentId: "i".repeat(150) },
      ],
      ["a provider of 40 characters", { provider: "p".repeat(40) }],
      ["a pack id of 40 characters", { packId: "p".repeat(40) }],
      ["1 credit", { credits: 1 }],
      ["1000000 credits", { credits: 1_000_000 }],
      ["the largest safe amount", { amountMinor: "9007199254740991" }],
      ["the status unknown", { status: "unknown" }],
      ["the status refunded", { status: "refunded" }],
    ])(
      "accepts %s",
      async (_name, change) => {
        await withTablesApplied(async (client) => {
          expect(
            await refusalOf(
              client,
              INSERT_INTENT,
              intentValues({ ...INTENT, ...change }),
            ),
          ).toBeUndefined();
        });
      },
      TEST_TIMEOUT_MS,
    );
  });

  describe("the intents' keys", () => {
    it(
      "refuses a second organization's intent for one provider payment, and takes the id under another provider",
      async () => {
        await withTablesApplied(async (client) => {
          await client.query(INSERT_INTENT, intentValues(INTENT));
          const second = {
            ...INTENT,
            organizationId: OTHER_ORGANIZATION,
            orderRef: OTHER_ORDER_REF,
          };

          expect(
            await refusalOf(client, INSERT_INTENT, intentValues(second)),
          ).toMatchObject({
            code: UNIQUE_VIOLATION,
            constraint: ONE_INTENT_PER_PAYMENT,
          });
          expect(
            await refusalOf(
              client,
              INSERT_INTENT,
              intentValues({ ...second, provider: "other" }),
            ),
          ).toBeUndefined();
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "takes any number of intents that hold no payment id yet",
      async () => {
        await withTablesApplied(async (client) => {
          const unnamed = { ...INTENT, providerPaymentId: null };
          await client.query(INSERT_INTENT, intentValues(unnamed));

          expect(
            await refusalOf(
              client,
              INSERT_INTENT,
              intentValues({ ...unnamed, orderRef: OTHER_ORDER_REF }),
            ),
          ).toBeUndefined();
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "keeps an order reference one intent of its organization, and another organization's apart",
      async () => {
        await withTablesApplied(async (client) => {
          await client.query(INSERT_INTENT, intentValues(INTENT));
          const repeat = { ...INTENT, providerPaymentId: null };

          expect(
            await refusalOf(client, INSERT_INTENT, intentValues(repeat)),
          ).toMatchObject({
            code: UNIQUE_VIOLATION,
            constraint: "payment_intents_pkey",
          });
          expect(
            await refusalOf(
              client,
              INSERT_INTENT,
              intentValues({ ...repeat, organizationId: OTHER_ORGANIZATION }),
            ),
          ).toBeUndefined();
        });
      },
      TEST_TIMEOUT_MS,
    );
  });

  describe("the events' checks and key", () => {
    it.each<[string, Partial<ProviderEventRow>, string]>([
      [
        "a provider with a colon",
        { provider: "mo:ck" },
        "provider_events_provider_shape",
      ],
      [
        "an empty dedupe key",
        { dedupeKey: "" },
        "provider_events_dedupe_key_shape",
      ],
      [
        "a dedupe key with a space",
        { dedupeKey: "a b" },
        "provider_events_dedupe_key_shape",
      ],
      [
        "a dedupe key with DEL",
        { dedupeKey: "a\u007f" },
        "provider_events_dedupe_key_shape",
      ],
      [
        "a dedupe key with a letter outside ASCII",
        // eslint-disable-next-line no-restricted-syntax -- a codepoint the column must refuse
        { dedupeKey: "a\u0103" },
        "provider_events_dedupe_key_shape",
      ],
      [
        "a dedupe key of 256 characters",
        { dedupeKey: "k".repeat(256) },
        "provider_events_dedupe_key_shape",
      ],
      [
        "a status a provider does not report",
        { eventStatus: "unknown" },
        "provider_events_event_status_is_known",
      ],
    ])(
      "refuses %s, by the constraint that names it",
      async (_name, change, constraint) => {
        await withTablesApplied(async (client) => {
          expect(
            await refusalOf(
              client,
              INSERT_EVENT,
              eventValues({ ...EVENT, ...change }),
            ),
          ).toEqual(checkRefusal(constraint));
        });
      },
      TEST_TIMEOUT_MS,
    );

    it.each<[string, Partial<ProviderEventRow>]>([
      ["the base event", {}],
      ["a dedupe key of 255 characters", { dedupeKey: "k".repeat(255) }],
      ["the first and last visible characters", { dedupeKey: "!~" }],
    ])(
      "accepts %s",
      async (_name, change) => {
        await withTablesApplied(async (client) => {
          expect(
            await refusalOf(
              client,
              INSERT_EVENT,
              eventValues({ ...EVENT, ...change }),
            ),
          ).toBeUndefined();
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "refuses a second organization's event of one provider and key, and takes the key under another provider",
      async () => {
        await withTablesApplied(async (client) => {
          await client.query(INSERT_EVENT, eventValues(EVENT));
          const second = { ...EVENT, organizationId: OTHER_ORGANIZATION };

          expect(
            await refusalOf(client, INSERT_EVENT, eventValues(second)),
          ).toMatchObject({
            code: UNIQUE_VIOLATION,
            constraint: "provider_events_pkey",
          });
          expect(
            await refusalOf(
              client,
              INSERT_EVENT,
              eventValues({ ...second, provider: "other" }),
            ),
          ).toBeUndefined();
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
          await client.query(INSERT_INTENT, intentValues(INTENT));
          await client.query(INSERT_EVENT, eventValues(EVENT));
          const rowsBefore = await storedRows(client);
          const oidsBefore = await policyOids(client);

          await client.query(INTENTS_SQL);
          await client.query(EVENTS_SQL);

          expect(rowsBefore).toHaveLength(2);
          expect(await storedRows(client)).toEqual(rowsBefore);
          const oidsAfter = await policyOids(client);
          expect(oidsAfter.map((row) => row["table_name"])).toEqual([
            INTENTS,
            EVENTS,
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
               where oid in ('${SCRATCH_SCHEMA}.${INTENTS}'::regclass, '${SCRATCH_SCHEMA}.${EVENTS}'::regclass)
               order by relname`,
            ),
          ).toEqual([
            { relname: INTENTS, is_enabled: true, is_forced: true },
            { relname: EVENTS, is_enabled: true, is_forced: true },
          ]);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it.each([
      ["0066", INTENTS, INTENTS_SQL],
      ["0067", EVENTS, EVENTS_SQL],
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

/** The foreign, primary and unique keys, by name: the only keys a table may hold, and none of them to `accounts`. */
async function keysOf(client: Client, table: string): Promise<unknown[]> {
  return rowsOf(
    client,
    `select conname::text as name, pg_get_constraintdef(oid) as definition from pg_constraint
     where conrelid = '${SCRATCH_SCHEMA}.${table}'::regclass and contype in ('p', 'f', 'u') order by conname`,
  );
}

/** Every row of both tables, whole, as text. */
async function storedRows(client: Client): Promise<unknown[]> {
  return rowsOf(
    client,
    `select intent::text as stored from ${INTENTS} as intent
     union all select event::text from ${EVENTS} as event order by 1`,
  );
}

async function policyOids(client: Client) {
  return rowsOf(
    client,
    `select c.relname::text as table_name, p.oid::text as oid from pg_policy p join pg_class c on c.oid = p.polrelid
     where p.polrelid in ('${SCRATCH_SCHEMA}.${INTENTS}'::regclass, '${SCRATCH_SCHEMA}.${EVENTS}'::regclass)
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
