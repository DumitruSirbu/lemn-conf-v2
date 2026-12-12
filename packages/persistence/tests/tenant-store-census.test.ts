import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, describe, expect, it } from "vitest";

import {
  filesNamingNeonQueryFunction,
  filesOpeningRawConnections,
  namesNeonQueryFunction,
  rawOpenersIn,
} from "./support/raw-opener-scanner.js";

const SOURCE_DIRECTORY = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../src",
);

/**
 * W3-3 (M18 plan section 5.2 and section 7): a tenant store is built from a scoped executor and never opens a
 * connection, so no store file imports `openApplicationDatabase`, `openDatabase` or the driver's `neon`. Every file that
 * does is listed here with who owns it: the platform (a file that is not a tenant store), or the wave of the plan that
 * converts it. The census compares the list to the source exactly: converting a store turns it red until its entry is
 * deleted, and a file not listed turns it red at once.
 */
interface Opener {
  readonly file: string;
  readonly owner: string;
}

const PLATFORM = "platform";

function owedTo(wave: string, ...files: string[]): Opener[] {
  return files.map((file) => ({ file, owner: wave }));
}

const ALLOWLIST: readonly Opener[] = [
  // Not tenant stores: the openers themselves, the executor, the host directory, the migration runner's status reader
  // and the test-database guard.
  ...owedTo(
    PLATFORM,
    "open-database.ts",
    "open-application-database.ts",
    "scoped-executor.ts",
    "neon-organization-directory.ts",
    "migrate.ts",
    "migrate-status.ts",
    "test-database-url.ts",
  ),
  // Tenant stores still on a connection, each with the wave of the M18 plan (section 6) that converts it.
  ...owedTo(
    "W4a",
    "neon-configuration-repository.ts",
    "share-link-repository.ts",
    "design-row-source.ts",
    "sent-kitchen-view-repository.ts",
  ),
  ...owedTo(
    "W5",
    "neon-contact-submission-store.ts",
    "neon-staff-kitchen-reader.ts",
    "neon-staff-kitchen-actions-store.ts",
    "neon-kitchen-change-store.ts",
    "neon-staff-audit-store.ts",
  ),
  ...owedTo(
    "W6a",
    "neon-price-book-store.ts",
    "neon-catalogue-availability-store.ts",
    "neon-kitchen-defaults-store.ts",
    "neon-price-notice-store.ts",
    "neon-kitchen-usage-reader.ts",
    "price-dashboard-row-source.ts",
    "seed-price-book.ts",
  ),
  ...owedTo(
    "W6b",
    "neon-preset-repository.ts",
    "neon-staff-preset-store.ts",
    "preset-row-source.ts",
    "neon-translation-store.ts",
  ),
];

function unlistedOpeners(
  directory: string,
  allowlist: readonly Opener[],
): string[] {
  const listed = new Set(allowlist.map(({ file }) => file));
  return [...filesOpeningRawConnections(directory).keys()].filter(
    (file) => !listed.has(file),
  );
}

function listedButNotOpening(
  directory: string,
  allowlist: readonly Opener[],
): string[] {
  const opening = filesOpeningRawConnections(directory);
  return allowlist.map(({ file }) => file).filter((file) => !opening.has(file));
}

const scratchDirectories: string[] = [];

function plantedSource(files: Readonly<Record<string, string>>): string {
  const directory = mkdtempSync(join(tmpdir(), "tenant-store-census-"));
  scratchDirectories.push(directory);
  for (const [name, source] of Object.entries(files)) {
    writeFileSync(join(directory, name), source);
  }
  return directory;
}

afterAll(() => {
  for (const directory of scratchDirectories) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("the tenant store census: no store opens its own connection", () => {
  it("finds the openers already in the source, so the scan reads real code", () => {
    const found = filesOpeningRawConnections(SOURCE_DIRECTORY);

    expect(found.get("open-database.ts")).toEqual(["neon"]);
    expect(found.get("scoped-executor.ts")).toEqual([
      "openApplicationDatabase",
    ]);
    expect(found.get("neon-organization-directory.ts")).toEqual([
      "openApplicationDatabase",
    ]);
  });

  it("finds no file opening a raw connection that is not on the allowlist", () => {
    expect(unlistedOpeners(SOURCE_DIRECTORY, ALLOWLIST)).toEqual([]);
  });

  it("finds no allowlist entry for a file that no longer opens one, so a converted store leaves the list", () => {
    expect(listedButNotOpening(SOURCE_DIRECTORY, ALLOWLIST)).toEqual([]);
  });

  it("owns every entry by the platform or by a wave of the plan that has stores to convert", () => {
    const owners = new Set(ALLOWLIST.map(({ owner }) => owner));

    expect([...owners].sort()).toEqual(["W4a", "W5", "W6a", "W6b", PLATFORM]);
  });
});

describe("the tenant store census, proved on planted fixtures", () => {
  const PLANTED = {
    "neon-planted-application-store.ts":
      'import { openApplicationDatabase } from "./open-application-database.js";\nexport const sql = openApplicationDatabase();\n',
    "neon-planted-base-store.ts":
      'import { openDatabase } from "./open-database.js";\nexport const sql = openDatabase("x");\n',
    "neon-planted-driver-store.ts":
      'import { neon } from "@neondatabase/serverless";\nexport const sql = neon("x");\n',
    "neon-planted-alias-store.ts":
      'import { openApplicationDatabase as connect } from "./open-application-database.js";\nexport const sql = connect();\n',
    "neon-planted-namespace-store.ts":
      'import * as opener from "./open-database.js";\nexport const sql = opener.openDatabase("x");\n',
    "neon-planted-dynamic-store.ts":
      'export const load = () => import("./open-application-database.js");\n',
  };

  it("fails when a tenant store file imports a raw opener, by any name it gives it", () => {
    const directory = plantedSource(PLANTED);

    expect(unlistedOpeners(directory, ALLOWLIST).sort()).toEqual(
      Object.keys(PLANTED).sort(),
    );
  });

  it("passes a store that is handed an executor, however it mentions the openers", () => {
    const directory = plantedSource({
      "neon-clean-store.ts": [
        'import type { NeonQueryFunction } from "@neondatabase/serverless";',
        'import type { openApplicationDatabase } from "./open-application-database.js";',
        'import { isNeonDbError } from "./open-database.js";',
        'import type { ScopedExecutor } from "./scoped-executor.js";',
        "// openApplicationDatabase(), openDatabase() and neon() in a comment",
        'export const note = "neon( openDatabase( openApplicationDatabase(";',
        "export type Handed = NeonQueryFunction<false, false> | ScopedExecutor<never>;",
        "export const asked = isNeonDbError;",
      ].join("\n"),
    });

    expect(unlistedOpeners(directory, ALLOWLIST)).toEqual([]);
    expect(rawOpenersIn(readSource(directory, "neon-clean-store.ts"))).toEqual(
      [],
    );
  });

  it("reports an allowlisted file that stopped opening a connection", () => {
    const directory = plantedSource({
      "neon-converted-store.ts": "export {};\n",
    });

    expect(
      listedButNotOpening(directory, [
        { file: "neon-converted-store.ts", owner: "W9" },
      ]),
    ).toEqual(["neon-converted-store.ts"]);
  });
});

function readSource(directory: string, file: string): string {
  return readFileSync(join(directory, file), "utf8");
}

/**
 * W4b-14 (M18 plan section 7, W3 "W4b note"): a file that opens nothing can still be handed the driver's query function,
 * and the opener census above cannot see it. A tenant store is handed a scoped executor, so a file naming
 * `NeonQueryFunction` is red unless it is listed here with its owner. Same shape as the opener census: a file not
 * listed turns it red at once, and converting a store turns it red until the entry is deleted.
 */
const QUERY_FUNCTION_ALLOWLIST: readonly Opener[] = [
  // Not tenant stores: the openers and the test-database guard return the type, the status reader and the host
  // directory take it as a parameter.
  ...owedTo(
    PLATFORM,
    "open-database.ts",
    "open-application-database.ts",
    "test-database-url.ts",
    "migrate-status.ts",
    "neon-organization-directory.ts",
  ),
  ...owedTo(
    "W5",
    "neon-staff-kitchen-reader.ts",
    "neon-staff-kitchen-actions-store.ts",
    "neon-kitchen-change-store.ts",
    "neon-staff-audit-store.ts",
  ),
  ...owedTo(
    "W6a",
    "neon-price-book-store.ts",
    "neon-catalogue-availability-store.ts",
    "neon-kitchen-defaults-store.ts",
    "neon-price-notice-store.ts",
    "neon-kitchen-usage-reader.ts",
  ),
  ...owedTo("W6b", "neon-staff-preset-store.ts", "neon-translation-store.ts"),
];

function unlistedQueryFunctionFiles(
  directory: string,
  allowlist: readonly Opener[],
): string[] {
  const listed = new Set(allowlist.map(({ file }) => file));
  return filesNamingNeonQueryFunction(directory).filter(
    (file) => !listed.has(file),
  );
}

function listedButNotNamingQueryFunction(
  directory: string,
  allowlist: readonly Opener[],
): string[] {
  const naming = new Set(filesNamingNeonQueryFunction(directory));
  return allowlist.map(({ file }) => file).filter((file) => !naming.has(file));
}

describe("the tenant store census: no store is handed the driver's query function", () => {
  it("finds the files already in the source that name it, so the scan reads real code", () => {
    const found = filesNamingNeonQueryFunction(SOURCE_DIRECTORY);

    expect(found).toContain("neon-organization-directory.ts");
    expect(found).toContain("migrate-status.ts");
  });

  it("finds no file naming it that is not on the allowlist", () => {
    expect(
      unlistedQueryFunctionFiles(SOURCE_DIRECTORY, QUERY_FUNCTION_ALLOWLIST),
    ).toEqual([]);
  });

  it("finds no allowlist entry for a file that no longer names it, so a converted store leaves the list", () => {
    expect(
      listedButNotNamingQueryFunction(
        SOURCE_DIRECTORY,
        QUERY_FUNCTION_ALLOWLIST,
      ),
    ).toEqual([]);
  });

  it("no longer finds the converted W4b stores, among them the e-mail change store that opened nothing", () => {
    const found = filesNamingNeonQueryFunction(SOURCE_DIRECTORY);

    expect(found).not.toContain("neon-account-email-change.ts");
    expect(found).not.toContain("neon-account-store.ts");
    expect(found).not.toContain("neon-session-store.ts");
    expect(found).not.toContain("neon-account-kitchen-store.ts");
  });

  it("owns every entry by the platform or by a wave of the plan that has stores to convert", () => {
    const owners = new Set(QUERY_FUNCTION_ALLOWLIST.map(({ owner }) => owner));

    expect([...owners].sort()).toEqual(["W5", "W6a", "W6b", PLATFORM]);
  });
});

describe("the query function census, proved on planted fixtures", () => {
  const IMPORT =
    'import type { NeonQueryFunction } from "@neondatabase/serverless";';
  const PLANTED = {
    "neon-planted-parameter-store.ts": `${IMPORT}\nexport function read(sql: NeonQueryFunction<false, false>) {\n  return sql;\n}\n`,
    "neon-planted-alias-store.ts": `${IMPORT}\ntype Sql = NeonQueryFunction<false, false>;\nexport const read = (sql: Sql) => sql;\n`,
    "neon-planted-constructor-store.ts": `${IMPORT}\nexport class Store {\n  constructor(private readonly sql: NeonQueryFunction<false, false>) {}\n}\n`,
    "neon-planted-field-store.ts": `${IMPORT}\nexport class Store {\n  private sql!: NeonQueryFunction<false, false>;\n}\n`,
    "neon-planted-method-store.ts": `${IMPORT}\nexport class Store {\n  read(sql: NeonQueryFunction<false, false>) {\n    return sql;\n  }\n}\n`,
    "neon-planted-renamed-store.ts":
      'import type { NeonQueryFunction as Sql } from "@neondatabase/serverless";\nexport const read = (sql: Sql<false, false>) => sql;\n',
    "neon-planted-namespace-store.ts":
      'import type * as driver from "@neondatabase/serverless";\nexport const read = (sql: driver.NeonQueryFunction<false, false>) => sql;\n',
    "neon-planted-inline-import-store.ts":
      'export const read = (sql: import("@neondatabase/serverless").NeonQueryFunction<false, false>) => sql;\n',
  };

  it("fails when a store takes it, as a parameter, a field, a constructor parameter or through a local alias", () => {
    const directory = plantedSource(PLANTED);

    expect(
      unlistedQueryFunctionFiles(directory, QUERY_FUNCTION_ALLOWLIST).sort(),
    ).toEqual(Object.keys(PLANTED).sort());
  });

  it("passes a store that only mentions it in a comment, a string or an unused type import", () => {
    const source = [
      IMPORT,
      "// takes no NeonQueryFunction<false, false>",
      'export const note = "NeonQueryFunction<false, false>";',
      "export const template = `a ${note} NeonQueryFunction`;",
    ].join("\n");

    expect(namesNeonQueryFunction(source)).toBe(false);
    expect(
      unlistedQueryFunctionFiles(
        plantedSource({ "neon-clean-store.ts": source }),
        QUERY_FUNCTION_ALLOWLIST,
      ),
    ).toEqual([]);
  });

  it("reports an allowlisted file that stopped naming it", () => {
    const directory = plantedSource({
      "neon-converted-store.ts": "export {};\n",
    });

    expect(
      listedButNotNamingQueryFunction(directory, [
        { file: "neon-converted-store.ts", owner: "W9" },
      ]),
    ).toEqual(["neon-converted-store.ts"]);
  });
});
