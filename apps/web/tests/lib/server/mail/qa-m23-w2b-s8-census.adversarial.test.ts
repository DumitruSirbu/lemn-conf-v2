import { readFileSync } from "node:fs";
import { join } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { sourceFilesMatching } from "../server-source-support";

/**
 * M23 W2b S8, attack 9: what the census of `mail-origin-census.test.ts` can miss. Its scan is a function local to that
 * file, so this file holds a copy of it and a guard that the copy is the census's own text: when the census changes, the
 * guard fails until the copy follows. Two questions are asked of it. Does it miss a reader that is in the tree today
 * (a second, comment-free reading of every module gives the same symbols)? Which plants does it catch and which does it
 * not, by shape?
 */
const CENSUS_FILE = join(import.meta.dirname, "mail-origin-census.test.ts");
const CENSUS_TEXT = readFileSync(CENSUS_FILE, "utf8");
const SOURCE_ROOT = join(import.meta.dirname, "../../../../src");

const SYMBOL_LINES = [
  "LEAD_NOTIFICATION_ADDRESS: /\\bLEAD_NOTIFICATION_ADDRESS\\w*/,",
  "LEMNARIA_PUBLIC_ORIGIN: /\\bLEMNARIA_PUBLIC_ORIGIN\\b/,",
  "PUBLIC_ORIGIN_VARIABLE: /\\bPUBLIC_ORIGIN_VARIABLE\\b/,",
  "readPublicOrigin: /\\breadPublicOrigin\\b/,",
  "isLoopbackPublicOrigin: /\\bisLoopbackPublicOrigin\\b/,",
  "publicOriginOfCanonicalHost: /\\bpublicOriginOfCanonicalHost\\b/,",
  "notificationAddress: /\\bnotificationAddress\\b/,",
];
const DEPLOYMENT_PATTERN =
  '/\\bDEPLOYMENT_(?:MAIL_IDENTITY|MAIL_RECIPIENT|SHOP_ADDRESSING)\\b|\\bkind:\\s*"deployment"/';
const CODE_OF_PATTERN = "/\\/\\*[\\s\\S]*?\\*\\/|(?<!:)\\/\\/.*$/gm";

const SYMBOLS = {
  LEAD_NOTIFICATION_ADDRESS: /\bLEAD_NOTIFICATION_ADDRESS\w*/,
  LEMNARIA_PUBLIC_ORIGIN: /\bLEMNARIA_PUBLIC_ORIGIN\b/,
  PUBLIC_ORIGIN_VARIABLE: /\bPUBLIC_ORIGIN_VARIABLE\b/,
  readPublicOrigin: /\breadPublicOrigin\b/,
  isLoopbackPublicOrigin: /\bisLoopbackPublicOrigin\b/,
  publicOriginOfCanonicalHost: /\bpublicOriginOfCanonicalHost\b/,
  notificationAddress: /\bnotificationAddress\b/,
  deploymentIdentity:
    /\bDEPLOYMENT_(?:MAIL_IDENTITY|MAIL_RECIPIENT|SHOP_ADDRESSING)\b|\bkind:\s*"deployment"/,
} as const;
type Symbol = keyof typeof SYMBOLS;

function codeOf(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\/|(?<!:)\/\/.*$/gm, "");
}

function symbolsNamedIn(code: string): Symbol[] {
  return (Object.keys(SYMBOLS) as Symbol[]).filter((symbol) =>
    SYMBOLS[symbol].test(code),
  );
}

/** The text with its comments taken out by the compiler's own scanner, which knows a string from a comment. */
function codeByCompiler(text: string): string {
  const file = ts.createSourceFile(
    "module.tsx",
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  return ts.createPrinter({ removeComments: true }).printFile(file);
}

describe("the copy of the census's scan is the census's own", () => {
  it.each(SYMBOL_LINES)("holds the census's line %s", (line) => {
    expect(CENSUS_TEXT).toContain(line);
  });

  it("holds the census's pattern for the deployment's identity and its comment remover", () => {
    expect(CENSUS_TEXT).toContain(DEPLOYMENT_PATTERN.slice(1, -1));
    expect(CENSUS_TEXT).toContain(CODE_OF_PATTERN.slice(1, -3));
  });
});

describe("a reader in the tree that the census's comment remover hides", () => {
  const FILES = sourceFilesMatching(/./);

  it("scans the tree the compiler's way and the census's way and finds the same symbols in every module", () => {
    const differing = FILES.flatMap((path) => {
      const text = readFileSync(join(SOURCE_ROOT, path), "utf8");
      const census = symbolsNamedIn(codeOf(text)).sort();
      const compiler = symbolsNamedIn(codeByCompiler(text)).sort();
      return JSON.stringify(census) === JSON.stringify(compiler)
        ? []
        : [
            `${path}: census ${census.join(",")} / compiler ${compiler.join(",")}`,
          ];
    });

    expect(differing).toEqual([]);
  });

  it("scans a non-trivial number of modules", () => {
    expect(FILES.length).toBeGreaterThan(300);
  });
});

/** What the census says of a module with this text: the symbols it names, as the census reads them. */
function censusSees(text: string): Symbol[] {
  return symbolsNamedIn(codeOf(text));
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
  ] as const)("%s", (_name, text, symbol) => {
    expect(censusSees(text)).toContain(symbol);
  });
});

describe("plants the census does not catch, by shape (each is a reader the census would pass)", () => {
  // Each case is a module that reads a deployment value and that the census reads as naming nothing. The cases that need
  // a contrivance (a name assembled at run time) are recorded; the ones a careless author could write by accident are the
  // ones to close. `it.fails` records a miss as it stands: a fix to the census turns the case into a pass.
  it.fails.each([
    [
      "a mime wildcard in a string, which the comment remover reads as the start of a block comment ending at the next `*/`",
      'const accept = "image/*";\nreadPublicOrigin(process.env);\n/** doc */',
    ],
    [
      "a protocol-relative url in a string before a reader on the same line",
      'const cdn = "//cdn.example/x.js"; readPublicOrigin(process.env);',
    ],
    [
      "a deployment recipient written with single quotes",
      "createSender({ recipient: { kind: 'deployment' } });",
    ],
    [
      "a deployment recipient written with a space before the colon",
      'createSender({ recipient: { kind : "deployment" } });',
    ],
    [
      "a deployment recipient written as a computed key",
      'createSender({ recipient: { ["kind"]: "deployment" } });',
    ],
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

describe("what the census does not scan", () => {
  it("scans apps/web/src alone: a reader in next.config.ts, a script or another package's source is outside it", () => {
    expect(CENSUS_TEXT).toContain(
      'join(import.meta.dirname, "../../../../src")',
    );
    expect(CENSUS_TEXT).not.toMatch(/next\.config|packages\/|scripts\//u);
  });
});
