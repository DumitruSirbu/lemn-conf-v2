// Adversarial QA of migration 0060 (ADR 0201 decision 5) against the test database, as someone who holds the provisioning
// role's credential and tries to put a row into an organization that already exists. It skips until the owner has applied
// 0060 by hand, and calls no migration runner. Every statement the role sends runs in a transaction that is rolled back,
// and the owner's only commit is the one planted organization of this file's marker, removed when the file ends.
// What the existing live file leaves open, and this one closes: an organization the role has just made is in the same
// transaction as an attack on another (the guard must still refuse it), a seed that was silently skipped (the trigger
// returning null) looks accepted unless the row count is read, the guard must answer before row security whatever the
// context, and `created_at` earns its place only when an organization carries this transaction's id and an old time.
import { randomBytes } from "node:crypto";

import type { Client } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TestContext } from "vitest";

import { readMigrationFiles } from "../src/migration-files.js";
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
import { statementFor } from "./support/tenant-insert-probes.js";
import {
  insertOrganization,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";

const ROLE = "app_provisioning";
const MIGRATION_FILE_NAME = "0060_guard_provisioning_inserts.sql";
const GUARD_TRIGGER = "provisioning_insert_guard";
const MARKER = "m23qaguard";
const LEMNARIA_ORGANIZATION_ID = "2";
const ACCEPTED = "accepted";
const REFUSED_BY_THE_GUARD = "P0001";
const REFUSED_BY_PRIVILEGE_OR_POLICY = "42501";
const GUARD_MESSAGE = /created in this same transaction/;
const SETUP_TIMEOUT_MS = 120_000;
const TEST_TIMEOUT_MS = 90_000;

const ownerUrl = process.env["TEST_DATABASE_URL"]?.trim() ?? "";
const roleUrl = process.env["PROVISIONING_DATABASE_URL"]?.trim() ?? "";
const applicationUrl = process.env["DATABASE_URL"]?.trim() ?? "";
const hasApplicationRole = Boolean(process.env["DATABASE_URL"]);
const hasLiveDatabase = ownerUrl !== "" && roleUrl !== "";

if (!hasLiveDatabase) {
  console.warn(
    `[live-suite skipped] QA of migration 0060's guard as ${ROLE}: TEST_DATABASE_URL or PROVISIONING_DATABASE_URL not ` +
      `set. Nothing here was asserted.`,
  );
}

interface Outcome {
  readonly code: string;
  readonly message: string;
  readonly rowCount: number;
}

describe.skipIf(!hasLiveDatabase)(
  "adversarial QA of 0060's guard as app_provisioning (test database)",
  () => {
    const ownerDatabase = () => openDatabase(ownerUrl, "TEST_DATABASE_URL");
    const suffix = randomBytes(5).toString("hex");
    let isGuardApplied = false;
    let plantedOrganizationId = "";

    beforeAll(async () => {
      const urlsToCheck = hasApplicationRole
        ? [ownerUrl, roleUrl, applicationUrl]
        : [ownerUrl, roleUrl];
      for (const url of urlsToCheck) {
        const [row] = (await openDatabase(url).query(
          "select current_database()::text as name",
        )) as { name: string }[];
        if (!ALLOWED_TEST_DATABASE_NAMES.includes(row?.name ?? "")) {
          throw new Error(
            `Refusing to run: a connection reaches ${printListedName(row?.name ?? "", ALLOWED_TEST_DATABASE_NAMES)}. Nothing was written.`,
          );
        }
      }
      const recorded = (await ownerDatabase().query(
        "select 1 from schema_migrations where version = 60 and file_name = $1",
        [MIGRATION_FILE_NAME],
      )) as unknown[];
      isGuardApplied = recorded.length === 1;
      if (!isGuardApplied) return;
      await removeMarkedOrganizations(ownerUrl, MARKER);
      plantedOrganizationId = String(
        await insertOrganization(ownerUrl, `${MARKER}${suffix}-planted`),
      );
    }, SETUP_TIMEOUT_MS);

    afterAll(async () => {
      if (!isGuardApplied) return;
      await removeMarkedOrganizations(ownerUrl, MARKER);
    }, SETUP_TIMEOUT_MS);

    function requireGuard(context: TestContext): void {
      context.skip(
        !isGuardApplied,
        `${MIGRATION_FILE_NAME} is not applied to this database: the owner applies it by hand, and this arm runs after`,
      );
    }

    async function inRolledBackTransaction<Result>(
      url: string,
      work: (client: Client) => Promise<Result>,
    ): Promise<Result> {
      const client = openDatabaseSession(url);
      client.on("error", () => undefined);
      await client.connect();
      try {
        await client.query("begin");
        await client.query("set local lock_timeout = '10s'");
        return await work(client);
      } finally {
        await client.query("rollback").catch(() => undefined);
        await client.end().catch(() => undefined);
      }
    }

    let savepointCounter = 0;

    /** How one statement ends and how many rows it wrote; its own effect is always undone by a savepoint. */
    async function outcomeOf(
      client: Client,
      statement: string,
    ): Promise<Outcome> {
      const savepoint = `attack_${String(++savepointCounter)}`;
      await client.query(`savepoint ${savepoint}`);
      try {
        const reply = await client.query(statement);
        return { code: ACCEPTED, message: "", rowCount: reply.rowCount ?? 0 };
      } catch (failure) {
        const { code, message } = failure as { code?: string; message: string };
        return { code: code ?? "no code", message, rowCount: 0 };
      } finally {
        await client.query(`rollback to savepoint ${savepoint}`);
      }
    }

    /** How a statement that must stand ends: kept, as a later seed names what an earlier one made. */
    async function keptOutcomeOf(
      client: Client,
      statement: string,
    ): Promise<Outcome> {
      try {
        const reply = await client.query(statement);
        return { code: ACCEPTED, message: "", rowCount: reply.rowCount ?? 0 };
      } catch (failure) {
        const { code, message } = failure as { code?: string; message: string };
        return { code: code ?? "no code", message, rowCount: 0 };
      }
    }

    async function setContext(client: Client, organizationId: string) {
      await client.query("select set_config('app.org_id', $1, true)", [
        organizationId,
      ]);
    }

    /** An organization made by the role, as the provisioning batch makes it: flat, before any savepoint. */
    async function makeOrganization(client: Client): Promise<string> {
      const reply = await client.query<{ id: string }>(
        "select nextval('public.organizations_id_seq')::text as id",
      );
      const id = reply.rows[0]?.id ?? "";
      await client.query(
        "insert into organizations (id, slug, kind, display_name) values ($1::bigint, $2, 'manufacturer', 'Guard QA')",
        [id, `${MARKER}${suffix}-${id}`],
      );
      return id;
    }

    async function codesForEveryTable(
      client: Client,
      organizationId: string,
    ): Promise<Record<string, string>> {
      const codes: Record<string, string> = {};
      for (const { table, statement } of GUARDED_INSERTS) {
        codes[table] = (
          await outcomeOf(client, statement(organizationId))
        ).code;
      }
      return codes;
    }

    function everyTable(code: string): Record<string, string> {
      return Object.fromEntries(GUARDED_TABLES.map((table) => [table, code]));
    }

    const domainInsert = (host: string, organizationId: string | number) =>
      `insert into organization_domains (host, organization_id, kind, is_canonical) values ` +
      `('${host}.qa.test', ${String(organizationId)}, 'subdomain', false)`;

    describe("an organization the role has just made does not open the door to another", () => {
      for (const target of [
        "Lemnaria's organization",
        "a committed organization",
      ]) {
        it(
          `refuses every guarded table for ${target}, under its own context, the new one's, another's and none`,
          async (context) => {
            requireGuard(context);
            const targetId =
              target === "Lemnaria's organization"
                ? LEMNARIA_ORGANIZATION_ID
                : plantedOrganizationId;

            const outcomes = await inRolledBackTransaction(
              roleUrl,
              async (role) => {
                const made = await makeOrganization(role);
                const codes: Record<string, Record<string, string>> = {};
                for (const [label, contextValue] of [
                  ["its own", targetId],
                  ["the new one's", made],
                  ["another's", targetId === "1" ? "2" : "1"],
                  ["none", ""],
                ] as const) {
                  await setContext(role, contextValue);
                  codes[label] = await codesForEveryTable(role, targetId);
                }
                return codes;
              },
            );

            for (const [label, codes] of Object.entries(outcomes)) {
              expect(codes, label).toEqual(everyTable(REFUSED_BY_THE_GUARD));
            }
          },
          TEST_TIMEOUT_MS,
        );
      }

      it(
        "refuses the organizations on either side of the new id, which a guard that only asked whether some organization was new would let through",
        async (context) => {
          requireGuard(context);

          const outcomes = await inRolledBackTransaction(
            roleUrl,
            async (role) => {
              const made = Number(await makeOrganization(role));
              await setContext(role, String(made));
              const below = await outcomeOf(
                role,
                guardedInsertFor("accounts", String(made - 1)),
              );
              const above = await outcomeOf(
                role,
                guardedInsertFor("accounts", String(made + 1)),
              );
              return [below, above];
            },
          );

          expect(outcomes.map(({ code }) => code)).toEqual([
            REFUSED_BY_THE_GUARD,
            REFUSED_BY_THE_GUARD,
          ]);
        },
        TEST_TIMEOUT_MS,
      );

      it(
        "refuses a multi-row insert and an insert-select that mix the new organization with Lemnaria's, whichever row comes first, and accepts two rows of the new one",
        async (context) => {
          requireGuard(context);

          const outcomes = await inRolledBackTransaction(
            roleUrl,
            async (role) => {
              const made = await makeOrganization(role);
              await setContext(role, made);
              const values = (host: string, id: string) =>
                `('${host}.qa.test', ${id}, 'subdomain', false)`;
              const prefix =
                "insert into organization_domains (host, organization_id, kind, is_canonical) values ";
              return {
                newFirst: await outcomeOf(
                  role,
                  prefix +
                    `${values("a1", made)}, ${values("a2", LEMNARIA_ORGANIZATION_ID)}`,
                ),
                newLast: await outcomeOf(
                  role,
                  prefix +
                    `${values("b1", LEMNARIA_ORGANIZATION_ID)}, ${values("b2", made)}`,
                ),
                insertSelect: await outcomeOf(
                  role,
                  `insert into organization_domains (host, organization_id, kind, is_canonical) ` +
                    `select 'c' || i || '.qa.test', case when i = 1 then ${made} else ${LEMNARIA_ORGANIZATION_ID} end, 'subdomain', false ` +
                    `from generate_series(1, 2) as i`,
                ),
                both: await outcomeOf(
                  role,
                  prefix + `${values("d1", made)}, ${values("d2", made)}`,
                ),
              };
            },
          );

          expect(outcomes.newFirst.code).toBe(REFUSED_BY_THE_GUARD);
          expect(outcomes.newLast.code).toBe(REFUSED_BY_THE_GUARD);
          expect(outcomes.insertSelect.code).toBe(REFUSED_BY_THE_GUARD);
          expect(outcomes.both).toMatchObject({ code: ACCEPTED, rowCount: 2 });
        },
        TEST_TIMEOUT_MS,
      );

      it(
        "refuses the same row sent as a conflict-tolerant insert, a merge, an insert through a temporary view, a DO block and a prepared statement",
        async (context) => {
          requireGuard(context);

          const outcomes = await inRolledBackTransaction(
            roleUrl,
            async (role) => {
              await makeOrganization(role);
              await setContext(role, LEMNARIA_ORGANIZATION_ID);
              await role.query(
                "create temp view qa_domains as select host, organization_id, kind, is_canonical from public.organization_domains",
              );
              await role.query(
                `prepare qa_prepared as ${domainInsert("e5", LEMNARIA_ORGANIZATION_ID)}`,
              );
              return {
                onConflictDoNothing: await outcomeOf(
                  role,
                  `${domainInsert("e1", LEMNARIA_ORGANIZATION_ID)} on conflict do nothing`,
                ),
                onConflictOnExistingKey: await outcomeOf(
                  role,
                  `${guardedInsertFor("csp_report_cursor", LEMNARIA_ORGANIZATION_ID)} on conflict do nothing`,
                ),
                merge: await outcomeOf(
                  role,
                  `merge into organization_domains as target using (select 'e2.qa.test'::text as host) as source on false ` +
                    `when not matched then insert (host, organization_id, kind, is_canonical) ` +
                    `values (source.host, ${LEMNARIA_ORGANIZATION_ID}, 'subdomain', false)`,
                ),
                temporaryView: await outcomeOf(
                  role,
                  `insert into qa_domains (host, organization_id, kind, is_canonical) values ` +
                    `('e3.qa.test', ${LEMNARIA_ORGANIZATION_ID}, 'subdomain', false)`,
                ),
                doBlock: await outcomeOf(
                  role,
                  `do $$ begin ${domainInsert("e4", LEMNARIA_ORGANIZATION_ID)}; end $$`,
                ),
                prepared: await outcomeOf(role, "execute qa_prepared"),
              };
            },
          );

          for (const [way, outcome] of Object.entries(outcomes)) {
            expect(outcome.code, way).toBe(REFUSED_BY_THE_GUARD);
            expect(outcome.message, way).toMatch(GUARD_MESSAGE);
          }
        },
        TEST_TIMEOUT_MS,
      );

      it(
        "refuses a row for Lemnaria that rides in the same statement as the creation of the new organization",
        async (context) => {
          requireGuard(context);

          const outcome = await inRolledBackTransaction(
            roleUrl,
            async (role) => {
              const reply = await role.query<{ id: string }>(
                "select nextval('public.organizations_id_seq')::text as id",
              );
              const id = reply.rows[0]?.id ?? "";
              await setContext(role, LEMNARIA_ORGANIZATION_ID);
              return outcomeOf(
                role,
                `with made as (insert into organizations (id, slug, kind, display_name) ` +
                  `values (${id}, '${MARKER}${suffix}-cte-${id}', 'manufacturer', 'Guard QA') returning id) ` +
                  `insert into csp_report_cursor (organization_id, singleton, last_number) ` +
                  `select ${LEMNARIA_ORGANIZATION_ID}, true, 0 from made`,
              );
            },
          );

          expect(outcome.code).toBe(REFUSED_BY_THE_GUARD);
        },
        TEST_TIMEOUT_MS,
      );
    });

    describe("the guard answers first, whatever the context", () => {
      it(
        "gives P0001 and never a row security refusal for an existing organization under another context or none",
        async (context) => {
          requireGuard(context);

          const outcomes = await inRolledBackTransaction(
            roleUrl,
            async (role) => {
              const codes: Record<string, Record<string, string>> = {};
              for (const target of [
                LEMNARIA_ORGANIZATION_ID,
                plantedOrganizationId,
              ]) {
                for (const [label, contextValue] of [
                  ["another's", target === "1" ? "2" : "1"],
                  ["none", ""],
                ] as const) {
                  await setContext(role, contextValue);
                  codes[`${target} under ${label}`] = await codesForEveryTable(
                    role,
                    target,
                  );
                }
              }
              return codes;
            },
          );

          for (const [label, codes] of Object.entries(outcomes)) {
            expect(codes, label).toEqual(everyTable(REFUSED_BY_THE_GUARD));
          }
        },
        TEST_TIMEOUT_MS,
      );
    });

    describe("a seed that the guard lets through really writes its row", () => {
      it(
        "writes exactly one row for each of the ten seeds of an organization the role has made, and the role's own savepoint after the organization does not change that",
        async (context) => {
          requireGuard(context);

          const counts = await inRolledBackTransaction(
            roleUrl,
            async (role) => {
              const made = await makeOrganization(role);
              await setContext(role, made);
              const written: Record<string, number> = {};
              await role.query("savepoint after_the_organization");
              for (const { table, statement } of GUARDED_INSERTS) {
                written[table] = (
                  await keptOutcomeOf(role, statement(made))
                ).rowCount;
              }
              return written;
            },
          );

          expect(counts).toEqual(
            Object.fromEntries(GUARDED_TABLES.map((table) => [table, 1])),
          );
        },
        TEST_TIMEOUT_MS,
      );

      it(
        "leaves the owner's seed for an existing organization written, not silently skipped, and leaves the organization-wide row count where the owner put it",
        async (context) => {
          requireGuard(context);

          const { outcome, stored } = await inRolledBackTransaction(
            ownerUrl,
            async (owner) => {
              const written = await keptOutcomeOf(
                owner,
                guardedInsertFor("csp_report_cursor", plantedOrganizationId),
              );
              const counted = await owner.query<{ total: string }>(
                "select count(*)::text as total from csp_report_cursor where organization_id = $1::bigint",
                [plantedOrganizationId],
              );
              return { outcome: written, stored: counted.rows[0]?.total };
            },
          );

          expect(outcome).toMatchObject({ code: ACCEPTED, rowCount: 1 });
          expect(stored).toBe("1");
        },
        TEST_TIMEOUT_MS,
      );

      it.skipIf(!hasApplicationRole)(
        "leaves the application role's insert of an account for an existing organization written",
        async (context) => {
          requireGuard(context);

          const outcome = await inRolledBackTransaction(
            applicationUrl,
            async (application) => {
              await setContext(application, plantedOrganizationId);
              return keptOutcomeOf(
                application,
                statementFor("accounts", plantedOrganizationId),
              );
            },
          );

          expect(outcome).toMatchObject({ code: ACCEPTED, rowCount: 1 });
        },
        TEST_TIMEOUT_MS,
      );
    });

    describe("what counts as the same transaction", () => {
      it(
        "accepts rows sent inside a savepoint when the organization was made before it, and refuses rows of an organization made inside a released one",
        async (context) => {
          requireGuard(context);

          const outcomes = await inRolledBackTransaction(
            roleUrl,
            async (role) => {
              const flat = await makeOrganization(role);
              await setContext(role, flat);
              await role.query("savepoint inner_one");
              const childOfFlat = await outcomeOf(
                role,
                guardedInsertFor("csp_report_cursor", flat),
              );
              await role.query("release savepoint inner_one");
              await role.query("savepoint made_inside");
              const inside = await makeOrganization(role);
              await role.query("release savepoint made_inside");
              await setContext(role, inside);
              const childOfInside = await outcomeOf(
                role,
                guardedInsertFor("csp_report_cursor", inside),
              );
              return { childOfFlat, childOfInside };
            },
          );

          expect(outcomes.childOfFlat).toMatchObject({
            code: ACCEPTED,
            rowCount: 1,
          });
          expect(outcomes.childOfInside.code).toBe(REFUSED_BY_THE_GUARD);
        },
        TEST_TIMEOUT_MS,
      );

      it(
        "refuses a row for an organization that carries this transaction's id and an old created_at, which only the created_at condition tells from one made here",
        async (context) => {
          requireGuard(context);

          const outcome = await inOwnerTransactionAsTheRole(
            context,
            async (session) => {
              await session.query("reset role");
              const reply = await session.query<{ id: string }>(
                `insert into organizations (id, slug, kind, display_name, created_at)
                 values (nextval('public.organizations_id_seq'), $1, 'manufacturer', 'Guard QA', now() - interval '1 day')
                 returning id::text as id`,
                [`${MARKER}${suffix}-old`],
              );
              const id = reply.rows[0]?.id ?? "";
              await session.query(`set local role ${ROLE}`);
              await setContext(session, id);
              return outcomeOf(
                session,
                guardedInsertFor("csp_report_cursor", id),
              );
            },
          );

          expect(outcome?.code).toBe(REFUSED_BY_THE_GUARD);
        },
        TEST_TIMEOUT_MS,
      );

      it(
        "still refuses Lemnaria after a pending sign-up has been pointed at it, and the key-share lock of that foreign key leaves Lemnaria's xmin as it was",
        async (context) => {
          requireGuard(context);

          const outcome = await inOwnerTransactionAsTheRole(
            context,
            async (session) => {
              await session.query("reset role");
              const before = await xminOfLemnaria(session);
              await session.query(
                `insert into organization_signups (id, token_hash, slug, display_name, email, email_normal_form, locales, default_locale, expires_at)
                 values ($1, $2, $3, 'Guard QA', 'qa@example.test', 'qa@example.test', '{ro}', 'ro', now() + interval '1 hour')`,
                [`qa60${suffix}`, "c".repeat(64), `${MARKER}${suffix}-signup`],
              );
              await session.query(`set local role ${ROLE}`);
              await session.query(
                `update organization_signups set consumed_at = now(), organization_id = ${LEMNARIA_ORGANIZATION_ID},
                   email = null, email_normal_form = null where id = $1`,
                [`qa60${suffix}`],
              );
              const after = await xminOfLemnaria(session);
              await setContext(session, LEMNARIA_ORGANIZATION_ID);
              const codes = await codesForEveryTable(
                session,
                LEMNARIA_ORGANIZATION_ID,
              );
              return {
                hasSameXmin: before !== undefined && before === after,
                codes,
              };
            },
          );

          expect(outcome).toEqual({
            hasSameXmin: true,
            codes: everyTable(REFUSED_BY_THE_GUARD),
          });
        },
        TEST_TIMEOUT_MS,
      );

      async function xminOfLemnaria(
        session: Client,
      ): Promise<string | undefined> {
        const { rows } = await session.query<{ xmin: string }>(
          `select xmin::text as xmin from organizations where id = ${LEMNARIA_ORGANIZATION_ID}`,
        );
        return rows[0]?.xmin;
      }

      /** The owner's own session in one rolled-back transaction, switched to the role; skips where it may not be. */
      async function inOwnerTransactionAsTheRole<Result>(
        context: TestContext,
        work: (session: Client) => Promise<Result>,
      ): Promise<Result | undefined> {
        return inRolledBackTransaction(ownerUrl, async (session) => {
          try {
            await session.query(
              `grant ${ROLE} to current_user with set true, inherit false`,
            );
          } catch {
            context.skip(
              true,
              "the owner may not grant itself the right to SET ROLE app_provisioning here",
            );
            return undefined;
          }
          await session.query(`set local role ${ROLE}`);
          return work(session);
        });
      }
    });

    describe("the role cannot take the guard apart", () => {
      it(
        "is refused by privilege for every way of disabling, dropping, replacing or reconfiguring the trigger and its function, and of becoming another role",
        async (context) => {
          requireGuard(context);

          const attacks = [
            `alter table public.accounts disable trigger ${GUARD_TRIGGER}`,
            "alter table public.accounts disable trigger all",
            "alter table public.accounts disable trigger user",
            `alter table public.organization_domains enable replica trigger ${GUARD_TRIGGER}`,
            `drop trigger ${GUARD_TRIGGER} on public.accounts`,
            "drop function public.refuse_provisioning_insert_for_an_existing_organization() cascade",
            "create or replace function public.refuse_provisioning_insert_for_an_existing_organization() returns trigger language plpgsql as $$ begin return new; end $$",
            "alter function public.refuse_provisioning_insert_for_an_existing_organization() security definer",
            "alter function public.refuse_provisioning_insert_for_an_existing_organization() set search_path = pg_temp",
            `create or replace trigger ${GUARD_TRIGGER} before insert on public.accounts for each row execute function pg_catalog.suppress_redundant_updates_trigger()`,
            "alter table public.accounts disable row level security",
            "create function public.qa_shadow() returns int language sql as 'select 1'",
            "set session_replication_role = replica",
            "set session authorization postgres",
            "set role neon_superuser",
            "alter role app_provisioning bypassrls",
          ];

          const outcomes = await inRolledBackTransaction(
            roleUrl,
            async (role) => {
              const results: Record<string, Outcome> = {};
              for (const attack of attacks) {
                results[attack] = await outcomeOf(role, attack);
              }
              return results;
            },
          );

          for (const [attack, outcome] of Object.entries(outcomes)) {
            expect(outcome.code, attack).not.toBe(ACCEPTED);
            expect(outcome.message, attack).not.toMatch(GUARD_MESSAGE);
          }
          for (const attack of attacks.filter(
            (text) => !/set role|session authorization/.test(text),
          )) {
            expect(outcomes[attack]?.code, attack).toBe(
              REFUSED_BY_PRIVILEGE_OR_POLICY,
            );
          }
        },
        TEST_TIMEOUT_MS,
      );

      it(
        "changes nothing when the file's text is applied again inside a transaction, and brings back a trigger that had been disabled",
        async (context) => {
          requireGuard(context);
          const guardText =
            readMigrationFiles().find(
              (file) => file.fileName === MIGRATION_FILE_NAME,
            )?.sql ?? "";

          const { before, afterReapply } = await inRolledBackTransaction(
            ownerUrl,
            async (owner) => {
              const catalogue = async () =>
                (
                  await owner.query<{ state: string }>(
                    `select string_agg(c.relname || ':' || t.tgenabled::text || ':' || t.tgtype::text || ':' || t.oid::text, ',' order by c.relname) as state
                     from pg_trigger t join pg_class c on c.oid = t.tgrelid where not t.tgisinternal`,
                  )
                ).rows[0]?.state ?? "";
              const functionState = async () =>
                (
                  await owner.query<{ state: string }>(
                    `select p.oid::text || ':' || p.prosecdef::text || ':' || coalesce(p.proconfig::text, '') || ':' || md5(p.prosrc) as state
                     from pg_proc p where p.proname = 'refuse_provisioning_insert_for_an_existing_organization'`,
                  )
                ).rows[0]?.state ?? "";
              const stateBefore = `${await catalogue()}|${await functionState()}`;
              await owner.query(
                `alter table public.accounts disable trigger ${GUARD_TRIGGER}`,
              );
              await owner.query(guardText);
              return {
                before: stateBefore,
                afterReapply: `${await catalogue()}|${await functionState()}`,
              };
            },
          );

          expect(afterReapply).toBe(before);
        },
        TEST_TIMEOUT_MS,
      );
    });
  },
);
