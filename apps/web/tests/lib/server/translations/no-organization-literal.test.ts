import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

// M18 W6b-13's bridge guard: the translation modules take their organization from their caller. The bridge that read
// Lemnaria's created rows for a loader nobody had threaded an organization through is deleted, and no organization id
// is minted from a number anywhere in the folder (D4, D9).

const TRANSLATIONS_DIRECTORY = path.resolve(
  import.meta.dirname,
  "../../../../src/lib/server/translations",
);

const FORBIDDEN_PATTERNS: readonly { name: string; pattern: RegExp }[] = [
  {
    name: "the deleted bridge constant",
    pattern: /\bUNTHREADED_TRANSLATION_ORGANIZATION\b/,
  },
  {
    name: "a number cast to OrganizationId (as)",
    pattern: /\b\d+\s+as\s+OrganizationId\b/,
  },
  {
    name: "a number cast to OrganizationId (angle brackets)",
    pattern: /<OrganizationId>\s*\d+/,
  },
];

function sourceFilesOf(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return sourceFilesOf(entryPath);
    return entry.name.endsWith(".ts") ? [entryPath] : [];
  });
}

describe("the translation modules mint no organization of their own", () => {
  const files = sourceFilesOf(TRANSLATIONS_DIRECTORY);

  it("scans the folder's files", () => {
    expect(files.length).toBeGreaterThan(10);
  });

  it.each(FORBIDDEN_PATTERNS)("holds no $name", ({ pattern }) => {
    const offending = files
      .filter((file) => pattern.test(readFileSync(file, "utf8")))
      .map((file) => path.relative(TRANSLATIONS_DIRECTORY, file));

    expect(offending).toEqual([]);
  });
});
