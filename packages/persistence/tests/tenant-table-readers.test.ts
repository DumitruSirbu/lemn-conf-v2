import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * Every test file that reads a tenant table list, classed as a rule test (the live list) or a history test (M18's
 * frozen list), so that a new reader has to be classed and cannot reach for whichever list is nearer.
 * The scan reads the `import` lines, so a list reached any other way is not seen: the lists are exported from the two
 * files named below and from nowhere else.
 */
const TESTS = dirname(fileURLToPath(import.meta.url));
const LIVE_LIST_IMPORT = new RegExp('/tenant-tables\\.js"');
const FROZEN_LIST_IMPORT = new RegExp('/m18-tables\\.js"');

/** Files that compare the live catalogue, current statements, current grants or a synthetic control with every table. */
const RULE_READERS = [
  "migration-0051-0052-foreign-keys.application-role.test.ts",
  "migration-0051-0052-foreign-keys.live.test.ts",
  "migration-0054-catalogue.live.test.ts",
  "migration-0057-text.test.ts",
  "migration-0058-text.test.ts",
  "migration-0059-text.test.ts",
  "migration-ledger-probe.test.ts",
  "no-default-inserts.test.ts",
  "no-default.live.test.ts",
  "qa-m18-w1-organization-tables.adversarial.test.ts",
  "qa-m18-w6b-preset-statements.adversarial.test.ts",
  "qa-m18-w8b-guard-drift-and-break-glass.live.test.ts",
  "qa-m21-w3-s2-every-list-knows-the-tables.adversarial.test.ts",
  "qa-m21-w3-s2-runbook-claims.adversarial.test.ts",
  "rls-isolation-property.application-role.test.ts",
  "rls-organization-isolation.application-role.test.ts",
  "row-security-catalogue.test.ts",
  "support/later-migration-isolation.ts",
  "support/no-default-inserts.ts",
  "support/organization-predicate-census.ts",
  "support/organization-predicate-check.ts",
  "support/planted-organization-pair.ts",
  "support/property-organization-pool.ts",
  "support/qa-m18-w6a-scope-census.ts",
  "support/seed-reapply.ts",
  "support/tenant-table-agreement.ts",
  "tenant-tables.test.ts",
  "test-organization-cleanup.live.test.ts",
];

/** Files that describe M18: migration text up to `0055`, an M18 runbook block, or a scratch schema stopped there. */
const HISTORY_READERS = [
  "later-migration-isolation.test.ts",
  "m18-break-glass-runbook.test.ts",
  "m18-contract-preflight-text.test.ts",
  "m18-deploy-order-runbook.test.ts",
  "migration-0037-0042-text.test.ts",
  "migration-0048-0053-rehearsal.live.test.ts",
  "migration-0048-0053-text.test.ts",
  "migration-0054-catalogue.live.test.ts",
  "migration-0054-text.test.ts",
  "migration-0055-text.test.ts",
  "migration-ledger-probe.test.ts",
  "qa-m18-w1-organization-tables.adversarial.test.ts",
  "qa-m18-w8a-catalogue-checks.adversarial.test.ts",
  "qa-m21-w3-s2-every-list-knows-the-tables.adversarial.test.ts",
  "row-security-catalogue.test.ts",
  "support/m18-rehearsal-plants.ts",
  "support/seed-reapply.ts",
  "support/tenant-tables.ts",
  "tenant-tables.test.ts",
];

function importersOf(listImport: RegExp): string[] {
  return [
    ...readdirSync(TESTS),
    ...readdirSync(join(TESTS, "support")).map((name) => `support/${name}`),
  ]
    .filter((name) => name.endsWith(".ts"))
    .filter((name) => listImport.test(readFileSync(join(TESTS, name), "utf8")))
    .sort();
}

describe("the test files that read a tenant table list", () => {
  it("are the rule tests that read the live list, each classed by hand", () => {
    expect(importersOf(LIVE_LIST_IMPORT)).toEqual([...RULE_READERS].sort());
  });

  it("are the history tests that read M18's frozen list, each classed by hand", () => {
    expect(importersOf(FROZEN_LIST_IMPORT)).toEqual(
      [...HISTORY_READERS].sort(),
    );
  });

  it("sees the lists' own importers, so the scan cannot read nothing and pass", () => {
    expect(importersOf(LIVE_LIST_IMPORT).length).toBeGreaterThan(10);
    expect(importersOf(FROZEN_LIST_IMPORT).length).toBeGreaterThan(10);
  });
});
