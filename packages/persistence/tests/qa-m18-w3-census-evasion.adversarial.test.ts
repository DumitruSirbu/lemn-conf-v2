import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { filesOpeningRawConnections } from "./support/raw-opener-scanner.js";

/**
 * M18 W3-3, the census's blind spots. `tenant-store-census.test.ts` proves the scanner on six direct ways to import a raw
 * opener; this file plants the ways around them that a tenant store could take, one per test, each of which must be
 * caught (a store that opens its own connection defeats the executor's whole premise, ADR 0197 decision 7). A test that
 * is red here names a hole in `tests/support/raw-opener-scanner.ts`, not a store that exists today: no file in `src`
 * evades the census now (`tenant-store-census.test.ts` is green over the real source).
 *
 * Out of scope on purpose, and recorded in the QA report as gaps of the plan's own list: `new Pool(...)` and
 * `new Client(...)` from the driver, and `readDatabaseUrl()` read in a store.
 */
const scratchDirectories: string[] = [];

function plant(files: Readonly<Record<string, string>>): string {
  const directory = mkdtempSync(join(tmpdir(), "census-evasion-"));
  scratchDirectories.push(directory);
  for (const [name, source] of Object.entries(files)) {
    const path = join(directory, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, source);
  }
  return directory;
}

afterAll(() => {
  for (const directory of scratchDirectories) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function filesFlaggedIn(files: Readonly<Record<string, string>>): string[] {
  return [...filesOpeningRawConnections(plant(files)).keys()].sort();
}

describe("a tenant store that reaches a raw opener through a barrel file", () => {
  const OPENER = "./open-database.js";

  it("is caught when it imports the opener by name from a barrel that re-exports it by name", () => {
    const flagged = filesFlaggedIn({
      "barrel.ts": `export { openDatabase } from "${OPENER}";\n`,
      "store.ts":
        'import { openDatabase } from "./barrel.js";\nexport const sql = openDatabase("x");\n',
    });

    expect(flagged).toEqual(["barrel.ts", "store.ts"]);
  });

  it("is caught, in the store, when the barrel re-exports the whole opener module", () => {
    const flagged = filesFlaggedIn({
      "barrel.ts": `export * from "${OPENER}";\n`,
      "store.ts":
        'import { openDatabase } from "./barrel.js";\nexport const sql = openDatabase("x");\n',
    });

    expect(flagged).toContain("store.ts");
  });

  it("is caught, in the store, when the barrel re-exports the opener module as a namespace and the store calls through it", () => {
    const flagged = filesFlaggedIn({
      "barrel.ts": `export * as db from "${OPENER}";\n`,
      "store.ts":
        'import { db } from "./barrel.js";\nexport const sql = db.openDatabase("x");\n',
    });

    expect(flagged).toContain("store.ts");
  });

  it("is caught when the store reaches the opener by element access on that namespace", () => {
    const flagged = filesFlaggedIn({
      "store.ts":
        'import * as db from "./barrel.js";\nexport const sql = db["openDatabase"]("x");\n',
    });

    expect(flagged).toEqual(["store.ts"]);
  });

  it("is caught when the store destructures the opener out of that namespace under another name", () => {
    const flagged = filesFlaggedIn({
      "store.ts": [
        'import * as db from "./barrel.js";',
        "const { openDatabase: connect } = db;",
        'export const sql = connect("x");',
      ].join("\n"),
    });

    expect(flagged).toEqual(["store.ts"]);
  });

  it("is caught when the store renames the opener on import and calls the alias", () => {
    expect(
      filesFlaggedIn({
        "store.ts":
          'import { openDatabase as connect } from "./barrel.js";\nexport const sql = connect("x");\n',
      }),
    ).toEqual(["store.ts"]);
  });
});

describe("a tenant store that loads a raw opener without a static import of its module", () => {
  it("is caught when it builds the module's path from two strings", () => {
    expect(
      filesFlaggedIn({
        "store.ts":
          'export const load = () => import("./open-" + "database.js");\n',
      }),
    ).toEqual(["store.ts"]);
  });

  it("is caught when it builds the module's path in a template or a variable", () => {
    expect(
      filesFlaggedIn({
        "template.ts":
          "const name = 'database';\nexport const load = () => import(`./open-${name}.js`);\n",
        "variable.ts":
          "const path = './open-database.js';\nexport const load = () => import(path);\n",
      }),
    ).toEqual(["template.ts", "variable.ts"]);
  });

  it("is caught when it requires the module", () => {
    expect(
      filesFlaggedIn({
        "plain.ts":
          'const { openDatabase } = require("./open-database.js");\nexport const sql = openDatabase("x");\n',
        "created.ts": [
          'import { createRequire } from "node:module";',
          "const load = createRequire(import.meta.url);",
          'export const opener = load("./open-database.js");',
        ].join("\n"),
      }),
    ).toEqual(["created.ts", "plain.ts"]);
  });

  it("is caught when it writes the module with TypeScript's import-equals form", () => {
    expect(
      filesFlaggedIn({
        "store.ts":
          'import db = require("./open-database.js");\nexport const sql = db.openDatabase("x");\n',
      }),
    ).toEqual(["store.ts"]);
  });

  it("is caught when it takes the driver's neon out of a dynamic import under another name", () => {
    expect(
      filesFlaggedIn({
        "store.ts": [
          "export async function open() {",
          '  const { neon: connect } = await import("@neondatabase/serverless");',
          '  return connect("x");',
          "}",
        ].join("\n"),
      }),
    ).toEqual(["store.ts"]);
  });
});

describe("a tenant store that opens a connection by the opener module's other function", () => {
  it("is caught when the store imports the opener module's session function, which opens a connection from a string as openDatabase does", () => {
    expect(
      filesFlaggedIn({
        "store.ts":
          'import { openDatabaseSession } from "./open-database.js";\nexport const client = openDatabaseSession("x", "DATABASE_URL");\n',
      }),
    ).toEqual(["store.ts"]);
  });
});

describe("the file shapes the census reads", () => {
  const STORE =
    'import { openDatabase } from "./open-database.js";\nexport const sql = openDatabase("x");\n';

  it("reads every script extension and a nested directory", () => {
    expect(
      filesFlaggedIn({
        "a.ts": STORE,
        "b.mts": STORE,
        "c.cts": STORE,
        "d.js": STORE,
        "e.mjs": STORE,
        "f.cjs": STORE,
        "g.tsx": STORE,
        "nested/deeper/h.ts": STORE,
      }),
    ).toEqual([
      "a.ts",
      "b.mts",
      "c.cts",
      "d.js",
      "e.mjs",
      "f.cjs",
      "g.tsx",
      "nested/deeper/h.ts",
    ]);
  });

  it("reads a declaration file and a file whose name has more than one dot", () => {
    expect(
      filesFlaggedIn({
        "store.types.d.ts": STORE,
        "neon.store.live.ts": STORE,
      }),
    ).toEqual(["neon.store.live.ts", "store.types.d.ts"]);
  });

  it("is not moved by the opener's path being written without its extension or from another directory", () => {
    expect(
      filesFlaggedIn({
        "a.ts":
          'import { openApplicationDatabase } from "./open-application-database";\nopenApplicationDatabase();\n',
        "b.ts":
          'import { openApplicationDatabase } from "../src/open-application-database.js";\nopenApplicationDatabase();\n',
      }),
    ).toEqual(["a.ts", "b.ts"]);
  });
});
