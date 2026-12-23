import { Client } from "@neondatabase/serverless";
import { describe, expect, it } from "vitest";

import { readMigrationFiles } from "../src/migration-files.js";
import { executableStatementsOf } from "../src/migration-safety.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import {
  MEASURED_POLICY_TEXT,
  POLICY_NAME,
} from "./support/row-security-catalogue.js";
import { holdExclusiveTestSchemaLock } from "./support/test-schema-lock.js";

// Exclusive, as the census requires of a file that names a schema alteration and a whole-table count: everything here
// happens in a private schema inside a transaction that is always rolled back, but the file reads the catalogue and is
// not one to run beside others.
holdExclusiveTestSchemaLock();

const SUITE_NAME =
  "migration 0057, organization_settings, read from the file (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * Migration `0057` against a real Postgres (M23 W2, the plan's sections 5, 9 and 10, W2-6): what the text test cannot
 * show, that the table refuses what its checks name and accepts what the store can read, that the two seeds land, and
 * that a second run changes no row (the policy gets a new oid). `0036` then `0057` are applied to private tables in a scratch schema inside one
 * transaction that is always rolled back, so `public` is never written and nothing is left behind. A refusal is asserted
 * by its SQLSTATE **and its constraint name**.
 *
 * Postgres fires a table's check constraints in the alphabetical order of their names. A row that breaks two checks is
 * therefore reported under the first, and every case below breaks one alone, but the empty list: no `default_locale` is
 * any element of it, so `organization_settings_default_is_offered` answers before `locales_shape` does.
 */
const SCRATCH_SCHEMA = "m23_w2_s0057_scratch";
const BOUND_ROLE = "m23_w2_s0057_bound_role";
const CHECK_VIOLATION = "23514";
const NOT_NULL_VIOLATION = "23502";
const FOREIGN_KEY_VIOLATION = "23503";
const UNIQUE_VIOLATION = "23505";
const INSUFFICIENT_PRIVILEGE = "42501";
const LOCALES_SHAPE = "organization_settings_locales_shape";
const DEFAULT_IS_OFFERED = "organization_settings_default_is_offered";
const DISPLAY_NAME_LENGTH = "organization_settings_display_name_length";
const NOTIFICATION_ADDRESS_LENGTH =
  "organization_settings_notification_address_length";
const TEST_TIMEOUT_MS = 60_000;
const OTHER_ORGANIZATION = 9;
const LEMNARIA_ORGANIZATION_ID = 2;
const PLATFORM_ORGANIZATION_ID = 1;

const INSERT_ORGANIZATION =
  "insert into organizations (id, slug, kind, display_name) values ($1, $2, 'manufacturer', 'qa')";
const INSERT_SETTINGS = `insert into organization_settings (organization_id, locales, default_locale, display_name)
  values (${String(OTHER_ORGANIZATION)}, $1::text[], $2, $3)`;
const INSERT_SETTINGS_WITH_ADDRESS = `insert into organization_settings
  (organization_id, locales, default_locale, display_name, notification_address)
  values (${String(OTHER_ORGANIZATION)}, '{ro}', 'ro', 'Name', $1)`;

interface Refusal {
  readonly code: string | undefined;
  readonly constraint: string | undefined;
  readonly column: string | undefined;
}

function migrationNamed(prefix: string): string {
  const found = readMigrationFiles().find(({ fileName }) =>
    fileName.startsWith(prefix),
  );
  if (found === undefined)
    throw new Error(`no migration starts with ${prefix}`);
  return found.sql;
}

const ORGANIZATIONS_SQL = migrationNamed("0036_");
const SETTINGS_SQL = migrationNamed("0057_");

/** Runs `work` on one session in a transaction that is always rolled back, with a private schema first on the path. */
async function inScratchSchema<Result>(
  work: (client: Client) => Promise<Result>,
): Promise<Result> {
  const client = new Client(liveTestDatabaseUrl);
  client.on("error", () => undefined);
  await client.connect();
  try {
    await client.query("begin");
    await client.query(`create schema ${SCRATCH_SCHEMA}`);
    await client.query(`set local search_path to ${SCRATCH_SCHEMA}`);
    return await work(client);
  } finally {
    await client.query("rollback").catch(() => undefined);
    await client.end().catch(() => undefined);
  }
}

/** `0036`, a second organization, and `0057`, with that organization's context set so its rows may be written. */
async function withSettingsApplied<Result>(
  work: (client: Client) => Promise<Result>,
): Promise<Result> {
  return inScratchSchema(async (client) => {
    await client.query(ORGANIZATIONS_SQL);
    await client.query(SETTINGS_SQL);
    await client.query(INSERT_ORGANIZATION, [OTHER_ORGANIZATION, "nine"]);
    await client.query(
      `select set_config('app.org_id', '${String(OTHER_ORGANIZATION)}', true)`,
    );
    return work(client);
  });
}

/** How a statement is refused, or `undefined` when it is accepted; either way nothing is kept. */
async function refusalOf(
  client: Client,
  statement: string,
  values: unknown[] = [],
): Promise<Refusal | undefined> {
  await client.query("savepoint probe");
  try {
    await client.query(statement, values);
    return undefined;
  } catch (failure) {
    const { code, constraint, column } = failure as Refusal;
    return { code, constraint, column };
  } finally {
    await client.query("rollback to savepoint probe");
  }
}

function checkRefusal(constraint: string): Refusal {
  return { code: CHECK_VIOLATION, constraint, column: undefined };
}

interface SettingsRow {
  readonly locales: string[];
  readonly default_locale: string;
  readonly display_name: string;
  readonly notification_address: string | null;
  readonly uses_deployment_notification_address: boolean;
  readonly uses_deployment_shop_phone: boolean;
  readonly uses_deployment_origin: boolean;
}

/** The one row of an organization, read in that organization's own context. */
async function settingsOf(
  client: Client,
  organization: number,
): Promise<SettingsRow[]> {
  await client.query(
    `select set_config('app.org_id', '${String(organization)}', true)`,
  );
  const { rows } = await client.query<SettingsRow>(
    `select locales, default_locale, display_name, notification_address, uses_deployment_notification_address,
       uses_deployment_shop_phone, uses_deployment_origin
     from organization_settings where organization_id = ${String(organization)}`,
  );
  return rows;
}

async function numberOf(client: Client, statement: string): Promise<number> {
  const { rows } = await client.query<{ n: number }>(statement);
  return rows[0]?.n ?? Number.NaN;
}

const MANY_LETTERS = "a".repeat(121);

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  describe("the seeds", () => {
    it(
      "give Lemnaria a row with both languages, Romanian by default, the display name exactly Lemnaria, no address and all three deployment flags true",
      async () => {
        await withSettingsApplied(async (client) => {
          expect(await settingsOf(client, LEMNARIA_ORGANIZATION_ID)).toEqual([
            {
              locales: ["ro", "ru"],
              default_locale: "ro",
              display_name: "Lemnaria",
              notification_address: null,
              uses_deployment_notification_address: true,
              uses_deployment_shop_phone: true,
              uses_deployment_origin: true,
            },
          ]);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "give the platform organization a row with its own display name and no deployment flag",
      async () => {
        await withSettingsApplied(async (client) => {
          expect(await settingsOf(client, PLATFORM_ORGANIZATION_ID)).toEqual([
            {
              locales: ["ro", "ru"],
              default_locale: "ro",
              display_name: "Consumer platform",
              notification_address: null,
              uses_deployment_notification_address: false,
              uses_deployment_shop_phone: false,
              uses_deployment_origin: false,
            },
          ]);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "seed no other organization: a third one made here has no row until something writes it",
      async () => {
        await withSettingsApplied(async (client) => {
          expect(await settingsOf(client, OTHER_ORGANIZATION)).toEqual([]);
        });
      },
      TEST_TIMEOUT_MS,
    );
  });

  describe("the catalogue", () => {
    it(
      "holds the table with row security enabled and forced and exactly one permissive policy for all commands, to public, with the measured text in both halves",
      async () => {
        await withSettingsApplied(async (client) => {
          const { rows: tables } = await client.query<{
            is_enabled: boolean;
            is_forced: boolean;
          }>(
            `select c.relrowsecurity as is_enabled, c.relforcerowsecurity as is_forced
             from pg_class c where c.oid = '${SCRATCH_SCHEMA}.organization_settings'::regclass`,
          );
          const { rows: policies } = await client.query<{
            polname: string;
            polcmd: string;
            polpermissive: boolean;
            polroles: string;
            qual: string;
            with_check: string;
          }>(
            `select p.polname::text as polname, p.polcmd::text as polcmd, p.polpermissive, p.polroles::text as polroles,
               pg_get_expr(p.polqual, p.polrelid) as qual, pg_get_expr(p.polwithcheck, p.polrelid) as with_check
             from pg_policy p where p.polrelid = '${SCRATCH_SCHEMA}.organization_settings'::regclass`,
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
      "has the plan's columns, the three flags defaulting to false and the organization as primary key with a foreign key to organizations",
      async () => {
        await withSettingsApplied(async (client) => {
          const { rows: columns } = await client.query<{
            column_name: string;
            data_type: string;
            is_nullable: string;
            column_default: string | null;
          }>(
            `select column_name, data_type, is_nullable, column_default from information_schema.columns
             where table_schema = '${SCRATCH_SCHEMA}' and table_name = 'organization_settings'
             order by ordinal_position`,
          );
          const { rows: keys } = await client.query<{
            contype: string;
            definition: string;
          }>(
            `select contype::text as contype, pg_get_constraintdef(oid) as definition from pg_constraint
             where conrelid = '${SCRATCH_SCHEMA}.organization_settings'::regclass and contype in ('p', 'f')
             order by contype`,
          );

          expect(columns).toEqual([
            {
              column_name: "organization_id",
              data_type: "bigint",
              is_nullable: "NO",
              column_default: null,
            },
            {
              column_name: "locales",
              data_type: "ARRAY",
              is_nullable: "NO",
              column_default: null,
            },
            {
              column_name: "default_locale",
              data_type: "text",
              is_nullable: "NO",
              column_default: null,
            },
            {
              column_name: "display_name",
              data_type: "text",
              is_nullable: "NO",
              column_default: null,
            },
            {
              column_name: "notification_address",
              data_type: "text",
              is_nullable: "YES",
              column_default: null,
            },
            {
              column_name: "uses_deployment_notification_address",
              data_type: "boolean",
              is_nullable: "NO",
              column_default: "false",
            },
            {
              column_name: "uses_deployment_shop_phone",
              data_type: "boolean",
              is_nullable: "NO",
              column_default: "false",
            },
            {
              column_name: "uses_deployment_origin",
              data_type: "boolean",
              is_nullable: "NO",
              column_default: "false",
            },
          ]);
          expect(keys.map(({ contype }) => contype)).toEqual(["f", "p"]);
          expect(keys[0]?.definition).toMatch(
            /^FOREIGN KEY \(organization_id\) REFERENCES organizations\(id\)$/,
          );
        });
      },
      TEST_TIMEOUT_MS,
    );
  });

  describe("the languages check", () => {
    it.each([
      ["a null element", "{ro,NULL}", "ro", LOCALES_SHAPE],
      ["a nested array", "{{ro,ru},{xx,yy}}", "ro", LOCALES_SHAPE],
      [
        "one element that holds a comma, which the joined text alone would pass",
        '{"ro,ru"}',
        "ro,ru",
        LOCALES_SHAPE,
      ],
      ["nine languages", "{aa,bb,cc,dd,ee,ff,gg,hh,ii}", "aa", LOCALES_SHAPE],
      ["an upper-case code", "{RO}", "RO", LOCALES_SHAPE],
      ["a three-letter code", "{rom}", "rom", LOCALES_SHAPE],
      ["an empty element", '{ro,""}', "ro", LOCALES_SHAPE],
      ["a code with a digit", "{r0}", "r0", LOCALES_SHAPE],
      [
        "a default the languages do not offer",
        "{ro,ru}",
        "en",
        DEFAULT_IS_OFFERED,
      ],
      [
        "no language at all, which no default is one of, so the default check answers first",
        "{}",
        "ro",
        DEFAULT_IS_OFFERED,
      ],
    ] as const)(
      "refuses %s, by the constraint that names it",
      async (_name, locales, defaultLocale, constraint) => {
        await withSettingsApplied(async (client) => {
          expect(
            await refusalOf(client, INSERT_SETTINGS, [
              locales,
              defaultLocale,
              "Name",
            ]),
          ).toEqual(checkRefusal(constraint));
        });
      },
      TEST_TIMEOUT_MS,
    );

    it.each([
      ["one language", "{ro}", "ro"],
      ["two languages, the second the default", "{ro,ru}", "ru"],
      ["eight languages", "{aa,bb,cc,dd,ee,ff,gg,hh}", "hh"],
      [
        "a code the platform does not serve, because that filter is the reader's and the table has none",
        "{ro,xx}",
        "xx",
      ],
      [
        "a language named twice, which a check cannot see: the store and every writer refuse it, and the table does not",
        "{ro,ro}",
        "ro",
      ],
    ] as const)(
      "accepts %s",
      async (_name, locales, defaultLocale) => {
        await withSettingsApplied(async (client) => {
          expect(
            await refusalOf(client, INSERT_SETTINGS, [
              locales,
              defaultLocale,
              "Name",
            ]),
          ).toBeUndefined();
        });
      },
      TEST_TIMEOUT_MS,
    );
  });

  describe("the other columns", () => {
    it.each([
      ["an empty display name", "", DISPLAY_NAME_LENGTH],
      ["a display name of 121 characters", MANY_LETTERS, DISPLAY_NAME_LENGTH],
    ] as const)(
      "refuses %s",
      async (_name, displayName, constraint) => {
        await withSettingsApplied(async (client) => {
          expect(
            await refusalOf(client, INSERT_SETTINGS, [
              "{ro}",
              "ro",
              displayName,
            ]),
          ).toEqual(checkRefusal(constraint));
        });
      },
      TEST_TIMEOUT_MS,
    );

    it.each([
      ["a display name of one character", "a"],
      ["a display name of 120 characters", "a".repeat(120)],
      [
        "a display name of 120 Cyrillic letters, which are characters and not bytes",
        "я".repeat(120),
      ],
    ] as const)(
      "accepts %s",
      async (_name, displayName) => {
        await withSettingsApplied(async (client) => {
          expect(
            await refusalOf(client, INSERT_SETTINGS, [
              "{ro}",
              "ro",
              displayName,
            ]),
          ).toBeUndefined();
        });
      },
      TEST_TIMEOUT_MS,
    );

    it.each([
      ["an address of two characters", "ab"],
      ["an empty address", ""],
      ["an address of 255 characters", "a".repeat(255)],
    ] as const)(
      "refuses %s",
      async (_name, address) => {
        await withSettingsApplied(async (client) => {
          expect(
            await refusalOf(client, INSERT_SETTINGS_WITH_ADDRESS, [address]),
          ).toEqual(checkRefusal(NOTIFICATION_ADDRESS_LENGTH));
        });
      },
      TEST_TIMEOUT_MS,
    );

    it.each([
      ["an address of three characters", "abc"],
      ["an address of 254 characters", "a".repeat(254)],
    ] as const)(
      "accepts %s, and a missing address too",
      async (_name, address) => {
        await withSettingsApplied(async (client) => {
          expect(
            await refusalOf(client, INSERT_SETTINGS_WITH_ADDRESS, [address]),
          ).toBeUndefined();
          expect(
            await refusalOf(client, INSERT_SETTINGS, ["{ro}", "ro", "Name"]),
          ).toBeUndefined();
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "refuses a null flag, naming the column, and takes a row that states none as all three false",
      async () => {
        await withSettingsApplied(async (client) => {
          expect(
            await refusalOf(
              client,
              `insert into organization_settings
                 (organization_id, locales, default_locale, display_name, uses_deployment_shop_phone)
               values (${String(OTHER_ORGANIZATION)}, '{ro}', 'ro', 'Name', null)`,
            ),
          ).toEqual({
            code: NOT_NULL_VIOLATION,
            constraint: undefined,
            column: "uses_deployment_shop_phone",
          });

          await client.query(INSERT_SETTINGS, ["{ro}", "ro", "Name"]);
          const [row] = await settingsOf(client, OTHER_ORGANIZATION);
          expect([
            row?.uses_deployment_notification_address,
            row?.uses_deployment_shop_phone,
            row?.uses_deployment_origin,
          ]).toEqual([false, false, false]);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "refuses a row of an organization that does not exist, and a second row of one that has a row",
      async () => {
        await withSettingsApplied(async (client) => {
          await client.query("select set_config('app.org_id', '77', true)");
          expect(
            await refusalOf(
              client,
              `insert into organization_settings (organization_id, locales, default_locale, display_name)
               values (77, '{ro}', 'ro', 'Name')`,
            ),
          ).toMatchObject({ code: FOREIGN_KEY_VIOLATION });

          await client.query(
            `select set_config('app.org_id', '${String(LEMNARIA_ORGANIZATION_ID)}', true)`,
          );
          expect(
            await refusalOf(
              client,
              `insert into organization_settings (organization_id, locales, default_locale, display_name)
               values (${String(LEMNARIA_ORGANIZATION_ID)}, '{ro}', 'ro', 'Again')`,
            ),
          ).toMatchObject({ code: UNIQUE_VIOLATION });
        });
      },
      TEST_TIMEOUT_MS,
    );
  });

  describe("applied a second time", () => {
    it(
      "changes nothing: two rows, one policy, the same text, and an edited row is not overwritten by the seed",
      async () => {
        await withSettingsApplied(async (client) => {
          await client.query(
            `select set_config('app.org_id', '${String(LEMNARIA_ORGANIZATION_ID)}', true)`,
          );
          await client.query(
            "update organization_settings set display_name = 'Edited' where organization_id = 2",
          );

          await client.query(SETTINGS_SQL);
          await client.query(SETTINGS_SQL);

          const [lemnaria] = await settingsOf(client, LEMNARIA_ORGANIZATION_ID);
          expect(lemnaria?.display_name).toBe("Edited");
          expect(
            await settingsOf(client, PLATFORM_ORGANIZATION_ID),
          ).toHaveLength(1);
          expect(
            await numberOf(
              client,
              `select count(*)::int as n from pg_policy where polrelid = '${SCRATCH_SCHEMA}.organization_settings'::regclass`,
            ),
          ).toBe(1);
          const { rows } = await client.query<{
            is_enabled: boolean;
            is_forced: boolean;
          }>(
            `select relrowsecurity as is_enabled, relforcerowsecurity as is_forced from pg_class
             where oid = '${SCRATCH_SCHEMA}.organization_settings'::regclass`,
          );
          expect(rows).toEqual([{ is_enabled: true, is_forced: true }]);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "gives the policy a new oid, and seeds a deleted Lemnaria row again with its three flags true",
      async () => {
        await withSettingsApplied(async (client) => {
          const policyOid = () =>
            numberOf(
              client,
              `select oid::bigint as n from pg_policy where polrelid = '${SCRATCH_SCHEMA}.organization_settings'::regclass`,
            );
          const oidBefore = await policyOid();
          await client.query(
            `select set_config('app.org_id', '${String(LEMNARIA_ORGANIZATION_ID)}', true)`,
          );
          await client.query(
            "delete from organization_settings where organization_id = 2",
          );

          await client.query(SETTINGS_SQL);

          expect(await policyOid()).not.toBe(oidBefore);
          const [lemnaria] = await settingsOf(client, LEMNARIA_ORGANIZATION_ID);
          expect(lemnaria).toMatchObject({
            uses_deployment_notification_address: true,
            uses_deployment_shop_phone: true,
            uses_deployment_origin: true,
          });
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "stops, and changes nothing, over a policy of another name on the table",
      async () => {
        await withSettingsApplied(async (client) => {
          await client.query(
            "create policy open_read on organization_settings as permissive for select to public using (true)",
          );

          const refusal = await refusalOf(client, SETTINGS_SQL);

          expect(refusal).toMatchObject({ code: "P0001" });
          expect(
            await numberOf(
              client,
              `select count(*)::int as n from pg_policy where polrelid = '${SCRATCH_SCHEMA}.organization_settings'::regclass`,
            ),
          ).toBe(2);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "leaves the context empty when it ends, so what runs after it in a session has none of an organization's",
      async () => {
        await withSettingsApplied(async (client) => {
          await client.query(SETTINGS_SQL);

          const { rows } = await client.query<{ context: string | null }>(
            "select nullif(current_setting('app.org_id', true), '') as context",
          );
          expect(rows).toEqual([{ context: null }]);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "meets the forced table without a context only through the seeds' own: a role bound by row security is refused without it and finds nothing to insert with it",
      async (context) => {
        await withSettingsApplied(async (client) => {
          const notCreated = await refusalOf(
            client,
            `create role ${BOUND_ROLE} nologin`,
          );
          context.skip(
            notCreated?.code === INSUFFICIENT_PRIVILEGE,
            "the owner may not create a role, so the bound-role arm cannot run on this database",
          );
          expect(notCreated).toBeUndefined();
          await client.query(`create role ${BOUND_ROLE} nologin`);
          await client.query(
            `grant usage on schema ${SCRATCH_SCHEMA} to ${BOUND_ROLE}`,
          );
          await client.query(
            `grant select, insert, update, delete on all tables in schema ${SCRATCH_SCHEMA} to ${BOUND_ROLE}`,
          );
          const [, lemnariaContext, lemnariaSeed] =
            executableStatementsOf(SETTINGS_SQL);
          if (lemnariaContext === undefined || lemnariaSeed === undefined) {
            throw new Error("0057 holds no seed of Lemnaria's");
          }

          await client.query(`set local role ${BOUND_ROLE}`);
          await client.query("select set_config('app.org_id', '', true)");
          expect(await refusalOf(client, lemnariaSeed)).toMatchObject({
            code: INSUFFICIENT_PRIVILEGE,
          });
          await client.query(lemnariaContext);
          const seeded = await client.query(lemnariaSeed);
          expect(seeded.rowCount).toBe(0);
          await client.query("reset role");
        });
      },
      TEST_TIMEOUT_MS,
    );
  });
});
