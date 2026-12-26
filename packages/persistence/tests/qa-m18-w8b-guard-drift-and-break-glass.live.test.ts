// Live, as the database owner, after migration 0054 (M18 W8b adversarial QA): 0054's drift guard against the four policy drifts the shipped file proves nothing about (restrictive, role-scoped, `using` only, `for select`), the break-glass generator and the deploy-order catalogue query run as written against a planted extra table, a listed table that lost its row security and a table that is enabled but not forced, and the whole disable followed by the re-enable of 0054's text and, where 0057 is applied, of 0057's. The generator is also run with organization_settings absent (dropped inside the rolled-back transaction), which is a database at 0054 to 0056. The owner holds BYPASSRLS, so nothing here shows the policy working on rows: it shows what the catalogue says and what the runbooks' SQL does with it. Every write is in a transaction that is always rolled back, and the last test shows the catalogue as it was found.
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
import type { Row } from "./support/rows-of.js";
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
const LATER_TENANT_TABLE = "organization_settings";
const MIGRATION_0057_PATH =
  "packages/persistence/src/migrations/0057_create_organization_settings.sql";
const LATER_TABLE_FILE_SECTION_HEADING =
  "#### The settings table, when the ledger holds `0057`: a second transaction, after the form that matches the ledger";
const NEXT_RE_ENABLE_HEADING =
  "#### Ledger holds `0055` (the current form): `0054`'s text, then `0055`'s, in one transaction";
const SPARED_TABLE = "csp_report_cursor";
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
const SETTINGS_POST_CHECK = fencedBlocksOf(
  textBetween(
    BREAK_GLASS,
    LATER_TABLE_FILE_SECTION_HEADING,
    NEXT_RE_ENABLE_HEADING,
  ),
)[1];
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
  let hasSettings = false;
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
    const [presence] = await rowsOf(
      catalogue,
      `select to_regclass('public.${LATER_TENANT_TABLE}') is not null as present`,
    );
    hasSettings = presence?.["present"] === true;
    expectedTables = TENANT_TABLES.filter(
      (table) => table !== LATER_TENANT_TABLE || hasSettings,
    );
    console.info(
      `[qa-m18-w8b-guard] ${LATER_TENANT_TABLE} is ${hasSettings ? "present" : "absent"}: ${String(expectedTables.length)} tenant tables expected`,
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
          rowSecurityDisagreements(outcome.catalogue, TENANT_TABLES),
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
      "%s: on the catalogue as found it emits no STOP and two or three statements for each tenant table that exists, the settings table getting no default",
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
        expect(
          lines.filter((line) => line.includes(LATER_TENANT_TABLE)),
          "the settings table is disabled and given no default",
        ).toEqual(
          hasSettings
            ? [
                `alter table public.${LATER_TENANT_TABLE} no force row level security;`,
                `alter table public.${LATER_TENANT_TABLE} disable row level security;`,
              ]
            : [],
        );
      },
      APPLY_TIMEOUT_MS,
    );

    it.each([
      ["before 0055", GENERATORS.before0055, false],
      ["after 0055", GENERATORS.after0055, true],
    ] as const)(
      "%s: with organization_settings absent, as on a database at 0054 to 0056, it emits no STOP and the statements of the 27 tables alone",
      async (_form, generator, isAfter0055) => {
        const lines = await inRolledBackTransaction(async (client) => {
          await client.query(
            `drop table if exists public.${LATER_TENANT_TABLE}`,
          );
          return linesOf(client, generator);
        });

        const withoutTheLaterTable = TENANT_TABLES.filter(
          (table) => table !== LATER_TENANT_TABLE,
        );
        expect(lines.filter((line) => line.startsWith("STOP:"))).toEqual([]);
        expect(lines).toHaveLength(
          linesExpectedFor(withoutTheLaterTable, isAfter0055),
        );
        expect(lines.join("\n")).not.toContain(LATER_TENANT_TABLE);
      },
      APPLY_TIMEOUT_MS,
    );

    it(
      "after 0055: a settings table that exists and lost its row security makes it emit STOP naming that table and no statement",
      async (context) => {
        context.skip(!hasSettings, `${LATER_TENANT_TABLE} is not applied here`);
        const lines = await inRolledBackTransaction(async (client) => {
          await client.query(
            `alter table public.${LATER_TENANT_TABLE} no force row level security`,
          );
          await client.query(
            `alter table public.${LATER_TENANT_TABLE} disable row level security`,
          );
          return linesOf(client, GENERATORS.after0055);
        });

        expect(lines).toEqual([
          `STOP: ${LATER_TENANT_TABLE} exists, is in the later list and has no row security`,
        ]);
      },
      APPLY_TIMEOUT_MS,
    );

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
      "%s: the emitted statements, run unedited, leave no table enabled or forced; the catalogue query then reports no row as expected; 0054's text restores the 27, and 0057's text the settings table",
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
          const settingsAfter0054 = await settingsCheckRows(client);
          if (hasSettings) await client.query(migration0057Sql());
          return {
            leftAfterDisable,
            queryAfterDisable,
            queryAfter0054,
            settingsAfter0054,
            queryAfterReenable: await rowsOf(client, CATALOGUE_QUERY),
            settingsAfterReenable: await settingsCheckRows(client),
            catalogue: await readRowSecurityCatalogue(client),
          };
        });

        const listedRows = 27;
        const rowsOfTheSettingsTable = hasSettings ? 1 : 0;
        expect(outcome.leftAfterDisable).toEqual([]);
        expect(outcome.queryAfterDisable).toHaveLength(
          listedRows + rowsOfTheSettingsTable,
        );
        expect(
          outcome.queryAfterDisable.every(
            (row) => row["is_as_expected"] === false,
          ),
        ).toBe(true);
        expect(
          outcome.queryAfter0054.filter(
            (row) => row["table_name"] !== LATER_TENANT_TABLE,
          ),
          "0054's text alone restores the 27 and leaves the settings table as the disable left it",
        ).toHaveLength(listedRows);
        expect(
          outcome.settingsAfter0054.map((row) => row["relrowsecurity"]),
        ).toEqual(hasSettings ? [false] : []);
        expect(outcome.queryAfterReenable).toHaveLength(
          listedRows + rowsOfTheSettingsTable,
        );
        expect(
          outcome.queryAfterReenable
            .filter((row) => row["is_as_expected"] !== true)
            .map((row) => row["table_name"]),
          "after both texts only the settings table, which the query does not list, is not as expected",
        ).toEqual(hasSettings ? [LATER_TENANT_TABLE] : []);
        expect(
          outcome.settingsAfterReenable.map((row) => [
            row["relrowsecurity"],
            row["relforcerowsecurity"],
            Number(row["policy_count"]),
          ]),
          "the runbook's own settings post-check reads one row: enabled, forced, one policy",
        ).toEqual(hasSettings ? [[true, true, 1]] : []);
        expect(
          rowSecurityDisagreements(outcome.catalogue, expectedTables),
        ).toEqual([]);
      },
      APPLY_TIMEOUT_MS,
    );

    it(
      "the catalogue query reports exactly the one listed table that lost its row security, and keeps the other 26 as expected (the settings table, which it does not list, aside): it cannot drop a listed table from its rows",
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

        expect(rows).toHaveLength(hasSettings ? 28 : 27);
        expect(
          rows
            .filter((row) => row["is_as_expected"] !== true)
            .map((row) => row["table_name"])
            .sort(),
        ).toEqual(
          (hasSettings
            ? [SPARED_TABLE, LATER_TENANT_TABLE]
            : [SPARED_TABLE]
          ).sort(),
        );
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

        expect(rows).toHaveLength(hasSettings ? 29 : 28);
        expect(
          rows
            .filter((row) => row["is_as_expected"] !== true)
            .map((row) => row["table_name"])
            .sort(),
        ).toEqual(
          [
            SPARED_TABLE,
            "qa_w8b_extra",
            ...(hasSettings ? [LATER_TENANT_TABLE] : []),
          ].sort(),
        );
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

/** Two statements per table, and a third for each that had a default: the settings table never had one. */
function linesExpectedFor(
  tables: readonly string[],
  isAfter0055: boolean,
): number {
  const withDefault = tables.filter((table) => table !== LATER_TENANT_TABLE);
  return tables.length * 2 + (isAfter0055 ? withDefault.length : 0);
}

function migration0057Sql(): string {
  return readRepositoryFile(MIGRATION_0057_PATH);
}

/** The runbook's own read-only post-check for the settings table, as written between its markers. */
async function settingsCheckRows(client: Client): Promise<Row[]> {
  if (SETTINGS_POST_CHECK === undefined) {
    throw new Error("the runbook's settings section holds no post-check block");
  }
  return rowsOf(client, SETTINGS_POST_CHECK);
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
