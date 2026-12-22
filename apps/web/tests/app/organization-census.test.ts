import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, posix, sep } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import {
  ALLOWLIST,
  ENTRY_READERS,
  FAILURE_LINE_READERS,
  MESSAGE_LOADERS,
  STAFF_API_ROUTES,
  type AllowlistEntry,
  type EntryReader,
} from "./organization-census-allowlist";

/**
 * M23 W1 S5, the static census (plan section 7). Every `page.tsx`, `route.ts`, `layout.tsx` and `not-found.tsx` under
 * `src/app` is in exactly one class:
 *
 * 1. resolves: the file CALLS `resolveRequestOrganization` or a named entry reader, or hands one on as a method
 *    (`export { resumeVisitorRoute as GET } from ...`). An import with no call is nothing, and neither is a name in a
 *    comment, a type-only import, a local function that happens to share a reader's name, or the same name from
 *    another module;
 * 2. through its messages: the file calls `getTranslations` or `getMessages` of `next-intl/server`, and
 *    `i18n/request.ts` resolves (proved in `organization-entry-readers.test.ts`);
 * 3. allowlisted, with a reason.
 *
 * The judge is a pure function over `{ path, source }`, so every plant below lives in memory and none touches `src`.
 */

const SRC_ROOT = join(import.meta.dirname, "..", "..", "src");
const APP_ROOT = join(SRC_ROOT, "app");
const ENTRY_FILE_NAMES: ReadonlySet<string> = new Set([
  "page.tsx",
  "route.ts",
  "layout.tsx",
  "not-found.tsx",
]);

interface EntrySource {
  /** Relative to `src/app`, with forward slashes. */
  readonly path: string;
  readonly source: string;
}

type FileClass = "resolves" | "messages" | "allowlisted";

interface Verdict {
  readonly classOf: ReadonlyMap<string, FileClass>;
  /** The readers each entry file calls or hands on, as `module#name`. */
  readonly readersOf: ReadonlyMap<string, readonly string[]>;
  readonly problems: readonly string[];
}

interface CensusRules {
  readonly readers: readonly EntryReader[];
  readonly allowlist: readonly AllowlistEntry[];
}

interface Resolutions {
  /** `module#name` of every call. */
  readonly calls: ReadonlySet<string>;
  /** `module#name` of every re-export that stands as the file's method (route) or default export (the rest). */
  readonly handedOn: ReadonlySet<string>;
}

const keyOf = (module: string, name: string): string => `${module}#${name}`;
const HTTP_METHODS: ReadonlySet<string> = new Set([
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
]);

function judgeCensus(
  files: readonly EntrySource[],
  rules: CensusRules,
): Verdict {
  const problems = allowlistProblems(files, rules.allowlist);
  const allowed = new Set(rules.allowlist.map((entry) => entry.path));
  const readerKeys = new Set(rules.readers.map((r) => keyOf(r.module, r.name)));
  const messageKeys = new Set(
    MESSAGE_LOADERS.map((m) => keyOf(m.module, m.name)),
  );
  const classOf = new Map<string, FileClass>();
  const readersOf = new Map<string, readonly string[]>();

  for (const file of files) {
    const { calls, handedOn } = resolutionsOf(file);
    const readersCalled = [...calls, ...handedOn].filter((key) =>
      readerKeys.has(key),
    );
    readersOf.set(file.path, readersCalled);
    const fileClass = classOfFile(
      readersCalled.length > 0,
      [...calls].some((key) => messageKeys.has(key)),
      allowed.has(file.path),
    );
    if (fileClass === "none") {
      problems.push(
        `${file.path}: forgets the organization (no resolver call, no message load, not allowlisted)`,
      );
      continue;
    }
    classOf.set(file.path, fileClass === "redundant" ? "resolves" : fileClass);
    if (fileClass === "redundant") {
      problems.push(
        `allowlist entry ${file.path}: redundant, the file resolves or loads messages already`,
      );
    }
  }
  problems.push(...unusedReaderProblems(rules.readers, readersOf));
  return { classOf, readersOf, problems };
}

/** The resolving class wins, then the message class, then the allowlist; an allowlisted file that is in an earlier one is redundant. */
function classOfFile(
  resolves: boolean,
  loadsMessages: boolean,
  isAllowlisted: boolean,
): FileClass | "none" | "redundant" {
  if (resolves || loadsMessages) {
    if (isAllowlisted) return "redundant";
    return resolves ? "resolves" : "messages";
  }
  return isAllowlisted ? "allowlisted" : "none";
}

function allowlistProblems(
  files: readonly EntrySource[],
  allowlist: readonly AllowlistEntry[],
): string[] {
  const problems: string[] = [];
  const entryPaths = new Set(files.map((file) => file.path));
  const seen = new Set<string>();
  for (const entry of allowlist) {
    if (entry.reason.trim() === "") {
      problems.push(`allowlist entry ${entry.path}: has no reason`);
    }
    if (seen.has(entry.path)) {
      problems.push(`allowlist entry ${entry.path}: listed twice`);
    }
    if (!entryPaths.has(entry.path)) {
      problems.push(`allowlist entry ${entry.path}: no such entry file`);
    }
    seen.add(entry.path);
  }
  return problems;
}

function unusedReaderProblems(
  readers: readonly EntryReader[],
  readersOf: ReadonlyMap<string, readonly string[]>,
): string[] {
  const used = new Set([...readersOf.values()].flat());
  return readers
    .filter((reader) => !used.has(keyOf(reader.module, reader.name)))
    .map((reader) => `reader ${reader.name}: called by no entry file`);
}

/** Every `module#name` the file calls, or hands on as its method or default export, through its own value imports. */
function resolutionsOf({ path, source }: EntrySource): Resolutions {
  const kind = path.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const tree = ts.createSourceFile(
    path,
    source,
    ts.ScriptTarget.Latest,
    true,
    kind,
  );
  const imports = valueImportsOf(tree, path);
  const exportable = path.endsWith("/route.ts") ? HTTP_METHODS : DEFAULT_ONLY;
  const calls = new Set<string>();
  const handedOn = new Set<string>();
  const visit = (node: ts.Node): void => {
    const key = ts.isCallExpression(node)
      ? keyOfCallee(node.expression, imports)
      : undefined;
    if (key !== undefined) calls.add(key);
    if (ts.isExportDeclaration(node)) {
      handedOnBy(node, imports, exportable).forEach((key) => handedOn.add(key));
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return { calls, handedOn };
}

const DEFAULT_ONLY: ReadonlySet<string> = new Set(["default"]);

interface ImportedBinding {
  readonly module: string;
  /** `*` for a namespace import. */
  readonly name: string;
}

function valueImportsOf(
  tree: ts.SourceFile,
  path: string,
): ReadonlyMap<string, ImportedBinding> {
  const imports = new Map<string, ImportedBinding>();
  for (const statement of tree.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const clause = statement.importClause;
    const bindings = clause?.namedBindings;
    const isTypeOnly = clause?.phaseModifier === ts.SyntaxKind.TypeKeyword;
    if (clause === undefined || isTypeOnly || bindings === undefined) {
      continue;
    }
    const module = moduleOf(
      (statement.moduleSpecifier as ts.StringLiteral).text,
      path,
    );
    if (ts.isNamespaceImport(bindings)) {
      imports.set(bindings.name.text, { module, name: "*" });
      continue;
    }
    for (const element of bindings.elements) {
      if (element.isTypeOnly) continue;
      imports.set(element.name.text, {
        module,
        name: (element.propertyName ?? element.name).text,
      });
    }
  }
  return imports;
}

function keyOfCallee(
  callee: ts.Expression,
  imports: ReadonlyMap<string, ImportedBinding>,
): string | undefined {
  if (ts.isIdentifier(callee)) {
    const binding = imports.get(callee.text);
    return binding === undefined || binding.name === "*"
      ? undefined
      : keyOf(binding.module, binding.name);
  }
  if (
    ts.isPropertyAccessExpression(callee) &&
    ts.isIdentifier(callee.expression)
  ) {
    const binding = imports.get(callee.expression.text);
    return binding?.name === "*"
      ? keyOf(binding.module, callee.name.text)
      : undefined;
  }
  return undefined;
}

/** `export { reader as GET } from "..."` and `import { reader }; export { reader as GET }`: the reader is the handler. */
function handedOnBy(
  declaration: ts.ExportDeclaration,
  imports: ReadonlyMap<string, ImportedBinding>,
  exportableAs: ReadonlySet<string>,
): string[] {
  const exported = declaration.exportClause;
  if (
    declaration.isTypeOnly ||
    exported === undefined ||
    !ts.isNamedExports(exported)
  ) {
    return [];
  }
  const viaModule = declaration.moduleSpecifier;
  return exported.elements.flatMap((element) => {
    if (element.isTypeOnly || !exportableAs.has(element.name.text)) return [];
    const name = (element.propertyName ?? element.name).text;
    if (viaModule !== undefined) {
      return [keyOf(moduleOfExport(viaModule, declaration), name)];
    }
    const binding = imports.get(name);
    return binding === undefined || binding.name === "*"
      ? []
      : [keyOf(binding.module, binding.name)];
  });
}

function moduleOfExport(
  specifier: ts.Expression,
  declaration: ts.ExportDeclaration,
): string {
  return moduleOf(
    (specifier as ts.StringLiteral).text,
    declaration.getSourceFile().fileName,
  );
}

/** A package specifier stays as written; `@/x` and a relative path become a path under `src` with no extension. */
function moduleOf(specifier: string, importerPathUnderApp: string): string {
  if (specifier.startsWith("@/")) return specifier.slice(2);
  if (!specifier.startsWith(".")) return specifier;
  return posix.normalize(
    posix.join("app", posix.dirname(importerPathUnderApp), specifier),
  );
}

function entrySourcesOnDisk(): EntrySource[] {
  return readdirSync(APP_ROOT, { recursive: true, encoding: "utf8" })
    .map((entry) => entry.split(sep).join("/"))
    .filter((entry) => ENTRY_FILE_NAMES.has(posix.basename(entry)))
    .sort()
    .map((path) => ({
      path,
      source: readFileSync(join(APP_ROOT, path), "utf8"),
    }));
}

const REAL_RULES: CensusRules = {
  readers: ENTRY_READERS,
  allowlist: ALLOWLIST,
};
const READER = "lib/server/organization/read-organization-or-refuse";
const IMPORT_READER = `import { readOrganizationOrRefuse } from "@/${READER}";`;

describe("the census of the real tree", () => {
  const files = entrySourcesOnDisk();
  const verdict = judgeCensus(files, REAL_RULES);

  it("puts every page, route, layout and not-found in a class, and finds nothing that forgets the organization", () => {
    expect(verdict.problems).toEqual([]);
    expect(verdict.classOf.size).toBe(files.length);
  });

  it("reads the whole tree: the four file names, at the depth where the families live", () => {
    const paths = files.map((file) => file.path);

    expect(files.length).toBeGreaterThanOrEqual(117);
    for (const sample of [
      "[locale]/layout.tsx",
      "[locale]/account/not-found.tsx",
      "[locale]/d/[id]/page.tsx",
      "api/designs/route.ts",
      "api/staff/prices/route.ts",
      "internal/layout.tsx",
    ]) {
      expect(paths).toContain(sample);
    }
  });

  it("allowlists exactly the entries of the list, none of which resolves or loads messages", () => {
    const allowlisted = [...verdict.classOf]
      .filter(([, fileClass]) => fileClass === "allowlisted")
      .map(([path]) => path)
      .sort();

    expect(allowlisted).toEqual(ALLOWLIST.map((entry) => entry.path).sort());
  });

  it("has every named reader's module on disk, exporting that name", () => {
    for (const reader of ENTRY_READERS) {
      const path = [".ts", ".tsx"]
        .map((extension) => join(SRC_ROOT, `${reader.module}${extension}`))
        .find((candidate) => existsSync(candidate));
      expect(path, `${reader.module} exists`).toBeDefined();
      expect(
        exportedNamesOf(readFileSync(path ?? "", "utf8")),
        `${reader.module} exports ${reader.name}`,
      ).toContain(reader.name);
    }
  });

  it("names no failure-line reader as an entry reader", () => {
    const named = ENTRY_READERS.map((reader) => reader.name);

    for (const failureOnly of FAILURE_LINE_READERS) {
      expect(named).not.toContain(failureOnly);
    }
  });

  it("credits each reader marked routes to a route that calls no driven reader, so the runtime census speaks for it", () => {
    const drivenKeys = new Set(
      ENTRY_READERS.filter((r) => r.proof === "driven").map((r) =>
        keyOf(r.module, r.name),
      ),
    );
    const allowlisted = new Set(ALLOWLIST.map((entry) => entry.path));
    const routeOnlyCallers = files.filter(
      (file) =>
        file.path.endsWith("/route.ts") &&
        !allowlisted.has(file.path) &&
        !(verdict.readersOf.get(file.path) ?? []).some((key) =>
          drivenKeys.has(key),
        ),
    );

    for (const reader of ENTRY_READERS.filter((r) => r.proof === "routes")) {
      const key = keyOf(reader.module, reader.name);
      const callers = routeOnlyCallers.filter((file) =>
        (verdict.readersOf.get(file.path) ?? []).includes(key),
      );
      expect(callers, `${reader.name} has a route that proves it`).not.toEqual(
        [],
      );
    }
  });

  it("gives every allowlist entry a reason", () => {
    for (const entry of ALLOWLIST) {
      expect(entry.reason.trim().length, entry.path).toBeGreaterThan(20);
    }
  });
});

function exportedNamesOf(source: string): string[] {
  const tree = ts.createSourceFile(
    "reader.tsx",
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const names: string[] = [];
  for (const statement of tree.statements) {
    const isExported = ts
      .getModifiers(statement as ts.HasModifiers)
      ?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
    if (isExported && ts.isFunctionDeclaration(statement) && statement.name) {
      names.push(statement.name.text);
    }
    if (isExported && ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name))
          names.push(declaration.name.text);
      }
    }
  }
  return names;
}

describe("the judge, on planted sources that never touch src", () => {
  const GOOD_PAGE: EntrySource = {
    path: "[locale]/good/page.tsx",
    source: `${IMPORT_READER}\nexport default async function Page() { await readOrganizationOrRefuse({}); return null; }`,
  };
  const PLANT = "api/planted/route.ts";

  function problemsOf(
    plant: EntrySource,
    rules: CensusRules = REAL_RULES,
  ): readonly string[] {
    const baseline = [GOOD_PAGE, ...otherReadersUsed(rules)];
    return judgeCensus([...baseline, plant], rules).problems.filter((problem) =>
      problem.includes(plant.path),
    );
  }

  /** One planted caller for every other reader, so a plant is judged alone and not drowned by unused-reader lines. */
  function otherReadersUsed(rules: CensusRules): EntrySource[] {
    return rules.readers.map((reader, index) => ({
      path: `[locale]/caller-${String(index)}/page.tsx`,
      source: `import { ${reader.name} } from "@/${reader.module}";\nexport default function P() { return ${reader.name}(); }`,
    }));
  }

  const FORGOTTEN = "forgets the organization";

  it("accepts a page that calls a named reader, an aliased one, a namespace one and a re-exported handler", () => {
    for (const source of [
      `${IMPORT_READER}\nexport async function GET() { return readOrganizationOrRefuse({}); }`,
      `import { readOrganizationOrRefuse as ask } from "@/${READER}";\nexport async function GET() { return ask({}); }`,
      `import * as organization from "@/${READER}";\nexport async function GET() { return organization.readOrganizationOrRefuse({}); }`,
      `export { readOrganizationOrRefuse as GET } from "@/${READER}";`,
      `import { readOrganizationOrRefuse } from "@/${READER}";\nexport { readOrganizationOrRefuse as GET };`,
      `import { readOrganizationOrRefuse } from "../../../${READER}";\nexport async function GET() { return readOrganizationOrRefuse({}); }`,
    ]) {
      expect(problemsOf({ path: PLANT, source }), source).toEqual([]);
    }
  });

  it("fails a page that reads nothing", () => {
    const [problem] = problemsOf({
      path: "[locale]/planted/page.tsx",
      source: `export default function Page() { return null; }`,
    });

    expect(problem).toContain(FORGOTTEN);
  });

  it("fails a route that imports a reader and never calls it", () => {
    const [problem] = problemsOf({
      path: PLANT,
      source: `${IMPORT_READER}\nexport async function GET() { return new Response(null); }`,
    });

    expect(problem).toContain(FORGOTTEN);
  });

  it.each([
    [
      "a route re-exporting the resolver under a name that is not an HTTP method",
      PLANT,
      `export { resolveRequestOrganization as helper } from "@/lib/server/organization/request-organization";`,
    ],
    [
      "a page re-exporting a reader under its own name",
      "[locale]/planted/page.tsx",
      `export { readOrganizationOrRefuse } from "@/${READER}";`,
    ],
    [
      "a page re-exporting a message loader",
      "[locale]/planted/page.tsx",
      `export { getTranslations } from "next-intl/server";`,
    ],
  ])("fails %s", (_name, path, source) => {
    const [problem] = problemsOf({ path, source });

    expect(problem).toContain(FORGOTTEN);
  });

  it("accepts a page that hands a reader on as its default export", () => {
    const plant: EntrySource = {
      path: "[locale]/planted/page.tsx",
      source: `export { readOrganizationOrRefuse as default } from "@/${READER}";`,
    };

    expect(problemsOf(plant)).toEqual([]);
  });

  it("fails a type-only re-export of a reader", () => {
    const [problem] = problemsOf({
      path: PLANT,
      source: `export type { readOrganizationOrRefuse as GET } from "@/${READER}";`,
    });

    expect(problem).toContain(FORGOTTEN);
  });

  it.each([
    [
      "a whole type-only import",
      `import type { readOrganizationOrRefuse } from "@/${READER}";\nexport function GET() { return readOrganizationOrRefuse(); }`,
    ],
    [
      "a type-only specifier",
      `import { type readOrganizationOrRefuse } from "@/${READER}";\nexport function GET() { return readOrganizationOrRefuse(); }`,
    ],
    [
      "a local function with a reader's name",
      `function readOrganizationOrRefuse() { return 1; }\nexport function GET() { return readOrganizationOrRefuse(); }`,
    ],
    [
      "the reader's name from another module",
      `import { readOrganizationOrRefuse } from "./elsewhere";\nexport function GET() { return readOrganizationOrRefuse(); }`,
    ],
    [
      "the reader's name in a comment and a string",
      `// readOrganizationOrRefuse()\n/** await resolveRequestOrganization() */\nexport function GET() { return "readOrganizationOrRefuse()"; }`,
    ],
    [
      "a dynamic import that is never called",
      `export async function GET() { await import("@/${READER}"); return null; }`,
    ],
    [
      "a failure-only helper",
      `import { organizationOfFailedRequest } from "@/lib/server/organization/organization-of-failed-request";\nexport async function GET() { return organizationOfFailedRequest(); }`,
    ],
    [
      "a message loader of another package",
      `import { getTranslations } from "./my-translations";\nexport async function GET() { return getTranslations(); }`,
    ],
  ])("fails %s", (_name, source) => {
    const [problem] = problemsOf({ path: PLANT, source });

    expect(problem).toContain(FORGOTTEN);
  });

  it("puts a file that loads messages through next-intl/server in class 2, and a hook of the client in none", () => {
    const loads: EntrySource = {
      path: "[locale]/planted/page.tsx",
      source: `import { getTranslations } from "next-intl/server";\nexport default async function P() { await getTranslations({ locale: "ro" }); return null; }`,
    };
    const hook: EntrySource = {
      path: "[locale]/planted-hook/page.tsx",
      source: `import { useTranslations } from "next-intl";\nexport default function P() { useTranslations(); return null; }`,
    };

    const verdict = judgeCensus([GOOD_PAGE, loads, hook], {
      readers: [],
      allowlist: [],
    });

    expect(verdict.classOf.get(loads.path)).toBe("messages");
    expect(verdict.classOf.has(hook.path)).toBe(false);
  });

  it("puts a file in exactly one class: the resolving class wins, and an allowlist entry on it fails as redundant", () => {
    const rules: CensusRules = {
      ...REAL_RULES,
      allowlist: [
        { path: GOOD_PAGE.path, reason: "A reason that is long enough." },
      ],
    };

    const problems = judgeCensus([GOOD_PAGE], {
      ...rules,
      readers: ENTRY_READERS.filter(
        (r) => r.name === "readOrganizationOrRefuse",
      ),
    }).problems;

    expect(problems).toEqual([
      `allowlist entry ${GOOD_PAGE.path}: redundant, the file resolves or loads messages already`,
    ]);
  });

  it("allowlists a file that reads nothing when the entry has a reason", () => {
    const plant: EntrySource = {
      path: "internal/planted/page.tsx",
      source: `export default function Page() { return null; }`,
    };
    const rules: CensusRules = {
      readers: [],
      allowlist: [
        { path: plant.path, reason: "Holds nothing of an organization." },
      ],
    };

    const verdict = judgeCensus([plant], rules);

    expect(verdict.problems).toEqual([]);
    expect(verdict.classOf.get(plant.path)).toBe("allowlisted");
  });

  it.each(["", "   ", "\n\t"])(
    "fails an allowlist entry whose reason is %j",
    (reason) => {
      const plant: EntrySource = {
        path: "internal/planted/page.tsx",
        source: `export default function Page() { return null; }`,
      };

      const { problems } = judgeCensus([plant], {
        readers: [],
        allowlist: [{ path: plant.path, reason }],
      });

      expect(problems).toEqual([
        `allowlist entry ${plant.path}: has no reason`,
      ]);
    },
  );

  it("fails an allowlist entry for a file that no longer exists", () => {
    const { problems } = judgeCensus([GOOD_PAGE], {
      readers: ENTRY_READERS.filter(
        (r) => r.name === "readOrganizationOrRefuse",
      ),
      allowlist: [
        {
          path: "internal/deleted/page.tsx",
          reason: "It used to hold nothing.",
        },
      ],
    });

    expect(problems).toEqual([
      "allowlist entry internal/deleted/page.tsx: no such entry file",
    ]);
  });

  it("fails an allowlist entry listed twice, and a file that is not an entry file", () => {
    const plant: EntrySource = {
      path: "internal/planted/page.tsx",
      source: `export default function Page() { return null; }`,
    };
    const entry = {
      path: plant.path,
      reason: "Holds nothing of an organization.",
    };

    const { problems } = judgeCensus([plant], {
      readers: [],
      allowlist: [
        entry,
        entry,
        { path: "internal/planted/helper.ts", reason: "Not an entry." },
      ],
    });

    expect(problems).toEqual([
      `allowlist entry ${plant.path}: listed twice`,
      "allowlist entry internal/planted/helper.ts: no such entry file",
    ]);
  });

  it("fails a named reader that no entry file calls", () => {
    const { problems } = judgeCensus([GOOD_PAGE], {
      allowlist: [],
      readers: [
        ...ENTRY_READERS.filter((r) => r.name === "readOrganizationOrRefuse"),
        { name: "readNothing", module: "lib/server/nothing", proof: "driven" },
      ],
    });

    expect(problems).toEqual(["reader readNothing: called by no entry file"]);
  });
});

describe("the enumeration of api/staff/**/route.ts (backlog 401, enumeration half)", () => {
  const onDisk = entrySourcesOnDisk()
    .map((file) => file.path)
    .filter(
      (path) => path.startsWith("api/staff/") && path.endsWith("/route.ts"),
    )
    .sort();

  it("matches the hand-written list both ways: a new staff route or a deleted one is a decision", () => {
    expect(onDisk).toEqual([...STAFF_API_ROUTES].sort());
  });

  it("lists no route twice, and sets none of them outside the census", () => {
    expect(new Set(STAFF_API_ROUTES).size).toBe(STAFF_API_ROUTES.length);
    const allowlisted = new Set(ALLOWLIST.map((entry) => entry.path));
    for (const route of STAFF_API_ROUTES) {
      expect(allowlisted.has(route), route).toBe(false);
    }
  });

  it("has every route on the list inside the resolves class of the real census", () => {
    const verdict = judgeCensus(entrySourcesOnDisk(), REAL_RULES);

    for (const route of STAFF_API_ROUTES) {
      expect(verdict.classOf.get(route), route).toBe("resolves");
    }
  });
});
