import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { readMigrationFiles } from "../src/migration-files.js";
import {
  FIRST_SEEDLESS_VERSION,
  assertNoSeedVersionIsForgotten,
} from "./support/ledger-forget-floor.js";
import { laterMigrationIsolationFindings } from "./support/later-migration-isolation.js";

/**
 * The floor under a raw ledger forget (the M18 W9 fix round): a version below the first seedless one re-runs a seed file,
 * which only `prepareSeedReapply` may do. Offline, and it imports only the pure check: `migration-ledger-probe.ts`
 * opens connections, so the live-suite census would count a file that imported it.
 */

const TESTS_DIRECTORY = dirname(fileURLToPath(import.meta.url));

function textOf(relativePath: string): string {
  return readFileSync(join(TESTS_DIRECTORY, relativePath), "utf8");
}

describe("assertNoSeedVersionIsForgotten", () => {
  it.each<[string, number[]]>([
    ["the first seed file", [9]],
    ["the very first migration", [1]],
    ["the last seed file", [35]],
    ["the old gap arm's version", [2]],
    ["a seedless version beside a seed one", [36, 37, 9]],
    ["zero and negatives", [0, -1]],
  ])("refuses %s", (_label, versions) => {
    expect(() => {
      assertNoSeedVersionIsForgotten(versions);
    }).toThrow(/refuses version .* prepareSeedReapply/);
  });

  it("names every refused version and none of the allowed ones", () => {
    expect(() => {
      assertNoSeedVersionIsForgotten([36, 24, 9, 40]);
    }).toThrow(/refuses version 24, 9:/);
  });

  it.each<[string, number[]]>([
    ["the first seedless version", [FIRST_SEEDLESS_VERSION]],
    ["a suffix from the first seedless version", [36, 37, 54, 55]],
    ["an empty forget", []],
  ])("allows %s", (_label, versions) => {
    expect(() => {
      assertNoSeedVersionIsForgotten(versions);
    }).not.toThrow();
  });
});

describe("FIRST_SEEDLESS_VERSION is the number the migrations say", () => {
  it("is the version of the first file after the last seed insert, read from the files", () => {
    const files = readMigrationFiles().filter(({ version }) => version <= 55);
    const seedVersions = laterMigrationIsolationFindings(files, 0)
      .filter(({ rule }) => rule === "insert-without-organization")
      .map(({ fileName }) => Number(fileName.slice(0, 4)));

    expect(Math.max(...seedVersions) + 1).toBe(FIRST_SEEDLESS_VERSION);
  });

  it.each(["migrate.test.ts", "migration-ledger-probe.test.ts"])(
    "equals the constant %s writes for itself",
    (fileName) => {
      const [, written] =
        /const FIRST_SEEDLESS_VERSION = (\d+);/.exec(textOf(fileName)) ?? [];

      expect(Number(written)).toBe(FIRST_SEEDLESS_VERSION);
    },
  );
});

describe("forgetAppliedMigrations checks the floor before it touches a connection", () => {
  const probeText = textOf("support/migration-ledger-probe.ts");
  const body = probeText.slice(
    probeText.indexOf("export async function forgetAppliedMigrations"),
    probeText.indexOf("export async function prepareSeedReapply"),
  );

  it("calls the floor first, before the database URL check and before neon()", () => {
    const floor = body.indexOf("assertNoSeedVersionIsForgotten(versions)");

    expect(floor).toBeGreaterThan(-1);
    expect(floor).toBeLessThan(body.indexOf("assertSafeTestDatabaseUrl("));
    expect(floor).toBeLessThan(body.indexOf("neon("));
  });
});
