import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import {
  importersOfModuleUnder,
  importsOfModule,
  scriptCountUnder,
  sourceRootsUnder,
  variableSitesIn,
  variableSitesUnder,
} from "./support/variable-census-scanner.js";

const REPOSITORY_ROOT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../..",
);
const VARIABLE = "PROVISIONING_DATABASE_URL";
const THE_READER = "open-provisioning-database.ts";

/**
 * M-4 (ADR 0201 decision 1): exactly one module reads `PROVISIONING_DATABASE_URL`, so that the credential which may
 * create an organization is opened in one place and reaches no other code. The census reads every script under the
 * `src` of every package and of every app; a second reader, in any of them, turns it red.
 */
const THE_OPENER_MODULE = "open-provisioning-database";
const THE_STORE_MODULE = "neon-provisioning-store";
const THE_STORE = `${THE_STORE_MODULE}.ts`;
const THE_PACKAGE_INDEX = "packages/persistence/src/index.ts";

/**
 * The three Neon classes of the sign-up (M-4): only the one wiring module of the web app may name them, and each is
 * added to this census by name in the slice that gives the module that class. They are named, not imported from a
 * module, because the web app imports the package's root, so a census of importers would see only `index.ts`.
 * The public store was the module's first (W4b-S4); the other two joined it with the sign-up surface (W5-S3), so the
 * module names all three today.
 */
const THE_WIRING_MODULE = "apps/web/src/lib/server/signup/signup-services.ts";
const SIGN_UP_CLASSES_NAMED_BY_THE_WIRING_MODULE_ALONE = [
  "NeonProvisioningStore",
  "NeonPublicSignUpStore",
  "NeonLiveNameDirectory",
] as const;
const SIGN_UP_CLASSES_THE_WIRING_MODULE_NAMES_TODAY: readonly string[] = [
  "NeonProvisioningStore",
  "NeonPublicSignUpStore",
  "NeonLiveNameDirectory",
];

/** The `src` of every package and of every app, found on disk: an app added later is scanned without a change here. */
const SOURCE_ROOTS = sourceRootsUnder(REPOSITORY_ROOT);
const APP_SOURCE_ROOTS = SOURCE_ROOTS.filter((root) => root.startsWith("apps"));

describe("the census of PROVISIONING_DATABASE_URL", () => {
  it.each(SOURCE_ROOTS)("scans %s, which exists and holds scripts", (root) => {
    const directory = join(REPOSITORY_ROOT, root);

    expect(existsSync(directory)).toBe(true);
    expect(scriptCountUnder(directory)).toBeGreaterThan(0);
  });

  it("scans the web app and every package of the repository that has a src", () => {
    expect(SOURCE_ROOTS).toContain(join("apps", "web", "src"));
    expect(SOURCE_ROOTS).toContain("packages/persistence/src");
    expect(SOURCE_ROOTS.length).toBeGreaterThanOrEqual(4);
  });

  it("finds one reader in all of them: the provisioning opener, with the variable named once as its key", () => {
    const sites = SOURCE_ROOTS.flatMap((root) =>
      variableSitesUnder(join(REPOSITORY_ROOT, root), VARIABLE).map(
        (site) => `${root}/${site}`,
      ),
    );

    expect(sites).toEqual([
      `packages/persistence/src/${THE_READER}: the text "${VARIABLE}"`,
    ]);
  });
});

describe("the census of who opens the provisioning connection", () => {
  it("finds the provisioning store, and no other file, importing the opener, in any src", () => {
    const importers = SOURCE_ROOTS.flatMap((root) =>
      importersOfModuleUnder(
        join(REPOSITORY_ROOT, root),
        THE_OPENER_MODULE,
      ).map((path) => `${root}/${path}`),
    );

    expect(importers).toEqual([`packages/persistence/src/${THE_STORE}`]);
  });

  it("finds the package's index, and no other file, importing the provisioning store: it is exported there for the app's one wiring module", () => {
    const importers = SOURCE_ROOTS.flatMap((root) =>
      importersOfModuleUnder(join(REPOSITORY_ROOT, root), THE_STORE_MODULE).map(
        (path) => `${root}/${path}`,
      ),
    );

    expect(
      importers,
      "A module imports neon-provisioning-store. The package's index is the only importer; the web app reaches the store through it, and the census below names who may name the class.",
    ).toEqual([THE_PACKAGE_INDEX]);
  });

  it.each([
    [
      "a static import",
      `import { openProvisioningDatabase } from "./${THE_OPENER_MODULE}.js";`,
    ],
    [
      "a re-export",
      `export { openProvisioningDatabase } from "./${THE_OPENER_MODULE}.js";`,
    ],
    ["an export-all", `export * from "../src/${THE_OPENER_MODULE}.js";`],
    [
      "a type-only import",
      `import type { Opener } from "./${THE_OPENER_MODULE}";`,
    ],
    [
      "a dynamic import",
      `const opener = await import("./${THE_OPENER_MODULE}.js");`,
    ],
    ["a require", `const opener = require("./${THE_OPENER_MODULE}.js");`],
    [
      "an import-equals require",
      `import opener = require("./${THE_OPENER_MODULE}.js");`,
    ],
    [
      "an import type expression",
      `type Opener = typeof import("./${THE_OPENER_MODULE}.js");`,
    ],
  ])("flags %s", (_name, source) => {
    expect(importsOfModule(source, THE_OPENER_MODULE)).toBe(true);
  });

  it.each([
    ["a comment", `// import { x } from "./${THE_OPENER_MODULE}.js";`],
    [
      "a string that is not a specifier",
      `const text = "./${THE_OPENER_MODULE}.js";`,
    ],
    ["another module", `import { x } from "./open-application-database.js";`],
    [
      "a module whose name only ends alike",
      `import { x } from "./not-${THE_OPENER_MODULE}.js";`,
    ],
  ])("does not flag %s", (_name, source) => {
    expect(importsOfModule(source, THE_OPENER_MODULE)).toBe(false);
  });
});

describe("the census of who names the sign-up's Neon classes in an app", () => {
  it("scans at least the web app's src", () => {
    expect(APP_SOURCE_ROOTS).toContain(join("apps", "web", "src"));
  });

  it.each(SIGN_UP_CLASSES_NAMED_BY_THE_WIRING_MODULE_ALONE)(
    "finds %s in no app file other than the wiring module, and there only once it is wired",
    (className) => {
      const sites = APP_SOURCE_ROOTS.flatMap((root) =>
        variableSitesUnder(join(REPOSITORY_ROOT, root), className).map(
          (site) => `${root}/${site}`,
        ),
      );

      expect(
        filesNaming(sites),
        `${className} is named outside the web app's one wiring module, or the module no longer names it. Only that module may, and it is added to this census by name.`,
      ).toEqual(
        SIGN_UP_CLASSES_THE_WIRING_MODULE_NAMES_TODAY.includes(className)
          ? [THE_WIRING_MODULE]
          : [],
      );
    },
  );

  it.each(SIGN_UP_CLASSES_NAMED_BY_THE_WIRING_MODULE_ALONE)(
    "finds the wiring module naming %s as the import and the one construction, and in no other way",
    (className) => {
      const sites = APP_SOURCE_ROOTS.flatMap((root) =>
        variableSitesUnder(join(REPOSITORY_ROOT, root), className).map(
          (site) => `${root}/${site}`,
        ),
      );

      expect(sites).toHaveLength(2);
      const source = readFileSync(
        join(REPOSITORY_ROOT, THE_WIRING_MODULE),
        "utf8",
      );
      expect(source).toMatch(
        new RegExp(
          `^import \\{[^}]*\\b${className}\\b[^}]*\\} from "@lemnaria/persistence";$`,
          "m",
        ),
      );
      expect(source.match(new RegExp(`new ${className}\\(`, "g"))).toHaveLength(
        1,
      );
      expect(source).not.toMatch(new RegExp(`^export\\b.*${className}`, "m"));
      expect(source).not.toMatch(
        new RegExp(`\\bexport\\s*\\{[^}]*${className}`),
      );
    },
  );

  it.each(SIGN_UP_CLASSES_NAMED_BY_THE_WIRING_MODULE_ALONE)(
    "finds %s exported by the package's index under its own name, once, and the index re-exporting nothing by `export *`",
    (className) => {
      const index = readFileSync(
        join(REPOSITORY_ROOT, THE_PACKAGE_INDEX),
        "utf8",
      );

      expect(exportSpecifiersNamed(index, className)).toEqual([
        { exportedAs: className, isAliased: false },
      ]);
      expect(hasAnExportAll(index)).toBe(false);
      expect(variableSitesIn(index, className)).toHaveLength(1);
    },
  );

  const PLANTED = "NeonPublicSignUpStore";
  const OTHER_FILE = "apps/web/src/lib/server/signup/another-module.ts";

  /** The judge the real census applies: the files of an app's `src` that name the class, wherever they are. */
  function filesNamingIn(sources: Readonly<Record<string, string>>): string[] {
    return filesNaming(
      Object.entries(sources).flatMap(([path, source]) =>
        variableSitesIn(source, PLANTED, path).map(
          (site) => `${path}: ${site}`,
        ),
      ),
    );
  }

  const WIRING_SOURCE = `import { ${PLANTED} } from "@lemnaria/persistence";\nconst store = new ${PLANTED}();`;

  it("passes the wiring module alone", () => {
    expect(filesNamingIn({ [THE_WIRING_MODULE]: WIRING_SOURCE })).toEqual([
      THE_WIRING_MODULE,
    ]);
  });

  it.each([
    ["a named import", `import { ${PLANTED} } from "@lemnaria/persistence";`],
    [
      "an aliased import",
      `import { ${PLANTED} as Store } from "@lemnaria/persistence";`,
    ],
    [
      "a type-only import",
      `import type { ${PLANTED} } from "@lemnaria/persistence";`,
    ],
    [
      "an inline type import",
      `import { type ${PLANTED} } from "@lemnaria/persistence";`,
    ],
    ["a re-export", `export { ${PLANTED} } from "@lemnaria/persistence";`],
    [
      "an aliased re-export",
      `export { ${PLANTED} as Store } from "@lemnaria/persistence";`,
    ],
    [
      "a destructured dynamic import",
      `const { ${PLANTED} } = await import("@lemnaria/persistence");`,
    ],
    [
      "a property of a dynamic import",
      `const store = new (await import("@lemnaria/persistence")).${PLANTED}(options);`,
    ],
    [
      "an index of a namespace import",
      `import * as persistence from "@lemnaria/persistence";\nconst Store = persistence["${PLANTED}"];`,
    ],
    ["a use of the name", `const Store = ${PLANTED};`],
  ])(
    "fails a second file that has %s, beside the wiring module",
    (_name, source) => {
      expect(
        filesNamingIn({
          [THE_WIRING_MODULE]: WIRING_SOURCE,
          [OTHER_FILE]: source,
        }),
      ).toEqual([OTHER_FILE, THE_WIRING_MODULE]);
    },
  );

  it.each([
    ["a comment", `// ${PLANTED}\n/* ${PLANTED} */`],
    ["another class", `import { NeonPublicSignUpStoreFake } from "x";`],
    ["a longer name that starts alike", `const ${PLANTED}Options = {};`],
  ])("does not flag %s", (_name, source) => {
    expect(variableSitesIn(source, PLANTED)).toEqual([]);
  });

  it("finds an aliased export in a planted index, and an export-all", () => {
    expect(
      exportSpecifiersNamed(
        `export { ${PLANTED} as Store } from "./x.js";`,
        PLANTED,
      ),
    ).toEqual([{ exportedAs: "Store", isAliased: true }]);
    expect(hasAnExportAll(`export * from "./x.js";`)).toBe(true);
  });
});

describe("what the census recognises in a source", () => {
  it.each([
    ["an index of process.env", `const url = process.env["${VARIABLE}"];`],
    ["an optional index", `const url = env?.["${VARIABLE}"];`],
    ["a property of process.env", `const url = process.env.${VARIABLE};`],
    ["a destructured name", `const { ${VARIABLE} } = process.env;`],
    [
      "a renamed destructured name",
      `const { ${VARIABLE}: url } = process.env;`,
    ],
    ["a constant that holds the name", `const KEY = "${VARIABLE}";`],
    ["a template literal with no substitution", `const KEY = \`${VARIABLE}\`;`],
    ["a single-quoted index", `const url = process.env['${VARIABLE}'];`],
    ["a vi.stubEnv call", `vi.stubEnv("${VARIABLE}", url);`],
  ])("flags %s", (_name, source) => {
    expect(variableSitesIn(source, VARIABLE)).toHaveLength(1);
  });

  it.each([
    ["a member of a union type", `type Name = "DATABASE_URL" | "${VARIABLE}";`],
    ["a comment", `// ${VARIABLE}\n/* process.env["${VARIABLE}"] */`],
    [
      "a message that mentions it",
      `throw new Error("${VARIABLE} is not set");`,
    ],
    ["another variable", `const url = process.env["SOME_OTHER_URL"];`],
    [
      "a name that only starts with it",
      `const url = process.env["${VARIABLE}_OTHER"];`,
    ],
  ])("does not flag %s", (_name, source) => {
    expect(variableSitesIn(source, VARIABLE)).toEqual([]);
  });
});

/** The files among `sites` (each `<path>: <site>`), once each, sorted. */
function filesNaming(sites: readonly string[]): string[] {
  return [
    ...new Set(sites.map((site) => site.slice(0, site.indexOf(": ")))),
  ].sort();
}

interface ExportOfName {
  readonly exportedAs: string;
  readonly isAliased: boolean;
}

/** The export specifiers of `source` whose local name is `name`, with the name each is exported as. */
function exportSpecifiersNamed(source: string, name: string): ExportOfName[] {
  const found: ExportOfName[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isExportSpecifier(node) &&
      (node.propertyName ?? node.name).text === name
    ) {
      found.push({
        exportedAs: node.name.text,
        isAliased: node.propertyName !== undefined,
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile("index.ts", source, ts.ScriptTarget.Latest, true));
  return found;
}

/** Whether `source` re-exports a whole module, which would hide every name it holds from a census by name. */
function hasAnExportAll(source: string): boolean {
  const file = ts.createSourceFile(
    "index.ts",
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  return file.statements.some(
    (statement) =>
      ts.isExportDeclaration(statement) && statement.exportClause === undefined,
  );
}
