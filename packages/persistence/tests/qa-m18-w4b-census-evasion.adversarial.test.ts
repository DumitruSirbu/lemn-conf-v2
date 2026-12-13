import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import {
  filesNamingNeonQueryFunction,
  filesOpeningRawConnections,
  namesNeonQueryFunction,
} from "./support/raw-opener-scanner.js";

/**
 * M18 W4b adversarial pass over the `NeonQueryFunction` census (W4b-14): a store handed the driver's query function
 * must turn it red whatever spelling it uses. Each fixture below hands a store a query function and names it in a way
 * the census's own planted fixtures do not. The four `it.fails` below are gaps in the guard, not defects: W4b-14 asks for
 * a direct type or a local alias, and these spellings reach the same type another way. Each starts failing the day the
 * census learns it, which turns the `it.fails` red so the marker is removed. The scan of a fixture is "caught" when either census names the file.
 */
const scratch: string[] = [];

function caught(files: Record<string, string>): string[] {
  const directory = mkdtempSync(join(tmpdir(), "w4b-census-evasion-"));
  scratch.push(directory);
  for (const [name, source] of Object.entries(files)) {
    writeFileSync(join(directory, name), source);
  }
  return [
    ...new Set([
      ...filesNamingNeonQueryFunction(directory),
      ...filesOpeningRawConnections(directory).keys(),
    ]),
  ].sort();
}

afterAll(() => {
  for (const directory of scratch)
    rmSync(directory, { recursive: true, force: true });
});

describe("a store handed the driver's query function is caught, however the type is spelt", () => {
  it.fails(
    "catches the type reached as ReturnType of the opener, under a type-only import",
    () => {
      expect(
        caught({
          "neon-evader-return-type-store.ts": [
            'import type { openApplicationDatabase } from "./open-application-database.js";',
            "export const read = (sql: ReturnType<typeof openApplicationDatabase>) => sql;",
          ].join("\n"),
        }),
      ).toEqual(["neon-evader-return-type-store.ts"]);
    },
  );

  it.fails(
    "catches the type reached as ReturnType of the driver's neon, under a type-only import",
    () => {
      expect(
        caught({
          "neon-evader-neon-store.ts": [
            'import type { neon } from "@neondatabase/serverless";',
            "export const read = (sql: ReturnType<typeof neon>) => sql;",
          ].join("\n"),
        }),
      ).toEqual(["neon-evader-neon-store.ts"]);
    },
  );

  it.fails(
    "catches the type reached through typeof import(...) of the driver",
    () => {
      expect(
        caught({
          "neon-evader-typeof-import-store.ts":
            'export const read = (sql: ReturnType<typeof import("@neondatabase/serverless").neon>) => sql;\n',
        }),
      ).toEqual(["neon-evader-typeof-import-store.ts"]);
    },
  );

  it.fails(
    "catches a store that takes an alias another non-listed file re-exports",
    () => {
      expect(
        caught({
          "neon-evader-reexport.ts":
            'export type { NeonQueryFunction as Sql } from "@neondatabase/serverless";\n',
          "neon-evader-user-store.ts":
            'import type { Sql } from "./neon-evader-reexport.js";\nexport const read = (sql: Sql<false, false>) => sql;\n',
        }),
      ).toContain("neon-evader-user-store.ts");
    },
  );

  it("catches the type through an interface member and a generic default, as it does a parameter", () => {
    expect(
      caught({
        "neon-evader-interface-store.ts": [
          'import type { NeonQueryFunction } from "@neondatabase/serverless";',
          "export interface Deps { readonly sql: NeonQueryFunction<false, false> }",
          "export class Store<T = NeonQueryFunction<false, false>> { constructor(readonly deps: Deps, readonly extra?: T) {} }",
        ].join("\n"),
      }),
    ).toEqual(["neon-evader-interface-store.ts"]);
  });

  it("catches a local alias of the type used as a parameter (the control that proves the fixtures read)", () => {
    expect(
      namesNeonQueryFunction(
        'import type { NeonQueryFunction } from "@neondatabase/serverless";\ntype S = NeonQueryFunction<false, false>;\nexport const f = (s: S) => s;\n',
      ),
    ).toBe(true);
  });
});
