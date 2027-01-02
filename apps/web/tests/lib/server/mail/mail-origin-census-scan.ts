import { readdirSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";

import ts from "typescript";

import { sourceFilesMatching } from "../server-source-support";

/**
 * The scan of the census of the deployment's recipient, origin and identity (`mail-origin-census.test.ts`), kept apart
 * from it so that the census and the tests that try to get past it read modules one way.
 *
 * A module is read through the compiler's own printer with its comments removed, so a string that holds `//` or `/*`
 * is a string and a comment is never a reader. What the scan does not see, and cannot: a name assembled at run time
 * (two strings joined, a template with a hole) and an import whose specifier is computed.
 */
export type Files = Readonly<Record<string, string>>;

/** Each symbol the census follows, by the word that names it in the code. */
export const SYMBOLS = {
  LEAD_NOTIFICATION_ADDRESS: /\bLEAD_NOTIFICATION_ADDRESS\w*/,
  LEMNARIA_PUBLIC_ORIGIN: /\bLEMNARIA_PUBLIC_ORIGIN\b/,
  PUBLIC_ORIGIN_VARIABLE: /\bPUBLIC_ORIGIN_VARIABLE\b/,
  readPublicOrigin: /\breadPublicOrigin\b/,
  isLoopbackPublicOrigin: /\bisLoopbackPublicOrigin\b/,
  publicOriginOfCanonicalHost: /\bpublicOriginOfCanonicalHost\b/,
  notificationAddress: /\bnotificationAddress\b/,
  /** The visitor's host that a Turnstile answer must name, when it is the deployment's own. */
  publicOriginHost: /\bkind["']?\s*\]?\s*:\s*["'`]public-origin["'`]/,
  deploymentIdentity:
    /\bDEPLOYMENT_(?:MAIL_IDENTITY|MAIL_RECIPIENT|SHOP_ADDRESSING)\b|\bkind["']?\s*\]?\s*:\s*["'`]deployment["'`]/,
} as const;
export type Symbol = keyof typeof SYMBOLS;

const SCRIPT_KIND_BY_EXTENSION: Readonly<Record<string, ts.ScriptKind>> = {
  ".ts": ts.ScriptKind.TS,
  ".mts": ts.ScriptKind.TS,
  ".cts": ts.ScriptKind.TS,
  ".tsx": ts.ScriptKind.TSX,
  ".js": ts.ScriptKind.JS,
  ".mjs": ts.ScriptKind.JS,
  ".cjs": ts.ScriptKind.JS,
  ".jsx": ts.ScriptKind.JSX,
};

const printed = new Map<string, string>();

/** The module's text as the compiler prints it, with no comment in it. Held by path and text, so a tree is printed once. */
export function codeOf(path: string, text: string): string {
  const key = `${path}\0${text}`;
  const held = printed.get(key);
  if (held !== undefined) return held;
  const file = ts.createSourceFile(
    path,
    text,
    ts.ScriptTarget.Latest,
    true,
    SCRIPT_KIND_BY_EXTENSION[extname(path)] ?? ts.ScriptKind.TS,
  );
  const code = ts.createPrinter({ removeComments: true }).printFile(file);
  printed.set(key, code);
  return code;
}

export function symbolsNamedIn(path: string, text: string): Symbol[] {
  const code = codeOf(path, text);
  return (Object.keys(SYMBOLS) as Symbol[]).filter((symbol) =>
    SYMBOLS[symbol].test(code),
  );
}

export function readersOf(files: Files): Record<string, Symbol[]> {
  const found: Record<string, Symbol[]> = {};
  for (const [file, text] of Object.entries(files)) {
    const named = symbolsNamedIn(file, text);
    if (named.length > 0) found[file] = named;
  }
  return found;
}

const WEB_ROOT = join(import.meta.dirname, "../../../..");
const SOURCE_ROOT = join(WEB_ROOT, "src");

/** The files outside `src` that can import its modules, by the path the census names them with. */
const OUTSIDE_OF_SRC = [
  "next.config.ts",
  "vitest.config.ts",
  "vitest.launch.config.ts",
  "vitest.preview.config.ts",
  "playwright.config.ts",
  "playwright.payments.config.ts",
  "playwright.payments-production.config.ts",
  "playwright.first-run.config.ts",
  "playwright.signup.config.ts",
  "playwright.signup-journey.config.ts",
  "playwright.translations-overrides.config.ts",
  "playwright.w5-captures.config.ts",
] as const;
const SCRIPT_FILE = /\.(?:ts|mts|cts|js|mjs|cjs)$/;

/** Every module of `apps/web/src`, and the configurations and scripts of `apps/web`, by path (outside `src`: `../`). */
export function realTree(): Record<string, string> {
  const inSource = sourceFilesMatching(/./).map(
    (path) => [path, readFileSync(join(SOURCE_ROOT, path), "utf8")] as const,
  );
  const scripts = readdirSync(join(WEB_ROOT, "scripts"))
    .filter((name) => SCRIPT_FILE.test(name))
    .map((name) => `scripts/${name}`);
  const outside = [...OUTSIDE_OF_SRC, ...scripts].map(
    (path) =>
      [`../${path}`, readFileSync(join(WEB_ROOT, path), "utf8")] as const,
  );
  return Object.fromEntries([...inSource, ...outside]);
}
