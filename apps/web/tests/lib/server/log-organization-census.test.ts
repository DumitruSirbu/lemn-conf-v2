import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import {
  consoleSitesIn,
  isServerModule,
  sourceFilesOfSrc,
  type SourceFileOfSrc,
} from "../../support/console-call-sites";
import {
  LOG_CLASSIFICATIONS,
  type LogClassification,
} from "./log-organization-census-entries";

// Every server module that writes to `console` says, in `log-organization-census-entries.ts`, whether its lines name their
// organization, why they need not, or which slice still owes the conversion. The census reads the syntax tree, so a
// module that is not listed is red, and so is a listing for a module that no longer writes a line.

const TESTS_ROOT = join(import.meta.dirname, "..", "..");
const SRC_ROOT = join(TESTS_ROOT, "..", "src");
const ORGANIZATION_FIELD = "organizationId";
const LINE_TYPE_MODULE = "@/lib/server/organization/log-organization";
const TEST_FUNCTIONS: ReadonlySet<string> = new Set(["it", "test", "describe"]);

interface CensusFindings {
  /** Server modules that write to `console` and have no classification. */
  readonly unclassified: readonly string[];
  /** Classifications of a module that is not a server module writing to `console`. */
  readonly stale: readonly string[];
}

function censusOf(
  files: readonly SourceFileOfSrc[],
  classifications: Readonly<Record<string, LogClassification>>,
): CensusFindings {
  const writers = new Set(
    files
      .filter((file) => isServerModule(file))
      .filter(({ path, source }) => consoleSitesIn(path, source).length > 0)
      .map(({ path }) => path),
  );
  return {
    unclassified: [...writers].filter((path) => !(path in classifications)),
    stale: Object.keys(classifications).filter((path) => !writers.has(path)),
  };
}

function titlesIn(testSource: string): readonly string[] {
  const tree = ts.createSourceFile(
    "t.ts",
    testSource,
    ts.ScriptTarget.Latest,
    true,
  );
  const titles: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && isTestFunction(node.expression)) {
      const [first] = node.arguments;
      if (first !== undefined && ts.isStringLiteralLike(first)) {
        titles.push(first.text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return titles;
}

function isTestFunction(callee: ts.Expression): boolean {
  if (ts.isCallExpression(callee)) return isTestFunction(callee.expression);
  if (ts.isPropertyAccessExpression(callee)) {
    return isTestFunction(callee.expression);
  }
  return ts.isIdentifier(callee) && TEST_FUNCTIONS.has(callee.text);
}

const sources = sourceFilesOfSrc();
const real = censusOf(sources, LOG_CLASSIFICATIONS);
const classified = Object.entries(LOG_CLASSIFICATIONS);

describe("the log census: every server module that writes a line is classified (C3.1)", () => {
  it("lists no server module that writes to console and has no classification", () => {
    expect(real.unclassified).toEqual([]);
  });

  it("lists no classification for a module that writes no line, or is not a server module", () => {
    expect(real.stale).toEqual([]);
  });

  it("scans the whole source tree, so the census is not reading nothing", () => {
    const writers = sources
      .filter((file) => consoleSitesIn(file.path, file.source).length > 0)
      .map(({ path }) => path);

    expect(writers.length).toBeGreaterThanOrEqual(classified.length);
    expect(classified.length).toBeGreaterThan(0);
  });
});

describe("a module classified as carrying its organization", () => {
  const carrying = classified.flatMap(([path, classification]) =>
    classification.kind === "carries" ? [[path, classification] as const] : [],
  );

  it("is not an empty list, so the cases below are not vacuous", () => {
    expect(carrying.length).toBeGreaterThan(0);
  });

  it.each(carrying)(
    "%s names a test file that holds a test with the stated title",
    (_path, classification) => {
      const testPath = join(TESTS_ROOT, classification.test);

      expect(existsSync(testPath), classification.test).toBe(true);
      expect(
        titlesIn(readFileSync(testPath, "utf8")).some((title) =>
          title.includes(classification.title),
        ),
        `${classification.test} holds no test titled "${classification.title}"`,
      ).toBe(true);
    },
  );

  it.each(carrying)(
    "%s defines its lines with an organization member",
    (path, classification) => {
      const lineTypeModule = classification.lineTypeIn ?? path;

      expect(
        readFileSync(join(SRC_ROOT, lineTypeModule), "utf8"),
        lineTypeModule,
      ).toContain(ORGANIZATION_FIELD);
    },
  );
});

describe("a module classified as exempt from naming an organization", () => {
  const allowlisted = classified.flatMap(([path, classification]) =>
    classification.kind === "allowlisted"
      ? [[path, classification] as const]
      : [],
  );

  it.each(allowlisted)("%s states its reason", (_path, classification) => {
    expect(classification.reason.trim().length).toBeGreaterThan(0);
  });
});

describe("a module whose conversion is owed", () => {
  const owed = classified.flatMap(([path, classification]) =>
    classification.kind === "owed" ? [[path, classification] as const] : [],
  );
  const wholly = owed.filter(
    ([, classification]) => classification.convertedLines === undefined,
  );
  const partly = owed.flatMap(([path, classification]) =>
    classification.convertedLines === undefined
      ? []
      : [[path, classification.convertedLines] as const],
  );

  it("does not already use the log-line type, so a converted module cannot stay listed as owed", () => {
    const alreadyConverted = wholly
      .map(([path]) => path)
      .filter((path) =>
        readFileSync(join(SRC_ROOT, path), "utf8").includes(LINE_TYPE_MODULE),
      );

    expect(alreadyConverted).toEqual([]);
  });

  it.each(partly)(
    "%s names a test file that holds a test with the title of its converted lines",
    (_path, convertedLines) => {
      const testPath = join(TESTS_ROOT, convertedLines.test);

      expect(existsSync(testPath), convertedLines.test).toBe(true);
      expect(
        titlesIn(readFileSync(testPath, "utf8")).some((title) =>
          title.includes(convertedLines.title),
        ),
        `${convertedLines.test} holds no test titled "${convertedLines.title}"`,
      ).toBe(true);
    },
  );

  it.each(partly)(
    "%s uses the log-line type for the lines it says are converted",
    (path) => {
      expect(readFileSync(join(SRC_ROOT, path), "utf8"), path).toContain(
        LINE_TYPE_MODULE,
      );
    },
  );

  // C3.5, owed to Phase B's close (B5b): when the last owed module is converted this goes red, and the flip is to `it`.
  it.fails("is none at M18's close", () => {
    expect(owed.map(([path]) => path)).toEqual([]);
  });
});

describe("control: the census sees every way a module reaches console", () => {
  const SERVER_PATH = "lib/server/planted.ts";

  function plantedFindings(source: string): CensusFindings {
    return censusOf([{ path: SERVER_PATH, source }], {});
  }

  it.each([
    ["a call", 'console.error("x");'],
    ["a call of another member", 'console.warn("x");'],
    [
      "a member kept in a conditional",
      'const write = isError ? console.error : console.warn; write("x");',
    ],
    ["a destructuring", 'const { error } = console; error("x");'],
    ["an element access", 'console["error"]("x");'],
    ["the object handed on", "keep(console);"],
    ["a global's console", 'globalThis.console.error("x");'],
  ])("flags a planted server module that uses %s", (_form, source) => {
    expect(plantedFindings(source).unclassified).toEqual([SERVER_PATH]);
  });

  it.each([
    ["a comment", "// console.error is not called here\nexport const a = 1;"],
    ["a string", 'export const a = "console.error";'],
    ["a member of another name", "export const a = logger.console;"],
    ["an object key", "export const a = { console: 1 };"],
    ["a local named otherwise", "export const consoleLike = 1;"],
  ])("does not flag a planted server module with only %s", (_form, source) => {
    expect(plantedFindings(source)).toEqual({ unclassified: [], stale: [] });
  });

  it("does not flag a module that opens with a client directive", () => {
    const client = '"use client";\nconsole.error("x");';

    expect(
      censusOf([{ path: "lib/server/planted.ts", source: client }], {}),
    ).toEqual({ unclassified: [], stale: [] });
  });

  it("does not flag a module outside the server paths that imports nothing only the server can", () => {
    expect(
      censusOf(
        [{ path: "room/planted.ts", source: 'console.error("x");' }],
        {},
      ),
    ).toEqual({ unclassified: [], stale: [] });
  });

  it("flags a module outside the server paths that imports a server-only module", () => {
    const source = 'import "server-only";\nconsole.error("x");';

    expect(
      censusOf([{ path: "price-dashboard/planted.ts", source }], {})
        .unclassified,
    ).toEqual(["price-dashboard/planted.ts"]);
  });

  it("reports a classification whose module writes no line as stale", () => {
    const classification: LogClassification = {
      kind: "allowlisted",
      reason: "a planted reason",
    };

    expect(
      censusOf([{ path: SERVER_PATH, source: "export const a = 1;" }], {
        [SERVER_PATH]: classification,
      }).stale,
    ).toEqual([SERVER_PATH]);
  });

  it("finds a real classification missing once it is taken out of the list", () => {
    const entries = Object.entries(LOG_CLASSIFICATIONS);
    const removedPath = entries[0]?.[0];
    const withoutOne = Object.fromEntries(entries.slice(1));

    expect(censusOf(sources, withoutOne).unclassified).toEqual([removedPath]);
  });
});

describe("control: a test title is read from the syntax tree", () => {
  it("finds a title of it, test, describe, and of each's call", () => {
    const source = [
      'describe("a suite", () => {});',
      'it("a case", () => {});',
      'test("another case", () => {});',
      'it.each([1])("a table case %i", () => {});',
      '// it("a commented case", () => {});',
      "const text = 'it(\"a string case\", () => {})';",
    ].join("\n");

    expect(titlesIn(source)).toEqual([
      "a suite",
      "a case",
      "another case",
      "a table case %i",
    ]);
  });
});
