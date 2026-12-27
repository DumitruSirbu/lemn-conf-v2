import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

import { describe, expect, it } from "vitest";

// The sign-up form runs in the browser, so what it reaches by any import, a type import included, must not lie under
// `lib/server`, where a module may hold a secret or a driver. Imports are read from the text; nothing is built.
const SOURCE_ROOT = resolve(import.meta.dirname, "../../src");
const SERVER_FOLDER = "lib/server/";

const IMPORT_SPECIFIER =
  /(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s*)["']([^"']+)["']/gm;

function importSpecifiersOf(text: string): string[] {
  return [...text.matchAll(IMPORT_SPECIFIER)].map((match) => match[1] ?? "");
}

function resolveLocal(from: string, specifier: string): string | undefined {
  const base = specifier.startsWith("@/")
    ? join(SOURCE_ROOT, specifier.slice(2))
    : specifier.startsWith(".")
      ? join(dirname(from), specifier)
      : undefined;
  if (base === undefined) return undefined;
  const bare = base.replace(/\.js$/, "");
  return [`${bare}.ts`, `${bare}.tsx`, join(bare, "index.ts"), base].find(
    (candidate) => /\.tsx?$/.test(candidate) && existsSync(candidate),
  );
}

/** Every file of this application reachable from the entries, the entries included. */
function reachableFrom(entries: readonly string[]): string[] {
  const reached = new Set<string>();
  const queue = [...entries];
  for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
    if (reached.has(file)) continue;
    reached.add(file);
    for (const specifier of importSpecifiersOf(readFileSync(file, "utf8"))) {
      const local = resolveLocal(file, specifier);
      if (local !== undefined) queue.push(local);
    }
  }
  return [...reached].map((file) => relative(SOURCE_ROOT, file)).sort();
}

const SIGN_UP_FILES = readdirSync(join(SOURCE_ROOT, "signup"))
  .filter((name) => /\.tsx?$/.test(name))
  .map((name) => join(SOURCE_ROOT, "signup", name));

describe("what the sign-up form reaches", () => {
  it("lies nowhere under lib/server, by a value import or a type import", () => {
    const reached = reachableFrom(SIGN_UP_FILES);

    expect(reached.length).toBeGreaterThan(SIGN_UP_FILES.length);
    expect(reached.filter((file) => file.startsWith(SERVER_FOLDER))).toEqual(
      [],
    );
  });

  it("reaches the display-name rule it asks, from outside lib/server", () => {
    expect(reachableFrom(SIGN_UP_FILES)).toContain(
      "mail/usable-mail-display-name.ts",
    );
  });

  it("reads each way a module can be imported, so that a type import or a dynamic one is not missed", () => {
    const text = [
      'import type { A } from "@/lib/server/a";',
      'import { type B } from "./b";',
      'export * from "../c";',
      'export type { D } from "@/d";',
      'import "./e";',
      'const f = await import("@/lib/server/f");',
      "import {",
      "  G,",
      '} from "@/g";',
    ].join("\n");

    expect(importSpecifiersOf(text)).toEqual([
      "@/lib/server/a",
      "./b",
      "../c",
      "@/d",
      "./e",
      "@/lib/server/f",
      "@/g",
    ]);
  });
});
