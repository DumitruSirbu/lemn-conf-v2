import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { Client } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { deleteContactSubmissionsForTests } from "../src/delete-contact-submissions-for-tests.js";
import { deleteCspReportsForTests } from "../src/delete-csp-reports-for-tests.js";
import { deleteDesignsForTests } from "../src/delete-designs-for-tests.js";
import { deleteRateLimitCountersForTests } from "../src/delete-rate-limit-counters-for-tests.js";
import { removeStaffFixturesForTests } from "../src/staff-fixtures-for-tests.js";
import {
  deletingExportsOf,
  persistenceValueImportsOf,
  relativeSpecifiersOf,
} from "./support/cleanup-entry-points.js";
import { consumedSignUpStatement } from "./support/consumed-sign-up-row.js";
import { billingPlantStatements } from "./support/billing-table-plants.js";
import { entitlementPlantStatements } from "./support/entitlement-table-plants.js";
import { LEMNARIA_ORGANIZATION } from "./support/lemnaria-organization.js";
import { EXPECTED_COMPOSITE_FOREIGN_KEYS } from "./support/m18-contract-catalogue.js";
import { plantOneOrganization } from "./support/m18-rehearsal-plants.js";
import type {
  PlantedOrganization,
  PlantedOrganizations,
} from "./support/m18-rehearsal-plants.js";
import { rowsOf } from "./support/m18-rehearsal-session.js";
import {
  TABLES_CLONED_FROM_ORGANIZATION_TWO,
  clonedFromOrganizationTwo,
} from "./support/m18-singleton-clone.js";
import { removePair } from "./support/planted-organization-pair.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { TENANT_TABLES } from "./support/tenant-tables.js";
import {
  ORGANIZATION_CLEANUP_TABLES,
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import { holdExclusiveTestSchemaLock } from "./support/test-schema-lock.js";
import {
  SURVIVOR_KEYS,
  SURVIVOR_SLUG_PREFIX,
  countChanges,
  leftoverSurvivorIds,
  ownerRowCounts,
  plantSurvivor,
  removeSurvivorById,
  survivorStatements,
  tablesHoldingNothing,
} from "./support/w9-survivor.js";
import type { PlantedSurvivor, RowCounts } from "./support/w9-survivor.js";

// Exclusive: the functional arm writes only to two organizations of its own markers, but it counts organization 2's
// rows in every table before and after the removal, so another file's write to organization 2 would move its counts.
// This file calls no runner: it reads the schema the database is at, so it cannot apply a migration by being run early.
// W9-6 adds a survivor organization (slug prefix `w9-survivor-`, no cleanup's marker) that holds a row in every tenant table
// and must keep each one through every shared cleanup; it also counts organization 2's rows before and after each step.
holdExclusiveTestSchemaLock();

const SUITE_NAME =
  "test-organization cleanup covers every tenant table (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

const DELETED_MARKER = "w8a-clean-del-";
const KEPT_MARKER = "w8a-clean-keep-";

/** The tables that hold a row of an organization, written out by hand and read from neither the cleanup nor a migration. */
const EXPECTED_TABLES_WITH_ORGANIZATION_ID: readonly string[] = [
  ...TENANT_TABLES,
  "organization_domains",
  "organization_signups",
];

/** What `removeMarkedOrganizations` must clear: findings in both directions, and `[]` when the two lists agree. */
function listDisagreements(
  label: string,
  found: readonly string[],
  expected: readonly string[],
): string[] {
  return [
    ...found
      .filter((table) => !expected.includes(table))
      .map((table) => `${label}: ${table} is not in the expected list`),
    ...expected
      .filter((table) => !found.includes(table))
      .map((table) => `${label}: ${table} is missing`),
  ];
}

/** Each foreign key's child must be cleared before its parent, or the parent's delete fails (23503). */
function orderFindings(
  list: readonly string[],
  foreignKeys: readonly { readonly table: string; readonly parent: string }[],
): string[] {
  return foreignKeys
    .filter(
      ({ table, parent }) =>
        list.includes(table) &&
        list.includes(parent) &&
        list.indexOf(table) > list.indexOf(parent),
    )
    .map(
      ({ table, parent }) => `${table} is cleared after its parent ${parent}`,
    );
}

function duplicatesOf(list: readonly string[]): string[] {
  return list.filter((table, index) => list.indexOf(table) !== index);
}

describe("the cleanup list's own checks can fail (sabotage)", () => {
  it("reports a tenant table the list leaves out, and a table that is not tenant", () => {
    const withoutCspReports = ORGANIZATION_CLEANUP_TABLES.filter(
      (table) => table !== "csp_reports",
    );
    const withGhost = [...ORGANIZATION_CLEANUP_TABLES, "ghost_table"];

    expect(
      listDisagreements(
        "cleanup",
        withoutCspReports,
        EXPECTED_TABLES_WITH_ORGANIZATION_ID,
      ),
    ).toEqual(["cleanup: csp_reports is missing"]);
    expect(
      listDisagreements(
        "cleanup",
        withGhost,
        EXPECTED_TABLES_WITH_ORGANIZATION_ID,
      ),
    ).toEqual(["cleanup: ghost_table is not in the expected list"]);
  });

  it("reports a child cleared after its parent", () => {
    const parentFirst = [
      ...ORGANIZATION_CLEANUP_TABLES.filter(
        (table) => table !== "staff_change_digest_entries",
      ),
      "staff_change_digest_entries",
    ];

    expect(orderFindings(parentFirst, EXPECTED_COMPOSITE_FOREIGN_KEYS)).toEqual(
      [
        "staff_change_digest_entries is cleared after its parent staff_change_digest_rounds",
      ],
    );
  });
});

describe("the cleanup list, against hand-written lists", () => {
  it("names each table once", () => {
    expect(duplicatesOf(ORGANIZATION_CLEANUP_TABLES)).toEqual([]);
  });

  it("is the listed tenant tables and the platform host map, in both directions", () => {
    expect(
      listDisagreements(
        "cleanup",
        ORGANIZATION_CLEANUP_TABLES,
        EXPECTED_TABLES_WITH_ORGANIZATION_ID,
      ),
    ).toEqual([]);
  });

  it("clears each of the six composite foreign keys' child before its parent", () => {
    expect(
      orderFindings(
        ORGANIZATION_CLEANUP_TABLES,
        EXPECTED_COMPOSITE_FOREIGN_KEYS,
      ),
    ).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// W9-6 (D14): the cleanup entry points, listed by hand and compared in both directions with the source
// ---------------------------------------------------------------------------------------------------------------------

/** What deletes in `packages/persistence/src/*-for-tests.ts`, written out and read from neither a scan nor the index. */
const EXPECTED_SRC_DELETERS: readonly string[] = [
  "deleteContactSubmissionsForTests",
  "deleteCspReportsForTests",
  "deleteDesignsForTests",
  "deleteRateLimitCountersForTests",
  "removeStaffFixturesForTests",
];

/**
 * What the e2e teardown reaches in `@lemnaria/persistence`: the counter delete, through `removeCountersOf`, and the
 * CSP delete, through `removeCspReportRowsOfTheRun`. Neither is on the web side's own list of deleters; both are on
 * `EXPECTED_SRC_DELETERS`.
 */
const EXPECTED_TEARDOWN_DELETERS: readonly string[] = [
  "deleteCspReportsForTests",
  "deleteRateLimitCountersForTests",
];

/**
 * The shared cleanups of `tests/support`, whose inline `delete from` in 65 test files stay out of W9-6's reach (plan
 * D14). `plantPair` reaches the delete only through `createTestOrganizations`, which sweeps the marker's leftovers
 * first, so the survivor proof calls `createTestOrganizations` with the arguments `plantPair` hands it.
 */
const EXPECTED_SUPPORT_CLEANUPS: readonly string[] = [
  "createTestOrganizations",
  "plantPair",
  "removeMarkedOrganizations",
  "removePair",
];

const SRC_DIRECTORY = new URL("../src/", import.meta.url);
const SUPPORT_DIRECTORY = new URL("./support/", import.meta.url);
const E2E_DIRECTORY = new URL("../../../apps/web/tests/e2e/", import.meta.url);
const SUPPORT_CLEANUP_FILES = [
  "test-organizations.ts",
  "planted-organization-pair.ts",
];
const E2E_TEARDOWN = "global-teardown.ts";
const NAME_OF_A_DELETER = /^(?:delete|remove|truncate|purge|clear)/;

function readSource(file: URL): string {
  return readFileSync(fileURLToPath(file), "utf8");
}

function sourcesOfForTestsFiles(): string[] {
  return readdirSync(fileURLToPath(SRC_DIRECTORY))
    .filter((name) => name.endsWith("-for-tests.ts"))
    .map((name) => readSource(new URL(name, SRC_DIRECTORY)));
}

/** The file a relative specifier names inside the e2e directory; one outside it is `src` code the teardown only calls. */
function e2eFileOf(specifier: string, importer: URL): URL | undefined {
  const target = new URL(specifier, importer);
  if (!target.href.startsWith(E2E_DIRECTORY.href)) return undefined;
  const file = [`${target.href}.ts`, `${target.href}/index.ts`, target.href]
    .map((candidate) => new URL(candidate))
    .find((candidate) => isFile(candidate));
  if (file === undefined) {
    throw new Error(
      `the e2e teardown imports ${specifier}, which names no file`,
    );
  }
  return file;
}

function isFile(file: URL): boolean {
  const path = fileURLToPath(file);
  return existsSync(path) && statSync(path).isFile();
}

/** The names `global-teardown.ts` and every e2e file it imports, transitively, import as values from persistence. */
function teardownPersistenceImports(): string[] {
  const seen = new Set<string>();
  const names = new Set<string>();
  const visit = (file: URL): void => {
    if (seen.has(file.href)) return;
    seen.add(file.href);
    const source = readSource(file);
    persistenceValueImportsOf(source).forEach((name) => names.add(name));
    for (const specifier of relativeSpecifiersOf(source)) {
      const next = e2eFileOf(specifier, file);
      if (next !== undefined) visit(next);
    }
  };
  visit(new URL(E2E_TEARDOWN, E2E_DIRECTORY));
  return [...names].sort();
}

/** What the teardown imports that deletes: a name of a deleter by its shape, or one the source scan found. */
function deletersAmong(
  imported: readonly string[],
  scanned: readonly string[],
): string[] {
  return imported.filter(
    (name) => scanned.includes(name) || NAME_OF_A_DELETER.test(name),
  );
}

describe("the census of cleanup entry points can fail (sabotage)", () => {
  const A_DELETER = `export async function removeRowsForTests(): Promise<void> {
  await sql\`delete from designs where id = 'x'\`;
}
`;
  const A_READER = `export async function findRowsForTests(): Promise<string[]> {
  return sql\`select id from designs\`;
}
`;

  it("reports a new deleting export that is not on the list", () => {
    const found = deletingExportsOf([A_DELETER, ...sourcesOfForTestsFiles()]);

    expect(
      listDisagreements("src deleters", found, EXPECTED_SRC_DELETERS),
    ).toEqual(["src deleters: removeRowsForTests is not in the expected list"]);
  });

  it("reports a listed deleter the scan no longer finds", () => {
    const withoutTheCspDelete = sourcesOfForTestsFiles().filter(
      (source) =>
        !source.includes("export async function deleteCspReportsForTests"),
    );

    expect(
      listDisagreements(
        "src deleters",
        deletingExportsOf(withoutTheCspDelete),
        EXPECTED_SRC_DELETERS,
      ),
    ).toEqual(["src deleters: deleteCspReportsForTests is missing"]);
  });

  it("does not take a reader for a deleter, even in a file that holds one", () => {
    expect(deletingExportsOf([`${A_DELETER}\n${A_READER}`])).toEqual([
      "removeRowsForTests",
    ]);
  });

  it("takes a function that only calls a deleter for one", () => {
    const caller = `export async function cleanEverythingForTests(): Promise<void> {
  await removeRowsForTests();
}
`;

    expect(deletingExportsOf([A_DELETER, caller])).toEqual([
      "cleanEverythingForTests",
      "removeRowsForTests",
    ]);
  });

  it("reads the value imports from persistence and leaves out type imports and other packages", () => {
    const source = `import { type Shape, deleteDesignsForTests as dropDesigns, other } from "@lemnaria/persistence";
import type { Hidden } from "@lemnaria/persistence";
import { notPersistence } from "./local";
`;

    expect(persistenceValueImportsOf(source)).toEqual([
      "deleteDesignsForTests",
      "other",
    ]);
    expect(relativeSpecifiersOf(source)).toEqual(["./local"]);
  });
});

describe("the cleanup entry points, against hand-written lists", () => {
  it("is the five src helpers that delete, in both directions", () => {
    expect(
      listDisagreements(
        "src deleters",
        deletingExportsOf(sourcesOfForTestsFiles()),
        EXPECTED_SRC_DELETERS,
      ),
    ).toEqual([]);
  });

  it("is the two persistence deleters the e2e teardown reaches, in both directions", () => {
    const imported = teardownPersistenceImports();

    expect(
      listDisagreements(
        "e2e teardown deleters",
        deletersAmong(imported, deletingExportsOf(sourcesOfForTestsFiles())),
        EXPECTED_TEARDOWN_DELETERS,
      ),
    ).toEqual([]);
  });

  it("is, in the two support files that clean test organizations, the four the survivor proof calls or stands behind", () => {
    const sources = SUPPORT_CLEANUP_FILES.map((name) =>
      readSource(new URL(name, SUPPORT_DIRECTORY)),
    );

    expect(
      listDisagreements(
        "support cleanups",
        deletingExportsOf(sources),
        EXPECTED_SUPPORT_CLEANUPS,
      ),
    ).toEqual([]);
  });
});

describe("the survivor's rows, offline", () => {
  const SLUG = `${SURVIVOR_SLUG_PREFIX}0123456789`;
  const statements = survivorStatements(1234, SLUG);
  const insertedTables = statements.map(
    (statement) => /^\s*insert into (\w+)/.exec(statement)?.[1],
  );

  it("inserts into each of the 34 tenant tables, the host map and the sign-up table, and into nothing else", () => {
    expect(insertedTables).not.toContain(undefined);
    expect(
      listDisagreements(
        "survivor",
        insertedTables.map(String),
        EXPECTED_TABLES_WITH_ORGANIZATION_ID,
      ),
    ).toEqual([]);
  });

  it("names the organization in every statement, so none relies on a default", () => {
    expect(statementsNotNamingTheOrganization(statements)).toEqual([]);
    expect(
      statementsNotNamingTheOrganization([
        "insert into designs (id, schema_version, document) values ('x', 1, '{}')",
      ]),
    ).toHaveLength(1);
  });

  it("carries each key a cleanup is handed on a row of its own table, and every key differs", () => {
    const rowsOf = (table: string): string =>
      statements
        .filter((s) => new RegExp(`^\\s*insert into ${table}\\b`).test(s))
        .join("\n");

    expect(rowsOf("designs")).toContain(SURVIVOR_KEYS.designId);
    expect(rowsOf("contact_submissions")).toContain(
      SURVIVOR_KEYS.contactRequestId,
    );
    expect(rowsOf("rate_limit_counters")).toContain(
      SURVIVOR_KEYS.counterBucketKey,
    );
    expect(rowsOf("rate_limit_counters")).toContain(
      SURVIVOR_KEYS.staffScopeBucketKey,
    );
    expect(rowsOf("accounts")).toContain(
      `'${SURVIVOR_KEYS.staffMarkerOfTheSurvivor}`,
    );
    expect(rowsOf("csp_reports")).toContain(SURVIVOR_KEYS.cspMarkOfTheSurvivor);
    expect(new Set(Object.values(SURVIVOR_KEYS)).size).toBe(
      Object.values(SURVIVOR_KEYS).length,
    );
  });

  it("holds keys of the shapes the helpers accept, and a writer mark the teardown is not handed", () => {
    for (const marker of [
      SURVIVOR_KEYS.staffMarkerOfTheSurvivor,
      SURVIVOR_KEYS.staffMarkerTheRunIsHanded,
    ]) {
      expect(marker).toMatch(/^[A-Za-z0-9]{8}$/);
    }
    expect(statements.join("\n")).not.toContain(
      SURVIVOR_KEYS.staffMarkerTheRunIsHanded,
    );
    expect(SURVIVOR_KEYS.designId).toMatch(/^[A-Za-z0-9_-]{21}$/);
    expect(SURVIVOR_KEYS.contactRequestId).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    for (const digest of [
      SURVIVOR_KEYS.counterBucketKey,
      SURVIVOR_KEYS.staffScopeBucketKey,
      SURVIVOR_KEYS.cspMarkOfTheSurvivor,
      SURVIVOR_KEYS.cspMarkTheTeardownIsHanded,
    ]) {
      expect(digest).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(SURVIVOR_KEYS.cspMarkOfTheSurvivor).not.toBe(
      SURVIVOR_KEYS.cspMarkTheTeardownIsHanded,
    );
  });

  it("has a slug that no cleanup marker of this file is a prefix of, and that is a host label", () => {
    for (const marker of [DELETED_MARKER, KEPT_MARKER]) {
      expect(SLUG.startsWith(marker)).toBe(false);
    }
    expect(SLUG).toMatch(/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/);
  });

  it("reports a count that moved, in either direction, and nothing that stayed", () => {
    const before: RowCounts = new Map([
      ["designs@9", 3],
      ["accounts@9", 1],
    ]);
    const after: RowCounts = new Map([
      ["designs@9", 2],
      ["accounts@9", 1],
      ["presets@9", 1],
    ]);

    expect(countChanges("step", before, after)).toEqual([
      "step: designs@9 went from 3 to 2 rows",
      "step: presets@9 went from 0 to 1 rows",
    ]);
    expect(
      tablesHoldingNothing(after, ["designs", "presets", "csp_reports"], 9),
    ).toEqual(["csp_reports"]);
  });
});

function statementsNotNamingTheOrganization(
  statements: readonly string[],
): string[] {
  return statements.filter(
    (statement) => !statement.includes("organization_id"),
  );
}

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  /** Clear of ordinals 1 to 3, which the rehearsal and the live apply's own plants use for their global keys at 0047. */
  const DELETED_ORDINAL = 7;
  const KEPT_ORDINAL = 8;

  let client: Client;
  let deleted: PlantedOrganization;
  let kept: PlantedOrganization;

  const catalogueTables = async (): Promise<string[]> =>
    (
      await rowsOf(
        client,
        `select c.relname as table_name
         from pg_attribute a join pg_class c on c.oid = a.attrelid
         where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.attname = 'organization_id'
           and not a.attisdropped
         order by c.relname`,
      )
    ).map((row) => String(row["table_name"]));

  const foreignKeysOfPublic = async (): Promise<
    { table: string; parent: string }[]
  > =>
    (
      await rowsOf(
        client,
        `select child.relname as table_name, parent.relname as parent_name
         from pg_constraint con
         join pg_class child on child.oid = con.conrelid
         join pg_class parent on parent.oid = con.confrelid
         where con.contype = 'f' and con.connamespace = 'public'::regnamespace`,
      )
    ).map((row) => ({
      table: String(row["table_name"]),
      parent: String(row["parent_name"]),
    }));

  const organizationsHolding = async (
    table: string,
  ): Promise<Map<number, number>> =>
    new Map(
      (
        await rowsOf(
          client,
          `select organization_id::int as organization_id, count(*)::int as count from ${table}
           group by 1`,
        )
      ).map((row) => [Number(row["organization_id"]), Number(row["count"])]),
    );

  beforeAll(async () => {
    client = new Client(liveTestDatabaseUrl);
    client.on("error", () => undefined);
    await client.connect();
    const [deletedPair, keptPair] = [
      await createTestOrganizations(liveTestDatabaseUrl, DELETED_MARKER),
      await createTestOrganizations(liveTestDatabaseUrl, KEPT_MARKER),
    ];
    deleted = { id: Number(deletedPair.a), ordinal: DELETED_ORDINAL };
    kept = { id: Number(keptPair.a), ordinal: KEPT_ORDINAL };
  });

  afterAll(async () => {
    await removeMarkedOrganizations(liveTestDatabaseUrl, DELETED_MARKER);
    await removeMarkedOrganizations(liveTestDatabaseUrl, KEPT_MARKER);
    await client.end().catch(() => undefined);
  });

  it("is the set of tables that carry organization_id in the catalogue, in both directions", async () => {
    const found = await catalogueTables();

    expect(
      listDisagreements(
        "catalogue against the hand-written list",
        found,
        EXPECTED_TABLES_WITH_ORGANIZATION_ID,
      ),
    ).toEqual([]);
    expect(
      listDisagreements(
        "catalogue against the cleanup list",
        found,
        ORGANIZATION_CLEANUP_TABLES,
      ),
    ).toEqual([]);
  });

  it("clears every foreign key between listed tables child first, whatever the catalogue holds", async () => {
    expect(
      orderFindings(ORGANIZATION_CLEANUP_TABLES, await foreignKeysOfPublic()),
    ).toEqual([]);
  });

  it("plants a row of each organization in every listed table, then leaves no row of the removed one and every row of the other", async () => {
    const all: PlantedOrganizations = {
      lemnaria: { id: LEMNARIA_ORGANIZATION, ordinal: 1 },
      a: deleted,
      b: kept,
    };
    for (const organization of [deleted, kept]) {
      await plantOneOrganization(client, organization, all);
      await plantTablesThePlantsLeaveOut(organization);
    }
    const before = await countsByTable();
    expect(tablesWithoutRows(before, deleted.id)).toEqual([]);
    expect(tablesWithoutRows(before, kept.id)).toEqual([]);

    await removeMarkedOrganizations(liveTestDatabaseUrl, DELETED_MARKER);
    const after = await countsByTable();

    expect(tablesWithRows(after, deleted.id)).toEqual([]);
    expect(rowsOfOrganization(after, kept.id)).toEqual(
      rowsOfOrganization(before, kept.id),
    );
    expect(rowsOfOrganization(after, LEMNARIA_ORGANIZATION)).toEqual(
      rowsOfOrganization(before, LEMNARIA_ORGANIZATION),
    );
    expect(await organizationRowExists(deleted.id)).toBe(false);
    expect(await organizationRowExists(kept.id)).toBe(true);
  });

  /**
   * `plantOneOrganization` fills 22 of the 36 listed tables. The other fourteen are reached here, so none is left unplanted:
   * the five singletons and `organization_settings` are copies of organization 2's seeded row with the organization
   * changed, the two entitlement and four billing tables get a row each, the platform host map gets a host of its own, and the sign-up
   * table a consumed row naming the organization.
   * No listed table is unreachable.
   */
  async function plantTablesThePlantsLeaveOut(
    organization: PlantedOrganization,
  ): Promise<void> {
    for (const table of TABLES_CLONED_FROM_ORGANIZATION_TWO) {
      await client.query(clonedFromOrganizationTwo(table, organization.id));
    }
    for (const statement of [
      ...entitlementPlantStatements(organization.id),
      ...billingPlantStatements(organization.id),
    ]) {
      await client.query(statement);
    }
    await client.query(
      `insert into organization_domains (host, organization_id, kind)
       values ('w8a-clean-${String(organization.ordinal)}.invalid', ${String(organization.id)}, 'probe')`,
    );
    await client.query(
      consumedSignUpStatement(
        `w8a-clean-${String(organization.ordinal)}`,
        organization.id,
      ),
    );
  }

  async function countsByTable(): Promise<CountsByTable> {
    const counts = new Map<string, Map<number, number>>();
    for (const table of ORGANIZATION_CLEANUP_TABLES) {
      counts.set(table, await organizationsHolding(table));
    }
    return counts;
  }

  async function organizationRowExists(id: number): Promise<boolean> {
    const rows = await rowsOf(
      client,
      "select 1 from organizations where id = $1",
      [id],
    );
    return rows.length === 1;
  }
});

/** One cleanup run with the arguments its real callers pass; it answers findings of its own beyond the counts that moved. */
interface CleanupStep {
  readonly name: string;
  readonly run: () => Promise<readonly string[]>;
}

async function withoutFindings(
  work: () => Promise<unknown>,
): Promise<string[]> {
  await work();
  return [];
}

const SURVIVOR_SUITE_NAME =
  "a planted row of a non-test organization survives every cleanup (W9-6, ADR 0151; live test database)";

if (!isLiveTestDatabaseConfigured)
  announceSkippedLiveSuite(SURVIVOR_SUITE_NAME);

describe.skipIf(!isLiveTestDatabaseConfigured)(SURVIVOR_SUITE_NAME, () => {
  const STEP_TIMEOUT_MS = 120_000;
  const PAIR_DESIGN_ID_LENGTH = 21;

  let client: Client;
  let survivor: PlantedSurvivor;

  beforeAll(async () => {
    client = new Client(liveTestDatabaseUrl);
    client.on("error", () => undefined);
    await client.connect();
    await removeSurvivorsLeftOver();
    survivor = await plantSurvivor(client);
  }, STEP_TIMEOUT_MS);

  afterAll(async () => {
    try {
      await removeSurvivorsLeftOver();
    } finally {
      await client.end().catch(() => undefined);
    }
  }, STEP_TIMEOUT_MS);

  it("holds a row of its own in each of the 34 tenant tables, the host map and the sign-up table, and is not a test organization", async () => {
    const counts = await ownerRowCounts(client, ORGANIZATION_CLEANUP_TABLES, [
      survivor.id,
    ]);

    expect(survivor.id).toBeGreaterThanOrEqual(3);
    expect(survivor.slug.startsWith(SURVIVOR_SLUG_PREFIX)).toBe(true);
    expect(
      tablesHoldingNothing(
        counts,
        EXPECTED_TABLES_WITH_ORGANIZATION_ID,
        survivor.id,
      ),
    ).toEqual([]);
  });

  it(
    "keeps every row through the organization-scoped deletes, the writer-mark delete and the test-organization cleanups, and Lemnaria's counts do not move",
    async () => {
      const findings = await findingsOfRunning([
        {
          name: "deleteDesignsForTests",
          run: () =>
            withoutFindings(() =>
              deleteDesignsForTests(LEMNARIA_ORGANIZATION, [
                SURVIVOR_KEYS.designId,
              ]),
            ),
        },
        {
          name: "deleteContactSubmissionsForTests",
          run: () =>
            withoutFindings(() =>
              deleteContactSubmissionsForTests(LEMNARIA_ORGANIZATION, [
                SURVIVOR_KEYS.contactRequestId,
              ]),
            ),
        },
        {
          name: "deleteRateLimitCountersForTests",
          run: () =>
            withoutFindings(() =>
              deleteRateLimitCountersForTests(LEMNARIA_ORGANIZATION, [
                SURVIVOR_KEYS.counterBucketKey,
              ]),
            ),
        },
        {
          // Keyed by the writer mark alone (D14): see `SURVIVOR_KEYS.cspMarkTheTeardownIsHanded`.
          name: "deleteCspReportsForTests",
          run: () =>
            withoutFindings(() =>
              deleteCspReportsForTests([
                SURVIVOR_KEYS.cspMarkTheTeardownIsHanded,
              ]),
            ),
        },
        {
          name: "createTestOrganizations (sweeping its marker's leftovers) then removeMarkedOrganizations",
          run: () => sweepThenRemoveMarkedPair(),
        },
        {
          name: "createTestOrganizations then removePair",
          run: () => createThenRemovePair(),
        },
      ]);

      expect(findings).toEqual([]);
    },
    STEP_TIMEOUT_MS,
  );

  /**
   * `removeStaffFixturesForTests` finds a staff scenario's rows by the marker their ids start with, with no
   * organization predicate, so it is the one deleter here that is keyed by a run's marker (allowed by ADR 0151's
   * marker reading; see its 2026-12-16 note). The survivor's staff rows carry
   * another marker, and its counter carries the scope's bucket key, which the organization-keyed counter delete must
   * leave. Both shapes of the call exist: the world's, with the counters' keys and their organization, and the bare
   * marker. A control: it is red if a marker delete ever reaches a row that does not carry the run's marker.
   */
  it(
    "keeps every row through removeStaffFixturesForTests, with its scope and without it",
    async () => {
      const findings = await findingsOfRunning([
        {
          name: "removeStaffFixturesForTests(marker, { rateLimitKeys, organizationId })",
          run: () =>
            withoutFindings(() =>
              removeStaffFixturesForTests(
                SURVIVOR_KEYS.staffMarkerTheRunIsHanded,
                {
                  rateLimitKeys: [SURVIVOR_KEYS.staffScopeBucketKey],
                  organizationId: LEMNARIA_ORGANIZATION,
                },
              ),
            ),
        },
        {
          name: "removeStaffFixturesForTests(marker)",
          run: () =>
            withoutFindings(() =>
              removeStaffFixturesForTests(
                SURVIVOR_KEYS.staffMarkerTheRunIsHanded,
              ),
            ),
        },
      ]);

      expect(findings).toEqual([]);
    },
    STEP_TIMEOUT_MS,
  );

  /**
   * The owner's counts of the survivor's and organization 2's rows before the first step and after each, so a finding
   * names the cleanup that moved a count. Organization 2 is watched in every step: a cleanup handed organization 2
   * must change nothing of its, since no row of it carries a key of the survivor's.
   */
  async function findingsOfRunning(
    steps: readonly CleanupStep[],
  ): Promise<string[]> {
    const watched = [survivor.id, LEMNARIA_ORGANIZATION];
    const findings: string[] = [];
    let before: RowCounts = await ownerRowCounts(
      client,
      ORGANIZATION_CLEANUP_TABLES,
      watched,
    );
    for (const step of steps) {
      findings.push(...(await step.run()).map((own) => `${step.name}: ${own}`));
      const after = await ownerRowCounts(
        client,
        ORGANIZATION_CLEANUP_TABLES,
        watched,
      );
      findings.push(...countChanges(step.name, before, after));
      before = after;
    }
    return findings;
  }

  /** The second call of `createTestOrganizations` removes what the first left under the marker, as an interrupted suite's would be. */
  async function sweepThenRemoveMarkedPair(): Promise<string[]> {
    const interrupted = await createPairHoldingADesign(DELETED_MARKER);
    const pair = await createPairHoldingADesign(DELETED_MARKER);
    const swept = await organizationsStillThere([interrupted.a, interrupted.b]);
    await removeMarkedOrganizations(liveTestDatabaseUrl, DELETED_MARKER, [
      "rate_limit_counters",
      "csp_reports",
    ]);
    const removed = await organizationsStillThere([pair.a, pair.b]);
    return [
      ...swept.map(
        (id) =>
          `the sweep left organization ${String(id)} of the interrupted run`,
      ),
      ...removed.map(
        (id) => `removeMarkedOrganizations left organization ${String(id)}`,
      ),
    ];
  }

  async function createThenRemovePair(): Promise<string[]> {
    const pair = await createPairHoldingADesign(KEPT_MARKER);
    await removePair(liveTestDatabaseUrl, KEPT_MARKER);
    return (await organizationsStillThere([pair.a, pair.b])).map(
      (id) => `removePair left organization ${String(id)}`,
    );
  }

  /** Each marked organization holds a design of its own, so the removal has rows to remove. `designs.id` is a global key (ADR 0197 decision 10), so each id carries its organization's id. */
  async function createPairHoldingADesign(
    marker: string,
  ): Promise<{ a: number; b: number }> {
    const created = await createTestOrganizations(liveTestDatabaseUrl, marker);
    const pair = { a: Number(created.a), b: Number(created.b) };
    for (const id of [pair.a, pair.b]) {
      await client.query(
        `insert into designs (id, schema_version, document, organization_id) values ($1, 1, '{}', $2)`,
        [`w9pair${String(id)}`.padEnd(PAIR_DESIGN_ID_LENGTH, "_"), id],
      );
    }
    return pair;
  }

  async function organizationsStillThere(
    ids: readonly number[],
  ): Promise<number[]> {
    const rows = await rowsOf(
      client,
      "select id::int as id from organizations where id = any($1::bigint[])",
      [[...ids]],
    );
    return rows.map((row) => Number(row["id"]));
  }

  async function removeSurvivorsLeftOver(): Promise<void> {
    for (const id of await leftoverSurvivorIds(client)) {
      console.warn(
        `[W9-6] removing the survivor organization ${String(id)} an earlier run left`,
      );
      await removeSurvivorById(client, id, ORGANIZATION_CLEANUP_TABLES);
    }
  }
});

type CountsByTable = ReadonlyMap<string, ReadonlyMap<number, number>>;

function rowsOfOrganization(
  counts: CountsByTable,
  organizationId: number,
): Record<string, number> {
  return Object.fromEntries(
    [...counts].map(([table, byOrganization]) => [
      table,
      byOrganization.get(organizationId) ?? 0,
    ]),
  );
}

function tablesWithRows(
  counts: CountsByTable,
  organizationId: number,
): string[] {
  return [...counts.keys()].filter(
    (table) => (counts.get(table)?.get(organizationId) ?? 0) > 0,
  );
}

function tablesWithoutRows(
  counts: CountsByTable,
  organizationId: number,
): string[] {
  const held = tablesWithRows(counts, organizationId);
  return [...counts.keys()].filter((table) => !held.includes(table));
}
