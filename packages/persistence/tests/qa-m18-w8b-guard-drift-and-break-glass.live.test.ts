// Live, as the database owner, after migration 0054 (M18 W8b adversarial QA): 0054's drift guard against the four policy drifts the shipped file proves nothing about (restrictive, role-scoped, `using` only, `for select`), the break-glass generator and the deploy-order catalogue query run as written against a planted extra table, a listed table that lost its row security and a table that is enabled but not forced, and the whole disable followed by the re-enable of 0054's text and, for each later table the database holds (0057's, 0061's, 0062's and 0064's to 0067's), of that file's text. The generator is also run with the later tables absent that an earlier ledger level lacks (dropped inside the rolled-back transaction): all seven at 54 to 56, the six of M21 and M22 at 57 to 60, five at 61, the four billing tables at 62 and 63, and those not yet created at 64, 65 and 66. The owner holds BYPASSRLS, so nothing here shows the policy working on rows: it shows what the catalogue says and what the runbooks' SQL does with it. Every write is in a transaction that is always rolled back, and the last test shows the catalogue as it was found.
import type { Client } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { openDatabaseSession } from "../src/open-database.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import {
  fencedBlocksOf,
  readRepositoryFile,
  textBetween,
} from "./support/m18-runbook-text.js";
import { refuseUnlessMigration0054IsApplied } from "./support/migration-0054-ledger-guard.js";
import { migration0054Sql } from "./support/migration-0054-tables.js";
import {
  MEASURED_POLICY_TEXT,
  POLICY_NAME,
  readPolicyIdentities,
  readRowSecurityCatalogue,
  rowSecurityDisagreements,
} from "./support/row-security-catalogue.js";
import type {
  PolicyIdentity,
  RowSecurityCatalogue,
} from "./support/row-security-catalogue.js";
import { rowsOf } from "./support/rows-of.js";
import { TENANT_TABLES } from "./support/tenant-tables.js";
import { holdExclusiveTestSchemaLock } from "./support/test-schema-lock.js";

// Exclusive: the DDL below takes ACCESS EXCLUSIVE locks on tenant tables until each transaction ends, even though it is
// rolled back, so no other file may be reading them. No runner is called and nothing is kept.
holdExclusiveTestSchemaLock();

const SUITE_NAME =
  "QA W8b: the drift guard, the break-glass generator and the catalogue query, as written (live test database, owner)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

const APPLY_TIMEOUT_MS = 120_000;
const LOCK_WAIT = "20s";
const DRIFTED_TABLE = "designs";
const NEXT_RE_ENABLE_HEADING =
  "#### Ledger holds `0055` (the current form): `0054`'s text, then `0055`'s, in one transaction";
const SPARED_TABLE = "csp_report_cursor";

/** A table a migration after `0054` forces: its file, and the runbook heading of its own re-enable section. */
interface LaterTable {
  readonly table: string;
  readonly migrationPath: string;
  readonly heading: string;
}

const LATER_TABLES: readonly LaterTable[] = [
  {
    table: "organization_settings",
    migrationPath:
      "packages/persistence/src/migrations/0057_create_organization_settings.sql",
    heading: "##### `0057`: `organization_settings`",
  },
  {
    table: "daily_allowance_usage",
    migrationPath:
      "packages/persistence/src/migrations/0061_create_daily_allowance_usage.sql",
    heading: "##### `0061`: `daily_allowance_usage`",
  },
  {
    table: "account_premium_passes",
    migrationPath:
      "packages/persistence/src/migrations/0062_create_account_premium_passes.sql",
    heading: "##### `0062`: `account_premium_passes`",
  },
  {
    table: "credit_ledger_entries",
    migrationPath:
      "packages/persistence/src/migrations/0064_create_credit_ledger_entries.sql",
    heading: "##### `0064`: `credit_ledger_entries`",
  },
  {
    table: "credit_balances",
    migrationPath:
      "packages/persistence/src/migrations/0065_create_credit_balances.sql",
    heading: "##### `0065`: `credit_balances`",
  },
  {
    table: "payment_intents",
    migrationPath:
      "packages/persistence/src/migrations/0066_create_payment_intents.sql",
    heading: "##### `0066`: `payment_intents`",
  },
  {
    table: "provider_events",
    migrationPath:
      "packages/persistence/src/migrations/0067_create_provider_events.sql",
    heading: "##### `0067`: `provider_events`",
  },
];
const LATER_TABLE_NAMES: readonly string[] = LATER_TABLES.map(
  ({ table }) => table,
);

/** The later tables a database lacks, by ledger level. Each file commits alone, so every level between is real. */
const ABSENT_SETS: readonly (readonly string[])[] = [
  // 54 to 56: before `0057`.
  LATER_TABLE_NAMES,
  // 57 to 60: before `0061`.
  [
    "daily_allowance_usage",
    "account_premium_passes",
    "credit_ledger_entries",
    "credit_balances",
    "payment_intents",
    "provider_events",
  ],
  // 61: before `0062`.
  [
    "account_premium_passes",
    "credit_ledger_entries",
    "credit_balances",
    "payment_intents",
    "provider_events",
  ],
  // 62 and 63: before `0064`; `0063` adds no table.
  [
    "credit_ledger_entries",
    "credit_balances",
    "payment_intents",
    "provider_events",
  ],
  // 64: before `0065`.
  ["credit_balances", "payment_intents", "provider_events"],
  // 65: before `0066`.
  ["payment_intents", "provider_events"],
  // 66: before `0067`.
  ["provider_events"],
];
const POLICY_EXPRESSION =
  "(organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))";

const BREAK_GLASS = readRepositoryFile("docs/runbooks/m18-break-glass.md");
const DEPLOY_ORDER = readRepositoryFile("docs/runbooks/m18-deploy-order.md");
const GENERATORS = {
  before0055: textBetween(
    BREAK_GLASS,
    "-- begin break-glass-generator before-0055",
    "-- end break-glass-generator before-0055",
  ),
  after0055: textBetween(
    BREAK_GLASS,
    "-- begin break-glass-generator after-0055",
    "-- end break-glass-generator after-0055",
  ),
} as const;
const CATALOGUE_QUERY = fencedBlocksOf(
  textBetween(
    DEPLOY_ORDER,
    "<!-- begin catalogue-check -->",
    "<!-- end catalogue-check -->",
  ),
).join("\n");
const LATER_TABLE_POST_CHECKS = new Map(
  LATER_TABLES.map(({ table, heading }, index) => {
    const nextHeading =
      LATER_TABLES[index + 1]?.heading ?? NEXT_RE_ENABLE_HEADING;
    const [, postCheck] = fencedBlocksOf(
      textBetween(BREAK_GLASS, heading, nextHeading),
    );
    if (postCheck === undefined) {
      throw new Error(`the runbook's section of ${table} holds no post-check`);
    }
    return [table, postCheck] as const;
  }),
);
const POST_CHECK_QUERY = `
  select c.relname, c.relrowsecurity, c.relforcerowsecurity
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p') and (c.relrowsecurity or c.relforcerowsecurity)`;

interface PolicyShape {
  readonly polcmd: string;
  readonly polpermissive: boolean;
  readonly polroles: string;
  readonly qual: string | null;
  readonly withCheck: string | null;
}

/** One way a policy named `organization_isolation` can differ from the one 0054 writes, and how to plant it. */
interface Drift {
  readonly name: string;
  readonly plant: (roleName: string) => string[];
  readonly differs: (shape: PolicyShape) => boolean;
}

const DRIFTS: readonly Drift[] = [
  {
    name: "restrictive, with the same text",
    plant: () => [
      `drop policy ${POLICY_NAME} on ${DRIFTED_TABLE}`,
      `create policy ${POLICY_NAME} on ${DRIFTED_TABLE} as restrictive for all to public using ${POLICY_EXPRESSION} with check ${POLICY_EXPRESSION}`,
    ],
    differs: (shape) => !shape.polpermissive,
  },
  {
    name: "scoped to one role instead of public, with the same text",
    plant: (roleName) => [
      `alter policy ${POLICY_NAME} on ${DRIFTED_TABLE} to "${roleName}"`,
    ],
    differs: (shape) => shape.polroles !== "{0}",
  },
  {
    name: "using only, with no with check",
    plant: () => [
      `drop policy ${POLICY_NAME} on ${DRIFTED_TABLE}`,
      `create policy ${POLICY_NAME} on ${DRIFTED_TABLE} as permissive for all to public using ${POLICY_EXPRESSION}`,
    ],
    differs: (shape) => shape.withCheck === null,
  },
  {
    name: "for select only, with the same using text",
    plant: () => [
      `drop policy ${POLICY_NAME} on ${DRIFTED_TABLE}`,
      `create policy ${POLICY_NAME} on ${DRIFTED_TABLE} as permissive for select to public using ${POLICY_EXPRESSION}`,
    ],
    differs: (shape) => shape.polcmd !== "*",
  },
  {
    name: "for all, with a using text that reads the setting without missing_ok",
    plant: () => [
      `drop policy ${POLICY_NAME} on ${DRIFTED_TABLE}`,
      `create policy ${POLICY_NAME} on ${DRIFTED_TABLE} as permissive for all to public using (organization_id = (select nullif(current_setting('app.org_id', false), '')::bigint)) with check ${POLICY_EXPRESSION}`,
    ],
    differs: (shape) => shape.qual !== MEASURED_POLICY_TEXT,
  },
];

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let catalogue: Client;
  let found: RowSecurityCatalogue;
  let foundPolicies: PolicyIdentity[];
  let ownerName: string;
  let presentLaterTables: readonly LaterTable[] = [];
  let expectedTables: readonly string[] = [];

  beforeAll(async () => {
    catalogue = openDatabaseSession(liveTestDatabaseUrl, "TEST_DATABASE_URL");
    catalogue.on("error", () => undefined);
    await catalogue.connect();
    const [whereTheRunIs] = await rowsOf(
      catalogue,
      `select current_database() as database_name, current_user::text as role_name,
         (select rolbypassrls from pg_roles where rolname = current_user) as bypasses`,
    );
    ownerName = String(whereTheRunIs?.["role_name"]);
    console.info(
      `[qa-m18-w8b-guard] reached database "${String(whereTheRunIs?.["database_name"])}" as role "${ownerName}", bypassrls ${String(whereTheRunIs?.["bypasses"])}`,
    );
    await refuseUnlessMigration0054IsApplied(
      (statement) => rowsOf(catalogue, statement),
      "qa-m18-w8b-guard",
    );
    presentLaterTables = await laterTablesPresentOn(catalogue);
    expectedTables = TENANT_TABLES.filter(
      (table) =>
        !LATER_TABLE_NAMES.includes(table) ||
        presentLaterTables.some((later) => later.table === table),
    );
    console.info(
      `[qa-m18-w8b-guard] later tables present: ${presentLaterTables.map(({ table }) => table).join(", ") || "none"}: ${String(expectedTables.length)} tenant tables expected`,
    );
    found = await readRowSecurityCatalogue(catalogue);
    foundPolicies = await readPolicyIdentities(catalogue);
  }, 60_000);

  afterAll(async () => {
    await catalogue.end().catch(() => undefined);
  });

  it("starts from a catalogue where 0054 is applied: every tenant table that exists is enabled, forced and holds the one policy", () => {
    expect(expectedTables.length).toBeGreaterThanOrEqual(27);
    expect(rowSecurityDisagreements(found, expectedTables)).toEqual([]);
  });

  describe("the drift guard: each drift is repaired by 0054's text, as one policy, to the measured shape", () => {
    it.each(DRIFTS.map((drift) => [drift.name, drift] as const))(
      "%s",
      async (_name, drift) => {
        const outcome = await inRolledBackTransaction(async (client) => {
          for (const statement of drift.plant(ownerName)) {
            await client.query(statement);
          }
          const planted = await shapesOf(client, DRIFTED_TABLE);
          const driftedIdentity = await identityOf(client, DRIFTED_TABLE);
          await client.query(migration0054Sql());
          return {
            planted,
            driftedIdentity,
            repaired: await shapesOf(client, DRIFTED_TABLE),
            repairedIdentity: await identityOf(client, DRIFTED_TABLE),
            others: (await readPolicyIdentities(client)).filter(
              ({ tableName }) => tableName !== DRIFTED_TABLE,
            ),
          };
        });

        expect(outcome.planted, "the drift was planted").toHaveLength(1);
        const [plantedShape] = outcome.planted;
        expect(plantedShape && drift.differs(plantedShape)).toBe(true);
        expect(outcome.repaired, "exactly one policy remains").toHaveLength(1);
        expect(outcome.repaired[0]).toEqual({
          polcmd: "*",
          polpermissive: true,
          polroles: "{0}",
          qual: MEASURED_POLICY_TEXT,
          withCheck: MEASURED_POLICY_TEXT,
        });
        expect(outcome.repairedIdentity.oid, "re-created").not.toBe(
          outcome.driftedIdentity.oid,
        );
        expect(outcome.others).toEqual(
          foundPolicies.filter(({ tableName }) => tableName !== DRIFTED_TABLE),
        );
      },
      APPLY_TIMEOUT_MS,
    );

    it(
      "control: a policy re-created with exactly 0054's own source text is read as unchanged, so the guard skips it",
      async () => {
        const outcome = await inRolledBackTransaction(async (client) => {
          await client.query(`drop policy ${POLICY_NAME} on ${DRIFTED_TABLE}`);
          await client.query(
            `create policy ${POLICY_NAME} on ${DRIFTED_TABLE} as permissive for all to public using ${POLICY_EXPRESSION} with check ${POLICY_EXPRESSION}`,
          );
          const planted = await identityOf(client, DRIFTED_TABLE);
          await client.query(migration0054Sql());
          return { planted, after: await identityOf(client, DRIFTED_TABLE) };
        });

        expect(outcome.after.oid).toBe(outcome.planted.oid);
      },
      APPLY_TIMEOUT_MS,
    );

    it(
      "a table that lost row security and keeps its policy has both flags restored by 0054's text, with its policy untouched",
      async () => {
        const outcome = await inRolledBackTransaction(async (client) => {
          await client.query(
            `alter table ${DRIFTED_TABLE} no force row level security`,
          );
          await client.query(
            `alter table ${DRIFTED_TABLE} disable row level security`,
          );
          const before = await identityOf(client, DRIFTED_TABLE);
          await client.query(migration0054Sql());
          return {
            before,
            after: await identityOf(client, DRIFTED_TABLE),
            catalogue: await readRowSecurityCatalogue(client),
          };
        });

        expect(outcome.after.oid).toBe(outcome.before.oid);
        expect(
          rowSecurityDisagreements(outcome.catalogue, expectedTables),
        ).toEqual([]);
      },
      APPLY_TIMEOUT_MS,
    );
  });

  describe("the break-glass generator, taken from the runbook between its own markers and run as written", () => {
    it.each([
      ["before 0055", GENERATORS.before0055, false],
      ["after 0055", GENERATORS.after0055, true],
    ] as const)(
      "%s: on the catalogue as found it emits no STOP and two or three statements for each tenant table that exists, the later tables getting no default",
      async (_form, generator, isAfter0055) => {
        const lines = await inRolledBackTransaction((client) =>
          linesOf(client, generator),
        );

        expect(lines.filter((line) => line.startsWith("STOP:"))).toEqual([]);
        expect(lines).toHaveLength(
          linesExpectedFor(expectedTables, isAfter0055),
        );
        for (const table of expectedTables) {
          expect(lines, table).toContain(
            `alter table public.${table} no force row level security;`,
          );
          expect(lines, table).toContain(
            `alter table public.${table} disable row level security;`,
          );
        }
        for (const table of LATER_TABLE_NAMES) {
          expect(
            lines.filter((line) => line.includes(table)),
            `${table} is disabled and given no default, or is not mentioned where it does not exist`,
          ).toEqual(
            expectedTables.includes(table)
              ? [
                  `alter table public.${table} no force row level security;`,
                  `alter table public.${table} disable row level security;`,
                ]
              : [],
          );
        }
      },
      APPLY_TIMEOUT_MS,
    );

    describe.each(
      ABSENT_SETS.map((absent) => [absent.join(" and "), absent] as const),
    )(
      "with %s absent, as on a database at an earlier ledger level",
      (_label, absent) => {
        it.each([
          ["before 0055", GENERATORS.before0055, false],
          ["after 0055", GENERATORS.after0055, true],
        ] as const)(
          "%s: it emits no STOP, the statements of the tables that remain, and no word of the absent ones",
          async (_form, generator, isAfter0055) => {
            const lines = await inRolledBackTransaction(async (client) => {
              for (const table of absent) {
                await client.query(`drop table if exists public.${table}`);
              }
              return linesOf(client, generator);
            });

            const remaining = expectedTables.filter(
              (table) => !absent.includes(table),
            );
            expect(lines.filter((line) => line.startsWith("STOP:"))).toEqual(
              [],
            );
            expect(lines).toHaveLength(
              linesExpectedFor(remaining, isAfter0055),
            );
            for (const table of absent) {
              expect(lines.join("\n")).not.toContain(table);
            }
          },
          APPLY_TIMEOUT_MS,
        );
      },
    );

    for (const table of LATER_TABLE_NAMES) {
      it(
        `after 0055: ${table}, which exists and lost its row security, makes it emit STOP naming that table and no statement`,
        async (context) => {
          context.skip(
            !expectedTables.includes(table),
            `${table} is not applied here`,
          );
          const lines = await inRolledBackTransaction(async (client) => {
            await client.query(
              `alter table public.${table} no force row level security`,
            );
            await client.query(
              `alter table public.${table} disable row level security`,
            );
            return linesOf(client, GENERATORS.after0055);
          });

          expect(lines).toEqual([
            `STOP: ${table} exists, is in the later list and has no row security`,
          ]);
        },
        APPLY_TIMEOUT_MS,
      );
    }

    it.each([
      ["before 0055", GENERATORS.before0055],
      ["after 0055", GENERATORS.after0055],
    ] as const)(
      "%s: an unlisted table with an organization_id column and row security makes it emit STOP and no statement at all",
      async (_form, generator) => {
        const lines = await inRolledBackTransaction(async (client) => {
          await client.query(
            "create table public.qa_w8b_extra (organization_id bigint not null)",
          );
          await client.query(
            "alter table public.qa_w8b_extra enable row level security",
          );
          return linesOf(client, generator);
        });

        expect(lines.length).toBeGreaterThan(0);
        expect(lines.every((line) => line.startsWith("STOP:"))).toBe(true);
        expect(lines.join("\n")).toContain("qa_w8b_extra");
      },
      APPLY_TIMEOUT_MS,
    );

    it(
      "an unlisted table with row security and no organization_id column also stops it",
      async () => {
        const lines = await inRolledBackTransaction(async (client) => {
          await client.query("create table public.qa_w8b_extra (note text)");
          await client.query(
            "alter table public.qa_w8b_extra enable row level security",
          );
          return linesOf(client, GENERATORS.before0055);
        });

        expect(lines.every((line) => line.startsWith("STOP:"))).toBe(true);
        expect(lines.join("\n")).toContain(
          "qa_w8b_extra has no organization_id column",
        );
      },
      APPLY_TIMEOUT_MS,
    );

    it.each([
      ["before 0055", GENERATORS.before0055],
      ["after 0055", GENERATORS.after0055],
    ] as const)(
      "%s: a listed table that lost its row security makes it emit STOP naming that table and no statement",
      async (_form, generator) => {
        const lines = await inRolledBackTransaction(async (client) => {
          await client.query(
            `alter table public.${SPARED_TABLE} no force row level security`,
          );
          await client.query(
            `alter table public.${SPARED_TABLE} disable row level security`,
          );
          return linesOf(client, generator);
        });

        expect(lines).toEqual([
          `STOP: ${SPARED_TABLE} is in 0054's list and has no row security`,
        ]);
      },
      APPLY_TIMEOUT_MS,
    );

    it(
      "a table that is enabled and not forced is still listed in the generator's catalogue side, so the disable covers it",
      async () => {
        const lines = await inRolledBackTransaction(async (client) => {
          await client.query(
            `alter table public.${SPARED_TABLE} no force row level security`,
          );
          return linesOf(client, GENERATORS.before0055);
        });

        expect(lines.filter((line) => line.startsWith("STOP:"))).toEqual([]);
        expect(lines).toHaveLength(linesExpectedFor(expectedTables, false));
      },
      APPLY_TIMEOUT_MS,
    );
  });

  describe("the whole disable, its post-check and the re-enable, as the runbooks write them", () => {
    it.each([
      ["before 0055", GENERATORS.before0055, false],
      ["after 0055", GENERATORS.after0055, true],
    ] as const)(
      "%s: the emitted statements, run unedited, leave no table enabled or forced; the catalogue query then reports no row as expected; 0054's text restores the 27, and each later file, run alone, restores its own table and no other",
      async (_form, generator, isAfter0055) => {
        const outcome = await inRolledBackTransaction(async (client) => {
          const emitted = await linesOf(client, generator);
          for (const statement of emitted) {
            if (isAfter0055 && statement.includes("set default 2")) continue;
            await client.query(statement);
          }
          const leftAfterDisable = await rowsOf(client, POST_CHECK_QUERY);
          const queryAfterDisable = await rowsOf(client, CATALOGUE_QUERY);
          await client.query(migration0054Sql());
          const queryAfter0054 = await rowsOf(client, CATALOGUE_QUERY);
          const laterAfter0054 = await laterTableStates(client);
          const laterAfterEachFile: LaterTableStates[] = [];
          for (const later of presentLaterTables) {
            await client.query(readRepositoryFile(later.migrationPath));
            laterAfterEachFile.push(await laterTableStates(client));
          }
          return {
            leftAfterDisable,
            queryAfterDisable,
            queryAfter0054,
            laterAfter0054,
            laterAfterEachFile,
            queryAfterReenable: await rowsOf(client, CATALOGUE_QUERY),
            catalogue: await readRowSecurityCatalogue(client),
          };
        });

        const listedRows = 27;
        const presentNames = presentLaterTables.map(({ table }) => table);
        expect(outcome.leftAfterDisable).toEqual([]);
        expect(outcome.queryAfterDisable).toHaveLength(
          listedRows + presentNames.length,
        );
        expect(
          outcome.queryAfterDisable.every(
            (row) => row["is_as_expected"] === false,
          ),
        ).toBe(true);
        expect(
          outcome.queryAfter0054.filter(
            (row) => !LATER_TABLE_NAMES.includes(String(row["table_name"])),
          ),
          "0054's text alone restores the 27 and leaves each later table as the disable left it",
        ).toHaveLength(listedRows);
        for (const table of presentNames) {
          expect(
            outcome.laterAfter0054[table],
            `${table} after 0054's text`,
          ).toEqual({ enabled: false, forced: false, policies: 1 });
        }
        presentLaterTables.forEach((restored, step) => {
          for (const { table } of presentLaterTables) {
            const isRestoredByNow = presentNames.indexOf(table) <= step;
            expect(
              outcome.laterAfterEachFile[step]?.[table],
              `${table} after the file of ${restored.table}: the runbook's own post-check reads one row, enabled, forced, one policy, only once its own file has run`,
            ).toEqual(
              isRestoredByNow
                ? { enabled: true, forced: true, policies: 1 }
                : { enabled: false, forced: false, policies: 1 },
            );
          }
        });
        expect(outcome.queryAfterReenable).toHaveLength(
          listedRows + presentNames.length,
        );
        expect(
          outcome.queryAfterReenable
            .filter((row) => row["is_as_expected"] !== true)
            .map((row) => String(row["table_name"]))
            .sort(),
          "after every text only the later tables, which the query does not list, are not as expected",
        ).toEqual([...presentNames].sort());
        expect(
          rowSecurityDisagreements(outcome.catalogue, expectedTables),
        ).toEqual([]);
      },
      APPLY_TIMEOUT_MS,
    );

    it(
      "a later file that raises is rolled back alone: its table stays open, the other later tables are restored, and the generator then stops naming exactly that table",
      async (context) => {
        const failing = "daily_allowance_usage";
        context.skip(
          !expectedTables.includes(failing),
          `${failing} is not applied here`,
        );
        const outcome = await inRolledBackTransaction(async (client) => {
          for (const statement of await linesOf(
            client,
            GENERATORS.before0055,
          )) {
            await client.query(statement);
          }
          await client.query(migration0054Sql());
          await client.query(
            `create policy qa_w8b_stray on public.${failing} using (true)`,
          );
          const refusals: string[] = [];
          for (const later of presentLaterTables) {
            await client.query("savepoint one_later_file");
            try {
              await client.query(readRepositoryFile(later.migrationPath));
            } catch (error) {
              refusals.push(`${later.table}: ${errorMessageOf(error)}`);
              await client.query("rollback to savepoint one_later_file");
            }
          }
          return {
            refusals,
            states: await laterTableStates(client),
            lines: await linesOf(client, GENERATORS.after0055),
          };
        });

        expect(outcome.refusals).toEqual([
          expect.stringContaining(
            `${failing}: 0061: ${failing} holds a policy other than organization_isolation`,
          ),
        ]);
        for (const { table } of presentLaterTables) {
          expect(outcome.states[table], table).toEqual(
            table === failing
              ? { enabled: false, forced: false, policies: 2 }
              : { enabled: true, forced: true, policies: 1 },
          );
        }
        expect(outcome.lines).toEqual([
          `STOP: ${failing} exists, is in the later list and has no row security`,
        ]);
      },
      APPLY_TIMEOUT_MS,
    );

    it(
      "the catalogue query reports exactly the one listed table that lost its row security, and keeps the other 26 as expected (the later tables, which it does not list, aside): it cannot drop a listed table from its rows",
      async () => {
        const rows = await inRolledBackTransaction(async (client) => {
          await client.query(
            `alter table public.${SPARED_TABLE} no force row level security`,
          );
          await client.query(
            `alter table public.${SPARED_TABLE} disable row level security`,
          );
          return rowsOf(client, CATALOGUE_QUERY);
        });

        const presentNames = presentLaterTables.map(({ table }) => table);
        expect(rows).toHaveLength(27 + presentNames.length);
        expect(
          rows
            .filter((row) => row["is_as_expected"] !== true)
            .map((row) => row["table_name"])
            .sort(),
        ).toEqual([SPARED_TABLE, ...presentNames].sort());
      },
      APPLY_TIMEOUT_MS,
    );

    it(
      "the catalogue query reports a stray policy and an unlisted table with row security as extra rows that are not as expected",
      async () => {
        const rows = await inRolledBackTransaction(async (client) => {
          await client.query(
            `create policy qa_w8b_stray on public.${SPARED_TABLE} using (true)`,
          );
          await client.query(
            "create table public.qa_w8b_extra (organization_id bigint not null)",
          );
          await client.query(
            "alter table public.qa_w8b_extra enable row level security",
          );
          return rowsOf(client, CATALOGUE_QUERY);
        });

        const presentNames = presentLaterTables.map(({ table }) => table);
        expect(rows).toHaveLength(28 + presentNames.length);
        expect(
          rows
            .filter((row) => row["is_as_expected"] !== true)
            .map((row) => row["table_name"])
            .sort(),
        ).toEqual([SPARED_TABLE, "qa_w8b_extra", ...presentNames].sort());
      },
      APPLY_TIMEOUT_MS,
    );

    it("left the catalogue as this file found it, and every tenant table is still forced", async () => {
      expect(await readPolicyIdentities(catalogue)).toEqual(foundPolicies);
      expect(await readRowSecurityCatalogue(catalogue)).toEqual(found);
      expect(found.tables.filter((table) => table.isForced)).toHaveLength(
        expectedTables.length,
      );
    });
  });
});

/** Two statements per table, and a third for each that had a default: no later table ever had one. */
function linesExpectedFor(
  tables: readonly string[],
  isAfter0055: boolean,
): number {
  const withDefault = tables.filter(
    (table) => !LATER_TABLE_NAMES.includes(table),
  );
  return tables.length * 2 + (isAfter0055 ? withDefault.length : 0);
}

/** The later tables of `LATER_TABLES` the database holds, in the runbook's order. */
async function laterTablesPresentOn(client: Client): Promise<LaterTable[]> {
  const present: LaterTable[] = [];
  for (const later of LATER_TABLES) {
    const [row] = await rowsOf(
      client,
      `select to_regclass('public.${later.table}') is not null as present`,
    );
    if (row?.["present"] === true) present.push(later);
  }
  return present;
}

interface LaterTableState {
  readonly enabled: boolean;
  readonly forced: boolean;
  readonly policies: number;
}
type LaterTableStates = Record<string, LaterTableState>;

/** Each present later table as the runbook's own post-check, as written between its markers, reads it: one row. */
async function laterTableStates(client: Client): Promise<LaterTableStates> {
  const states: LaterTableStates = {};
  for (const { table } of LATER_TABLES) {
    const postCheck = LATER_TABLE_POST_CHECKS.get(table);
    if (postCheck === undefined) throw new Error(`no post-check for ${table}`);
    const rows = await rowsOf(client, postCheck);
    const [row] = rows;
    if (rows.length > 1)
      throw new Error(`${table}'s post-check read ${String(rows.length)} rows`);
    if (row !== undefined) {
      states[table] = {
        enabled: row["relrowsecurity"] === true,
        forced: row["relforcerowsecurity"] === true,
        policies: Number(row["policy_count"]),
      };
    }
  }
  return states;
}

function errorMessageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function linesOf(client: Client, generator: string): Promise<string[]> {
  const rows = await rowsOf(client, generator);
  return rows.map((row) => String(row["line"]));
}

async function shapesOf(client: Client, table: string): Promise<PolicyShape[]> {
  const rows = await rowsOf(
    client,
    `select p.polcmd::text as polcmd, p.polpermissive, p.polroles::text as polroles,
       pg_get_expr(p.polqual, p.polrelid) as qual, pg_get_expr(p.polwithcheck, p.polrelid) as with_check
     from pg_policy p where p.polrelid = 'public.${table}'::regclass order by p.polname`,
  );
  return rows.map((row) => ({
    polcmd: String(row["polcmd"]),
    polpermissive: row["polpermissive"] === true,
    polroles: String(row["polroles"]),
    qual: typeof row["qual"] === "string" ? row["qual"] : null,
    withCheck: typeof row["with_check"] === "string" ? row["with_check"] : null,
  }));
}

async function identityOf(
  client: Client,
  table: string,
): Promise<PolicyIdentity> {
  const found = (await readPolicyIdentities(client)).find(
    ({ tableName, policyName }) =>
      tableName === table && policyName === POLICY_NAME,
  );
  if (found === undefined) {
    throw new Error(`${table} holds no policy named ${POLICY_NAME}`);
  }
  return found;
}

/**
 * Runs `work` on its own session inside a transaction that is always rolled back, whether it returned or threw, after
 * showing the search path is `public` alone and bounding the wait for the table locks the DDL takes.
 */
async function inRolledBackTransaction<Result>(
  work: (client: Client) => Promise<Result>,
): Promise<Result> {
  const client = openDatabaseSession(liveTestDatabaseUrl, "TEST_DATABASE_URL");
  client.on("error", () => undefined);
  await client.connect();
  try {
    await client.query("begin");
    await client.query(`set local lock_timeout = '${LOCK_WAIT}'`);
    const [row] = await rowsOf(
      client,
      "select array_to_string(current_schemas(false), ',') as path",
    );
    if (row?.["path"] !== "public") {
      throw new Error(
        `current_schemas(false) is "${String(row?.["path"])}", not "public" alone`,
      );
    }
    return await work(client);
  } finally {
    await client.query("rollback").catch(() => undefined);
    await client.end().catch(() => undefined);
  }
}
