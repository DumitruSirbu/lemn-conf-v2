// Against the test database, as the provisioning role (probe P7 of ADR 0201), after migration 0060 and the owner's role and grants: what the database guard does to `app_provisioning`, and exactly what the role may do at all. Three connections: the role itself (PROVISIONING_DATABASE_URL), the owner (TEST_DATABASE_URL), who plants and cleans up, and, for the unaffected arm, the application role (DATABASE_URL). Every statement the role sends runs in a transaction that is rolled back, so the role writes nothing; the owner commits only organizations whose slug starts with this file's marker, and removes them, and the rows under them, when it finishes. The file calls no migration runner: 0060 is applied by the owner, by hand, and the arms that need it skip with that reason until it is.
import { randomBytes } from "node:crypto";

import type { Client } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TestContext } from "vitest";

import { openDatabase, openDatabaseSession } from "../src/open-database.js";
import {
  ALLOWED_TEST_DATABASE_NAMES,
  printListedName,
} from "../src/test-database-url.js";
import {
  GUARDED_INSERTS,
  GUARDED_TABLES,
  guardedInsertFor,
} from "./support/provisioning-guard-inserts.js";
import {
  insertOrganization,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import { statementFor } from "./support/tenant-insert-probes.js";
import { tablePrivilegesTheServerKnows } from "./support/table-privileges.js";

const ROLE = "app_provisioning";
const GUARD_FUNCTION =
  "refuse_provisioning_insert_for_an_existing_organization";
const GUARD_TRIGGER = "provisioning_insert_guard";
const MIGRATION_FILE_NAME = "0060_guard_provisioning_inserts.sql";
/** The slug prefix of every organization this file commits: five characters or more, and no `like` wildcard. */
const MARKER = "m23guard";
const LEMNARIA_ORGANIZATION_ID = "2";
const RAISE_EXCEPTION = "P0001";
const INSUFFICIENT_PRIVILEGE = "42501";
const ACCEPTED = "accepted";
const ROW_SECURITY_MESSAGE = /row-level security/;
const GUARD_MESSAGE = /created in this same transaction/;
const SETUP_TIMEOUT_MS = 120_000;
const TEST_TIMEOUT_MS = 90_000;
/** `tgtype` of a row-level, `before`, `insert`-only trigger: the bits 1 (row), 2 (before) and 4 (insert). */
const BEFORE_INSERT_ROW_TRIGGER_TYPE = 7;
const TRIGGER_ENABLED_ON_ORIGIN = "O";

const ownerUrl = process.env["TEST_DATABASE_URL"]?.trim() ?? "";
const roleUrl = process.env["PROVISIONING_DATABASE_URL"]?.trim() ?? "";
const hasLiveDatabase = ownerUrl !== "" && roleUrl !== "";
const hasApplicationRole = Boolean(process.env["DATABASE_URL"]);

if (!hasLiveDatabase) {
  const missing = [
    ownerUrl === "" ? "TEST_DATABASE_URL" : undefined,
    roleUrl === "" ? "PROVISIONING_DATABASE_URL" : undefined,
  ].filter((name): name is string => name !== undefined);
  console.warn(
    `[live-suite skipped] migration 0060's guard as ${ROLE} (probe P7): ${missing.join(" and ")} not set. ` +
      `Nothing here was asserted.`,
  );
}

/**
 * ADR 0201 decision 2, with its dated notes (`password_hash` and `consent_version` left `organization_signups`) and the
 * one addition of M23 W4: `select (xmin)` on `organizations`, which the guard reads. Written out here and never read
 * from the repository or the database, so a grant that is too wide or too narrow fails on a literal. One entry per
 * column and privilege, as `table.column PRIVILEGE`.
 */
const EXPECTED_COLUMN_GRANTS: readonly string[] = [
  ...grants("organizations", "INSERT", ["id", "slug", "kind", "display_name"]),
  ...grants("organizations", "SELECT", ["id", "created_at", "xmin"]),
  ...grants("organization_domains", "INSERT", [
    "host",
    "organization_id",
    "kind",
    "verified_at",
    "is_canonical",
  ]),
  ...grants("accounts", "INSERT", [
    "organization_id",
    "id",
    "email",
    "email_normal_form",
    "email_verified_at",
    "password_hash",
    "role",
    "locale",
    "privacy_notice_version",
  ]),
  ...grants("organization_settings", "INSERT", [
    "organization_id",
    "locales",
    "default_locale",
    "display_name",
    "notification_address",
  ]),
  ...grants("csp_report_cursor", "INSERT", [
    "organization_id",
    "singleton",
    "last_number",
  ]),
  ...grants("catalogue_availability_head", "INSERT", [
    "organization_id",
    "singleton",
    "revision",
  ]),
  ...grants("kitchen_defaults", "INSERT", [
    "organization_id",
    "singleton",
    "revision",
    "defaults",
  ]),
  ...grants("translation_versions", "INSERT", [
    "organization_id",
    "id",
    "sequence_number",
    "texts",
    "reviews",
    "change_count",
  ]),
  ...grants("translation_draft", "INSERT", [
    "organization_id",
    "singleton",
    "revision",
    "changes",
  ]),
  ...grants("price_book_versions", "INSERT", [
    "organization_id",
    "id",
    "sequence_number",
    "label",
    "note",
    "book",
    "change_summary",
    "change_count",
    "published_by_account_id",
  ]),
  ...grants("price_book_draft", "INSERT", [
    "organization_id",
    "singleton",
    "revision",
    "changes",
    "base_version_id",
  ]),
  ...grants("organization_signups", "SELECT", [
    "id",
    "token_hash",
    "slug",
    "display_name",
    "email",
    "email_normal_form",
    "locales",
    "default_locale",
    "expires_at",
    "consumed_at",
    "organization_id",
  ]),
  ...grants("organization_signups", "UPDATE", [
    "consumed_at",
    "organization_id",
    "email",
    "email_normal_form",
  ]),
].sort();

/** The tables the role may insert into: the ten the guard covers, and `organizations`, which has no `organization_id`. */
const EXPECTED_INSERT_TABLES: readonly string[] = [
  "organizations",
  ...GUARDED_TABLES,
].sort();

const COLUMN_PRIVILEGES = ["SELECT", "INSERT", "UPDATE", "REFERENCES"];
const RELATION_KINDS = "('r', 'p', 'v', 'm', 'f')";

function grants(
  table: string,
  privilege: string,
  columns: readonly string[],
): string[] {
  return columns.map((column) => `${table}.${column} ${privilege}`);
}

interface Outcome {
  readonly code: string;
  readonly message: string;
}

describe.skipIf(!hasLiveDatabase)(
  "the guard of migration 0060 and the grants of app_provisioning (test database)",
  () => {
    const ownerDatabase = () => openDatabase(ownerUrl, "TEST_DATABASE_URL");
    const roleDatabase = () => openDatabase(roleUrl);
    const suffix = randomBytes(5).toString("hex");
    let isGuardApplied = false;
    let existingOrganizationId = "";

    beforeAll(async () => {
      await requireTheListedTestDatabase();
      isGuardApplied = await isMigrationRecorded();
      if (!isGuardApplied) return;
      await removeMarkedOrganizations(ownerUrl, MARKER);
      existingOrganizationId = String(
        await insertOrganization(ownerUrl, `${MARKER}${suffix}-existing`),
      );
    }, SETUP_TIMEOUT_MS);

    afterAll(async () => {
      if (!isGuardApplied) return;
      await removeMarkedOrganizations(ownerUrl, MARKER);
    }, SETUP_TIMEOUT_MS);

    function requireGuard(context: TestContext): void {
      context.skip(
        !isGuardApplied,
        `${MIGRATION_FILE_NAME} is not applied to this database (its ledger has no such row): the owner applies it ` +
          `by hand, and this arm runs after`,
      );
    }

    async function requireTheListedTestDatabase(): Promise<void> {
      for (const sql of [ownerDatabase(), roleDatabase()]) {
        const [row] = (await sql.query(
          "select current_database()::text as name",
        )) as { name: string }[];
        const name = row?.name ?? "";
        if (!ALLOWED_TEST_DATABASE_NAMES.includes(name)) {
          throw new Error(
            `Refusing to run: a connection reaches ${printListedName(name, ALLOWED_TEST_DATABASE_NAMES)}, which is ` +
              `not one of ${ALLOWED_TEST_DATABASE_NAMES.join(", ")}. Nothing was written.`,
          );
        }
      }
    }

    async function isMigrationRecorded(): Promise<boolean> {
      const rows = (await ownerDatabase().query(
        "select 1 from schema_migrations where version = 60 and file_name = $1",
        [MIGRATION_FILE_NAME],
      )) as unknown[];
      return rows.length === 1;
    }

    /** One session, one transaction, always rolled back: whatever the work sends, nothing is kept. */
    async function inRolledBackTransaction<Result>(
      url: string,
      work: (client: Client) => Promise<Result>,
    ): Promise<Result> {
      const client = openDatabaseSession(url);
      client.on("error", () => undefined);
      await client.connect();
      try {
        await client.query("begin");
        return await work(client);
      } finally {
        await client.query("rollback").catch(() => undefined);
        await client.end().catch(() => undefined);
      }
    }

    /** How one statement ends, or `accepted`; the statement's own effect is always undone by the savepoint. */
    async function outcomeOf(
      client: Client,
      statement: string,
    ): Promise<Outcome> {
      await client.query("savepoint probe");
      try {
        await client.query(statement);
        return { code: ACCEPTED, message: "" };
      } catch (failure) {
        const { code, message } = failure as { code?: string; message: string };
        return { code: code ?? "no code", message };
      } finally {
        await client.query("rollback to savepoint probe");
      }
    }

    async function setContext(
      client: Client,
      organizationId: string,
    ): Promise<void> {
      await client.query("select set_config('app.org_id', $1, true)", [
        organizationId,
      ]);
    }

    /** The outcome of every guarded table's insert for `organizationId`, in the order of the tables. */
    async function outcomesForEveryTable(
      client: Client,
      organizationId: string,
    ): Promise<Record<string, Outcome>> {
      const outcomes: Record<string, Outcome> = {};
      for (const { table, statement } of GUARDED_INSERTS) {
        outcomes[table] = await outcomeOf(client, statement(organizationId));
      }
      return outcomes;
    }

    /** An organization made by the role itself, as the provisioning batch does, before any savepoint. */
    async function makeOrganization(client: Client): Promise<string> {
      const reply = await client.query<{ id: string }>(
        "select nextval('public.organizations_id_seq')::text as id",
      );
      const id = reply.rows[0]?.id ?? "";
      await client.query(
        "insert into organizations (id, slug, kind, display_name) values ($1::bigint, $2, 'manufacturer', 'Guard test')",
        [id, `${MARKER}${suffix}-${id}`],
      );
      return id;
    }

    function codesOf(
      outcomes: Record<string, Outcome>,
    ): Record<string, string> {
      return Object.fromEntries(
        Object.entries(outcomes).map(([table, { code }]) => [table, code]),
      );
    }

    function everyTable(code: string): Record<string, string> {
      return Object.fromEntries(GUARDED_TABLES.map((table) => [table, code]));
    }

    function messagesOf(outcomes: Record<string, Outcome>): string[] {
      return Object.values(outcomes).map(({ message }) => message);
    }

    describe("the connection and the role's exact grants (need no 0060)", () => {
      it("connects as exactly app_provisioning, a login that bypasses nothing, inherits nothing, belongs to no role, has no member that inherits its grants, and owns nothing", async () => {
        const [session] = (await roleDatabase().query(
          "select current_user::text as current_user, session_user::text as session_user",
        )) as { current_user: string; session_user: string }[];
        const [facts] = (await roleDatabase().query(
          `select r.rolcanlogin, r.rolsuper, r.rolcreaterole, r.rolcreatedb, r.rolbypassrls, r.rolinherit,
              (select count(*) from pg_auth_members m where m.member = r.oid)::int as memberships,
              (select count(*) from pg_auth_members m
               where m.roleid = r.oid and m.inherit_option)::int as inheriting_members,
              ((select count(*) from pg_class where relowner = r.oid)
               + (select count(*) from pg_proc where proowner = r.oid)
               + (select count(*) from pg_namespace where nspowner = r.oid))::int as owned
           from pg_roles r where r.rolname = current_user`,
        )) as Record<string, unknown>[];

        expect(session).toEqual({ current_user: ROLE, session_user: ROLE });
        expect(facts).toEqual({
          rolcanlogin: true,
          rolsuper: false,
          rolcreaterole: false,
          rolcreatedb: false,
          rolbypassrls: false,
          rolinherit: false,
          memberships: 0,
          inheriting_members: 0,
          owned: 0,
        });
      });

      it("holds exactly decision 2's column grants, as itself, system columns included, and none with the grant option", async () => {
        const held = await columnPrivilegesHeld("");
        const heldWithGrantOption =
          await columnPrivilegesHeld(" WITH GRANT OPTION");

        expect(held).toEqual([...EXPECTED_COLUMN_GRANTS]);
        expect(heldWithGrantOption).toEqual([]);
      });

      it("holds no privilege on any whole table, the use of the identity sequence alone, the use of the schema and no create there", async () => {
        const tablePrivileges =
          await tablePrivilegesTheServerKnows(roleDatabase());
        const onTables = (await roleDatabase().query(
          `select c.relname::text || ' ' || p.privilege as held
           from pg_class c cross join unnest($1::text[]) as p (privilege)
           where c.relnamespace = 'public'::regnamespace and c.relkind in ${RELATION_KINDS}
             and has_table_privilege(current_user, c.oid, p.privilege)
           order by 1`,
          [tablePrivileges],
        )) as { held: string }[];
        const onSequences = (await roleDatabase().query(
          `select c.relname::text || ' ' || p.privilege as held
           from pg_class c cross join unnest(array['USAGE', 'SELECT', 'UPDATE']) as p (privilege)
           where c.relnamespace = 'public'::regnamespace and c.relkind = 'S'
             and has_sequence_privilege(current_user, c.oid, p.privilege)
           order by 1`,
        )) as { held: string }[];
        const [schema] = (await roleDatabase().query(
          `select has_schema_privilege(current_user, 'public', 'USAGE') as can_use,
              has_schema_privilege(current_user, 'public', 'CREATE') as can_create,
              has_database_privilege(current_user, current_database(), 'CREATE') as can_create_in_database`,
        )) as Record<string, boolean>[];

        expect(onTables).toEqual([]);
        expect(onSequences).toEqual([{ held: "organizations_id_seq USAGE" }]);
        expect(schema).toEqual({
          can_use: true,
          can_create: false,
          can_create_in_database: false,
        });
      });

      it("may insert into exactly organizations and the ten guarded tables", async () => {
        expect(await tablesTheRoleMayInsertInto()).toEqual([
          ...EXPECTED_INSERT_TABLES,
        ]);
      });

      it(
        "refuses reading, updating and deleting every tenant table for lack of a grant, under no context and under Lemnaria's own",
        async () => {
          const tables = await tenantTablesBesidesTheSignUpTable();

          const [withoutContext, withContext] = await Promise.all([
            probeEveryTable(tables, undefined),
            probeEveryTable(tables, LEMNARIA_ORGANIZATION_ID),
          ]);

          expect(tables).toEqual(expect.arrayContaining([...GUARDED_TABLES]));
          for (const outcomes of [withoutContext, withContext]) {
            expect(Object.keys(outcomes)).toHaveLength(tables.length * 3);
            for (const [probe, outcome] of Object.entries(outcomes)) {
              expect(outcome.code, probe).toBe(INSUFFICIENT_PRIVILEGE);
              expect(outcome.message, probe).toMatch(/permission denied/);
              expect(outcome.message, probe).not.toMatch(ROW_SECURITY_MESSAGE);
              expect(outcome.message, probe).not.toMatch(GUARD_MESSAGE);
            }
          }
        },
        TEST_TIMEOUT_MS,
      );

      /** Every table of `public` with an `organization_id`, but the platform's sign-up table, whose grants are read apart. */
      async function tenantTablesBesidesTheSignUpTable(): Promise<string[]> {
        const rows = (await roleDatabase().query(
          `select c.relname::text as name
           from pg_class c
           join pg_attribute a on a.attrelid = c.oid and a.attname = 'organization_id'
             and a.attnum > 0 and not a.attisdropped
           where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
             and c.relname <> 'organization_signups'`,
        )) as { name: string }[];
        return rows.map(({ name }) => name).sort();
      }

      /** A read, an update and a delete of each table that match no row, so a grant that wrongly exists changes nothing. */
      async function probeEveryTable(
        tables: readonly string[],
        organizationId: string | undefined,
      ): Promise<Record<string, Outcome>> {
        return inRolledBackTransaction(roleUrl, async (role) => {
          if (organizationId !== undefined)
            await setContext(role, organizationId);
          const outcomes: Record<string, Outcome> = {};
          for (const table of tables) {
            for (const [verb, statement] of [
              ["select", `select 1 from ${table} where false`],
              [
                "update",
                `update ${table} set organization_id = organization_id where false`,
              ],
              ["delete", `delete from ${table} where false`],
            ] as const) {
              outcomes[`${verb} ${table}`] = await outcomeOf(role, statement);
            }
          }
          return outcomes;
        });
      }

      async function columnPrivilegesHeld(suffixOfPrivilege: string) {
        const rows = (await roleDatabase().query(
          `select c.relname::text || '.' || a.attname::text || ' ' || p.privilege as held
           from pg_class c
           join pg_attribute a on a.attrelid = c.oid and a.attnum <> 0 and not a.attisdropped
           cross join unnest($1::text[]) as p (privilege)
           where c.relnamespace = 'public'::regnamespace and c.relkind in ${RELATION_KINDS}
             and has_column_privilege(current_user, c.oid, a.attnum, p.privilege || $2::text)
           order by 1`,
          [COLUMN_PRIVILEGES, suffixOfPrivilege],
        )) as { held: string }[];
        return rows.map(({ held }) => held).sort();
      }

      async function tablesTheRoleMayInsertInto(): Promise<string[]> {
        const rows = (await roleDatabase().query(
          `select c.relname::text as name from pg_class c
           where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
             and has_any_column_privilege(current_user, c.oid, 'INSERT')
           order by 1`,
        )) as { name: string }[];
        return rows.map(({ name }) => name).sort();
      }

      it("carries the guard on exactly the tables it may insert into, minus organizations, enabled, and nothing else", async (context) => {
        requireGuard(context);

        const triggers = (await ownerDatabase().query(
          `select c.relname::text as table_name, t.tgname::text as trigger_name, t.tgenabled::text as enabled,
              t.tgtype::int as type, p.proname::text as function_name, p.pronamespace::regnamespace::text as schema
           from pg_trigger t
           join pg_class c on c.oid = t.tgrelid
           join pg_proc p on p.oid = t.tgfoid
           where not t.tgisinternal
           order by 1`,
        )) as Record<string, unknown>[];
        const insertTables = (await tablesTheRoleMayInsertInto()).filter(
          (table) => table !== "organizations",
        );

        const guardedTables = triggers
          .map((row) => String(row["table_name"]))
          .sort();

        expect(guardedTables).toEqual([...GUARDED_TABLES].sort());
        expect(guardedTables).toEqual(insertTables);
        for (const row of triggers) {
          expect(row).toMatchObject({
            trigger_name: GUARD_TRIGGER,
            enabled: TRIGGER_ENABLED_ON_ORIGIN,
            type: BEFORE_INSERT_ROW_TRIGGER_TYPE,
            function_name: GUARD_FUNCTION,
            schema: "public",
          });
        }
      });

      it("defines the guard as a security invoker function with an empty search path", async (context) => {
        requireGuard(context);

        const functions = (await ownerDatabase().query(
          `select p.prosecdef, p.proconfig, p.prorettype::regtype::text as returns
           from pg_proc p where p.proname = $1 and p.pronamespace = 'public'::regnamespace`,
          [GUARD_FUNCTION],
        )) as Record<string, unknown>[];

        expect(functions).toEqual([
          {
            prosecdef: false,
            proconfig: ['search_path=""'],
            returns: "trigger",
          },
        ]);
      });
    });

    describe("an organization that already exists is refused, by the guard", () => {
      it(
        "refuses every guarded table for the planted organization and for Lemnaria's own, under its own context",
        async (context) => {
          requireGuard(context);

          const outcomes = await inRolledBackTransaction(
            roleUrl,
            async (role) => {
              const planted = await withContext(role, existingOrganizationId);
              const lemnaria = await withContext(
                role,
                LEMNARIA_ORGANIZATION_ID,
              );
              return { planted, lemnaria };
            },
          );

          expect(codesOf(outcomes.planted)).toEqual(
            everyTable(RAISE_EXCEPTION),
          );
          expect(codesOf(outcomes.lemnaria)).toEqual(
            everyTable(RAISE_EXCEPTION),
          );
          for (const message of [
            ...messagesOf(outcomes.planted),
            ...messagesOf(outcomes.lemnaria),
          ]) {
            expect(message).toMatch(GUARD_MESSAGE);
            expect(message).not.toContain("guard-");
          }
        },
        TEST_TIMEOUT_MS,
      );

      it(
        "refuses a null organization_id, which finds no organization at all",
        async (context) => {
          requireGuard(context);

          const outcomes = await inRolledBackTransaction(roleUrl, (role) =>
            outcomesForEveryTable(role, "null"),
          );

          expect(codesOf(outcomes)).toEqual(everyTable(RAISE_EXCEPTION));
        },
        TEST_TIMEOUT_MS,
      );

      async function withContext(
        role: Client,
        organizationId: string,
      ): Promise<Record<string, Outcome>> {
        await setContext(role, organizationId);
        return outcomesForEveryTable(role, organizationId);
      }
    });

    describe("an organization made in the same transaction is let through, and row security still decides the context", () => {
      it(
        "accepts all ten seeds, in order, for an organization the role has just made, under its own context",
        async (context) => {
          requireGuard(context);

          const outcomes = await inRolledBackTransaction(
            roleUrl,
            async (role) => {
              const id = await makeOrganization(role);
              await setContext(role, id);
              return outcomesInOrder(role, id);
            },
          );

          expect(codesOf(outcomes)).toEqual(everyTable(ACCEPTED));
        },
        TEST_TIMEOUT_MS,
      );

      it(
        "refuses nine of them by row security when the context is another organization's, and the host map, which has none, accepts",
        async (context) => {
          requireGuard(context);

          const outcomes = await inRolledBackTransaction(
            roleUrl,
            async (role) => {
              const id = await makeOrganization(role);
              await setContext(role, existingOrganizationId);
              return outcomesForEveryTable(role, id);
            },
          );

          expectRowSecurityOnEveryTableButTheHostMap(outcomes);
        },
        TEST_TIMEOUT_MS,
      );

      it(
        "refuses the same nine when the transaction names no context at all",
        async (context) => {
          requireGuard(context);

          const outcomes = await inRolledBackTransaction(
            roleUrl,
            async (role) => {
              const id = await makeOrganization(role);
              return outcomesForEveryTable(role, id);
            },
          );

          expectRowSecurityOnEveryTableButTheHostMap(outcomes);
        },
        TEST_TIMEOUT_MS,
      );

      /** Each seed in turn, kept: a later one names the account and the version an earlier one made. */
      async function outcomesInOrder(
        role: Client,
        organizationId: string,
      ): Promise<Record<string, Outcome>> {
        const outcomes: Record<string, Outcome> = {};
        for (const { table, statement } of GUARDED_INSERTS) {
          outcomes[table] = await keptOutcomeOf(
            role,
            statement(organizationId),
          );
        }
        return outcomes;
      }

      async function keptOutcomeOf(
        role: Client,
        statement: string,
      ): Promise<Outcome> {
        try {
          await role.query(statement);
          return { code: ACCEPTED, message: "" };
        } catch (failure) {
          const { code, message } = failure as {
            code?: string;
            message: string;
          };
          throw new Error(`${code ?? "no code"}: ${message}`);
        }
      }

      function expectRowSecurityOnEveryTableButTheHostMap(
        outcomes: Record<string, Outcome>,
      ): void {
        const { organization_domains: hostMap, ...policed } = outcomes;

        expect(hostMap?.code).toBe(ACCEPTED);
        expect(Object.keys(policed)).toHaveLength(9);
        for (const outcome of Object.values(policed)) {
          expect(outcome.code).toBe(INSUFFICIENT_PRIVILEGE);
          expect(outcome.message).toMatch(ROW_SECURITY_MESSAGE);
          expect(outcome.message).not.toMatch(GUARD_MESSAGE);
        }
      }
    });

    describe("an organization committed at the instant of this transaction is refused, because only xmin tells the transactions apart", () => {
      it(
        "refuses every guarded table for an organization the owner committed with exactly this transaction's now()",
        async (context) => {
          requireGuard(context);

          const { facts, outcomes } = await inRolledBackTransaction(
            roleUrl,
            async (role) => {
              const reply = await role.query<{ instant: string }>(
                "select now()::text as instant",
              );
              const id = await commitOrganizationAt(
                reply.rows[0]?.instant ?? "",
              );
              const read = await role.query(
                `select (created_at = now()) as is_the_same_instant,
                    (xmin = pg_current_xact_id()::xid) as is_written_by_this_transaction
                 from organizations where id = $1::bigint`,
                [id],
              );
              await setContext(role, id);
              return {
                facts: read.rows,
                outcomes: await outcomesForEveryTable(role, id),
              };
            },
          );

          // A guard that compared only `created_at` with `now()` would pass every one of these: the first fact is
          // true. The second is false, and it is what the refusal rests on.
          expect(facts).toEqual([
            {
              is_the_same_instant: true,
              is_written_by_this_transaction: false,
            },
          ]);
          expect(codesOf(outcomes)).toEqual(everyTable(RAISE_EXCEPTION));
        },
        TEST_TIMEOUT_MS,
      );

      /** The owner's own commit, from another connection, of an organization whose `created_at` is `instant` as text:
       *  text and not a `Date`, which would lose the microseconds. */
      async function commitOrganizationAt(instant: string): Promise<string> {
        const [row] = (await ownerDatabase().query(
          `insert into organizations (slug, kind, display_name, created_at)
           values ($1, 'manufacturer', 'Guard test', $2::timestamptz) returning id::text as id`,
          [`${MARKER}${suffix}-instant`, instant],
        )) as { id: string }[];
        return row?.id ?? "";
      }
    });

    describe("every other role is unaffected", () => {
      it(
        "lets the owner insert a seed for an existing organization",
        async (context) => {
          requireGuard(context);

          const outcome = await inRolledBackTransaction(ownerUrl, (owner) =>
            outcomeOf(
              owner,
              guardedInsertFor("csp_report_cursor", existingOrganizationId),
            ),
          );

          expect(outcome.code).toBe(ACCEPTED);
        },
        TEST_TIMEOUT_MS,
      );

      it.skipIf(!hasApplicationRole)(
        "lets the application role insert an account for an existing organization, under its own context",
        async (context) => {
          requireGuard(context);
          const applicationUrl = process.env["DATABASE_URL"]?.trim() ?? "";

          const { who, outcome } = await inRolledBackTransaction(
            applicationUrl,
            async (application) => {
              await setContext(application, existingOrganizationId);
              const reply = await application.query<{ name: string }>(
                "select current_user::text as name",
              );
              return {
                who: reply.rows[0]?.name,
                outcome: await outcomeOf(
                  application,
                  statementFor("accounts", existingOrganizationId),
                ),
              };
            },
          );

          expect(who).not.toBe(ROLE);
          expect(outcome.code).toBe(ACCEPTED);
        },
        TEST_TIMEOUT_MS,
      );
    });
  },
);
