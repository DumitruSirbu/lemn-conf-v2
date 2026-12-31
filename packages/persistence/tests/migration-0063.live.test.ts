import type { Client } from "@neondatabase/serverless";
import { describe, expect, it } from "vitest";

import { parseOrganizationId } from "../src/organization-directory.js";
import { insertOrganizationSettingsStatement } from "../src/provisioning-sign-up-statements.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
} from "./support/live-test-database.js";
import { statementsBuiltUnder } from "./support/recording-scoped-executor.js";
import {
  CHECK_VIOLATION,
  NOT_NULL_VIOLATION,
  TEST_TIMEOUT_MS,
  migrationNamed,
  refusalOf,
  scratchSchemaRunner,
} from "./support/scratch-schema-migrations.js";
import type { Refusal } from "./support/scratch-schema-migrations.js";
import { holdExclusiveTestSchemaLock } from "./support/test-schema-lock.js";

// Exclusive, as the census requires of a file that names a schema alteration: everything here happens in a private
// schema inside a transaction that is always rolled back, but the file reads the catalogue.
holdExclusiveTestSchemaLock();

const SUITE_NAME =
  "migration 0063, the revision and shop phone of organization_settings, read from the file (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * Migration `0063` against a real Postgres (M20 W4 plan, the S1 criteria): what the text test cannot show, that the
 * table refuses and accepts the phones it should, that the rows it found and the rows provisioning inserts start at
 * revision 1 with no phone, and that a second run, as after a forgotten ledger row, changes no row. `0036`, `0057` and
 * `0063` are applied to private tables in a scratch schema inside one transaction that is always rolled back.
 */
const SCRATCH_SCHEMA = "m20_w4_s0063_scratch";
const PHONE_CHECK = "organization_settings_shop_phone_e164_shape";
const REVISION_CHECK = "organization_settings_revision_positive";
const PLATFORM_ORGANIZATION = 1;
const LEMNARIA_ORGANIZATION_ID = 2;
/** Holds a settings row written here. */
const OTHER_ORGANIZATION = 9;
/** Holds none until the provisioning statement writes it. */
const NEW_ORGANIZATION = 10;
const SIGN_UP_ID = "signUp0063Probe000001";
const PLANTED_PHONE = "+37369123456";
const PLANTED_REVISION = 7;
const SHORTEST_PHONE_DIGITS = 7;
const LONGEST_PHONE_DIGITS = 15;
const LONGEST_SWEPT_DIGITS = 20;

const ORGANIZATIONS_SQL = migrationNamed("0036_");
const SETTINGS_SQL = migrationNamed("0057_");
const COLUMNS_SQL = migrationNamed("0063_");

const INSERT_ORGANIZATION =
  "insert into organizations (id, slug, kind, display_name) values ($1, $2, 'manufacturer', 'qa')";
const INSERT_SETTINGS = `insert into organization_settings (organization_id, locales, default_locale, display_name)
  values (${String(OTHER_ORGANIZATION)}, '{ro}', 'ro', 'Name')`;
const WRITE_PHONE = `update organization_settings set shop_phone_e164 = $1
  where organization_id = ${String(OTHER_ORGANIZATION)}`;
const WRITE_REVISION = `update organization_settings set revision = $1
  where organization_id = ${String(OTHER_ORGANIZATION)}`;
/** The columns of `organization_signups` that the provisioning statement reads, and no other. */
const SIGN_UPS_STAND_IN = `create table organization_signups (id text, locales text[], default_locale text,
  display_name text, email text, consumed_at timestamptz, expires_at timestamptz)`;

const inScratchSchema = scratchSchemaRunner(SCRATCH_SCHEMA);

/** `0036`, `0057` and one more organization with a settings row, all before `0063`, whose rows it must give values. */
async function withColumnsAdded<Result>(
  work: (client: Client) => Promise<Result>,
): Promise<Result> {
  return inScratchSchema(async (client) => {
    await client.query(ORGANIZATIONS_SQL);
    await client.query(SETTINGS_SQL);
    await client.query(INSERT_ORGANIZATION, [OTHER_ORGANIZATION, "nine"]);
    await setContext(client, OTHER_ORGANIZATION);
    await client.query(INSERT_SETTINGS);
    await client.query(COLUMNS_SQL);
    return work(client);
  });
}

async function setContext(client: Client, organization: number): Promise<void> {
  await client.query(
    `select set_config('app.org_id', '${String(organization)}', true)`,
  );
}

async function rowsOf<Row extends Record<string, unknown>>(
  client: Client,
  statement: string,
  values: unknown[] = [],
): Promise<Row[]> {
  const { rows } = await client.query<Row>(statement, values);
  return rows;
}

/** Every column of one organization's row, with where the row version lies: a rewritten row moves. */
async function rowVersionOf(
  client: Client,
  organization: number,
): Promise<Record<string, unknown>[]> {
  await setContext(client, organization);
  return rowsOf(
    client,
    `select ctid::text as row_place, to_jsonb(s) as row from organization_settings s
     where organization_id = ${String(organization)}`,
  );
}

async function checkConstraintsOf(
  client: Client,
): Promise<Record<string, unknown>[]> {
  return rowsOf(
    client,
    `select conname::text as name, oid::text as oid, pg_get_constraintdef(oid) as definition from pg_constraint
     where conrelid = '${SCRATCH_SCHEMA}.organization_settings'::regclass and contype = 'c' order by conname`,
  );
}

function checkRefusal(constraint: string): Refusal {
  return { code: CHECK_VIOLATION, constraint, column: undefined };
}

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  describe("the columns", () => {
    it(
      "are revision, bigint, not null, default 1, and shop_phone_e164, text, nullable with no default",
      async () => {
        await withColumnsAdded(async (client) => {
          expect(
            await rowsOf(
              client,
              `select column_name, data_type, is_nullable, column_default from information_schema.columns
               where table_schema = '${SCRATCH_SCHEMA}' and table_name = 'organization_settings'
                 and column_name in ('revision', 'shop_phone_e164') order by column_name`,
            ),
          ).toEqual([
            {
              column_name: "revision",
              data_type: "bigint",
              is_nullable: "NO",
              column_default: "1",
            },
            {
              column_name: "shop_phone_e164",
              data_type: "text",
              is_nullable: "YES",
              column_default: null,
            },
          ]);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it.each([
      ["the platform organization", PLATFORM_ORGANIZATION],
      ["Lemnaria, whose number is not seeded", LEMNARIA_ORGANIZATION_ID],
      ["a later organization", OTHER_ORGANIZATION],
    ])(
      "give the row %s already had revision 1 and no phone",
      async (_name, organization) => {
        await withColumnsAdded(async (client) => {
          await setContext(client, organization);

          expect(
            await rowsOf(
              client,
              `select revision::int as revision, shop_phone_e164 from organization_settings
               where organization_id = ${String(organization)}`,
            ),
          ).toEqual([{ revision: 1, shop_phone_e164: null }]);
        });
      },
      TEST_TIMEOUT_MS,
    );
  });

  describe("the phone check", () => {
    it.each([
      ["the placeholder of the deployment's constant", "+37300000000"],
      ["a country code that starts with zero", "+0123456"],
      ["an empty text", ""],
      ["17 digits", "+12345678901234567"],
      ["a plus alone", "+"],
      ["no plus", "37369123456"],
      ["two plus signs", "++37369123456"],
      ["a space inside", "+373 69123456"],
      ["a leading space", " +37369123456"],
      ["a trailing newline", "+37369123456\n"],
      ["a number on a second line", "x\n+37369123456"],
      ["a letter", "+3736912345a"],
      ["digits that are not ASCII", "+١٢٣٤٥٦٧٨"],
    ])(
      "refuses %s, by the constraint that names it",
      async (_name, phone) => {
        await withColumnsAdded(async (client) => {
          expect(await refusalOf(client, WRITE_PHONE, [phone])).toEqual(
            checkRefusal(PHONE_CHECK),
          );
        });
      },
      TEST_TIMEOUT_MS,
    );

    it.each([
      ["no phone", null],
      ["a Moldovan number", "+37369123456"],
      ["the number after the placeholder", "+37300000001"],
    ])(
      "accepts %s and stores it as given",
      async (_name, phone) => {
        await withColumnsAdded(async (client) => {
          expect(
            await rowsOf(
              client,
              `${WRITE_PHONE} returning shop_phone_e164 as phone`,
              [phone],
            ),
          ).toEqual([{ phone }]);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      `accepts from ${String(SHORTEST_PHONE_DIGITS)} to ${String(LONGEST_PHONE_DIGITS)} digits and no other count`,
      async () => {
        const counts = Array.from(
          { length: LONGEST_SWEPT_DIGITS },
          (_unused, index) => index + 1,
        );
        await withColumnsAdded(async (client) => {
          const accepted: number[] = [];
          for (const count of counts) {
            const phone = `+${"1".repeat(count)}`;
            if ((await refusalOf(client, WRITE_PHONE, [phone])) === undefined) {
              accepted.push(count);
            }
          }

          expect(accepted).toEqual(
            counts.filter(
              (count) =>
                count >= SHORTEST_PHONE_DIGITS && count <= LONGEST_PHONE_DIGITS,
            ),
          );
        });
      },
      TEST_TIMEOUT_MS,
    );
  });

  describe("the revision", () => {
    it.each([0, -1])(
      "is refused as %i by the constraint that names it",
      async (revision) => {
        await withColumnsAdded(async (client) => {
          expect(await refusalOf(client, WRITE_REVISION, [revision])).toEqual(
            checkRefusal(REVISION_CHECK),
          );
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "is refused as null",
      async () => {
        await withColumnsAdded(async (client) => {
          expect(await refusalOf(client, WRITE_REVISION, [null])).toEqual({
            code: NOT_NULL_VIOLATION,
            constraint: undefined,
            column: "revision",
          });
        });
      },
      TEST_TIMEOUT_MS,
    );
  });

  describe("provisioning, which names neither column", () => {
    it(
      "still inserts with the statement the application builds, and the row starts at revision 1 with no phone",
      async () => {
        const [statement] = await statementsBuiltUnder(
          parseOrganizationId(NEW_ORGANIZATION),
          (scope) => [
            insertOrganizationSettingsStatement(scope, {
              signUpId: SIGN_UP_ID,
            }),
          ],
        );
        if (statement === undefined) throw new Error("no statement was built");
        expect(statement.text).not.toMatch(/revision|shop_phone/);

        await withColumnsAdded(async (client) => {
          await client.query(SIGN_UPS_STAND_IN);
          await client.query(
            `insert into organization_signups values ($1, '{ro,ru}', 'ro', 'New shop', 'office@example.test', null,
               now() + interval '1 hour')`,
            [SIGN_UP_ID],
          );
          await client.query(INSERT_ORGANIZATION, [NEW_ORGANIZATION, "ten"]);
          await setContext(client, NEW_ORGANIZATION);

          await client.query(statement.numberedText, [...statement.values]);

          expect(
            await rowsOf(
              client,
              `select display_name, revision::int as revision, shop_phone_e164 from organization_settings
               where organization_id = ${String(NEW_ORGANIZATION)}`,
            ),
          ).toEqual([
            { display_name: "New shop", revision: 1, shop_phone_e164: null },
          ]);
        });
      },
      TEST_TIMEOUT_MS,
    );
  });

  describe("applied a second time, as the runner does once its ledger row is forgotten", () => {
    it(
      "changes no row, not even its version, and no constraint, and resets no saved value",
      async () => {
        const organizations = [
          PLATFORM_ORGANIZATION,
          LEMNARIA_ORGANIZATION_ID,
          OTHER_ORGANIZATION,
        ];
        await withColumnsAdded(async (client) => {
          await setContext(client, OTHER_ORGANIZATION);
          await client.query(
            `update organization_settings set revision = ${String(PLANTED_REVISION)},
               shop_phone_e164 = '${PLANTED_PHONE}' where organization_id = ${String(OTHER_ORGANIZATION)}`,
          );
          const rowsBefore = [];
          for (const organization of organizations) {
            rowsBefore.push(await rowVersionOf(client, organization));
          }
          const constraintsBefore = await checkConstraintsOf(client);

          await client.query(COLUMNS_SQL);
          await client.query(COLUMNS_SQL);

          const rowsAfter = [];
          for (const organization of organizations) {
            rowsAfter.push(await rowVersionOf(client, organization));
          }
          expect(rowsBefore.map((rows) => rows.length)).toEqual([1, 1, 1]);
          expect(rowsAfter).toEqual(rowsBefore);
          expect(rowsAfter[2]?.[0]?.["row"]).toMatchObject({
            revision: PLANTED_REVISION,
            shop_phone_e164: PLANTED_PHONE,
          });
          expect(await checkConstraintsOf(client)).toEqual(constraintsBefore);
          expect(constraintsBefore.map((row) => row["name"])).toEqual(
            expect.arrayContaining([PHONE_CHECK, REVISION_CHECK]),
          );
        });
      },
      TEST_TIMEOUT_MS,
    );
  });
});
