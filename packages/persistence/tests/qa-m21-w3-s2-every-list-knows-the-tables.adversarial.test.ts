import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { M18_TENANT_TABLES } from "./support/m18-tables.js";
import { TENANT_TABLES_ADDED_AFTER_M18 } from "./support/tenant-tables.js";

/**
 * M21 W3 slices S2b and S2d, adversarial (no database): a sweep of the repository for any file that lists M18's tenant
 * tables and does not know the two M21 tables, which a plan's own list of files cannot catch. A file that names twelve
 * or more of the 27 tables is a list, a census, a runbook or a fixture of them. It must name both new tables, or take
 * them from a helper that does, or be one of the files below, each of which is M18's own frozen record or a document of
 * history. A new file that lists the tables and omits the new ones turns this red and is added to neither side by hand.
 */
const REPOSITORY_ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const LIST_THRESHOLD = 12;
const SCANNED_ROOTS = [
  "packages/persistence/src",
  "packages/persistence/tests",
  "apps/web/src",
  "apps/web/tests",
  "scripts",
  ".github",
  "docs/runbooks",
  "docs/best-practices",
];
const SKIPPED_DIRECTORIES = new Set([
  "node_modules",
  ".next",
  "dist",
  "migrations",
]);
const TEXT_FILE = /\.(ts|tsx|mjs|js|sql|md|yml|yaml|json|sh)$/;
const NEW_TABLES = TENANT_TABLES_ADDED_AFTER_M18.filter(
  (table) => table !== "organization_settings",
);
/** What a list takes its tables from: a file that imports one of these inherits the new tables. */
const DERIVING_IMPORTS = [
  "entitlement-table-plants",
  "tenant-tables.js",
  "tenant-table-agreement",
  "test-organizations.js",
];

/**
 * Files that name twelve or more of M18's tables and are right not to know the M21 ones, each for its own reason, read
 * in this tree on 2026-12-26 (the plan's D10 "Checked and unchanged" names only some of them):
 * - M18's frozen records, plans and rehearsals of its own 27 tables: `m18-tables.ts`, `m18-contract-catalogue.ts`,
 *   `m18-rehearsal-plants.ts`, `m18-rehearsal-plants-before-d10.ts`, `m18-key-opening-cases.ts` (global keys M18
 *   opens), `m18-contract-preflight.sql` and its text test, the 0043 to 0047 and 0048 to 0053 text tests and the
 *   rehearsal, `qa-m18-w5-statement-organization-rule` and `qa-m18-w8a-catalogue-checks`, and
 *   `later-migration-isolation.test.ts`, which reads files up to 55 against M18's list, and M23's
 *   `qa-m23-w2-s1-frozen-and-live-lists`, which writes M18's 27 out by hand as the control its census cases build their
 *   catalogues from (it reads the live list, the new tables included, through `insertsWithoutOrganization`).
 * - Text that names tables without enumerating them: `design-db-restore.md` is prose about restoring `designs`, `presets`
 *   and the price tables from their own exports, which D12 says the new tables are not in, and
 *   `staff-fixtures-for-tests.ts` is a fixture that inserts the rows of staff tests and lists no table.
 */
const M18_FROZEN_OR_HISTORICAL = new Set([
  "docs/runbooks/m18-contract-preflight.sql",
  "docs/runbooks/design-db-restore.md",
  "packages/persistence/tests/support/m18-tables.ts",
  "packages/persistence/tests/support/m18-contract-catalogue.ts",
  "packages/persistence/tests/support/m18-rehearsal-plants.ts",
  "packages/persistence/tests/support/m18-rehearsal-plants-before-d10.ts",
  "packages/persistence/tests/support/m18-key-opening-cases.ts",
  "packages/persistence/tests/later-migration-isolation.test.ts",
  "packages/persistence/tests/qa-m23-w2-s1-frozen-and-live-lists.adversarial.test.ts",
  "packages/persistence/tests/qa-m18-w8a-catalogue-checks.adversarial.test.ts",
  "packages/persistence/tests/m18-contract-preflight-text.test.ts",
  "packages/persistence/tests/migration-0048-0053-text.test.ts",
  "packages/persistence/tests/migration-0043-0047-text.test.ts",
  "packages/persistence/tests/migration-0048-0053-rehearsal.live.test.ts",
  "packages/persistence/tests/qa-m18-w5-statement-organization-rule.adversarial.test.ts",
  "packages/persistence/src/staff-fixtures-for-tests.ts",
]);

describe("every list of M18's tenant tables knows the two M21 tables", () => {
  const lists = filesNamingManyTenantTables();

  it("finds the lists the plan names, so the sweep is reading the right tree", () => {
    const found = lists.map(({ path }) => path);

    expect(found).toEqual(
      expect.arrayContaining([
        "packages/persistence/tests/support/test-organizations.ts",
        "packages/persistence/tests/support/tenant-insert-probes.ts",
        "packages/persistence/tests/application-role-privileges.test.ts",
        "docs/runbooks/m18-break-glass.md",
        "docs/runbooks/m18-deploy-order.md",
        "packages/persistence/tests/support/m18-tables.ts",
      ]),
    );
  });

  it("finds no list that omits either new table, except M18's own frozen records", () => {
    const unaware = lists
      .filter(({ path, text }) => !knowsTheNewTables(path, text))
      .map(({ path }) => path)
      .filter((path) => !M18_FROZEN_OR_HISTORICAL.has(path));

    expect(unaware).toEqual([]);
  });

  it("keeps the allowance for frozen files honest: each listed file still exists and still lists the tables", () => {
    const found = new Set(lists.map(({ path }) => path));

    for (const path of M18_FROZEN_OR_HISTORICAL) {
      expect(
        found,
        `${path} no longer lists M18's tables: take it off the allowance`,
      ).toContain(path);
    }
  });

  it("bites: a list of the 27 that names neither new table is found unaware", () => {
    const text = M18_TENANT_TABLES.join("\n");

    expect(knowsTheNewTables("a/new-list.ts", text)).toBe(false);
    expect(
      knowsTheNewTables("a/new-list.ts", `${text}\n${NEW_TABLES.join("\n")}`),
    ).toBe(true);
    expect(
      knowsTheNewTables("a/new-list.ts", `${text}\n${NEW_TABLES[0] ?? ""}`),
    ).toBe(false);
  });
});

describe("the helper that plants a row in each new table is called from every place that plants one row in every table", () => {
  const plantingFiles = [
    "packages/persistence/tests/support/planted-organization-pair.ts",
    "packages/persistence/tests/support/property-organization-pool.ts",
    "packages/persistence/tests/support/w9-survivor.ts",
    "packages/persistence/tests/test-organization-cleanup.live.test.ts",
    "packages/persistence/tests/migration-0051-0052-foreign-keys.live.test.ts",
  ];

  it.each(plantingFiles)("%s calls entitlementPlantStatements", (path) => {
    expect(readRepositoryText(path)).toMatch(/entitlementPlantStatements\(/);
  });

  it("finds no other file that plants a row in `design_notes` and in `csp_report_cursor` without it", () => {
    const planters = allFiles().filter(
      ({ path, text }) =>
        path.startsWith("packages/persistence/tests/") &&
        /insert into design_notes\b/.test(text) &&
        /insert into csp_report_cursor\b|csp_report_cursor/.test(text) &&
        /insert into rate_limit_counters\b/.test(text),
    );

    for (const { path, text } of planters) {
      const knows =
        /entitlementPlantStatements\(|insert into daily_allowance_usage/.test(
          text,
        ) || M18_FROZEN_OR_HISTORICAL.has(path);
      expect(
        knows,
        `${path} plants a row in each M18 table and none in the new ones`,
      ).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------

interface ScannedFile {
  readonly path: string;
  readonly text: string;
}

function knowsTheNewTables(path: string, text: string): boolean {
  if (NEW_TABLES.every((table) => text.includes(table))) return true;
  return (
    DERIVING_IMPORTS.some((name) => text.includes(name)) &&
    !path.includes("m18-")
  );
}

function filesNamingManyTenantTables(): ScannedFile[] {
  return allFiles().filter(({ text }) => {
    const named = M18_TENANT_TABLES.filter((table) =>
      new RegExp(`\\b${table}\\b`).test(text),
    );
    return named.length >= LIST_THRESHOLD;
  });
}

function allFiles(): ScannedFile[] {
  return SCANNED_ROOTS.flatMap((root) => walk(join(REPOSITORY_ROOT, root))).map(
    (absolute) => ({
      path: relative(REPOSITORY_ROOT, absolute),
      text: readFileSync(absolute, "utf8"),
    }),
  );
}

function walk(directory: string): string[] {
  let entries: string[];
  try {
    entries = readdirSync(directory);
  } catch {
    return [];
  }
  return entries.flatMap((entry) => {
    if (SKIPPED_DIRECTORIES.has(entry)) return [];
    const absolute = join(directory, entry);
    if (statSync(absolute).isDirectory()) return walk(absolute);
    return TEXT_FILE.test(entry) ? [absolute] : [];
  });
}

function readRepositoryText(path: string): string {
  return readFileSync(join(REPOSITORY_ROOT, path), "utf8");
}
