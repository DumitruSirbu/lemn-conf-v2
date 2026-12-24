import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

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

/** The `src` of every package and of every app, found on disk: an app added later is scanned without a change here. */
const SOURCE_ROOTS = sourceRootsUnder(REPOSITORY_ROOT);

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

  it("finds no importer of the provisioning store today: it is unwired, and W5's one wiring module is the only one to add", () => {
    const importers = SOURCE_ROOTS.flatMap((root) =>
      importersOfModuleUnder(join(REPOSITORY_ROOT, root), THE_STORE_MODULE).map(
        (path) => `${root}/${path}`,
      ),
    );

    expect(
      importers,
      "A module imports neon-provisioning-store. W5's one wiring module is the only importer to add here, and it is added to this list by name; any other importer opens the sign-up's credential from a second place.",
    ).toEqual([]);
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
