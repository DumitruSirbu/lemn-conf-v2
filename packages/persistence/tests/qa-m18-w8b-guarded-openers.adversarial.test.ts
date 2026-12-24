import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * M18 W8b review, no database. The driver's own error for a malformed connection string prints the whole string,
 * password included, so a file that hands a credential to the driver directly can leak it into a test log. Each file
 * W8b added that holds the application or owner credential must open it through `openDatabase` or
 * `openDatabaseSession`, which refuse a malformed value without quoting it (`src/open-database.ts`). This reads the
 * files' code, not their behaviour: opening a connection is what they do, and none of them can run offline.
 */
const TESTS_DIRECTORY = dirname(fileURLToPath(import.meta.url));

const FILES_HOLDING_A_CREDENTIAL = [
  "migration-0054-catalogue.live.test.ts",
  "qa-m18-w8b-guard-drift-and-break-glass.live.test.ts",
  "qa-m18-w8b-on-conflict-do-nothing.application-role.test.ts",
  "rls-on-conflict.application-role.test.ts",
  "rls-organization-isolation.application-role.test.ts",
  "support/application-role-transactions.ts",
  "support/planted-organization-pair.ts",
  "support/tenant-table-grants.ts",
  "support/two-role-connections.ts",
];

const RAW_DRIVER_OPENER = /(?<![\w.])neon\(|\bnew\s+(?:Client|Pool)\(/;

function codeOf(fileName: string): string {
  return readFileSync(join(TESTS_DIRECTORY, fileName), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

describe("the W8b files that hold a credential open it through the guarded opener", () => {
  it.each(FILES_HOLDING_A_CREDENTIAL)(
    "%s calls neither neon( nor new Client( nor new Pool(",
    (fileName) => {
      expect(codeOf(fileName)).not.toMatch(RAW_DRIVER_OPENER);
    },
  );

  it("sees a raw opener where there is one, so the check above is not vacuous", () => {
    expect("const sql = neon(url);").toMatch(RAW_DRIVER_OPENER);
    expect("const client = new Client(url);").toMatch(RAW_DRIVER_OPENER);
    expect("const sql = openDatabase(url);").not.toMatch(RAW_DRIVER_OPENER);
    expect("openDatabaseSession(url)").not.toMatch(RAW_DRIVER_OPENER);
  });
});
