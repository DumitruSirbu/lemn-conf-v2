import type { Client } from "@neondatabase/serverless";
import { describe, expect, it } from "vitest";

import { consumeSignUpStatement } from "../src/provisioning-consume-statement.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import {
  holdNameStatements,
  isNameHeldStatement,
  pruneExpiredSignUpsStatement,
} from "../src/provisioning-sign-up-store-statements.js";
import { CONSUMED_SIGN_UP_KEPT_HOURS } from "../src/provisioning-sign-up-store.js";
import type { NewSignUp } from "../src/provisioning-sign-up-store.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
} from "./support/live-test-database.js";
import {
  recordedStatement,
  statementsBuiltUnder,
} from "./support/recording-scoped-executor.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";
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

// Exclusive, as the census requires of a file that names a schema alteration and a whole-table count: everything here
// happens in a private schema inside a transaction that is always rolled back, but the file reads the catalogue.
holdExclusiveTestSchemaLock();

const SUITE_NAME =
  "migration 0059, organization_signups, read from the file (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * Migration `0059` against a real Postgres (ADR 0201 decisions 4 and 6): what the text test cannot show. `0036` then
 * `0059` are applied to private tables in a scratch schema inside one transaction that is always rolled back, so `public`
 * is never written and nothing is left behind. It has no role: the grants on the table are
 * `application-role-privileges.test.ts`'s, which skips until the table and the role it reads as are there.
 *
 * A refusal is asserted by its SQLSTATE **and its constraint name**. Postgres fires a table's check constraints in the
 * alphabetical order of their names, so a row that breaks two is reported under the first. Every case below breaks one
 * alone, with the exceptions its title names: an empty list of languages also breaks `organization_signups_default_is_offered`
 * (no default is any element of it), and `organization_signups_default_locale_shape` is implied by the other two language
 * checks. With every check in place a malformed default is therefore refused by it first (it sorts before
 * `organization_signups_locales_shape`), with the languages check beside it; it is shown alone with those two dropped
 * inside the transaction. A list that names a language twice, or starts at a position other than 1, breaks
 * `organization_signups_locales_are_distinct`.
 *
 * The statements of the form (the hold, the name's check, the prune) and the consume are the store's own, built by its
 * builders and run on the table. That the store's reply reading and the lost-reply settlement agree with Postgres is the
 * store's live suite, owed after the role and the Neon stores exist.
 */
const SCRATCH_SCHEMA = "m23_w4_s0059_scratch";
const TABLE = "organization_signups";
const EXISTING_ORGANIZATION_ID = 2;
const OTHER_ORGANIZATION_ID = 9;
const MISSING_ORGANIZATION_ID = 987_654;
const HOURS_MS = 3_600_000;

const TOKEN_HASH_IS_SHA256 = "organization_signups_token_hash_is_sha256";
const TOKEN_HASH_IS_UNIQUE = "organization_signups_token_hash_is_unique";
const SLUG_IS_A_DNS_LABEL = "organization_signups_slug_is_a_dns_label";
const SLUG_LENGTH = "organization_signups_slug_length";
const SLUG_HAS_NO_LABEL_MARKER =
  "organization_signups_slug_has_no_label_marker";
const DISPLAY_NAME_LENGTH = "organization_signups_display_name_length";
const EMAIL_LENGTH = "organization_signups_email_length";
const EMAIL_NORMAL_FORM_LENGTH =
  "organization_signups_email_normal_form_length";
const LOCALES_SHAPE = "organization_signups_locales_shape";
const LOCALES_ARE_DISTINCT = "organization_signups_locales_are_distinct";
const DEFAULT_LOCALE_SHAPE = "organization_signups_default_locale_shape";
const DEFAULT_IS_OFFERED = "organization_signups_default_is_offered";
const EXPIRES_WITHIN_A_WEEK = "organization_signups_expires_within_a_week";
const CONSUMPTION_IS_TWO_WAY = "organization_signups_consumption_is_two_way";
const PRIMARY_KEY = "organization_signups_pkey";
const ORGANIZATION_KEY = "organization_signups_organization_id_fkey";
const ONE_UNCONSUMED_PER_SLUG = "organization_signups_one_unconsumed_per_slug";

const ORGANIZATIONS_SQL = migrationNamed("0036_");
const SIGN_UPS_SQL = migrationNamed("0059_");

const inScratchSchema = scratchSchemaRunner(SCRATCH_SCHEMA);

/** `0036`, a second organization, and `0059`. Organization 2 is seeded by `0036`; organization 9 is made here. */
async function withTableApplied<Result>(
  work: (client: Client) => Promise<Result>,
): Promise<Result> {
  return inScratchSchema(async (client) => {
    await client.query(ORGANIZATIONS_SQL);
    await client.query(SIGN_UPS_SQL);
    await client.query(
      `insert into organizations (id, slug, kind, display_name) values (${String(OTHER_ORGANIZATION_ID)}, 'nine', 'manufacturer', 'Nine')`,
    );
    return work(client);
  });
}

const INSERT_ROW = `insert into ${TABLE}
  (id, token_hash, slug, display_name, email, email_normal_form, locales, default_locale, expires_at, consumed_at,
   organization_id)
  values ($1, $2, $3, $4, $5, $6, $7::text[], $8, $9::timestamptz, $10::timestamptz, $11::bigint)`;

interface RowFields {
  readonly id: string | null;
  readonly tokenHash: string | null;
  readonly slug: string | null;
  readonly displayName: string | null;
  readonly email: string | null;
  readonly emailNormalForm: string | null;
  readonly locales: string | null;
  readonly defaultLocale: string | null;
  readonly expiresAt: string | null;
  readonly consumedAt: string | null;
  readonly organizationId: number | null;
}

const A_DAY_AHEAD = new Date(Date.now() + 24 * HOURS_MS).toISOString();
const LONG_PAST = "2003-01-01T00:00:00.000Z";
const ADDRESS = "owner@acme.example.test";

/** An unconsumed row that breaks nothing: both addresses, no organization. */
const VALID_ROW: RowFields = {
  id: "a".repeat(21),
  tokenHash: "0123456789abcdef".repeat(4),
  slug: "acme",
  displayName: "Acme",
  email: ADDRESS,
  emailNormalForm: ADDRESS,
  locales: "{ro,ru}",
  defaultLocale: "ro",
  expiresAt: A_DAY_AHEAD,
  consumedAt: null,
  organizationId: null,
};

/** A consumed row that breaks nothing: an organization, a time and neither address. */
const CONSUMED_FIELDS: Partial<RowFields> = {
  email: null,
  emailNormalForm: null,
  consumedAt: LONG_PAST,
  organizationId: EXISTING_ORGANIZATION_ID,
};

function valuesOf(overrides: Partial<RowFields> = {}): unknown[] {
  const row = { ...VALID_ROW, ...overrides };
  return [
    row.id,
    row.tokenHash,
    row.slug,
    row.displayName,
    row.email,
    row.emailNormalForm,
    row.locales,
    row.defaultLocale,
    row.expiresAt,
    row.consumedAt,
    row.organizationId,
  ];
}

function checkRefusal(constraint: string): Refusal {
  return { code: CHECK_VIOLATION, constraint, column: undefined };
}

/** The refusal of inserting a row of `overrides`, or `undefined` if it is accepted; nothing is kept. */
function refusalOfRow(
  client: Client,
  overrides: Partial<RowFields>,
): Promise<Refusal | undefined> {
  return refusalOf(client, INSERT_ROW, valuesOf(overrides));
}

async function insertRow(
  client: Client,
  overrides: Partial<RowFields>,
): Promise<void> {
  await client.query(INSERT_ROW, valuesOf(overrides));
}

/** A statement as the store builds it, run as the store sends it. */
async function run(
  client: Client,
  statement: RecordedStatement,
): Promise<{ rowCount: number | null; rows: Record<string, unknown>[] }> {
  const reply = await client.query<Record<string, unknown>>(
    statement.numberedText,
    [...statement.values],
  );
  return { rowCount: reply.rowCount, rows: reply.rows };
}

async function numberOf(client: Client, statement: string): Promise<number> {
  const { rows } = await client.query<{ n: number }>(statement);
  return rows[0]?.n ?? Number.NaN;
}

function aSignUp(overrides: Partial<NewSignUp> = {}): NewSignUp {
  return {
    id: "storeBuiltRow00000001",
    tokenHash: "fedcba9876543210".repeat(4),
    slug: "freed-name",
    displayName: "Freed Name",
    email: ADDRESS,
    emailNormalForm: ADDRESS,
    locales: ["ro", "ru"],
    defaultLocale: "ro",
    ...overrides,
  };
}

const CHARACTERS_OF_120 = "n".repeat(120);
/** Four-byte characters, which `char_length` counts as one each and a JavaScript `.length` counts as two. */
const ASTRAL = "\u{1f373}";
const ASTRAL_CHARACTERS_OF_120 = ASTRAL.repeat(120);
const ASTRAL_ADDRESS_OF_254 = ASTRAL.repeat(254);

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  describe("the table", () => {
    it(
      "has the twelve columns in order, with the types QA pinned and a default for created_at alone",
      async () => {
        await withTableApplied(async (client) => {
          const { rows } = await client.query<{
            column_name: string;
            udt_name: string;
            is_nullable: string;
            column_default: string | null;
          }>(
            `select column_name, udt_name, is_nullable, column_default from information_schema.columns
             where table_schema = '${SCRATCH_SCHEMA}' and table_name = '${TABLE}' order by ordinal_position`,
          );

          expect(
            rows.map((row) => [
              row.column_name,
              row.udt_name,
              row.is_nullable,
              row.column_default === null ? "" : "default",
            ]),
          ).toEqual([
            ["id", "text", "NO", ""],
            ["token_hash", "text", "NO", ""],
            ["slug", "text", "NO", ""],
            ["display_name", "text", "NO", ""],
            ["email", "text", "YES", ""],
            ["email_normal_form", "text", "YES", ""],
            ["locales", "_text", "NO", ""],
            ["default_locale", "text", "NO", ""],
            ["expires_at", "timestamptz", "NO", ""],
            ["created_at", "timestamptz", "NO", "default"],
            ["consumed_at", "timestamptz", "YES", ""],
            ["organization_id", "int8", "YES", ""],
          ]);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "has exactly these constraints, and the foreign key is a plain one: no action on delete, no action on update",
      async () => {
        await withTableApplied(async (client) => {
          const { rows } = await client.query<{
            conname: string;
            contype: string;
            confdeltype: string;
            confupdtype: string;
            definition: string;
          }>(
            `select conname::text as conname, contype::text as contype, confdeltype::text as confdeltype,
                    confupdtype::text as confupdtype, pg_get_constraintdef(oid) as definition
             from pg_constraint
             where conrelid = '${SCRATCH_SCHEMA}.${TABLE}'::regclass and contype in ('c', 'f', 'p', 'u')`,
          );

          expect(
            rows.map(({ conname, contype }) => `${conname}:${contype}`).sort(),
          ).toEqual(
            [
              `${CONSUMPTION_IS_TWO_WAY}:c`,
              `${DEFAULT_IS_OFFERED}:c`,
              `${DEFAULT_LOCALE_SHAPE}:c`,
              `${DISPLAY_NAME_LENGTH}:c`,
              `${EMAIL_LENGTH}:c`,
              `${EMAIL_NORMAL_FORM_LENGTH}:c`,
              `${EXPIRES_WITHIN_A_WEEK}:c`,
              `${LOCALES_SHAPE}:c`,
              `${LOCALES_ARE_DISTINCT}:c`,
              `${ORGANIZATION_KEY}:f`,
              `${PRIMARY_KEY}:p`,
              `${SLUG_HAS_NO_LABEL_MARKER}:c`,
              `${SLUG_IS_A_DNS_LABEL}:c`,
              `${SLUG_LENGTH}:c`,
              `${TOKEN_HASH_IS_SHA256}:c`,
              `${TOKEN_HASH_IS_UNIQUE}:u`,
            ].sort(),
          );
          const key = rows.find(({ conname }) => conname === ORGANIZATION_KEY);
          expect(key).toMatchObject({ confdeltype: "a", confupdtype: "a" });
          expect(key?.definition).toContain(
            "FOREIGN KEY (organization_id) REFERENCES organizations(id)",
          );
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "has the unique index of unconsumed slugs, partial on consumed_at, and no index that touches organization_id",
      async () => {
        await withTableApplied(async (client) => {
          const { rows: indexes } = await client.query<{
            indexname: string;
            indexdef: string;
          }>(
            `select indexname::text as indexname, indexdef from pg_indexes
             where schemaname = '${SCRATCH_SCHEMA}' and tablename = '${TABLE}'`,
          );
          const { rows: onOrganization } = await client.query(
            `select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
             where i.indrelid = '${SCRATCH_SCHEMA}.${TABLE}'::regclass and a.attname = 'organization_id'`,
          );

          expect(indexes.map(({ indexname }) => indexname).sort()).toEqual(
            [PRIMARY_KEY, TOKEN_HASH_IS_UNIQUE, ONE_UNCONSUMED_PER_SLUG].sort(),
          );
          const partial = indexes.find(
            ({ indexname }) => indexname === ONE_UNCONSUMED_PER_SLUG,
          );
          expect(partial?.indexdef).toContain("CREATE UNIQUE INDEX");
          expect(partial?.indexdef).toContain(
            "(slug) WHERE (consumed_at IS NULL)",
          );
          expect(onOrganization).toEqual([]);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "has public.organization_signups.organization_id as a nullable bigint with no default, once the table is there: the catalogue tests set the table aside by name and read nothing of it",
      async (context) => {
        await inScratchSchema(async (client) => {
          const { rows } = await client.query<{
            type: string;
            is_nullable: boolean;
            has_default: boolean;
          }>(
            `select format_type(a.atttypid, a.atttypmod) as type, not a.attnotnull as is_nullable,
                    d.adbin is not null as has_default
             from pg_attribute a
             left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
             where a.attrelid = to_regclass('public.organization_signups') and a.attname = 'organization_id'
               and not a.attisdropped`,
          );
          context.skip(
            rows.length === 0,
            "public.organization_signups does not exist on this database yet",
          );

          expect(rows).toEqual([
            { type: "bigint", is_nullable: true, has_default: false },
          ]);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "enables no row security and holds no policy: it is a platform table",
      async () => {
        await withTableApplied(async (client) => {
          const { rows: flags } = await client.query<{
            is_enabled: boolean;
            is_forced: boolean;
          }>(
            `select relrowsecurity as is_enabled, relforcerowsecurity as is_forced from pg_class
             where oid = '${SCRATCH_SCHEMA}.${TABLE}'::regclass`,
          );
          const { rows: policies } = await client.query(
            `select 1 from pg_policy where polrelid = '${SCRATCH_SCHEMA}.${TABLE}'::regclass`,
          );

          expect(flags).toEqual([{ is_enabled: false, is_forced: false }]);
          expect(policies).toEqual([]);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "is applied a second time without a change: the same sixteen constraints, and a row kept",
      async () => {
        await withTableApplied(async (client) => {
          await insertRow(client, {});

          await client.query(SIGN_UPS_SQL);
          await client.query(SIGN_UPS_SQL);

          expect(
            await numberOf(
              client,
              `select count(*)::int as n from pg_constraint
               where conrelid = '${SCRATCH_SCHEMA}.${TABLE}'::regclass and contype in ('c', 'f', 'p', 'u')`,
            ),
          ).toBe(16);
          expect(
            await numberOf(client, `select count(*)::int as n from ${TABLE}`),
          ).toBe(1);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "accepts a row that breaks nothing, stamps created_at itself, and accepts the limits of every check",
      async () => {
        await withTableApplied(async (client) => {
          await insertRow(client, {});

          const { rows } = await client.query<{ is_stamped: boolean }>(
            `select created_at is not null as is_stamped from ${TABLE} where id = $1`,
            [VALID_ROW.id],
          );
          expect(rows).toEqual([{ is_stamped: true }]);
          for (const [index, overrides] of [
            { slug: "abc" },
            { slug: "a".repeat(40) },
            { slug: "a-b-c" },
            { slug: "a--bcd" },
            { displayName: "x" },
            { displayName: CHARACTERS_OF_120 },
            { email: "a@b", emailNormalForm: "a@b" },
            {
              email: `${"a".repeat(243)}@example.xx`,
              emailNormalForm: `${"a".repeat(243)}@example.xx`,
            },
            { locales: "{aa,ab,ac,ad,ae,af,ag,ah}", defaultLocale: "ah" },
            { locales: "{ro}", defaultLocale: "ro" },
            { locales: "{ro,ru}" },
            { locales: "{ro,ru,en,de,fr,it,es,pl}", defaultLocale: "pl" },
            { displayName: ASTRAL_CHARACTERS_OF_120 },
            {
              email: ASTRAL_ADDRESS_OF_254,
              emailNormalForm: ASTRAL_ADDRESS_OF_254,
            },
          ].entries()) {
            expect(
              await refusalOfRow(client, {
                id: `limit${String(index).padStart(16, "0")}`,
                tokenHash: String(index).padStart(64, "0"),
                slug: `limit-${String(index)}`,
                ...overrides,
              }),
              JSON.stringify(overrides),
            ).toBeUndefined();
          }
        });
      },
      TEST_TIMEOUT_MS,
    );
  });

  describe("the checks, each refused by its own name", () => {
    it.each([
      ["upper-case hex", "A".repeat(64)],
      ["63 characters", "a".repeat(63)],
      ["65 characters", "a".repeat(65)],
      ["an empty hash", ""],
      ["a raw token", "203.0.113.7"],
      ["a character outside hex", `${"a".repeat(63)}g`],
    ] as const)(
      "refuses a token hash of %s",
      async (_name, tokenHash) => {
        await withTableApplied(async (client) => {
          expect(await refusalOfRow(client, { tokenHash })).toMatchObject(
            checkRefusal(TOKEN_HASH_IS_SHA256),
          );
        });
      },
      TEST_TIMEOUT_MS,
    );

    it.each([
      ["a leading hyphen", "-abc"],
      ["a trailing hyphen", "abc-"],
      ["capitals", "ABC"],
      ["an underscore", "a_b"],
      ["a dot", "a.b"],
      ["a space", "ab c"],
    ] as const)(
      "refuses a slug of %s, by the DNS label check",
      async (_name, slug) => {
        await withTableApplied(async (client) => {
          expect(await refusalOfRow(client, { slug })).toMatchObject(
            checkRefusal(SLUG_IS_A_DNS_LABEL),
          );
        });
      },
      TEST_TIMEOUT_MS,
    );

    it.each([
      ["one character", "a"],
      ["two characters", "ab"],
      ["41 characters", "a".repeat(41)],
      ["63 characters, which organizations alone would take", "a".repeat(63)],
    ] as const)(
      "refuses a slug of %s, by the length check",
      async (_name, slug) => {
        await withTableApplied(async (client) => {
          expect(await refusalOfRow(client, { slug })).toMatchObject(
            checkRefusal(SLUG_LENGTH),
          );
        });
      },
      TEST_TIMEOUT_MS,
    );

    it.each([
      ["a hyphen pair in the third and fourth places", "ab--cd"],
      ["a punycode prefix", "xn--abc"],
    ] as const)(
      "refuses a slug with %s, by the label marker check",
      async (_name, slug) => {
        await withTableApplied(async (client) => {
          expect(await refusalOfRow(client, { slug })).toMatchObject(
            checkRefusal(SLUG_HAS_NO_LABEL_MARKER),
          );
        });
      },
      TEST_TIMEOUT_MS,
    );

    it.each([
      ["empty", ""],
      ["121 characters", "n".repeat(121)],
    ] as const)(
      "refuses a display name that is %s",
      async (_name, displayName) => {
        await withTableApplied(async (client) => {
          expect(await refusalOfRow(client, { displayName })).toMatchObject(
            checkRefusal(DISPLAY_NAME_LENGTH),
          );
        });
      },
      TEST_TIMEOUT_MS,
    );

    it.each([
      ["two characters", "a@"],
      ["255 characters", `${"a".repeat(244)}@example.xx`],
    ] as const)(
      "refuses an address of %s, and its normal form of the same length by its own check",
      async (_name, address) => {
        await withTableApplied(async (client) => {
          expect(await refusalOfRow(client, { email: address })).toMatchObject(
            checkRefusal(EMAIL_LENGTH),
          );
          expect(
            await refusalOfRow(client, { emailNormalForm: address }),
          ).toMatchObject(checkRefusal(EMAIL_NORMAL_FORM_LENGTH));
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "holds a sign-up for 168 hours at most, counted from the row's own created_at: accepted at exactly 168, refused one second later, refused for infinity",
      async () => {
        await withTableApplied(async (client) => {
          // One transaction: `now()` is the same instant for the `created_at` default and for the expiry below, so
          // the first row expires exactly 168 hours after it was created.
          const insertExpiringAt = (expiry: string): string =>
            `insert into ${TABLE} (id, token_hash, slug, display_name, email, email_normal_form, locales, default_locale,
               expires_at)
             values ($1, $2, $3, $4, $5, $6, $7::text[], $8, ${expiry})`;
          const values = valuesOf().slice(0, 8);

          expect(
            await refusalOf(
              client,
              insertExpiringAt("now() + interval '168 hours'"),
              values,
            ),
          ).toBeUndefined();
          expect(
            await refusalOf(
              client,
              insertExpiringAt("now() + interval '168 hours 1 second'"),
              values,
            ),
          ).toMatchObject(checkRefusal(EXPIRES_WITHIN_A_WEEK));
          expect(
            await refusalOf(
              client,
              insertExpiringAt("'infinity'::timestamptz"),
              values,
            ),
          ).toMatchObject(checkRefusal(EXPIRES_WITHIN_A_WEEK));
          expect(
            await refusalOf(
              client,
              insertExpiringAt("now() + interval '24 hours'"),
              values,
            ),
          ).toBeUndefined();
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "counts characters and not UTF-16 units or bytes: 121 four-byte characters are one too many for a name, 255 for an address",
      async () => {
        await withTableApplied(async (client) => {
          expect(
            await refusalOfRow(client, { displayName: ASTRAL.repeat(121) }),
          ).toMatchObject(checkRefusal(DISPLAY_NAME_LENGTH));
          expect(
            await refusalOfRow(client, { email: ASTRAL.repeat(255) }),
          ).toMatchObject(checkRefusal(EMAIL_LENGTH));
          expect(
            await refusalOfRow(client, {
              emailNormalForm: ASTRAL.repeat(255),
            }),
          ).toMatchObject(checkRefusal(EMAIL_NORMAL_FORM_LENGTH));
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "takes a trailing newline for no part of a slug or a token hash: the end of the string is the end",
      async () => {
        await withTableApplied(async (client) => {
          expect(await refusalOfRow(client, { slug: "acme\n" })).toMatchObject(
            checkRefusal(SLUG_IS_A_DNS_LABEL),
          );
          expect(
            await refusalOfRow(client, {
              tokenHash: `${VALID_ROW.tokenHash ?? ""}\n`,
            }),
          ).toMatchObject(checkRefusal(TOKEN_HASH_IS_SHA256));
        });
      },
      TEST_TIMEOUT_MS,
    );

    it.each([
      ["nine languages", "{aa,ab,ac,ad,ae,af,ag,ah,ai}", "aa"],
      ["a language with a region", "{ro-md}", "ro-md"],
      ["a null element", "{ro,NULL}", "ro"],
      ["a two-dimensional array", '{{"ro","ru"},{"en","de"}}', "ro"],
      ["a null element beside a default it does not match", "{ru,NULL}", "ro"],
      ["an empty language", '{"",ro}', "ro"],
      ["a comma inside one language", '{"ro,ru",ro}', "ro"],
    ] as const)(
      "refuses %s among the languages, by the languages check alone",
      async (_name, locales, defaultLocale) => {
        await withTableApplied(async (client) => {
          expect(
            await refusalOfRow(client, { locales, defaultLocale }),
          ).toMatchObject(checkRefusal(LOCALES_SHAPE));
        });
      },
      TEST_TIMEOUT_MS,
    );

    it.each([
      ["twice in a row", "{ro,ro}"],
      ["twice with another between", "{ro,ru,ro}"],
      ["twice at the two ends of eight", "{ro,ru,en,de,fr,it,es,ro}"],
    ] as const)(
      "refuses a language named %s, by the distinct-languages check alone",
      async (_name, locales) => {
        await withTableApplied(async (client) => {
          expect(await refusalOfRow(client, { locales })).toMatchObject(
            checkRefusal(LOCALES_ARE_DISTINCT),
          );
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "refuses a list that starts at another position than 1, which organization_settings accepts: the check's subscripts assume 1, so it says so",
      async () => {
        await withTableApplied(async (client) => {
          await client.query(migrationNamed("0057_"));
          await client.query(
            `select set_config('app.org_id', '${String(OTHER_ORGANIZATION_ID)}', true)`,
          );

          for (const locales of ["[0:1]={ro,ru}", "[2:3]={ro,ru}"]) {
            const ofSettings = await refusalOf(
              client,
              `insert into organization_settings (organization_id, locales, default_locale, display_name)
               values (${String(OTHER_ORGANIZATION_ID)}, $1::text[], 'ro', 'Nine')`,
              [locales],
            );

            expect(ofSettings, locales).toBeUndefined();
            expect(
              await refusalOfRow(client, { locales }),
              locales,
            ).toMatchObject(checkRefusal(LOCALES_ARE_DISTINCT));
          }
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "refuses no language at all, by the first of the two checks it breaks (no default is any element of an empty list)",
      async () => {
        await withTableApplied(async (client) => {
          expect(await refusalOfRow(client, { locales: "{}" })).toMatchObject(
            checkRefusal(DEFAULT_IS_OFFERED),
          );
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "refuses a default language that is not among the languages offered",
      async () => {
        await withTableApplied(async (client) => {
          expect(
            await refusalOfRow(client, {
              locales: "{ru}",
              defaultLocale: "ro",
            }),
          ).toMatchObject(checkRefusal(DEFAULT_IS_OFFERED));
        });
      },
      TEST_TIMEOUT_MS,
    );

    it.each([
      ["capitals", "RO"],
      ["one letter", "r"],
      ["a trailing hyphen", "ro-"],
      ["a capitalised region", "ro-MD"],
      ["an underscore", "ro_md"],
    ] as const)(
      "refuses a default language of %s: by its own check, first by name, with every check in place, and alone once the two language checks it is implied by are set aside",
      async (_name, defaultLocale) => {
        await withTableApplied(async (client) => {
          const withEveryCheck = await refusalOfRow(client, {
            locales: `{${defaultLocale}}`,
            defaultLocale,
          });
          expect(withEveryCheck).toMatchObject(
            checkRefusal(DEFAULT_LOCALE_SHAPE),
          );

          await client.query(
            `alter table ${TABLE} drop constraint ${DEFAULT_IS_OFFERED}, drop constraint ${LOCALES_SHAPE}`,
          );
          expect(
            await refusalOfRow(client, { locales: "{ro}", defaultLocale }),
          ).toMatchObject(checkRefusal(DEFAULT_LOCALE_SHAPE));
        });
      },
      TEST_TIMEOUT_MS,
    );

    it.each([
      ["id", { id: null }, "id"],
      ["token_hash", { tokenHash: null }, "token_hash"],
      ["slug", { slug: null }, "slug"],
      ["display_name", { displayName: null }, "display_name"],
      ["locales", { locales: null }, "locales"],
      ["default_locale", { defaultLocale: null }, "default_locale"],
      ["expires_at", { expiresAt: null }, "expires_at"],
    ] as const)(
      "refuses a missing %s, so an unconsumed row is always either live or deletable",
      async (_name, overrides, column) => {
        await withTableApplied(async (client) => {
          expect(await refusalOfRow(client, overrides)).toMatchObject({
            code: NOT_NULL_VIOLATION,
            column,
          });
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "refuses a second row of one id by the primary key, and one of one token hash by the unique constraint",
      async () => {
        await withTableApplied(async (client) => {
          await insertRow(client, {});

          expect(
            await refusalOfRow(client, {
              tokenHash: "f".repeat(64),
              slug: "other",
            }),
          ).toMatchObject({ code: UNIQUE_VIOLATION, constraint: PRIMARY_KEY });
          expect(
            await refusalOfRow(client, { id: "b".repeat(21), slug: "other" }),
          ).toMatchObject({
            code: UNIQUE_VIOLATION,
            constraint: TOKEN_HASH_IS_UNIQUE,
          });
        });
      },
      TEST_TIMEOUT_MS,
    );
  });

  describe("consumed_at and organization_id are set together, and the address goes with them", () => {
    it.each([
      [
        "a consumed time with no organization and the addresses still there",
        { consumedAt: LONG_PAST },
      ],
      [
        "a consumed time with no organization and no address",
        { ...CONSUMED_FIELDS, organizationId: null },
      ],
      [
        "an organization with no consumed time, the addresses still there",
        { organizationId: EXISTING_ORGANIZATION_ID },
      ],
      [
        "an organization with no consumed time and no address",
        { ...CONSUMED_FIELDS, consumedAt: null },
      ],
      [
        "a consumed row that still holds its address",
        { ...CONSUMED_FIELDS, email: ADDRESS },
      ],
      [
        "a consumed row that still holds its normal form",
        { ...CONSUMED_FIELDS, emailNormalForm: ADDRESS },
      ],
      ["an unconsumed row with no address", { email: null }],
      ["an unconsumed row with no normal form", { emailNormalForm: null }],
      [
        "an unconsumed row with neither",
        { email: null, emailNormalForm: null },
      ],
    ] as const)(
      "refuses %s, by the two-way check alone",
      async (_name, overrides) => {
        await withTableApplied(async (client) => {
          expect(await refusalOfRow(client, overrides)).toMatchObject(
            checkRefusal(CONSUMPTION_IS_TWO_WAY),
          );
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "accepts the two shapes of a row: unconsumed with both addresses, consumed with an organization and neither",
      async () => {
        await withTableApplied(async (client) => {
          await insertRow(client, {});
          await insertRow(client, {
            ...CONSUMED_FIELDS,
            id: "c".repeat(21),
            tokenHash: "c".repeat(64),
            slug: "consumed-one",
          });

          expect(
            await numberOf(client, `select count(*)::int as n from ${TABLE}`),
          ).toBe(2);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "is met by the consume statement the provisioning batch ends with, built by its own builder, and refused for a half of it",
      async () => {
        await withTableApplied(async (client) => {
          await insertRow(client, {});
          const [consume] = await statementsBuiltUnder(
            parseOrganizationId(OTHER_ORGANIZATION_ID),
            (scope) => [
              consumeSignUpStatement(scope, { signUpId: VALID_ROW.id ?? "" }),
            ],
          );
          if (consume === undefined) throw new Error("no consume statement");

          expect(
            await refusalOf(
              client,
              `update ${TABLE} set consumed_at = now() where id = $1`,
              [VALID_ROW.id],
            ),
          ).toMatchObject(checkRefusal(CONSUMPTION_IS_TWO_WAY));
          expect(
            await refusalOf(client, consume.numberedText, [...consume.values]),
          ).toBeUndefined();

          await run(client, consume);
          const { rows } = await client.query<Record<string, unknown>>(
            `select email, email_normal_form, organization_id::int as organization_id,
                    consumed_at is not null as is_consumed from ${TABLE} where id = $1`,
            [VALID_ROW.id],
          );
          expect(rows).toEqual([
            {
              email: null,
              email_normal_form: null,
              organization_id: OTHER_ORGANIZATION_ID,
              is_consumed: true,
            },
          ]);
        });
      },
      TEST_TIMEOUT_MS,
    );
  });

  describe("the organization key", () => {
    it(
      "refuses an organization that does not exist, so a consume naming one is refused whole",
      async () => {
        await withTableApplied(async (client) => {
          await insertRow(client, {});
          const [consume] = await statementsBuiltUnder(
            parseOrganizationId(MISSING_ORGANIZATION_ID),
            (scope) => [
              consumeSignUpStatement(scope, { signUpId: VALID_ROW.id ?? "" }),
            ],
          );
          if (consume === undefined) throw new Error("no consume statement");

          expect(
            await refusalOf(client, consume.numberedText, [...consume.values]),
          ).toMatchObject({
            code: FOREIGN_KEY_VIOLATION,
            constraint: ORGANIZATION_KEY,
          });
          expect(
            await refusalOfRow(client, {
              ...CONSUMED_FIELDS,
              id: "d".repeat(21),
              tokenHash: "d".repeat(64),
              organizationId: MISSING_ORGANIZATION_ID,
            }),
          ).toMatchObject({
            code: FOREIGN_KEY_VIOLATION,
            constraint: ORGANIZATION_KEY,
          });
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "refuses the deletion of an organization whose consumed row is still there, and allows it once that row is deleted",
      async () => {
        await withTableApplied(async (client) => {
          await insertRow(client, {
            ...CONSUMED_FIELDS,
            organizationId: OTHER_ORGANIZATION_ID,
          });
          const deleteOrganization = `delete from organizations where id = ${String(OTHER_ORGANIZATION_ID)}`;

          expect(await refusalOf(client, deleteOrganization)).toMatchObject({
            code: FOREIGN_KEY_VIOLATION,
            constraint: ORGANIZATION_KEY,
          });
          await client.query(
            `delete from ${TABLE} where organization_id = ${String(OTHER_ORGANIZATION_ID)}`,
          );
          expect(await refusalOf(client, deleteOrganization)).toBeUndefined();
        });
      },
      TEST_TIMEOUT_MS,
    );
  });

  describe("at most one unconsumed row holds a slug", () => {
    it(
      "refuses a second unconsumed row of the slug by the partial index, and takes a consumed row beside an unconsumed one",
      async () => {
        await withTableApplied(async (client) => {
          await insertRow(client, {});

          expect(
            await refusalOfRow(client, {
              id: "e".repeat(21),
              tokenHash: "e".repeat(64),
            }),
          ).toMatchObject({
            code: UNIQUE_VIOLATION,
            constraint: ONE_UNCONSUMED_PER_SLUG,
          });
          for (const letter of ["f", "9"]) {
            expect(
              await refusalOfRow(client, {
                ...CONSUMED_FIELDS,
                id: letter.repeat(21),
                tokenHash: letter.repeat(64),
              }),
              `a consumed row of the same slug, ${letter}`,
            ).toBeUndefined();
          }
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "keeps an expired row's name until the row is deleted, because an index cannot test the clock",
      async () => {
        await withTableApplied(async (client) => {
          await insertRow(client, { expiresAt: LONG_PAST });

          expect(
            await refusalOfRow(client, {
              id: "e".repeat(21),
              tokenHash: "e".repeat(64),
            }),
          ).toMatchObject({
            code: UNIQUE_VIOLATION,
            constraint: ONE_UNCONSUMED_PER_SLUG,
          });
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "holds the name again after the hold's own two statements: the expired row is deleted, then the new row is stored",
      async () => {
        await withTableApplied(async (client) => {
          const slug = "freed-name";
          await insertRow(client, {
            id: "x".repeat(21),
            tokenHash: "1".repeat(64),
            slug,
            expiresAt: LONG_PAST,
          });
          const [deleteExpired, insertNew] = holdNameStatements(
            recordedStatement,
            aSignUp({ slug }),
          );

          expect(
            await refusalOf(client, insertNew.numberedText, [
              ...insertNew.values,
            ]),
          ).toMatchObject({
            code: UNIQUE_VIOLATION,
            constraint: ONE_UNCONSUMED_PER_SLUG,
          });
          expect((await run(client, deleteExpired)).rowCount).toBe(1);
          expect((await run(client, insertNew)).rows).toEqual([{ stored: 1 }]);
          expect(
            await numberOf(
              client,
              `select count(*)::int as n from ${TABLE} where slug = '${slug}' and expires_at > now()`,
            ),
          ).toBe(1);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "leaves a live row alone: the delete frees nothing and the insert stores nothing and raises nothing",
      async () => {
        await withTableApplied(async (client) => {
          const slug = "freed-name";
          await insertRow(client, {
            id: "x".repeat(21),
            tokenHash: "1".repeat(64),
            slug,
          });
          const [deleteExpired, insertNew] = holdNameStatements(
            recordedStatement,
            aSignUp({ slug }),
          );

          expect((await run(client, deleteExpired)).rowCount).toBe(0);
          expect((await run(client, insertNew)).rows).toEqual([{ stored: 0 }]);
          expect(
            await numberOf(
              client,
              `select count(*)::int as n from ${TABLE} where slug = '${slug}'`,
            ),
          ).toBe(1);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "answers whether a name is held by live, unconsumed rows only",
      async () => {
        await withTableApplied(async (client) => {
          const held = async (slug: string): Promise<unknown> =>
            (await run(client, isNameHeldStatement(recordedStatement, slug)))
              .rows;
          await insertRow(client, { slug: "live-one" });
          await insertRow(client, {
            id: "g".repeat(21),
            tokenHash: "2".repeat(64),
            slug: "expired-one",
            expiresAt: LONG_PAST,
          });
          await insertRow(client, {
            ...CONSUMED_FIELDS,
            id: "h".repeat(21),
            tokenHash: "3".repeat(64),
            slug: "consumed-one",
          });

          expect(await held("live-one")).toEqual([{ is_held: true }]);
          expect(await held("expired-one")).toEqual([{ is_held: false }]);
          expect(await held("consumed-one")).toEqual([{ is_held: false }]);
          expect(await held("never-seen")).toEqual([{ is_held: false }]);
        });
      },
      TEST_TIMEOUT_MS,
    );
  });

  describe("the clock's edges", () => {
    it(
      "treats a row that expires at this very instant as expired: the hold's delete takes it and the name is not held",
      async () => {
        await withTableApplied(async (client) => {
          const slug = "freed-name";
          await insertRow(client, {
            id: "x".repeat(21),
            tokenHash: "1".repeat(64),
            slug,
          });
          await client.query(
            `update ${TABLE} set expires_at = now() where id = $1`,
            ["x".repeat(21)],
          );

          expect(
            (await run(client, isNameHeldStatement(recordedStatement, slug)))
              .rows,
          ).toEqual([{ is_held: false }]);
          const [deleteExpired] = holdNameStatements(
            recordedStatement,
            aSignUp({ slug }),
          );
          expect((await run(client, deleteExpired)).rowCount).toBe(1);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "prunes a consumed row at exactly its retention and keeps one an hour younger",
      async () => {
        await withTableApplied(async (client) => {
          const consumed = (letter: string, slug: string, hours: number) =>
            insertRow(client, {
              ...CONSUMED_FIELDS,
              id: letter.repeat(21),
              tokenHash: letter.repeat(64),
              slug,
            }).then(() =>
              client.query(
                `update ${TABLE} set consumed_at = now() - ($1::int * interval '1 hour') where id = $2`,
                [hours, letter.repeat(21)],
              ),
            );
          await consumed("1", "at-the-edge", CONSUMED_SIGN_UP_KEPT_HOURS);
          await consumed("2", "just-inside", CONSUMED_SIGN_UP_KEPT_HOURS - 1);

          const reply = await run(
            client,
            pruneExpiredSignUpsStatement(recordedStatement),
          );

          expect(CONSUMED_SIGN_UP_KEPT_HOURS).toBe(168);
          expect(reply.rows).toEqual([{ removed: 1 }]);
          const { rows } = await client.query<{ slug: string }>(
            `select slug from ${TABLE}`,
          );
          expect(rows).toEqual([{ slug: "just-inside" }]);
        });
      },
      TEST_TIMEOUT_MS,
    );
  });

  describe("the prune", () => {
    it(
      "deletes expired unconsumed rows and consumed rows past their hours, and no live one, and answers how many",
      async () => {
        await withTableApplied(async (client) => {
          const hoursAgo = (hours: number): string =>
            new Date(Date.now() - hours * HOURS_MS).toISOString();
          const plant = (
            letter: string,
            slug: string,
            overrides: Partial<RowFields>,
          ) =>
            insertRow(client, {
              id: letter.repeat(21),
              tokenHash: letter.repeat(64),
              slug,
              ...overrides,
            });
          await plant("1", "live", {});
          await plant("2", "expired", { expiresAt: hoursAgo(1) });
          await plant("3", "kept", {
            ...CONSUMED_FIELDS,
            consumedAt: hoursAgo(1),
          });
          await plant("4", "past", {
            ...CONSUMED_FIELDS,
            consumedAt: hoursAgo(CONSUMED_SIGN_UP_KEPT_HOURS + 1),
          });

          const reply = await run(
            client,
            pruneExpiredSignUpsStatement(recordedStatement),
          );

          expect(reply.rows).toEqual([{ removed: 2 }]);
          const { rows } = await client.query<{ slug: string }>(
            `select slug from ${TABLE} order by slug`,
          );
          expect(rows.map(({ slug }) => slug)).toEqual(["kept", "live"]);
        });
      },
      TEST_TIMEOUT_MS,
    );
  });
});
