import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { EXPECTED_COMPOSITE_FOREIGN_KEYS } from "./support/m18-contract-catalogue.js";
import {
  fencedBlocksOf,
  readRepositoryFile,
  tablesForcedBy0054,
  textBetween,
  valuesListOf,
} from "./support/m18-runbook-text.js";
import { insertsWithoutOrganization } from "./support/no-default-inserts.js";

/**
 * M23 W2 S1, adversarial QA, second file: the cleanup list, the reader classification, and the break-glass runbook.
 *
 * Like its sibling, this file imports neither list file by path (`tenant-table-readers.test.ts` would class it), and it
 * reads `support/test-organizations.ts` as TEXT: that file calls `neon`, so importing it would make the live-suite
 * census class this file as database-reaching.
 */
const TESTS = dirname(fileURLToPath(import.meta.url));
const ORGANIZATION_SETTINGS = "organization_settings";
const ORGANIZATION_DOMAINS = "organization_domains";

function liveTenantTables(): string[] {
  return insertsWithoutOrganization().map(({ table }) => table);
}

// ---------------------------------------------------------------------------------------------------------------------
// The cleanup list, read as text: an offline guard that does not live in a `.live.test.ts` file
// ---------------------------------------------------------------------------------------------------------------------

/** The names of `ORGANIZATION_CLEANUP_TABLES` in a copy of `support/test-organizations.ts`'s text. */
function cleanupListOf(sourceText: string): string[] {
  const start = sourceText.indexOf("export const ORGANIZATION_CLEANUP_TABLES");
  expect(start, "the declaration is in the file").toBeGreaterThanOrEqual(0);
  const end = sourceText.indexOf("];", start);
  return [...sourceText.slice(start, end).matchAll(/^\s+"([a-z_]+)",$/gm)].map(
    (match) => match[1] ?? "",
  );
}

/** Everything wrong with a cleanup list, against the live tenant tables and the composite keys. */
function cleanupFindings(
  list: readonly string[],
  tenantTables: readonly string[],
): string[] {
  const expected = [...tenantTables, ORGANIZATION_DOMAINS];
  return [
    ...list
      .filter((table, index) => list.indexOf(table) !== index)
      .map((table) => `${table} is listed twice`),
    ...expected
      .filter((table) => !list.includes(table))
      .map(
        (table) =>
          `${table} is not cleared: its organization cannot be deleted (23503)`,
      ),
    ...list
      .filter((table) => !expected.includes(table))
      .map((table) => `${table} is cleared and is not a tenant table`),
    ...EXPECTED_COMPOSITE_FOREIGN_KEYS.filter(
      ({ table, parent }) =>
        list.includes(table) &&
        list.includes(parent) &&
        list.indexOf(table) > list.indexOf(parent),
    ).map(
      ({ table, parent }) => `${table} is cleared after its parent ${parent}`,
    ),
  ];
}

describe("ORGANIZATION_CLEANUP_TABLES agrees with the live tenant list, offline (the live file's own arm is the only other guard)", () => {
  const sourceText = readFileSync(
    join(TESTS, "support", "test-organizations.ts"),
    "utf8",
  );
  const list = cleanupListOf(sourceText);

  it("reads a non-trivial list, so an unmatched pattern cannot pass for an empty one", () => {
    expect(list.length).toBeGreaterThanOrEqual(28);
    expect(list.at(-1)).toBe(ORGANIZATION_DOMAINS);
  });

  it("is the live tenant list and the host map, once each, children before parents", () => {
    expect(cleanupFindings(list, liveTenantTables())).toEqual([]);
  });

  it("lists organization_settings, and before the host map", () => {
    expect(list).toContain(ORGANIZATION_SETTINGS);
    expect(list.indexOf(ORGANIZATION_SETTINGS)).toBeLessThan(
      list.indexOf(ORGANIZATION_DOMAINS),
    );
  });

  it("can fail: a list without organization_settings, with one table twice, with a parent first, or with a ghost is refused", () => {
    const without = list.filter((table) => table !== ORGANIZATION_SETTINGS);
    const doubled = [...list, "designs"];
    const parentFirst = [
      ...list.filter((table) => table !== "staff_change_digest_entries"),
      "staff_change_digest_entries",
    ];

    expect(cleanupFindings(without, liveTenantTables())).toEqual([
      "organization_settings is not cleared: its organization cannot be deleted (23503)",
    ]);
    expect(cleanupFindings(doubled, liveTenantTables())).toEqual([
      "designs is listed twice",
    ]);
    expect(cleanupFindings(parentFirst, liveTenantTables())).toEqual([
      "staff_change_digest_entries is cleared after its parent staff_change_digest_rounds",
    ]);
    expect(cleanupFindings([...list, "ghost"], liveTenantTables())).toEqual([
      "ghost is cleared and is not a tenant table",
    ]);
  });

  it("is checked against the live list, not a copy: a planted 29th table is found missing", () => {
    expect(
      cleanupFindings(list, [...liveTenantTables(), "planted_29th"]),
    ).toEqual([
      "planted_29th is not cleared: its organization cannot be deleted (23503)",
    ]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The reader classification: what its import-line scan cannot see
// ---------------------------------------------------------------------------------------------------------------------

function walk(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const ALL_TEST_SOURCES = walk(TESTS).filter((path) => path.endsWith(".ts"));

function nameOf(path: string): string {
  return relative(TESTS, path);
}

const LIVE_AND_FROZEN_IMPORT = new RegExp(
  '/(tenant|m18)-tables\\.js"|/(tenant|m18)-tables(\\.ts)?[\'"`]',
);
const LIST_IDENTIFIER =
  /\b(?:M18_)?(?:TENANT|PLATFORM)_TABLES(?:_BY_FAMILY|_ADDED_AFTER_M18)?\b/;

describe("the reader scan's blind spots, measured", () => {
  it("every test file sits in tests/ or tests/support/: a deeper folder would never be scanned", () => {
    const deeper = ALL_TEST_SOURCES.map(nameOf).filter(
      (name) => name.split("/").length > 2,
    );

    expect(deeper).toEqual([]);
  });

  it("no file re-exports a list, so no consumer of a barrel can escape the scan", () => {
    const reexporters = ALL_TEST_SOURCES.filter((path) =>
      /^export\s+(?:\*|\{[^}]*\})\s+from\s+"[^"]*(?:tenant|m18)-tables\.js"/m.test(
        readFileSync(path, "utf8"),
      ),
    ).map(nameOf);

    expect(reexporters).toEqual([]);
  });

  it("no file imports a list by a spelling the scan misses (single quote, backtick, no extension, .ts extension)", () => {
    const evaders = ALL_TEST_SOURCES.filter((path) => {
      const text = readFileSync(path, "utf8");
      return /(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"`][^'"`]*(?:tenant|m18)-tables(?:\.ts)?['"`]/.test(
        text,
      );
    }).map(nameOf);

    expect(evaders).toEqual([]);
  });

  /**
   * Files that name a list's identifier or hold its table names as literals without importing a list. Each is a copy
   * the classification cannot see; each is judged here, so a new one has to be judged too.
   */
  const JUDGED_PRIVATE_COPIES: Readonly<Record<string, string>> = {
    "qa-m18-w5-statement-organization-rule.adversarial.test.ts":
      "12 tables of the five stores' statements it scans; a scope by design, and it has no settings statement to scan (S2 adds one through the census)",
    "support/qa-m18-w4b-block-scoping.ts":
      "7 session and design tables of the W4b statements it scans; a scope by design",
    "neon-session-store.two-organizations.live.test.ts":
      "2 tables of one store's two-organization test; a scope by design",
    "live-suite-census.test.ts":
      "prose in a reason string: a description of a live file, not a list (its figures are stale, see the report)",
    "support/migration-0054-tables.ts": "a comment naming the live list",
    "support/tenant-insert-probes.ts": "a comment naming the live list",
    "tenant-table-readers.test.ts": "the classification itself",
    "support/m18-tables.ts": "the frozen list itself",
    "qa-m23-w2-s1-frozen-and-live-lists.adversarial.test.ts":
      "this QA's hand copy of M18's 27, on purpose",
    "qa-m23-w2-s1-cleanup-readers-and-runbook.adversarial.test.ts": "this file",
    "support/test-organizations.ts":
      "the cleanup list: guarded above and by the live file's own arm",
    "tenant-table-agreement.test.ts":
      "the live-list control, a hand copy on purpose; it lists organization_settings",
    "support/m18-contract-catalogue.ts": "M18's key lists, by table; history",
    "migration-0043-0047-text.test.ts": "M18's 0043 to 0047 text; history",
    "application-role-privileges.test.ts":
      "grants per table; owed to I (section 6.3)",
    "qa-m18-w5-cross-linked-rows.live.adversarial.test.ts":
      "10 tables of M18 W5's cross-linked rows; history",
  };

  it("every file that names a list identifier or holds 10 tenant tables as literals without importing a list is judged", () => {
    const tableNames = [...liveTenantTables()];
    const unjudged = ALL_TEST_SOURCES.filter((path) => {
      const text = readFileSync(path, "utf8");
      const importsAList = LIVE_AND_FROZEN_IMPORT.test(text);
      const literals = tableNames.filter((name) =>
        new RegExp(`["'\`]${name}["'\`]`).test(text),
      );
      const namesIdentifier = LIST_IDENTIFIER.test(text);
      return !importsAList && (namesIdentifier || literals.length >= 10);
    })
      .map(nameOf)
      .filter((name) => !(name in JUDGED_PRIVATE_COPIES));

    expect(unjudged).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The break-glass runbook: nothing offline compares its generator with the live list
// ---------------------------------------------------------------------------------------------------------------------

describe("the break-glass generator (after 0055) and the live tenant list", () => {
  const BREAK_GLASS = readRepositoryFile("docs/runbooks/m18-break-glass.md");
  const AFTER_0055 = textBetween(
    BREAK_GLASS,
    "-- begin break-glass-generator after-0055",
    "-- end break-glass-generator after-0055",
  );

  it("is a real generator list, read from the runbook: it holds every table 0054 forces (a control that survives slice I's fix)", () => {
    const listed = valuesListOf(AFTER_0055);

    expect(fencedBlocksOf(BREAK_GLASS).length).toBeGreaterThan(0);
    expect(tablesForcedBy0054().length).toBe(27);
    for (const table of tablesForcedBy0054()) {
      expect(listed, table).toContain(table);
    }
  });

  /**
   * TRIPWIRE, owed to slice I (plan section 6.3, `m18-break-glass.md`). Once 0057 forces organization_settings, this
   * generator's STOP line fires on every database, and the break-glass steps emit nothing. The frozen assertions of
   * `m18-break-glass-runbook.test.ts` compare the generator with 0054's 27 tables and pass before and after, so no
   * offline test notices the generator went stale. `it.fails` runs and asserts today's gap; it goes red the moment I adds
   * the 28th table to the generator, which is when it must become a plain assertion.
   */
  it.fails(
    "names every live tenant table (a table the generator omits makes the generator STOP)",
    () => {
      expect([...valuesListOf(AFTER_0055)].sort()).toEqual(
        [...liveTenantTables()].sort(),
      );
    },
  );
});
