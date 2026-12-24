import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  problemsOfCensus,
  type CensusEntry,
} from "../../support/module-state-census";
import {
  IMMEDIATELY_INVOKED_FUNCTION,
  scanModuleState,
  scanServerModuleState,
  serverModulesUnder,
  type LocatedModuleStateFinding,
  type ModuleStateFinding,
} from "../../support/module-state-scanner";
import { CENSUS_ENTRIES } from "./module-state-census-entries";

// M-6 (M18 plan) and W7 D7: every top-level `let`, `var`, `new`, factory call and `globalThis` reference under
// `lib/server`, and in `proxy.ts`, is keyed by organization (with a named two-organization test), holds no tenant
// data (with the reason); none is owed to a wave since W7 B3. The census can fail: the first two blocks plant what it must see.

const TESTS_ROOT = join(import.meta.dirname, "../..");
const SERVER_SOURCE = join(import.meta.dirname, "../../../src/lib/server");

/** The scanner's findings for a module written inline, as `[name, form, via]` triples. */
function scanned(source: string): [string, string, string][] {
  return scanModuleState("planted.ts", source).map(
    ({ name, form, via }: ModuleStateFinding) => [name, form, via],
  );
}

describe("the scanner sees each form of module state (C4.1)", () => {
  it("flags a top-level let and a top-level var", () => {
    expect(scanned("let hits = 0;\nvar total;")).toEqual([
      ["hits", "let", ""],
      ["total", "var", ""],
    ]);
  });

  it("flags a const built by new, however the constructor is spelled", () => {
    expect(
      scanned(
        [
          "export const byOrganization = new Map<number, string>();",
          "const seen = new WeakSet();",
          "const claimed = new Set<string>();",
          "const lookup = new globalThis.Map();",
        ].join("\n"),
      ),
    ).toEqual([
      ["byOrganization", "new", "Map"],
      ["seen", "new", "WeakSet"],
      ["claimed", "new", "Set"],
      ["lookup", "new", "globalThis.Map"],
      ["globalThis.Map", "globalThis", ""],
    ]);
  });

  it("flags a cache held inside a factory, by the call that makes the factory's product", () => {
    expect(
      scanned(
        [
          "const processLoader = createLoader({ store: getStore });",
          "const counter = makeCounter<number>()(5);",
        ].join("\n"),
      ),
    ).toEqual([
      ["processLoader", "call", "createLoader"],
      ["counter", "call", "makeCounter"],
    ]);
  });

  it("flags a call run by an immediately invoked function, and every name a destructuring binds", () => {
    expect(
      scanned(
        [
          "const layout = (() => new Map())();",
          "const { first, second: renamed } = buildState();",
        ].join("\n"),
      ),
    ).toEqual([
      ["layout", "call", IMMEDIATELY_INVOKED_FUNCTION],
      ["first", "call", "buildState"],
      ["renamed", "call", "buildState"],
    ]);
  });

  it("flags state nested in a literal and state wrapped in a pure call", () => {
    expect(
      scanned(
        [
          "const holder = { cache: new Map() };",
          "const frozenButFilled = Object.freeze(new Set());",
        ].join("\n"),
      ),
    ).toEqual([
      ["holder", "new", "Map"],
      ["frozenButFilled", "new", "Set"],
    ]);
  });

  it("flags an empty object or array a caller can fill, through a cast", () => {
    expect(
      scanned(
        [
          "const byId: Record<string, number> = {};",
          "const queue = [] as string[];",
          "const wrapped = ({}) as Cache;",
        ].join("\n"),
      ),
    ).toEqual([
      ["byId", "empty-literal", ""],
      ["queue", "empty-literal", ""],
      ["wrapped", "empty-literal", ""],
    ]);
  });

  it("flags a globalThis reference by the member it reads, and once for each member", () => {
    expect(
      scanned(
        [
          "export function held() {",
          "  const store = globalThis as unknown as Holder;",
          "  globalThis.__stores ??= {};",
          "  return globalThis.__stores ?? globalThis['__other'];",
          "}",
        ].join("\n"),
      ),
    ).toEqual([
      ["globalThis", "globalThis", ""],
      ["globalThis.__stores", "globalThis", ""],
      ["globalThis.__other", "globalThis", ""],
    ]);
  });

  it("flags a default export that builds state and a static class member that does", () => {
    expect(
      scanned(
        [
          "export default new Map();",
          "class Registry { static entries = new Map(); static LABEL = 'x'; instance = new Set(); }",
        ].join("\n"),
      ),
    ).toEqual([
      ["default", "new", "Map"],
      ["Registry.entries", "static-member", "Map"],
    ]);
  });

  it("names nothing for a module of pure constants and functions", () => {
    expect(
      scanned(
        [
          "const LIMIT = 20;",
          "const NAME = `limit-${LIMIT}`;",
          "const KINDS = ['a', 'b'] as const;",
          "const TABLE = { a: 1, b: [2, 3] } as const;",
          "const FROZEN = Object.freeze({ a: 1 });",
          "const MARK = Symbol('mark');",
          "const KEYED = Symbol.for('keyed');",
          "const build = () => new Map();",
          "const make = function () { return new Set(); };",
          "export function open() { let hits = 0; const seen = new Map(); return hits + seen.size; }",
          "const member = { globalThis: 1 };",
          "const read = other.globalThis;",
        ].join("\n"),
      ),
    ).toEqual([]);
  });
});

describe("the census goes red for what it must refuse (R6)", () => {
  const plantedRoots: string[] = [];

  afterEach(() => {
    for (const root of plantedRoots.splice(0)) {
      rmSync(root, { recursive: true, force: true });
    }
  });

  function plantedTree(files: Record<string, string>): string {
    const root = mkdtempSync(join(tmpdir(), "module-state-census-"));
    plantedRoots.push(root);
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, name)), { recursive: true });
      writeFileSync(join(root, name), text);
    }
    return root;
  }

  const planted = (
    path: string,
    name: string,
    form: LocatedModuleStateFinding["form"],
    via = "",
  ): LocatedModuleStateFinding => ({ path, name, form, via, line: 1 });

  const reasonOfThirtyCharacters = "A reason that is long enough to count.";

  function noTenantDataEntry(
    path: string,
    binding: string | undefined,
    reason = reasonOfThirtyCharacters,
  ): CensusEntry {
    return {
      path,
      ...(binding === undefined ? {} : { binding }),
      form: "new",
      via: "Map",
      classification: { kind: "no-tenant-data", reason },
    };
  }

  function keyedEntry(
    file: string,
    title: string,
    path = "lib/server/store.ts",
  ): CensusEntry {
    return {
      path,
      binding: "stores",
      form: "new",
      via: "Map",
      classification: { kind: "keyed", tests: [{ file, title }] },
    };
  }

  const storesFinding = planted("lib/server/store.ts", "stores", "new", "Map");

  function problemsWithTestFile(
    entry: CensusEntry,
    files: Record<string, string>,
  ): string[] {
    const testsRoot = plantedTree(files);
    return problemsOfCensus({
      findings: [storesFinding],
      entries: [entry],
      testsRoot,
    });
  }

  it("reports a finding no entry covers", () => {
    const problems = problemsOfCensus({
      findings: [storesFinding],
      entries: [],
      testsRoot: TESTS_ROOT,
    });

    expect(problems).toEqual([
      "unclassified: lib/server/store.ts#stores (new Map, line 1)",
    ]);
  });

  it("reports an entry that covers no finding, so the list cannot go stale", () => {
    const problems = problemsOfCensus({
      findings: [],
      entries: [noTenantDataEntry("lib/server/gone.ts", "cache")],
      testsRoot: TESTS_ROOT,
    });

    expect(problems).toEqual([
      "stale: lib/server/gone.ts#cache (new Map) matches no finding",
    ]);
  });

  it("reports a binding whose initialiser changed, because the form and the builder are part of the key", () => {
    const problems = problemsOfCensus({
      findings: [
        planted("lib/server/store.ts", "stores", "call", "makeStores"),
      ],
      entries: [noTenantDataEntry("lib/server/store.ts", "stores")],
      testsRoot: TESTS_ROOT,
    });

    expect(problems.map((problem) => problem.split(":")[0])).toEqual([
      "unclassified",
      "stale",
    ]);
  });

  it("reports a finding two entries cover", () => {
    const problems = problemsOfCensus({
      findings: [storesFinding],
      entries: [
        noTenantDataEntry("lib/server/store.ts", "stores"),
        noTenantDataEntry("lib/server/store.ts", undefined),
      ],
      testsRoot: TESTS_ROOT,
    });

    expect(problems).toEqual([
      "classified more than once: lib/server/store.ts#stores (new Map, line 1)",
    ]);
  });

  it("covers every finding of a table of constants with one entry that names no binding", () => {
    const problems = problemsOfCensus({
      findings: [
        planted("lib/server/store.ts", "first", "new", "Map"),
        planted("lib/server/store.ts", "second", "new", "Map"),
      ],
      entries: [noTenantDataEntry("lib/server/store.ts", undefined)],
      testsRoot: TESTS_ROOT,
    });

    expect(problems).toEqual([]);
  });

  it("reports a reason too short to be one", () => {
    const problems = problemsOfCensus({
      findings: [storesFinding],
      entries: [noTenantDataEntry("lib/server/store.ts", "stores", "constant")],
      testsRoot: TESTS_ROOT,
    });

    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^no reason:/);
  });

  it("reports an owed entry that covers no finding like any other stale entry", () => {
    const problems = problemsOfCensus({
      findings: [],
      entries: [
        {
          path: "lib/server/later.ts",
          binding: "later",
          form: "call",
          via: "perOrganization",
          classification: {
            kind: "owed",
            owner: "W6b",
            reason: reasonOfThirtyCharacters,
          },
        },
      ],
      testsRoot: TESTS_ROOT,
    });

    expect(problems).toEqual([
      "stale: lib/server/later.ts#later (call perOrganization) matches no finding",
    ]);
  });

  it("accepts a keyed entry whose test file has a live case with that title and names the module", () => {
    const problems = problemsWithTestFile(
      keyedEntry("store.test.ts", "never answers another organization"),
      {
        "store.test.ts": [
          'import { getStores } from "@/lib/server/store";',
          'describe("stores", () => {',
          '  it("never answers another organization", () => {});',
          "});",
        ].join("\n"),
      },
    );

    expect(problems).toEqual([]);
  });

  it("accepts a title written as a describe or as an each-table case, placeholders as written", () => {
    const files = {
      "store.test.ts": [
        'import "@/lib/server/store";',
        'describe.each(ROWS)("$name keeps organizations apart", () => {});',
        'it.each(ROWS)("%s answers another", () => {});',
      ].join("\n"),
    };

    expect(
      problemsWithTestFile(
        keyedEntry("store.test.ts", "$name keeps organizations apart"),
        files,
      ),
    ).toEqual([]);
    expect(
      problemsWithTestFile(
        keyedEntry("store.test.ts", "%s answers another"),
        files,
      ),
    ).toEqual([]);
  });

  it("reports a keyed entry with no test at all", () => {
    const problems = problemsOfCensus({
      findings: [storesFinding],
      entries: [
        {
          ...keyedEntry("unused.test.ts", "unused"),
          classification: { kind: "keyed", tests: [] },
        },
      ],
      testsRoot: TESTS_ROOT,
    });

    expect(problems).toEqual([
      "keyed with no test: lib/server/store.ts#stores (new Map)",
    ]);
  });

  it("reports a keyed entry whose test file does not exist", () => {
    const problems = problemsWithTestFile(
      keyedEntry("missing.test.ts", "never answers"),
      {},
    );

    expect(problems).toEqual([
      "lib/server/store.ts#stores (new Map): test file missing.test.ts does not exist",
    ]);
  });

  it("reports a keyed entry whose title is not a case in the file, though the words appear in it", () => {
    const problems = problemsWithTestFile(
      keyedEntry("store.test.ts", "never answers another organization"),
      {
        "store.test.ts": [
          'import "@/lib/server/store";',
          "// never answers another organization",
          'const note = "never answers another organization";',
          'console.log("never answers another organization");',
          'it("answers its own organization", () => {});',
        ].join("\n"),
      },
    );

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('has no live case titled "never answers');
  });

  it("reports a keyed entry whose case is skipped or a todo", () => {
    const skipped = problemsWithTestFile(
      keyedEntry("store.test.ts", "never answers another"),
      {
        "store.test.ts":
          'import "@/lib/server/store";\nit.skip("never answers another", () => {});',
      },
    );
    const todo = problemsWithTestFile(
      keyedEntry("store.test.ts", "never answers another"),
      {
        "store.test.ts":
          'import "@/lib/server/store";\nit.todo("never answers another");',
      },
    );
    const skippedGroup = problemsWithTestFile(
      keyedEntry("store.test.ts", "never answers another"),
      {
        "store.test.ts":
          'import "@/lib/server/store";\ndescribe.skip.each(ROWS)("never answers another", () => {});',
      },
    );

    expect(skipped).toHaveLength(1);
    expect(todo).toHaveLength(1);
    expect(skippedGroup).toHaveLength(1);
  });

  it("reports a keyed entry whose test file never names the module, so it cannot point at an unrelated test", () => {
    const problems = problemsWithTestFile(
      keyedEntry("store.test.ts", "never answers another"),
      {
        "store.test.ts":
          'import "@/lib/server/other";\nit("never answers another", () => {});',
      },
    );

    expect(problems).toEqual([
      "lib/server/store.ts#stores (new Map): store.test.ts never names the module lib/server/store.ts",
    ]);
  });

  it("walks a tree, reads proxy.ts beside the server modules, and finds a cache inside a factory", () => {
    const sourceRoot = plantedTree({
      "lib/server/pure.ts":
        "export const LIMIT = 20;\nexport const read = () => new Map();",
      "lib/server/nested/factory.ts":
        "const loader = createLoader({ cache: {} });",
      "lib/server/declared.d.ts":
        "declare const ignored: Map<string, string>;\nlet alsoIgnored: number;",
      "lib/client/not-server.ts": "export const clientCache = new Map();",
      "proxy.ts": "let resolverState;",
    });

    const findings = scanServerModuleState(sourceRoot);

    expect(findings.map(({ path, name, form }) => [path, name, form])).toEqual([
      ["lib/server/nested/factory.ts", "loader", "call"],
      ["proxy.ts", "resolverState", "let"],
    ]);
    expect(serverModulesUnder(sourceRoot)).toHaveLength(3);
  });

  it("reports the planted modules as unclassified against the real entries", () => {
    const sourceRoot = plantedTree({
      "lib/server/leaky-cache.ts":
        "const answers = new Map<string, unknown>();",
      "proxy.ts": "let lastOrganization;",
    });

    const problems = problemsOfCensus({
      findings: scanServerModuleState(sourceRoot),
      entries: CENSUS_ENTRIES,
      testsRoot: TESTS_ROOT,
    });

    expect(
      problems.filter((problem) => problem.startsWith("unclassified")),
    ).toEqual([
      "unclassified: lib/server/leaky-cache.ts#answers (new Map, line 1)",
      "unclassified: proxy.ts#lastOrganization (let, line 1)",
    ]);
  });
});

describe("module state in lib/server and proxy.ts (M-6, C4.2)", () => {
  const findings = scanServerModuleState();

  it("reads every module under lib/server and proxy.ts, not a sample of them", () => {
    const moduleFilesOnDisk = readdirSync(SERVER_SOURCE, { recursive: true })
      .map(String)
      .filter((path) => /\.tsx?$/.test(path) && !path.endsWith(".d.ts"));

    expect(serverModulesUnder()).toHaveLength(moduleFilesOnDisk.length + 1);
    expect(moduleFilesOnDisk.length).toBeGreaterThanOrEqual(230);
  });

  it("finds each form it exists to find, so a scanner that went blind would not pass on an empty list", () => {
    const formsFound = new Set(findings.map(({ form }) => form));

    expect(formsFound).toEqual(new Set(["let", "new", "call", "globalThis"]));
    expect(findings.length).toBeGreaterThanOrEqual(140);
  });

  it("classifies every binding, and every entry still names one", () => {
    const problems = problemsOfCensus({
      findings,
      entries: CENSUS_ENTRIES,
      testsRoot: TESTS_ROOT,
    });

    expect(problems).toEqual([]);
  });

  it("has no entry owed to a wave, so the census is closed (C4.3)", () => {
    const owed = CENSUS_ENTRIES.filter(
      ({ classification }) => classification.kind === "owed",
    );

    expect(owed).toEqual([]);
  });

  it("goes red when one real classification is taken away", () => {
    const [removed, ...rest] = CENSUS_ENTRIES.filter(
      (entry) => entry.binding === "sharedCounts",
    );
    const without = CENSUS_ENTRIES.filter((entry) => entry !== removed);

    const problems = problemsOfCensus({
      findings,
      entries: without,
      testsRoot: TESTS_ROOT,
    });

    expect(removed).toBeDefined();
    expect(rest).toEqual([]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(
      /^unclassified: lib\/server\/staff\/changed-count-cache\.ts#sharedCounts /,
    );
  });

  it("goes red when an entry names a binding that is not there", () => {
    const problems = problemsOfCensus({
      findings,
      entries: [
        ...CENSUS_ENTRIES,
        {
          path: "lib/server/staff/changed-count-cache.ts",
          binding: "forgottenCache",
          form: "new",
          via: "Map",
          classification: {
            kind: "no-tenant-data",
            reason: "A reason that is long enough to count.",
          },
        },
      ],
      testsRoot: TESTS_ROOT,
    });

    expect(problems).toEqual([
      "stale: lib/server/staff/changed-count-cache.ts#forgottenCache (new Map) matches no finding",
    ]);
  });

  it("goes red when a keyed entry's test is renamed away", () => {
    const keyed = CENSUS_ENTRIES.find(
      (entry) => entry.binding === "sharedCounts",
    );
    if (keyed?.classification.kind !== "keyed") {
      throw new Error("sharedCounts is no longer classified as keyed");
    }
    const renamed: CensusEntry = {
      ...keyed,
      classification: {
        kind: "keyed",
        tests: keyed.classification.tests.map((test) => ({
          ...test,
          title: `${test.title} (renamed)`,
        })),
      },
    };

    const problems = problemsOfCensus({
      findings,
      entries: CENSUS_ENTRIES.map((entry) =>
        entry === keyed ? renamed : entry,
      ),
      testsRoot: TESTS_ROOT,
    });

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("has no live case titled");
  });
});
