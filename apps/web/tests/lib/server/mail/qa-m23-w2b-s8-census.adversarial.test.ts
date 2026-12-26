import { describe, expect, it } from "vitest";

import { symbolsNamedIn, realTree } from "./mail-origin-census-scan";

/**
 * M23 W2b S8, attack 9: what the census of `mail-origin-census.test.ts` can miss. The scan is one module shared with the
 * census, so what is asked here is asked of the census's own reading: which plants it catches and which it does not,
 * by shape.
 */
const TREE = realTree();

describe("the tree the census reads", () => {
  it("is a non-trivial number of modules, and holds the configurations and the scripts beside src", () => {
    const files = Object.keys(TREE);

    expect(files.length).toBeGreaterThan(300);
    expect(files).toContain("../next.config.ts");
    expect(files.some((file) => file.startsWith("../scripts/"))).toBe(true);
  });
});

/** What the census says of a module with this text: the symbols it names, as the census reads them. */
function censusSees(text: string) {
  return symbolsNamedIn("planted.ts", text);
}

describe("plants the census catches", () => {
  it.each([
    [
      "a named re-export",
      'export { readPublicOrigin } from "@/lib/server/public-origin";',
      "readPublicOrigin",
    ],
    [
      "a renamed import",
      'import { readPublicOrigin as origin } from "@/lib/server/public-origin"; origin(process.env);',
      "readPublicOrigin",
    ],
    [
      "a namespace import and a property",
      'import * as o from "@/lib/server/public-origin"; o.readPublicOrigin(process.env);',
      "readPublicOrigin",
    ],
    [
      "a destructured environment read",
      "const { LEAD_NOTIFICATION_ADDRESS: inbox } = process.env; send(inbox);",
      "LEAD_NOTIFICATION_ADDRESS",
    ],
    [
      "a bracketed environment read",
      'const origin = process.env["LEMNARIA_PUBLIC_ORIGIN"];',
      "LEMNARIA_PUBLIC_ORIGIN",
    ],
    [
      "a dynamic import with its name",
      'const m = await import("@/lib/server/public-origin"); m.readPublicOrigin(process.env);',
      "readPublicOrigin",
    ],
    [
      "a template string holding the name",
      "const key = `LEMNARIA_PUBLIC_ORIGIN`; read(key);",
      "LEMNARIA_PUBLIC_ORIGIN",
    ],
    [
      "a reader after a url on the same line",
      'const link = "https://x.example/a"; readPublicOrigin(process.env);',
      "readPublicOrigin",
    ],
    [
      "a reader in a type position",
      "type X = typeof readPublicOrigin;",
      "readPublicOrigin",
    ],
    [
      "a mime wildcard in a string, which is no comment, before a reader",
      'const accept = "image/*";\nreadPublicOrigin(process.env);\n/** doc */',
      "readPublicOrigin",
    ],
    [
      "a protocol-relative url in a string before a reader on the same line",
      'const cdn = "//cdn.example/x.js"; readPublicOrigin(process.env);',
      "readPublicOrigin",
    ],
    [
      "a deployment recipient written with single quotes",
      "createSender({ recipient: { kind: 'deployment' } });",
      "deploymentIdentity",
    ],
    [
      "a deployment recipient written with a space before the colon",
      'createSender({ recipient: { kind : "deployment" } });',
      "deploymentIdentity",
    ],
    [
      "a deployment recipient written as a computed key",
      'createSender({ recipient: { ["kind"]: "deployment" } });',
      "deploymentIdentity",
    ],
  ] as const)("%s", (_name, text, symbol) => {
    expect(censusSees(text)).toContain(symbol);
  });
});

describe("plants the census does not catch, by shape (each is a reader the census would pass)", () => {
  // Each case is a module that reads a deployment value and that the census reads as naming nothing: a name assembled
  // at run time, and an import whose specifier is computed. They are recorded, since a careless author does not write
  // them by accident. `it.fails` records a miss as it stands: a fix to the census turns the case into a pass.
  it.fails.each([
    [
      "an environment name assembled from two strings",
      'process.env["LEAD_NOTIFICATION_" + "ADDRESS"];',
    ],
    [
      "an environment name assembled in a template",
      "process.env[`LEMNARIA_PUBLIC_${'ORIGIN'}`];",
    ],
    [
      "a dynamic import of a computed specifier",
      'const m = await import(`@/lib/server/${"public"}-origin`); m["read" + "PublicOrigin"](process.env);',
    ],
  ] as const)("%s", (_name, text) => {
    expect(censusSees(text)).not.toEqual([]);
  });

  it("does not see a module that only re-exports everything of the origin module: the importer is the reader, and it is named", () => {
    expect(censusSees('export * from "@/lib/server/public-origin";')).toEqual(
      [],
    );
    expect(
      censusSees(
        'import { readPublicOrigin } from "@/lib/server/origin-barrel";',
      ),
    ).toContain("readPublicOrigin");
  });
});

describe("what the census scans beyond src", () => {
  it("holds the app's own configurations and its scripts, which can import the modules of src", () => {
    const outside = Object.keys(TREE).filter((file) => file.startsWith("../"));

    expect(outside).toEqual(
      expect.arrayContaining([
        "../next.config.ts",
        "../playwright.config.ts",
        "../vitest.config.ts",
        "../scripts/translations-pull.ts",
      ]),
    );
  });

  it("does not see another package's source or the root's gates: they cannot import the app", () => {
    expect(Object.keys(TREE).some((file) => file.includes("packages/"))).toBe(
      false,
    );
  });
});
