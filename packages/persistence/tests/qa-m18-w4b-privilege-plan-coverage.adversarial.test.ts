import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { W4B_BUILDERS } from "./support/qa-m18-w4b-builder-catalogue.js";

/**
 * M18 W4b-15 asks that the privilege test plan every converted statement as the application role. That test is skipped
 * without an application-role connection, so a builder it forgot would stay forgotten. This reads the exported builders
 * of the five statement modules and the privilege test's source, and fails for an exported builder that the privilege
 * test never names, or that this wave's own catalogue (used by the other adversarial files) does not carry.
 */
const TESTS = dirname(fileURLToPath(import.meta.url));
const SOURCE = resolve(TESTS, "../src");
const MODULES = [
  "account-statements.ts",
  "account-email-change-statements.ts",
  "session-statements.ts",
  "account-kitchen-statements.ts",
  "account-kitchen-notes-statement.ts",
];

function exportedBuilders(file: string): string[] {
  const source = readFileSync(join(SOURCE, file), "utf8");
  return [...source.matchAll(/^export function (\w+Statements?)\b/gm)].map(
    (match) => String(match[1]),
  );
}

describe("every exported statement builder of the W4b modules is planned as the application role", () => {
  const privilegeTest = readFileSync(
    join(TESTS, "application-role-privileges.test.ts"),
    "utf8",
  );
  const builders = MODULES.flatMap(exportedBuilders);

  it("finds the builders, so the scan reads real modules", () => {
    expect(builders.length).toBeGreaterThanOrEqual(37);
  });

  it.each(builders.map((name) => [name] as const))(
    "%s is built in the privilege test",
    (name) => {
      expect(privilegeTest).toMatch(new RegExp(`\\b${name}\\(`));
    },
  );

  it.each(builders.map((name) => [name] as const))(
    "%s is built by the adversarial catalogue",
    (name) => {
      const catalogue = readFileSync(
        join(TESTS, "support/qa-m18-w4b-builder-catalogue.ts"),
        "utf8",
      );

      expect(catalogue).toMatch(new RegExp(`\\b${name}\\(`));
      expect(W4B_BUILDERS.length).toBeGreaterThan(0);
    },
  );
});
