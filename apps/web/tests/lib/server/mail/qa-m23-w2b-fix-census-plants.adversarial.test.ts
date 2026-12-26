import { readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { readersOf, realTree, symbolsNamedIn } from "./mail-origin-census-scan";

/**
 * M23 W2b, the fix to S8: the census now reads through the compiler's printer and scans the configurations and the
 * scripts. Three plants of this file's own, by shape the census's own tests do not plant, and what the scan covers of
 * the files that sit beside `src`.
 */
const WEB_ROOT = join(import.meta.dirname, "../../../..");
const TREE = realTree();

describe("a plant in a file kind the census's tests do not use", () => {
  it.each([
    [
      "a JSX expression in a .tsx module",
      "planted.tsx",
      "export const Inbox = () => <a href={`mailto:${process.env.LEAD_NOTIFICATION_ADDRESS}`}>x</a>;",
      "LEAD_NOTIFICATION_ADDRESS",
    ],
    [
      "a script module read as plain JavaScript",
      "../scripts/planted.mjs",
      'const origin = process.env["LEMNARIA_PUBLIC_ORIGIN"]; console.log(origin);',
      "LEMNARIA_PUBLIC_ORIGIN",
    ],
    [
      "a CommonJS file",
      "planted.cjs",
      "module.exports = { inbox: process.env.LEAD_NOTIFICATION_ADDRESS };",
      "LEAD_NOTIFICATION_ADDRESS",
    ],
  ] as const)("catches %s", (_name, path, text, symbol) => {
    expect(symbolsNamedIn(path, text)).toContain(symbol);
    expect(Object.keys(readersOf({ [path]: text }))).toEqual([path]);
  });
});

describe("a plant that names the variable in a form the printer keeps escaped", () => {
  // The printer writes a string literal as the source spelled it, so `\u005F` stays six characters and the name is not
  // there for the census's pattern to find, while the string is the variable's name at run time. Production: the
  // `SYMBOLS` patterns of `mail-origin-census-scan.ts`, matched against the printed text and not the decoded one.
  it.fails("catches a string key spelled with an escape", () => {
    const text =
      'const inbox = process.env["LEAD_NOTIFICATION\\u005FADDRESS"];';

    expect(symbolsNamedIn("planted.ts", text)).toContain(
      "LEAD_NOTIFICATION_ADDRESS",
    );
  });

  it.fails("catches a string key spelled with a hexadecimal escape", () => {
    const text = 'const origin = process.env["LEMNARIA_PUBLIC_ORIGI\\x4E"];';

    expect(symbolsNamedIn("planted.ts", text)).toContain(
      "LEMNARIA_PUBLIC_ORIGIN",
    );
  });
});

describe("what the scan reaches beside src", () => {
  const SCRIPT_OR_CONFIG = /\.(?:ts|mts|cts|js|mjs|cjs)$/;

  it("holds every script under scripts/, at any depth", () => {
    const scripts = readdirSync(join(WEB_ROOT, "scripts"), { recursive: true })
      .map(String)
      .filter((path) => SCRIPT_OR_CONFIG.test(path));

    const missing = scripts.filter(
      (path) => !Object.keys(TREE).includes(`../scripts/${path}`),
    );

    expect(missing).toEqual([]);
  });

  it("holds every configuration at the root of apps/web, so a new one is read before it is trusted", () => {
    const configurations = readdirSync(WEB_ROOT, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name)
      .filter((name) => SCRIPT_OR_CONFIG.test(name))
      .filter((name) => !name.endsWith(".d.ts"));

    const missing = configurations.filter(
      (name) => !Object.keys(TREE).includes(`../${name}`),
    );

    expect(missing).toEqual([]);
  });

  it("holds every module of src, at any depth, whatever its extension", () => {
    const modules = readdirSync(join(WEB_ROOT, "src"), { recursive: true })
      .map(String)
      .filter((path) => /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.test(path));

    const missing = modules.filter((path) => !Object.keys(TREE).includes(path));

    expect(missing).toEqual([]);
  });
});
