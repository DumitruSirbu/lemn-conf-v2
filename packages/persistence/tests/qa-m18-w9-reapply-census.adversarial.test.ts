import { readFileSync, readdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { readMigrationFiles } from "../src/migration-files.js";
import { FIRST_SEEDLESS_VERSION } from "./support/ledger-forget-floor.js";

/**
 * Adversarial QA of W9-0b.5 (the M18 W9 plan, D5 and the QA charge: "a reapply site not in the census"). The census in
 * `migration-ledger-probe.test.ts` counts calls by name in `.ts` files; it cannot see an alias, an element access, a
 * `.mts` file, or the versions a call forgets, and `forgetAppliedMigrations` itself refuses nothing below 0036. These
 * arms close the three ways a seed re-run can reach the ledger without being counted. Offline: it parses text only.
 */

const TESTS_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const THIS_FILE_NAME = basename(fileURLToPath(import.meta.url));
const SOURCE_EXTENSION = /\.(?:ts|mts|cts|js|mjs|cjs)$/;

const GUARDED_NAMES = [
  "forgetAppliedMigrations",
  "dropMigrationLedger",
  "prepareSeedReapply",
  "prepareSeedReapplyOn",
] as const;

/** The one expression a raw forget may pass: every version from 0036, read from disk in `migrate.test.ts`. */
const SEEDLESS_VERSIONS_IDENTIFIER = "SEEDLESS_VERSIONS";

interface ParsedFile {
  readonly name: string;
  readonly source: ts.SourceFile;
}

function parse(name: string, text: string): ParsedFile {
  return {
    name,
    source: ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true),
  };
}

function testTreeFiles(): ParsedFile[] {
  return readdirSync(TESTS_DIRECTORY, { recursive: true, encoding: "utf8" })
    .map((path) => path.split("\\").join("/"))
    .filter((name) => SOURCE_EXTENSION.test(name) && name !== THIS_FILE_NAME)
    .sort()
    .map((name) =>
      parse(name, readFileSync(join(TESTS_DIRECTORY, name), "utf8")),
    );
}

function visit(node: ts.Node, onNode: (node: ts.Node) => void): void {
  onNode(node);
  ts.forEachChild(node, (child) => {
    visit(child, onNode);
  });
}

function isGuarded(name: string): boolean {
  return (GUARDED_NAMES as readonly string[]).includes(name);
}

/** `import { forgetAppliedMigrations as forget }`: the call is then named `forget`, which a by-name census never counts. */
function aliasedGuardedImports(file: ParsedFile): string[] {
  const found: string[] = [];
  visit(file.source, (node) => {
    const isAlias =
      ts.isImportSpecifier(node) &&
      node.propertyName !== undefined &&
      isGuarded(node.propertyName.text);
    if (isAlias) found.push(node.getText(file.source));
  });
  return found;
}

/** `probe["forgetAppliedMigrations"](…)`: an element access is no property access, so the census misses it. */
function elementAccessesOfGuardedNames(file: ParsedFile): string[] {
  const found: string[] = [];
  visit(file.source, (node) => {
    const isGuardedAccess =
      ts.isElementAccessExpression(node) &&
      ts.isStringLiteralLike(node.argumentExpression) &&
      isGuarded(node.argumentExpression.text);
    if (isGuardedAccess) found.push(node.getText(file.source));
  });
  return found;
}

/** The second argument of every direct call of `forgetAppliedMigrations`, as written. */
function forgottenVersionsArguments(file: ParsedFile): string[] {
  const found: string[] = [];
  visit(file.source, (node) => {
    const isForgetCall =
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "forgetAppliedMigrations";
    if (isForgetCall) found.push(node.arguments[1]?.getText(file.source) ?? "");
  });
  return found;
}

describe("no site reaches a ledger helper under a name the census cannot count", () => {
  const files = testTreeFiles();

  it("reads the whole tree, including the support modules", () => {
    const names = files.map((file) => file.name);

    expect(files.length).toBeGreaterThan(100);
    expect(names).toContain("support/migration-ledger-probe.ts");
    expect(names).toContain("migrate.test.ts");
  });

  it("imports no ledger helper under an alias", () => {
    const aliases = files.flatMap((file) =>
      aliasedGuardedImports(file).map((text) => `${file.name}: ${text}`),
    );

    expect(aliases).toEqual([]);
  });

  it("reaches no ledger helper by an element access", () => {
    const accesses = files.flatMap((file) =>
      elementAccessesOfGuardedNames(file).map(
        (text) => `${file.name}: ${text}`,
      ),
    );

    expect(accesses).toEqual([]);
  });

  it("is live: an alias and an element access in synthetic files are each found", () => {
    const aliased = parse(
      "alias.ts",
      'import { forgetAppliedMigrations as forget } from "./probe.js";\nforget(url, [2]);\n',
    );
    const indexed = parse(
      "index.ts",
      'import * as probe from "./probe.js";\nprobe["forgetAppliedMigrations"](url, [2]);\n',
    );

    expect(aliasedGuardedImports(aliased)).toHaveLength(1);
    expect(elementAccessesOfGuardedNames(indexed)).toHaveLength(1);
  });
});

describe("a raw forget never reaches a seed file", () => {
  const files = testTreeFiles();
  const callers = files.filter(
    (file) => forgottenVersionsArguments(file).length > 0,
  );

  it("is called only from the files the plan names (the three arms of migrate.test.ts)", () => {
    expect(callers.map((file) => file.name)).toEqual(["migrate.test.ts"]);
  });

  it("passes every raw forget the versions from 0036 on, by the one identifier that holds them", () => {
    const forgotten = callers.flatMap((file) =>
      forgottenVersionsArguments(file).map(
        (argument) => `${file.name}: ${argument}`,
      ),
    );

    expect(forgotten).toEqual(
      Array.from(
        { length: forgotten.length },
        () => `migrate.test.ts: ${SEEDLESS_VERSIONS_IDENTIFIER}`,
      ),
    );
    expect(forgotten.length).toBe(3);
  });

  it("holds in migrate.test.ts a SEEDLESS_VERSIONS that starts at the first file with no seed", () => {
    const versions = readMigrationFiles().map((file) => file.version);
    const first = readFileSync(
      join(TESTS_DIRECTORY, "migrate.test.ts"),
      "utf8",
    );

    expect(first).toMatch(
      /import \{[^}]*\bFIRST_SEEDLESS_VERSION\b[^}]*\} from "\.\/support\/ledger-forget-floor\.js";/,
    );
    expect(first).not.toMatch(/const FIRST_SEEDLESS_VERSION\b/);
    expect(versions).toContain(FIRST_SEEDLESS_VERSION);
    expect(
      readMigrationFiles().find(
        (file) => file.version === FIRST_SEEDLESS_VERSION,
      )?.fileName,
    ).toBe("0036_create_organizations.sql");
  });

  it("is live: a forget of 2 and a forget of a literal list are each found with their argument", () => {
    const synthetic = parse(
      "synthetic.ts",
      "await forgetAppliedMigrations(url, [2, ...SEEDLESS_VERSIONS]);\nawait forgetAppliedMigrations(url, SEEDLESS_VERSIONS);\n",
    );

    expect(forgottenVersionsArguments(synthetic)).toEqual([
      "[2, ...SEEDLESS_VERSIONS]",
      "SEEDLESS_VERSIONS",
    ]);
  });
});

// ---------------------------------------------------------------------------------------------
// W9-6: no cleanup marker anywhere can reach the survivor's slug
// ---------------------------------------------------------------------------------------------

const SURVIVOR_SLUG_PREFIX = "w9-survivor-";
const SURVIVOR_SLUG_EXAMPLE = `${SURVIVOR_SLUG_PREFIX}0123456789abcdef`;
const SHORTEST_SAFE_MARKER_LENGTH = 5;
const CLEANUP_CALLEES = [
  "createTestOrganizations",
  "removeMarkedOrganizations",
  "removePair",
];
const MARKER_CONSTANT_NAME = /(?:^|_)(?:SLUG_)?MARKER$|SLUG_PREFIX$|_MARKER_/;

function topLevelStringConstants(file: ParsedFile): Map<string, string> {
  const constants = new Map<string, string>();
  visit(file.source, (node) => {
    const isStringConstant =
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer !== undefined &&
      ts.isStringLiteralLike(node.initializer);
    if (isStringConstant) {
      constants.set(node.name.text, node.initializer.text);
    }
  });
  return constants;
}

/** What the file hands a cleanup as its slug marker: a literal, or a constant of the same file that holds one. */
function markersOf(file: ParsedFile): string[] {
  const constants = topLevelStringConstants(file);
  const markers: string[] = [];
  visit(file.source, (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      CLEANUP_CALLEES.includes(node.expression.text)
    ) {
      const argument = node.arguments[1] ?? node.arguments[0];
      if (argument !== undefined && ts.isStringLiteralLike(argument)) {
        markers.push(argument.text);
      }
      if (argument !== undefined && ts.isIdentifier(argument)) {
        const value = constants.get(argument.text);
        if (value !== undefined) markers.push(value);
      }
    }
  });
  for (const [name, value] of constants) {
    if (
      MARKER_CONSTANT_NAME.test(name) &&
      /^[a-z0-9]+(?:-[a-z0-9]+)*-$/.test(value)
    ) {
      markers.push(value);
    }
  }
  return markers;
}

function reachesTheSurvivor(marker: string): boolean {
  const asLikePattern = new RegExp(
    `^${marker
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      .replace(/%/g, ".*")
      .replace(/_/g, ".")}`,
  );
  return (
    marker.length < SHORTEST_SAFE_MARKER_LENGTH ||
    asLikePattern.test(SURVIVOR_SLUG_EXAMPLE)
  );
}

describe("no cleanup marker reaches the survivor organization (W9-6)", () => {
  const files = testTreeFiles();
  const markers = files
    .filter((file) => file.name !== "support/w9-survivor.ts")
    .flatMap((file) =>
      markersOf(file).map((marker) => ({ file: file.name, marker })),
    );

  it("reads the marker at more than a hundred call sites and constants, so an empty scan cannot pass", () => {
    expect(markers.length).toBeGreaterThan(100);
    expect(new Set(markers.map(({ marker }) => marker)).size).toBeGreaterThan(
      50,
    );
  });

  it("holds the survivor's slug prefix written in w9-survivor.ts as this file reads it", () => {
    const text = readFileSync(
      join(TESTS_DIRECTORY, "support/w9-survivor.ts"),
      "utf8",
    );

    expect(text).toContain(`SURVIVOR_SLUG_PREFIX = "${SURVIVOR_SLUG_PREFIX}"`);
  });

  it("finds no marker that is empty, shorter than five characters, a wildcard, or a prefix of the survivor's slug", () => {
    const reaching = markers.filter(({ marker }) => reachesTheSurvivor(marker));

    expect(reaching).toEqual([]);
  });

  it("is live: the empty marker, a short one, a wildcard one and a prefix are each found", () => {
    for (const marker of ["", "w9", "w9-", "w9_survivor_", "w9-%", "w9-surv"]) {
      expect(reachesTheSurvivor(marker), marker).toBe(true);
    }
    expect(reachesTheSurvivor("w9-property-")).toBe(false);
    expect(reachesTheSurvivor("w9-bootstrap-")).toBe(false);
  });
});
