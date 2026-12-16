import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { readMigrationFiles } from "../src/migration-files.js";
import {
  FIRST_SEEDLESS_VERSION,
  assertForgetIsContiguousSuffix,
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

/**
 * The seed inserts are found by W9-4's lexical function, so this inherits its blindness: a seed inside a `do` block would
 * not be seen (the logic review's N5). Today no seed sits in one, which the grep of every migration for line-start DML
 * showed; a future one is a later file, past the cut-off this reads.
 */
describe("FIRST_SEEDLESS_VERSION is the number the migrations say", () => {
  it("is the version of the first file after the last seed insert W9-4 finds (blind to do blocks)", () => {
    const files = readMigrationFiles().filter(({ version }) => version <= 55);
    const seedVersions = laterMigrationIsolationFindings(files, 0)
      .filter(({ rule }) => rule === "insert-without-organization")
      .map(({ fileName }) => Number(fileName.slice(0, 4)));

    expect(Math.max(...seedVersions) + 1).toBe(FIRST_SEEDLESS_VERSION);
  });
});

describe("assertForgetIsContiguousSuffix", () => {
  const LAST = 55;

  it.each<[string, number[]]>([
    ["a single version that leaves a hole above it", [40]],
    ["two versions with a hole between them", [36, 38]],
    ["a run that stops short of the last file", [36, 37, 38]],
    ["a run past the last file", [54, 55, 56]],
    ["a suffix with one version missing in the middle", [50, 51, 53, 54, 55]],
  ])("refuses %s", (_label, versions) => {
    expect(() => {
      assertForgetIsContiguousSuffix(versions, LAST);
    }).toThrow(/forgetAppliedMigrations refuses versions .* hole/);
  });

  it.each<[string, number[]]>([
    ["the whole seedless suffix", Array.from({ length: 20 }, (_, i) => 36 + i)],
    ["only the last version", [55]],
    ["a suffix given out of order", [55, 53, 54]],
    ["a suffix with a repeated version", [54, 55, 55]],
    ["an empty forget", []],
  ])("allows %s", (_label, versions) => {
    expect(() => {
      assertForgetIsContiguousSuffix(versions, LAST);
    }).not.toThrow();
  });
});

describe("forgetAppliedMigrations checks the floor before it touches a connection", () => {
  const probeText = textOf("support/migration-ledger-probe.ts");
  const body = probeText.slice(
    probeText.indexOf("export async function forgetAppliedMigrations"),
    probeText.indexOf("export async function prepareSeedReapply"),
  );

  it.each([
    "assertNoSeedVersionIsForgotten(versions)",
    "assertForgetIsContiguousSuffix(versions,",
  ])("calls %s before the database URL check and before neon()", (check) => {
    const position = body.indexOf(check);

    expect(position).toBeGreaterThan(-1);
    expect(position).toBeLessThan(body.indexOf("assertSafeTestDatabaseUrl("));
    expect(position).toBeLessThan(body.indexOf("neon("));
  });
});
