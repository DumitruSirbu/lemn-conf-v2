// M14 C1, A1-11 and M-7: the Romanian copy lock is gone, and the gates that outlived it cannot skip.
//
// `request.test.ts` and `golden-output.test.ts` do not look for the lock's names; nothing yet fails if a later change brings
// the lock, or an early return that skips a freshness gate, back. The other half of A1-11 (the golden output and the
// declaration go red on a one-leaf change in a scratch copy and green when restored) is a run, not a test: C1 ran it by hand
// and quotes it in the report, because a test that rewrites `ro.json` while the rest of the suite reads it would be the
// order-dependent kind this project bans.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

import { describe, expect, it } from "vitest";

const APP_ROOT = resolve(import.meta.dirname, "../..");
const THIS_FILE = resolve(import.meta.dirname, import.meta.filename);

/** The names the lock was known by, spelled in pieces so this file does not name them whole. */
const LOCK_NAMES: readonly string[] = [
  ["approved", "romanian", "messages"].join("-"),
  ["APPROVED", "ROMANIAN", "MESSAGES"].join("_"),
  ["isRomanian", "CopyApproved"].join(""),
];

const SOURCE_DIRECTORIES: readonly string[] = ["src", "tests", "scripts"];
const SKIPPED_DIRECTORIES = new Set(["node_modules", ".next", "test-results"]);
const SOURCE_EXTENSION = /\.(?:ts|tsx|mjs|cjs|js|json)$/u;

function filesUnder(directory: string): readonly string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory).flatMap((name) => {
    if (SKIPPED_DIRECTORIES.has(name)) return [];
    const path = join(directory, name);
    if (statSync(path).isDirectory()) return filesUnder(path);
    return SOURCE_EXTENSION.test(name) ? [path] : [];
  });
}

const SOURCE_FILES = SOURCE_DIRECTORIES.flatMap((name) =>
  filesUnder(join(APP_ROOT, name)),
).filter((path) => path !== THIS_FILE);

describe("the copy lock is gone (A1-11, M-7)", () => {
  it("reads at least the files it claims to, so an empty walk cannot pass", () => {
    expect(SOURCE_FILES.length).toBeGreaterThan(500);
  });

  it("names no part of the lock in any source, test or script of the app", () => {
    const naming = SOURCE_FILES.filter((path) => {
      const text = readFileSync(path, "utf8");
      return LOCK_NAMES.some((name) => text.includes(name));
    }).map((path) => relative(APP_ROOT, path));

    expect(naming).toEqual([]);
  });

  it("has neither the lock's table nor its test on disk", () => {
    expect(
      existsSync(join(APP_ROOT, "tests/support", `${LOCK_NAMES[0] ?? ""}.ts`)),
    ).toBe(false);
    expect(
      existsSync(join(APP_ROOT, "tests/i18n/romanian-copy-lock.test.ts")),
    ).toBe(false);
  });
});

describe("the gates that outlived the lock cannot skip (A1-11: neither skips nor returns early)", () => {
  const GATES: readonly string[] = [
    "tests/i18n/golden-output.test.ts",
    "tests/i18n/request.test.ts",
    "tests/i18n/ro-declaration.test.ts",
    "tests/i18n/catalogue-parity.test.ts",
  ];

  it.each(GATES)("%s declares no skipped, todo or conditional test", (gate) => {
    const text = readFileSync(join(APP_ROOT, gate), "utf8");

    expect(text).not.toMatch(
      /\b(?:it|test|describe)\.(?:skip|skipIf|todo|runIf)\b/u,
    );
    expect(text).not.toMatch(/\bx(?:it|describe)\(/u);
  });

  it.each(GATES)(
    "%s has no bare return at the top of a test body that would end it before its first expectation",
    (gate) => {
      const text = readFileSync(join(APP_ROOT, gate), "utf8");
      // The early return `request.test.ts` held while the lock existed: a test body whose first statement is a guarded return.
      expect(text).not.toMatch(
        /\bit\([^)]*=>\s*\{\s*if\s*\([^)]*\)\s*return;/u,
      );
    },
  );
});
