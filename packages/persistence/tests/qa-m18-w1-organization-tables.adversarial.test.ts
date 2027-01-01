// Adversarial, against the live test database: the catalogue in both directions, migrations 0036 to 0042 applied fresh inside a rolled-back transaction, and the directory against real rows marked `qa-m18-w1-` (ids from the identity, which starts at 3).
import { randomBytes } from "node:crypto";

import { Client, neon } from "@neondatabase/serverless";
import type { NeonQueryFunction } from "@neondatabase/serverless";
import { fc, test as propertyTest } from "@fast-check/vitest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { FakeOrganizationDirectory } from "../src/fake-organization-directory.js";
import { readMigrationFiles } from "../src/migration-files.js";
import type { MigrationFile } from "../src/migration-files.js";
import { NeonOrganizationDirectory } from "../src/neon-organization-directory.js";
import {
  isStoredHostShape,
  parseOrganizationId,
} from "../src/organization-directory.js";
import { PROVISIONING_ROLE_NAME } from "../src/provisioning-role.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { M18_TENANT_TABLES } from "./support/m18-tables.js";
import { PLATFORM_TABLES, TENANT_TABLES } from "./support/tenant-tables.js";
import { holdExclusiveTestSchemaLock } from "./support/test-schema-lock.js";

// Exclusive, as the census requires of a file that names a schema alteration or a whole-table count: both are confined to a
// transaction it always rolls back, but a file that reads the whole catalogue and applies 0037 to 0042 is not one to run beside others.
holdExclusiveTestSchemaLock();

const SUITE_NAME =
  "organization tables 0036 to 0042 and the directory, adversarial (live test database)";
if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

const MARK = "qa-m18-w1-";
const SCRATCH_SCHEMA = "qa_m18_w1_scratch";
const CHECK_VIOLATION = "23514";
const UNIQUE_VIOLATION = "23505";
const FOREIGN_KEY_VIOLATION = "23503";
const NOT_NULL_VIOLATION = "23502";
const SWEEP_TIMEOUT_MS = 180_000;

type Sql = NeonQueryFunction<false, false>;
type Row = Record<string, unknown>;
/** The fields of a database refusal that a test reads. */
interface Refusal {
  code?: string;
  column?: string;
}

/** Migrations 0036 to 0042, read from disk as the runner reads them. */
function w1Files(): MigrationFile[] {
  return readMigrationFiles().filter(
    ({ version }) => version >= 36 && version <= 42,
  );
}

/** The two per-organization unique indexes of 0042, on the telemetry tables that have a key to widen. */
const INDEXES_OF_0042: readonly string[] = [
  "csp_report_cursor_organization_unique",
  "csp_reports_organization_slot_unique",
];

/** The one index of 0056: at most one canonical host per organization, on the host map that carries an organization_id. */
const INDEXES_OF_0056: readonly string[] = [
  "organization_domains_one_canonical",
];
const INDEXES_OF_0057: readonly string[] = ["organization_settings_pkey"];
/** The usage key and its prune index (0061), and the pass key (0062): each key leads with `organization_id`. */
const INDEXES_OF_0061: readonly string[] = [
  "daily_allowance_usage_organization_day",
  "daily_allowance_usage_pkey",
];
const INDEXES_OF_0062: readonly string[] = ["account_premium_passes_pkey"];
const INDEXES_OF_0064: readonly string[] = [
  "credit_ledger_entries_one_reversal_per_grant",
  "credit_ledger_entries_pkey",
];
const INDEXES_OF_0065: readonly string[] = ["credit_balances_pkey"];
/** 0066's primary key; its other key and 0067's only key hold no `organization_id` (ADR 0200 d3). */
const INDEXES_OF_0066: readonly string[] = ["payment_intents_pkey"];

/** The expand indexes of 0043 to 0047, written out and not read from the files, so that a renamed or dropped one fails here. */
const INDEXES_OF_THE_0043_TO_0047_EXPANDS: readonly string[] = [
  "designs_organization_id_unique",
  "accounts_organization_email_normal_form_unique",
  "accounts_organization_id_unique",
  "contact_submissions_organization_client_request_id_unique",
  "contact_submissions_organization_reference_unique",
  "staff_change_digest_rounds_organization_day_key_unique",
  "staff_change_digest_entries_organization_day_design_unique",
  "price_book_draft_organization_unique",
  "catalogue_availability_head_organization_unique",
  "kitchen_defaults_organization_unique",
  "price_book_versions_organization_sequence_number_unique",
  "catalogue_availability_changes_organization_revision_unique",
  "presets_organization_sort_position_unique",
  "translation_versions_organization_sequence_number_unique",
  "translation_versions_organization_id_unique",
  "translation_draft_organization_unique",
];

function fileOf(version: number): MigrationFile {
  const file = w1Files().find((found) => found.version === version);
  if (file === undefined) throw new Error(`no migration ${String(version)}`);
  return file;
}

/** Runs `work` on one session inside a transaction that is always rolled back, with a private schema first on the path. */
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

async function rowsOf(
  client: Client,
  statement: string,
  values: unknown[] = [],
): Promise<Row[]> {
  return (await client.query(statement, values)).rows as Row[];
}

/** The SQLSTATE a statement is refused with, or `undefined` when it is accepted; either way nothing is kept. */
async function refusalOf(
  client: Client,
  statement: string,
  values: unknown[] = [],
): Promise<string | undefined> {
  await client.query("savepoint probe");
  try {
    await client.query(statement, values);
    return undefined;
  } catch (failure) {
    return (failure as { code?: string }).code;
  } finally {
    await client.query("rollback to savepoint probe");
  }
}

const INSERT_ORGANIZATION =
  "insert into organizations (slug, kind, display_name) values ($1, 'manufacturer', 'qa')";
const INSERT_DOMAIN =
  "insert into organization_domains (host, organization_id, kind) values ($1, 2, 'subdomain')";

async function applyFresh(client: Client, version: number): Promise<void> {
  await client.query(fileOf(version).sql);
}

/** `0056` adds checks and one index to these two tables after `0036`; the deployed tables carry them. */
const HOST_AND_ID_CHECKS_FILE_NAME = "0056_organization_host_and_id_checks.sql";

async function applyHostAndIdChecks(client: Client): Promise<void> {
  const file = readMigrationFiles().find(
    ({ fileName }) => fileName === HOST_AND_ID_CHECKS_FILE_NAME,
  );
  if (file === undefined)
    throw new Error(`no migration ${HOST_AND_ID_CHECKS_FILE_NAME}`);
  await client.query(file.sql);
}

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let sql: Sql;

  async function removeMarkedRows(): Promise<void> {
    await sql.query(
      `delete from organization_domains
       where host like '${MARK}%' or organization_id in (select id from organizations where slug like '${MARK}%')`,
    );
    await sql.query(`delete from organizations where slug like '${MARK}%'`);
  }

  beforeAll(async () => {
    sql = neon(liveTestDatabaseUrl);
    await removeMarkedRows();
  });

  afterAll(async () => {
    await removeMarkedRows();
  });

  describe("the catalogue, in both directions", () => {
    it("holds exactly the listed tenant tables and the platform tables in public, and nothing else", async () => {
      const relations = (await sql.query(
        `select c.relname as name
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f')
         order by c.relname`,
      )) as { name: string }[];

      expect(relations.map(({ name }) => name)).toEqual(
        [...TENANT_TABLES, ...PLATFORM_TABLES].sort(),
      );
    });

    it("gives every table that is not a platform table the column, and no platform table but the domain map and the sign-up table the column", async () => {
      const withColumn = (await sql.query(
        `select c.relname as name
         from pg_attribute a
         join pg_class c on c.oid = a.attrelid
         join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'public' and a.attname = 'organization_id' and not a.attisdropped and c.relkind in ('r', 'p')
         order by c.relname`,
      )) as { name: string }[];

      expect(withColumn.map(({ name }) => name)).toEqual(
        [
          ...TENANT_TABLES,
          "organization_domains",
          "organization_signups",
        ].sort(),
      );
    });

    it("names no other tenant-like column (org_id, tenant_id, organisation_id) on any table", async () => {
      const stray = await sql.query(
        `select c.relname as table_name, a.attname as column_name
         from pg_attribute a
         join pg_class c on c.oid = a.attrelid
         join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'public' and c.relkind in ('r', 'p') and a.attnum > 0 and not a.attisdropped
           and a.attname ~ '(^|_)(org|orgs|organi[sz]ations?|tenants?)(_|$)'
           and a.attname <> 'organization_id'`,
      );

      expect(stray).toEqual([]);
    });

    it("has no index touching organization_id other than the two of 0042, the sixteen expand indexes of 0043 to 0047, the canonical host index of 0056, the settings key of 0057 and the indexes of 0061, 0062 and 0064 to 0066 (rate_limit_counters in particular has none)", async () => {
      const indexes = (await sql.query(
        `select i.indexrelid::regclass::text as name
         from pg_index i
         join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey::int2[])
         join pg_class t on t.oid = i.indrelid
         join pg_namespace n on n.oid = t.relnamespace
         where n.nspname = 'public' and a.attname = 'organization_id'
         order by 1`,
      )) as { name: string }[];

      expect(indexes.map(({ name }) => name).sort()).toEqual(
        [
          ...INDEXES_OF_0042,
          ...INDEXES_OF_THE_0043_TO_0047_EXPANDS,
          ...INDEXES_OF_0056,
          ...INDEXES_OF_0057,
          ...INDEXES_OF_0061,
          ...INDEXES_OF_0062,
          ...INDEXES_OF_0064,
          ...INDEXES_OF_0065,
          ...INDEXES_OF_0066,
        ].sort(),
      );
    });

    it("makes both of 0042's unique indexes the primary keys of the CSP tables after 0053, valid, ready and unconditional over the plan's columns in order, and leaves no old key (W8a-5)", async () => {
      const indexes = (await sql.query(
        `select i.indexrelid::regclass::text as name, i.indisunique as is_unique, i.indisprimary as is_primary,
                i.indisvalid as is_valid, i.indisready as is_ready, i.indpred is null as is_unconditional,
                (select string_agg(a.attname::text, ',' order by k.position)
                   from unnest(i.indkey::int2[]) with ordinality as k(attnum, position)
                   join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum) as columns
         from pg_index i
         where i.indrelid in ('public.csp_reports'::regclass, 'public.csp_report_cursor'::regclass)
         order by 1`,
      )) as {
        name: string;
        is_unique: boolean;
        is_primary: boolean;
        is_valid: boolean;
        is_ready: boolean;
        is_unconditional: boolean;
        columns: string;
      }[];
      const byName = new Map(indexes.map((index) => [index.name, index]));

      expect(byName.get("csp_reports_organization_slot_unique")).toMatchObject({
        is_unique: true,
        is_primary: true,
        is_valid: true,
        is_ready: true,
        is_unconditional: true,
        columns: "organization_id,slot",
      });
      expect(byName.get("csp_report_cursor_organization_unique")).toMatchObject(
        {
          is_unique: true,
          is_primary: true,
          is_valid: true,
          is_ready: true,
          is_unconditional: true,
          columns: "organization_id",
        },
      );
      // 0053 drops the old keys and promotes the two indexes above: one primary key per table, keeping its index's name.
      expect(byName.has("csp_reports_pkey")).toBe(false);
      expect(byName.has("csp_report_cursor_pkey")).toBe(false);
      expect(
        indexes.filter((index) => index.is_primary).map(({ name }) => name),
      ).toEqual([
        "csp_report_cursor_organization_unique",
        "csp_reports_organization_slot_unique",
      ]);
    });

    // Until 0055 this insert landed in organization 2 by the column's default. 0055 removed the default (M18 W9-2, D1), so as
    // the owner, whom row security does not bind, the omission is now refused not-null; the application role's 42501 is
    // no-default.application-role.test.ts.
    it("refuses an insert that omits the column, not-null on organization_id, and removes anything it wrote", async () => {
      const key = randomBytes(32).toString("hex");

      try {
        const refusal = await sql
          .query(
            `insert into rate_limit_counters (bucket_key, window_start, window_end, hits)
           values ($1, now(), now() + interval '1 minute', 1) returning organization_id::int as organization_id`,
            [key],
          )
          .then(
            () => undefined,
            (rejection: unknown) => rejection as Refusal,
          );

        expect(refusal).toMatchObject({
          code: NOT_NULL_VIOLATION,
          column: "organization_id",
        });
      } finally {
        await sql.query(
          `delete from rate_limit_counters where bucket_key = $1`,
          [key],
        );
      }
    });
  });

  describe("the platform tables' surface beyond the application role (role-agnostic)", () => {
    it("grants no role but the owner anything on the tables themselves, and no column privilege but select, save the insert of app_provisioning, never with grant option, never to PUBLIC", async () => {
      const tableLevel = await sql.query(
        `select c.relname as table_name, a.grantee::regrole::text as grantee, a.privilege_type
         from pg_class c, aclexplode(c.relacl) a
         where c.oid in ('public.organizations'::regclass, 'public.organization_domains'::regclass)
           and a.grantee <> c.relowner`,
      );
      const columnLevel = (await sql.query(
        `select c.relname as table_name, a.attname as column_name, g.grantee, g.privilege_type, g.is_grantable,
           pg_get_userbyid(g.grantee)::text as grantee_name
         from pg_attribute a
         join pg_class c on c.oid = a.attrelid, aclexplode(a.attacl) g
         where a.attrelid in ('public.organizations'::regclass, 'public.organization_domains'::regclass)
           and not a.attisdropped and a.attacl is not null`,
      )) as {
        table_name: string;
        column_name: string;
        grantee: number | string;
        privilege_type: string;
        is_grantable: boolean;
        grantee_name: string;
      }[];
      const beyondSelect = columnLevel.filter(
        ({ privilege_type }) => privilege_type !== "SELECT",
      );

      expect(tableLevel).toEqual([]);
      expect(columnLevel.length).toBeGreaterThan(beyondSelect.length);
      expect(
        beyondSelect.filter(
          ({ grantee_name, privilege_type }) =>
            grantee_name !== PROVISIONING_ROLE_NAME ||
            privilege_type !== "INSERT",
        ),
      ).toEqual([]);
      expect(columnLevel.filter((grant) => grant.is_grantable)).toEqual([]);
      expect(
        columnLevel.filter((grant) => Number(grant.grantee) === 0),
      ).toEqual([]);
    });

    it("lets no role but the owner touch the identity sequence, save app_provisioning, which may only draw from it: an UPDATE there would let a role move the id past a chosen one", async () => {
      const grants = await sql.query(
        `select a.grantee::regrole::text as grantee, a.privilege_type
         from pg_class c, aclexplode(c.relacl) a
         where c.oid = pg_get_serial_sequence('public.organizations', 'id')::regclass and a.grantee <> c.relowner`,
      );

      expect(
        grants.filter(
          (grant) =>
            grant["grantee"] !== PROVISIONING_ROLE_NAME ||
            grant["privilege_type"] !== "USAGE",
        ),
      ).toEqual([]);
    });

    it("has no schema named app, no function in public but 0060's guard, no row-level security, no policy and no user trigger on either table but 0060's guard on the host map", async () => {
      const [facts] = (await sql.query(
        `select
           (select count(*)::int from pg_namespace where nspname = 'app') as app_schemas,
           (select count(*)::int from pg_proc
             where pronamespace = 'public'::regnamespace
               and proname <> 'refuse_provisioning_insert_for_an_existing_organization') as public_functions,
           (select count(*)::int from pg_class
             where oid in ('public.organizations'::regclass, 'public.organization_domains'::regclass)
               and (relrowsecurity or relforcerowsecurity)) as secured_tables,
           (select count(*)::int from pg_policy
             where polrelid in ('public.organizations'::regclass, 'public.organization_domains'::regclass)) as policies,
           (select count(*)::int from pg_trigger
             where tgrelid in ('public.organizations'::regclass, 'public.organization_domains'::regclass)
               and not tgisinternal
               and not (tgname = 'provisioning_insert_guard' and tgrelid = 'public.organization_domains'::regclass)
          ) as user_triggers`,
      )) as Row[];

      expect(facts).toEqual({
        app_schemas: 0,
        public_functions: 0,
        secured_tables: 0,
        policies: 0,
        user_triggers: 0,
      });
    });
  });

  describe("migration 0036 applied for the first time, read from the file (rolled back)", () => {
    it(
      "seeds exactly organizations 1 and 2, numbers the next from 3, and a third inserted without an id gets 3",
      async () => {
        await inScratchSchema(async (client) => {
          await applyFresh(client, 36);

          const seeded = await rowsOf(
            client,
            `select id::int as id, slug, kind, display_name, status, is_fallback_for_unmapped_hosts as is_fallback
           from organizations order by id`,
          );
          const [sequence] = (await rowsOf(
            client,
            `select seqstart::int as start from pg_sequence
           where seqrelid = pg_get_serial_sequence('organizations', 'id')::regclass`,
          )) as { start: number }[];
          const [third] = await rowsOf(
            client,
            `${INSERT_ORGANIZATION} returning id::int as id`,
            ["third"],
          );

          expect(seeded).toEqual([
            {
              id: 1,
              slug: "platform",
              kind: "consumer",
              display_name: "Consumer platform",
              status: "active",
              is_fallback: false,
            },
            {
              id: 2,
              slug: "lemnaria",
              kind: "manufacturer",
              display_name: "Lemnaria",
              status: "active",
              is_fallback: true,
            },
          ]);
          expect(sequence?.start).toBe(3);
          expect(third).toEqual({ id: 3 });
        });
      },
      SWEEP_TIMEOUT_MS,
    );

    it(
      "applied a second time changes nothing, even where a seeded row has been edited since (on conflict do nothing)",
      async () => {
        await inScratchSchema(async (client) => {
          await applyFresh(client, 36);
          await client.query(
            "update organizations set display_name = 'edited', status = 'paused' where id = 2",
          );
          const before = await rowsOf(
            client,
            "select * from organizations order by id",
          );

          await applyFresh(client, 36);

          expect(
            await rowsOf(client, "select * from organizations order by id"),
          ).toEqual(before);
        });
      },
      SWEEP_TIMEOUT_MS,
    );

    it(
      "matches the deployed tables, with 0056 applied after 0036: the same columns, defaults, identity, constraints and indexes",
      async () => {
        const normalised = (value: unknown) =>
          JSON.stringify(value)
            .replaceAll(`${SCRATCH_SCHEMA}.`, "")
            .replaceAll("public.", "");
        const shapeQuery = (schema: string) => `
        select 'column' as kind, table_name || '.' || column_name as name,
               concat_ws('|', ordinal_position, data_type, is_nullable, column_default, is_identity,
                         identity_generation, identity_start) as definition
        from information_schema.columns where table_schema = '${schema}' and table_name in ('organizations', 'organization_domains')
        union all
        select 'constraint', conrelid::regclass::text || '.' || conname, pg_get_constraintdef(oid)
        from pg_constraint
        where conrelid in ('${schema}.organizations'::regclass, '${schema}.organization_domains'::regclass)
        union all
        select 'index', indexname, indexdef from pg_indexes
        where schemaname = '${schema}' and tablename in ('organizations', 'organization_domains')
        order by 1, 2`;
        const deployed = await sql.query(shapeQuery("public"));

        const fromTheFile = await inScratchSchema(async (client) => {
          await applyFresh(client, 36);
          await applyHostAndIdChecks(client);
          return rowsOf(client, shapeQuery(SCRATCH_SCHEMA));
        });

        expect(normalised(deployed)).toEqual(normalised(fromTheFile));
      },
      SWEEP_TIMEOUT_MS,
    );

    it(
      "keeps one consumer and one fallback against an insert and against an update",
      async () => {
        await inScratchSchema(async (client) => {
          await applyFresh(client, 36);
          await client.query(INSERT_ORGANIZATION, ["plain"]);

          expect(
            await refusalOf(
              client,
              "insert into organizations (slug, kind, display_name) values ('second', 'consumer', 'qa')",
            ),
          ).toBe(UNIQUE_VIOLATION);
          expect(
            await refusalOf(
              client,
              "insert into organizations (slug, kind, display_name, is_fallback_for_unmapped_hosts) values ('second', 'manufacturer', 'qa', true)",
            ),
          ).toBe(UNIQUE_VIOLATION);
          expect(
            await refusalOf(
              client,
              "update organizations set kind = 'consumer' where slug = 'plain'",
            ),
          ).toBe(UNIQUE_VIOLATION);
          expect(
            await refusalOf(
              client,
              "update organizations set is_fallback_for_unmapped_hosts = true where slug = 'plain'",
            ),
          ).toBe(UNIQUE_VIOLATION);
          expect(
            await refusalOf(
              client,
              "insert into organizations (slug, kind, display_name, is_fallback_for_unmapped_hosts) values ('another', 'manufacturer', 'qa', false)",
            ),
          ).toBeUndefined();
        });
      },
      SWEEP_TIMEOUT_MS,
    );

    it(
      "with the fallback released, lets another organization take it and then refuses a second again",
      async () => {
        await inScratchSchema(async (client) => {
          await applyFresh(client, 36);
          await client.query(INSERT_ORGANIZATION, ["next"]);
          await client.query(
            "update organizations set is_fallback_for_unmapped_hosts = false where id = 2",
          );

          await client.query(
            "update organizations set is_fallback_for_unmapped_hosts = true where slug = 'next'",
          );

          expect(
            await refusalOf(
              client,
              "update organizations set is_fallback_for_unmapped_hosts = true where id = 2",
            ),
          ).toBe(UNIQUE_VIOLATION);
        });
      },
      SWEEP_TIMEOUT_MS,
    );

    it(
      "refuses a slug exactly where it is not a DNS label, and a duplicate slug",
      async () => {
        const accepted = [
          "a",
          "a".repeat(63),
          "0",
          "9a",
          "a-b",
          "a--b",
          "xn--caf-dma",
          "a1-2b",
        ];
        const refused = [
          ["the empty slug", ""],
          ["64 characters", "a".repeat(64)],
          ["a leading hyphen", "-a"],
          ["a trailing hyphen", "a-"],
          ["a lone hyphen", "-"],
          ["an underscore", "a_b"],
          ["upper case", "Aa"],
          ["a dot", "a.b"],
          ["a space", "a b"],
          ["a trailing line feed", "a\n"],
          ["a leading line feed", "\na"],
          ["a non-ASCII letter", "café"],
          ["a full-width digit", "１"],
          ["a NUL-free control character", "a\u0001"],
        ] as const;
        await inScratchSchema(async (client) => {
          await applyFresh(client, 36);

          for (const slug of accepted) {
            expect(
              await refusalOf(client, INSERT_ORGANIZATION, [slug]),
              JSON.stringify(slug),
            ).toBeUndefined();
          }
          for (const [name, slug] of refused) {
            expect(
              await refusalOf(client, INSERT_ORGANIZATION, [slug]),
              name,
            ).toBe(CHECK_VIOLATION);
          }
          expect(
            await refusalOf(client, INSERT_ORGANIZATION, ["lemnaria"]),
          ).toBe(UNIQUE_VIOLATION);
          expect(
            await refusalOf(client, INSERT_ORGANIZATION, ["platform"]),
          ).toBe(UNIQUE_VIOLATION);
        });
      },
      SWEEP_TIMEOUT_MS,
    );

    it(
      "admits a slug if and only if it is a DNS label (1 to 63 of a-z, 0-9 and hyphen, none at either end), over generated strings",
      async () => {
        const isDnsLabel = (slug: string) =>
          slug.length >= 1 &&
          slug.length <= 63 &&
          /^[a-z0-9-]+$/.test(slug) &&
          !slug.startsWith("-") &&
          !slug.endsWith("-");
        const slugs = fc.oneof(
          fc.string({
            unit: fc.constantFrom(...Array.from("ab09-_.AZ \né")),
            maxLength: 70,
          }),
          fc
            .tuple(
              fc.integer({ min: 0, max: 70 }),
              fc.constantFrom("a", "-", "0"),
            )
            .map(([length, character]) => character.repeat(length)),
          fc
            .tuple(
              fc.integer({ min: 60, max: 66 }),
              fc.constantFrom("a", "-", "_"),
            )
            .map(([length, edge]) => edge + "b".repeat(length - 2) + edge),
        );
        await inScratchSchema(async (client) => {
          await applyFresh(client, 36);

          await fc.assert(
            fc.asyncProperty(slugs, async (slug) => {
              const refusal = await refusalOf(client, INSERT_ORGANIZATION, [
                slug,
              ]);
              const isUnique = slug !== "platform" && slug !== "lemnaria";
              if (!isUnique) return;
              expect(refusal === undefined, JSON.stringify(slug)).toBe(
                isDnsLabel(slug),
              );
              if (refusal !== undefined) expect(refusal).toBe(CHECK_VIOLATION);
            }),
            { numRuns: 80 },
          );
        });
      },
      SWEEP_TIMEOUT_MS,
    );

    it(
      "refuses a host exactly where it is upper case, has a port, a trailing dot, or is not 1 to 253 characters",
      async () => {
        const longestAscii = `${"a".repeat(63)}.`.repeat(3) + "a".repeat(61);
        expect(longestAscii).toHaveLength(253);
        const accepted = [
          ["one character", "a"],
          ["253 characters", longestAscii],
          ["a punycode label", "xn--caf-dma.example"],
          ["an underscore", "under_score.example"],
          ["a leading dot", ".example"],
          ["a doubled dot", "a..b"],
        ] as const;
        const refused = [
          ["no characters", ""],
          ["254 characters", `a${longestAscii}`],
          ["an upper-case letter", "Lemnaria.example"],
          ["only the first letter upper", "Lemnaria"],
          ["a port", "lemnaria.example:4320"],
          ["a lone colon", ":"],
          ["an IPv6 literal", "[::1]"],
          ["a trailing dot", "lemnaria.example."],
          ["a lone dot", "."],
          ["only dots", "...Array.from("],
          [")a non-ASCII upper-case letter", "É.example"],
          ["a Greek capital", "Γ.example"],
        ] as const;
        await inScratchSchema(async (client) => {
          await applyFresh(client, 36);

          for (const [name, host] of accepted) {
            expect(
              await refusalOf(client, INSERT_DOMAIN, [host]),
              name,
            ).toBeUndefined();
          }
          for (const [name, host] of refused) {
            expect(await refusalOf(client, INSERT_DOMAIN, [host]), name).toBe(
              CHECK_VIOLATION,
            );
          }
        });
      },
      SWEEP_TIMEOUT_MS,
    );

    it(
      "counts a host's length in characters, not bytes: 253 two-byte characters are admitted, 254 refused",
      async () => {
        await inScratchSchema(async (client) => {
          await applyFresh(client, 36);

          expect(
            await refusalOf(client, INSERT_DOMAIN, ["é".repeat(253)]),
          ).toBeUndefined();
          expect(
            await refusalOf(client, INSERT_DOMAIN, ["é".repeat(254)]),
          ).toBe(CHECK_VIOLATION);
        });
      },
      SWEEP_TIMEOUT_MS,
    );

    it(
      "agrees with isStoredHostShape on every ASCII host: the shape admits only what the table admits, and the table admits nothing of the stored alphabet that the shape refuses",
      async () => {
        const databaseAdmits = (host: string) => {
          const length = Array.from(host).length;
          return (
            length >= 1 &&
            length <= 253 &&
            !/[A-Z]/.test(host) &&
            !host.includes(":") &&
            !host.endsWith(".")
          );
        };
        const isOfTheStoredAlphabet = (host: string) =>
          /^[a-z0-9_.-]*$/.test(host);
        const hosts = fc.oneof(
          fc.string({
            unit: fc.constantFrom(...Array.from("ab09-_.:AZ \n/@[]")),
            maxLength: 260,
          }),
          fc
            .tuple(
              fc.integer({ min: 250, max: 256 }),
              fc.constantFrom("a", ".", "-"),
            )
            .map(([length, character]) => character.repeat(length)),
          fc.string({ unit: "grapheme-ascii", maxLength: 20 }),
        );
        await inScratchSchema(async (client) => {
          await applyFresh(client, 36);

          await fc.assert(
            fc.asyncProperty(hosts, async (host) => {
              const refusal = await refusalOf(client, INSERT_DOMAIN, [host]);
              const tableAdmits = refusal === undefined;
              if (refusal !== undefined) expect(refusal).toBe(CHECK_VIOLATION);
              expect(tableAdmits, JSON.stringify(host)).toBe(
                databaseAdmits(host),
              );
              if (isStoredHostShape(host)) expect(tableAdmits).toBe(true);
              if (tableAdmits && isOfTheStoredAlphabet(host)) {
                expect(isStoredHostShape(host), JSON.stringify(host)).toBe(
                  true,
                );
              }
            }),
            { numRuns: 80 },
          );
        });
      },
      SWEEP_TIMEOUT_MS,
    );

    it(
      "refuses a duplicate host, a host that maps to an organization that does not exist, and a null kind or an unknown one",
      async () => {
        await inScratchSchema(async (client) => {
          await applyFresh(client, 36);
          await client.query(INSERT_DOMAIN, ["north.example"]);

          expect(
            await refusalOf(client, INSERT_DOMAIN, ["north.example"]),
          ).toBe(UNIQUE_VIOLATION);
          expect(
            await refusalOf(
              client,
              "insert into organization_domains (host, organization_id, kind) values ('ghost.example', 9999, 'subdomain')",
            ),
          ).toBe(FOREIGN_KEY_VIOLATION);
          expect(
            await refusalOf(
              client,
              "insert into organizations (slug, kind, display_name) values ('nokind', null, 'qa')",
            ),
          ).toBe(NOT_NULL_VIOLATION);
          expect(
            await refusalOf(
              client,
              "insert into organizations (slug, kind, display_name) values ('tenantkind', 'tenant', 'qa')",
            ),
            "a kind outside the two the plan names",
          ).toBe(CHECK_VIOLATION);
          expect(
            await refusalOf(client, "delete from organizations where id = 2"),
            "a mapped organization cannot be deleted while a domain refers to it",
          ).toBe(FOREIGN_KEY_VIOLATION);
        });
      },
      SWEEP_TIMEOUT_MS,
    );

    it(
      "bounds a display name to 1 to 120 characters and a status or a domain kind to a lower-case shape of at most 32",
      async () => {
        await inScratchSchema(async (client) => {
          await applyFresh(client, 36);
          const withName = (name: string, index: number) =>
            refusalOf(
              client,
              "insert into organizations (slug, kind, display_name) values ($1, 'manufacturer', $2)",
              [`n${String(index)}`, name],
            );
          const withStatus = (status: string, index: number) =>
            refusalOf(
              client,
              "insert into organizations (slug, kind, display_name, status) values ($1, 'manufacturer', 'qa', $2)",
              [`s${String(index)}`, status],
            );
          const withDomainKind = (kind: string) =>
            refusalOf(
              client,
              "insert into organization_domains (host, organization_id, kind) values ('k.example', 2, $1)",
              [kind],
            );

          expect(await withName("x", 1)).toBeUndefined();
          expect(await withName("x".repeat(120), 2)).toBeUndefined();
          expect(await withName("", 3)).toBe(CHECK_VIOLATION);
          expect(await withName("x".repeat(121), 4)).toBe(CHECK_VIOLATION);
          for (const [index, status] of [
            "active",
            "a",
            "a_b",
            "a".repeat(32),
          ].entries()) {
            expect(await withStatus(status, index), status).toBeUndefined();
          }
          for (const [index, status] of [
            "",
            "Active",
            "1a",
            "_a",
            "a-b",
            "a ".repeat(2),
            "a".repeat(33),
            "a\n",
          ].entries()) {
            expect(
              await withStatus(status, index + 10),
              JSON.stringify(status),
            ).toBe(CHECK_VIOLATION);
          }
          expect(await withDomainKind("subdomain")).toBeUndefined();
          expect(await withDomainKind("Custom")).toBe(CHECK_VIOLATION);
          expect(await withDomainKind("")).toBe(CHECK_VIOLATION);
          expect(await withDomainKind("a".repeat(33))).toBe(CHECK_VIOLATION);
        });
      },
      SWEEP_TIMEOUT_MS,
    );
  });

  describe("migrations 0037 to 0042 applied to populated tables (rolled back)", () => {
    async function createPopulatedStubs(client: Client): Promise<void> {
      for (const table of M18_TENANT_TABLES) {
        if (table === "csp_reports") {
          await client.query(
            `create table ${table} (slot integer primary key, payload text)`,
          );
          await client.query(
            `insert into ${table} select n, 'p' || n from generate_series(0, 2) n`,
          );
        } else if (table === "csp_report_cursor") {
          await client.query(
            `create table ${table} (singleton boolean primary key default true check (singleton), cursor integer)`,
          );
          await client.query(`insert into ${table} values (true, 7)`);
        } else {
          await client.query(
            `create table ${table} (id integer, payload text)`,
          );
          await client.query(
            `insert into ${table} select n, 'p' || n from generate_series(1, 3) n`,
          );
        }
      }
    }

    async function censusOf(client: Client): Promise<Row[]> {
      const counts: Row[] = [];
      for (const table of M18_TENANT_TABLES) {
        const [row] = await rowsOf(
          client,
          `select count(*)::int as total, count(*) filter (where organization_id = 2)::int as in_two from ${table}`,
        );
        counts.push({ table, ...row });
      }
      return counts;
    }

    async function structureOf(client: Client): Promise<Row[]> {
      return rowsOf(
        client,
        `select 'column' as kind, table_name || '.' || column_name as name,
                concat_ws('|', data_type, is_nullable, column_default) as definition
         from information_schema.columns where table_schema = '${SCRATCH_SCHEMA}'
         union all
         select 'index', indexname, indexdef from pg_indexes where schemaname = '${SCRATCH_SCHEMA}'
         order by 1, 2`,
      );
    }

    it(
      "keeps every table's row count, puts every existing row in organization 2, and adds the two unique indexes",
      async () => {
        await inScratchSchema(async (client) => {
          await createPopulatedStubs(client);
          const before = await rowsOf(
            client,
            "select count(*)::int as c from csp_reports",
          );
          for (const version of [37, 38, 39, 40, 41, 42]) {
            await applyFresh(client, version);
          }

          const census = await censusOf(client);
          const indexes = await rowsOf(
            client,
            `select indexname from pg_indexes where schemaname = '${SCRATCH_SCHEMA}' and indexname like '%organization%' order by 1`,
          );

          expect(before).toEqual([{ c: 3 }]);
          for (const row of census) {
            const expectedTotal =
              row["table"] === "csp_report_cursor"
                ? 1
                : row["table"] === "csp_reports"
                  ? 3
                  : 3;
            expect(row, String(row["table"])).toEqual({
              table: row["table"],
              total: expectedTotal,
              in_two: expectedTotal,
            });
          }
          expect(indexes).toEqual([
            { indexname: "csp_report_cursor_organization_unique" },
            { indexname: "csp_reports_organization_slot_unique" },
          ]);
        });
      },
      SWEEP_TIMEOUT_MS,
    );

    it(
      "applied a second time changes no row, column, default or index",
      async () => {
        await inScratchSchema(async (client) => {
          await createPopulatedStubs(client);
          for (const version of [37, 38, 39, 40, 41, 42]) {
            await applyFresh(client, version);
          }
          const structureBefore = await structureOf(client);
          const censusBefore = await censusOf(client);

          for (const version of [37, 38, 39, 40, 41, 42]) {
            await applyFresh(client, version);
          }

          expect(await structureOf(client)).toEqual(structureBefore);
          expect(await censusOf(client)).toEqual(censusBefore);
        });
      },
      SWEEP_TIMEOUT_MS,
    );

    it(
      "lets the old key and the new one coexist: a second organization's ring slot is refused by the old primary key (old key kept)",
      async () => {
        await inScratchSchema(async (client) => {
          await createPopulatedStubs(client);
          await applyFresh(client, 42);

          const sameSlotOtherOrganization = await refusalOf(
            client,
            "insert into csp_reports (slot, payload, organization_id) values (1, 'other', 3)",
          );
          const newSlotOtherOrganization = await refusalOf(
            client,
            "insert into csp_reports (slot, payload, organization_id) values (5, 'other', 3)",
          );

          expect(sameSlotOtherOrganization).toBe(UNIQUE_VIOLATION);
          expect(newSlotOtherOrganization).toBeUndefined();
        });
      },
      SWEEP_TIMEOUT_MS,
    );
  });

  describe("the identity collision (section 8), with an id chosen by hand", () => {
    it("fails the next unnamed insert with a primary-key violation when a row took the sequence's next value explicitly", async () => {
      const [sequence] = (await sql.query(
        `select last_value::bigint::text as last_value, is_called from public.organizations_id_seq`,
      )) as { last_value: string; is_called: boolean }[];
      const next = Number(sequence?.last_value) + (sequence?.is_called ? 1 : 0);
      expect(next).toBeGreaterThanOrEqual(3);
      await sql.query(
        `insert into organizations (id, slug, kind, display_name) values ($1, $2, 'manufacturer', 'qa')`,
        [next, `${MARK}explicit`],
      );

      const failure = await sql
        .query(
          `insert into organizations (slug, kind, display_name) values ($1, 'manufacturer', 'qa')`,
          [`${MARK}unnamed`],
        )
        .then(
          () => undefined,
          (error: unknown) => error as { code?: string; constraint?: string },
        );

      expect(failure?.code).toBe(UNIQUE_VIOLATION);
      expect(failure?.constraint).toBe("organizations_pkey");
    });
  });

  describe("the directory against the real rows: the fake and Neon, on the same inputs", () => {
    const NORTH_HOST = `${MARK}north.example`;
    const UNDERSCORE_HOST = `${MARK}under_score.example`;
    const PUNYCODE_HOST = `xn--${MARK}caf-dma.example`;

    async function seedMarkedOrganizations(): Promise<void> {
      await sql.query(
        `insert into organizations (slug, kind, display_name, status) values ($1, 'manufacturer', 'North', 'active'), ($2, 'manufacturer', 'South', 'paused')`,
        [`${MARK}north`, `${MARK}south`],
      );
      await sql.query(
        `insert into organization_domains (host, organization_id, kind)
         select h.host, o.id, 'subdomain'
         from (values ($1, $4), ($2, $4), ($3, $5)) as h(host, slug)
         join organizations o on o.slug = h.slug`,
        [
          NORTH_HOST,
          UNDERSCORE_HOST,
          PUNYCODE_HOST,
          `${MARK}north`,
          `${MARK}south`,
        ],
      );
    }

    async function fakeBuiltFromTheTables(): Promise<FakeOrganizationDirectory> {
      const organizations = (await sql.query(
        `select id::text as id, slug, kind, display_name, status, is_fallback_for_unmapped_hosts as is_fallback
         from organizations order by organizations.id`,
      )) as {
        id: string;
        slug: string;
        kind: "consumer" | "manufacturer";
        display_name: string;
        status: string;
        is_fallback: boolean;
      }[];
      const domains = (await sql.query(
        `select host, organization_id::text as organization_id from organization_domains`,
      )) as { host: string; organization_id: string }[];
      return new FakeOrganizationDirectory({
        organizations: organizations.map((row) => ({
          id: parseOrganizationId(row.id),
          slug: row.slug,
          kind: row.kind,
          displayName: row.display_name,
          status: row.status,
          isFallbackForUnmappedHosts: row.is_fallback,
        })),
        domains: domains.map((row) => ({
          host: row.host,
          organizationId: parseOrganizationId(row.organization_id),
        })),
      });
    }

    function variantsOf(host: string): string[] {
      return [
        host,
        host.toUpperCase(),
        `${host}:443`,
        `${host}.`,
        ` ${host}`,
        `${host} `,
        `${host}\n`,
        `.${host}`,
        `www.${host}`,
        `${host}é`,
        host.replace("example", "examplе"),
        `[${host}]`,
        `${host}\0`,
      ];
    }

    it(
      "answers every mutation of a mapped host as the fake does, and answers a mapped host with its own organization",
      async () => {
        await seedMarkedOrganizations();
        const neonDirectory = new NeonOrganizationDirectory(
          liveTestDatabaseUrl,
        );
        const fake = await fakeBuiltFromTheTables();
        const mapped = [NORTH_HOST, UNDERSCORE_HOST, PUNYCODE_HOST];
        const inputs = [
          ...mapped.flatMap(variantsOf),
          "",
          "localhost",
          "lemnaria.example",
          "a".repeat(253),
          "a".repeat(254),
          "é".repeat(100),
          "[::1]",
          "127.0.0.1",
        ];

        for (const host of inputs) {
          expect(
            await neonDirectory.resolveHost(host),
            JSON.stringify(host),
          ).toEqual(await fake.resolveHost(host));
        }
        expect(await neonDirectory.resolveHost(NORTH_HOST)).toMatchObject({
          slug: `${MARK}north`,
        });
        expect(await neonDirectory.resolveHost(UNDERSCORE_HOST)).toMatchObject({
          slug: `${MARK}north`,
        });
        expect(await neonDirectory.resolveHost(PUNYCODE_HOST)).toMatchObject({
          slug: `${MARK}south`,
          status: "paused",
        });
        for (const unmapped of variantsOf(NORTH_HOST).slice(1)) {
          expect(
            await neonDirectory.resolveHost(unmapped),
            JSON.stringify(unmapped),
          ).toMatchObject({ slug: "lemnaria" });
        }
      },
      SWEEP_TIMEOUT_MS,
    );

    propertyTest.prop(
      [
        fc.oneof(
          fc.string({ unit: "binary", maxLength: 300 }),
          fc.string({
            unit: fc.constantFrom(...Array.from("ab09-_.:AZ \né")),
            maxLength: 40,
          }),
          fc
            .tuple(
              fc.constantFrom(NORTH_HOST, UNDERSCORE_HOST, PUNYCODE_HOST),
              fc.constantFrom("", "", ":80", ".", " ", "\t", "é", "\0"),
              fc.constantFrom("", "", "www.", ".", "X"),
            )
            .map(([host, suffix, prefix]) => `${prefix}${host}${suffix}`),
        ),
      ],
      { numRuns: 50 },
    )(
      "answers any string as the fake built from the same rows does, never null and never throwing",
      async (host) => {
        const neonDirectory = new NeonOrganizationDirectory(
          liveTestDatabaseUrl,
        );
        const fake = await fakeBuiltFromTheTables();

        const answer = await neonDirectory.resolveHost(host);

        expect(answer).not.toBeNull();
        expect(answer).toEqual(await fake.resolveHost(host));
      },
      SWEEP_TIMEOUT_MS,
    );
  });
});
