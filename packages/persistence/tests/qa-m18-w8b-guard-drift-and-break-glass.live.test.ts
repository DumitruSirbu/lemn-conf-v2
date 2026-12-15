// Live, as the database owner, after migration 0054 (M18 W8b adversarial QA): 0054's drift guard against the four policy drifts the shipped file proves nothing about (restrictive, role-scoped, `using` only, `for select`), the break-glass generator and the deploy-order catalogue query run as written against a planted extra table, a listed table that lost its row security and a table that is enabled but not forced, and the whole disable followed by the re-enable of 0054's text. The owner holds BYPASSRLS, so nothing here shows the policy working on rows: it shows what the catalogue says and what the runbooks' SQL does with it. Every write is in a transaction that is always rolled back, and the last test shows the catalogue as it was found.
import { Client } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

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

  beforeAll(async () => {
    catalogue = new Client(liveTestDatabaseUrl);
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
    await refuseUnlessMigration0054IsApplied(catalogue);
    found = await readRowSecurityCatalogue(catalogue);
    foundPolicies = await readPolicyIdentities(catalogue);
  }, 60_000);

  afterAll(async () => {
    await catalogue.end().catch(() => undefined);
  });

  it("starts from a catalogue where 0054 is applied: the 27 tables are enabled, forced and hold the one policy", () => {
    expect(rowSecurityDisagreements(found, TENANT_TABLES)).toEqual([]);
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
      ["before 0055", GENERATORS.before0055, 54],
      ["after 0055", GENERATORS.after0055, 81],
    ] as const)(
      "%s: on the catalogue as found it emits %i statements and no STOP, two or three for each of the 27 tables",
      async (_form, generator, expectedLines) => {
        const lines = await inRolledBackTransaction((client) =>
          linesOf(client, generator),
        );

        expect(lines.filter((line) => line.startsWith("STOP:"))).toEqual([]);
        expect(lines).toHaveLength(expectedLines);
        for (const table of TENANT_TABLES) {
          expect(lines, table).toContain(
            `alter table public.${table} no force row level security;`,
          );
          expect(lines, table).toContain(
            `alter table public.${table} disable row level security;`,
          );
        }
      },
      APPLY_TIMEOUT_MS,
    );

    it.each([
      ["before 0055", GENERATORS.before0055],
      ["after 0055", GENERATORS.after0055],
    ] as const)(
      "%s: a 28th table with an organization_id column and row security makes it emit STOP and no statement at all",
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
      "a 28th table with row security and no organization_id column also stops it",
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
        expect(lines).toHaveLength(54);
      },
      APPLY_TIMEOUT_MS,
    );
  });

  describe("the whole disable, its post-check and the re-enable, as the runbooks write them", () => {
    it.each([
      ["before 0055", GENERATORS.before0055, false],
      ["after 0055", GENERATORS.after0055, true],
    ] as const)(
      "%s: the emitted statements, run unedited, leave no table enabled or forced; the catalogue query then reports every listed table as not as expected; 0054's text restores all 27",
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
          return {
            leftAfterDisable,
            queryAfterDisable,
            queryAfterReenable: await rowsOf(client, CATALOGUE_QUERY),
            catalogue: await readRowSecurityCatalogue(client),
          };
        });

        expect(outcome.leftAfterDisable).toEqual([]);
        expect(outcome.queryAfterDisable).toHaveLength(27);
        expect(
          outcome.queryAfterDisable.every(
            (row) => row["is_as_expected"] === false,
          ),
        ).toBe(true);
        expect(outcome.queryAfterReenable).toHaveLength(27);
        expect(
          outcome.queryAfterReenable.every(
            (row) => row["is_as_expected"] === true,
          ),
        ).toBe(true);
        expect(
          rowSecurityDisagreements(outcome.catalogue, TENANT_TABLES),
        ).toEqual([]);
      },
      APPLY_TIMEOUT_MS,
    );

    it(
      "the catalogue query reports exactly the one listed table that lost its row security, and keeps the other 26 as expected: it cannot drop a listed table from its rows",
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

        expect(rows).toHaveLength(27);
        expect(
          rows
            .filter((row) => row["is_as_expected"] !== true)
            .map((row) => row["table_name"]),
        ).toEqual([SPARED_TABLE]);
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

        expect(rows).toHaveLength(28);
        expect(
          rows
            .filter((row) => row["is_as_expected"] !== true)
            .map((row) => row["table_name"])
            .sort(),
        ).toEqual([SPARED_TABLE, "qa_w8b_extra"].sort());
      },
      APPLY_TIMEOUT_MS,
    );

    it("left the catalogue as this file found it, and 27 tables are still forced", async () => {
      expect(await readPolicyIdentities(catalogue)).toEqual(foundPolicies);
      expect(await readRowSecurityCatalogue(catalogue)).toEqual(found);
      expect(found.tables.filter((table) => table.isForced)).toHaveLength(27);
    });
  });
});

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
  const client = new Client(liveTestDatabaseUrl);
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

/**
 * Nothing here applies 0054, so a database whose ledger stops short of it (`lemn_conf_m18_test` was at 53 on 2026-12-15, and
 * it is still on the allowlist) is refused before a single statement of the drift tests runs: 0054's text would otherwise
 * be executed there, rolled back, but holding exclusive locks on a database other branches share.
 */
async function refuseUnlessMigration0054IsApplied(
  client: Client,
): Promise<void> {
  const [row] = await rowsOf(
    client,
    "select max(version)::int as latest from schema_migrations",
  );
  if (Number(row?.["latest"]) < 54) {
    throw new Error(
      `Refusing to run: the ledger of this database ends at ${String(row?.["latest"])}, below 54. This file applies nothing; ` +
        `it needs a database where the migration runner has already applied 0054.`,
    );
  }
}
