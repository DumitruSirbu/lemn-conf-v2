import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

/**
 * M23 W5 early, second pass, adversarial: what the sign-up folder reaches, read more strictly than
 * `signup-imports-guard.test.ts` reads it. That guard follows a quoted specifier of `from`, a bare `import` and a quoted
 * `import(`, and resolves only `.ts`, `.tsx` and `index.ts`; it misses a dynamic import in backticks or with a variable,
 * a `require`, an `index.tsx`, a `.mts` module and a JSON file under `lib/server`, and it takes the files directly in
 * `src/signup` as its only entries. This reader finds each of them in planted trees (made in the system's temporary
 * folder, never in `src`), and is then held to the real tree.
 */
const SOURCE_ROOT = resolve(import.meta.dirname, "../../src");
const SERVER_FOLDER = "lib/server/";
const DYNAMIC_UNREADABLE = "<a specifier that is not a plain string>";

const STATIC_SPECIFIER =
  /(?:\bfrom\s*|^\s*import\s*|\bimport\s+[\w$]+\s*=\s*require\s*\(\s*)["']([^"']+)["']/gm;
const CALL_SPECIFIER = /\b(?:import|require)\s*\(\s*([^)]*?)\s*\)/g;
const PLAIN_LITERAL = /^(["'`])([^"'`$\\]*)\1$/;

function specifiersOf(text: string): string[] {
  const found = [...text.matchAll(STATIC_SPECIFIER)].map(
    (match) => match[1] ?? "",
  );
  for (const call of text.matchAll(CALL_SPECIFIER)) {
    const literal = PLAIN_LITERAL.exec(call[1] ?? "");
    found.push(literal?.[2] ?? DYNAMIC_UNREADABLE);
  }
  return found;
}

const EXTENSIONS = [".ts", ".tsx", ".mts", ".cts"];

function resolveLocal(
  root: string,
  from: string,
  specifier: string,
): string | undefined {
  const base = specifier.startsWith("@/")
    ? join(root, specifier.slice(2))
    : specifier.startsWith(".")
      ? join(dirname(from), specifier)
      : undefined;
  if (base === undefined) return undefined;
  const bare = base.replace(/\.(?:js|mjs|cjs)$/, "");
  const candidates = [
    base,
    ...EXTENSIONS.map((extension) => `${bare}${extension}`),
    ...EXTENSIONS.map((extension) => join(bare, `index${extension}`)),
  ];
  return candidates.find(
    (candidate) =>
      /\.(?:[cm]?tsx?|json)$/.test(candidate) && existsSync(candidate),
  );
}

interface Reach {
  readonly files: string[];
  readonly externals: Set<string>;
  readonly unreadable: string[];
}

function filesBelow(folder: string): string[] {
  return readdirSync(folder, { recursive: true })
    .map(String)
    .filter((name) => /\.(?:[cm]?tsx?)$/.test(name))
    .map((name) => join(folder, name));
}

function reachFrom(root: string, entries: readonly string[]): Reach {
  const reached = new Set<string>();
  const externals = new Set<string>();
  const unreadable: string[] = [];
  const queue = [...entries];
  for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
    if (reached.has(file)) continue;
    reached.add(file);
    if (file.endsWith(".json")) continue;
    for (const specifier of specifiersOf(readFileSync(file, "utf8"))) {
      if (specifier === DYNAMIC_UNREADABLE) {
        unreadable.push(relative(root, file));
        continue;
      }
      const local = resolveLocal(root, file, specifier);
      if (local !== undefined) queue.push(local);
      else if (!specifier.startsWith(".") && !specifier.startsWith("@/")) {
        externals.add(specifier);
      }
    }
  }
  return {
    files: [...reached].map((file) => relative(root, file)).sort(),
    externals,
    unreadable,
  };
}

const planted = mkdtempSync(join(tmpdir(), "signup-reach-"));
afterAll(() => {
  rmSync(planted, { recursive: true, force: true });
});

function plantAndReach(files: Record<string, string>): Reach {
  const root = mkdtempSync(join(planted, "tree-"));
  for (const [name, text] of Object.entries(files)) {
    const full = join(root, name);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, text);
  }
  return reachFrom(root, filesBelow(join(root, "signup")));
}

const SECRET = { "lib/server/secret.ts": "export const x = 1;" };

describe("an import planted in the sign-up folder is found, by each way of writing it", () => {
  const FOUND: readonly (readonly [string, Record<string, string>])[] = [
    ["an alias", { "signup/a.ts": 'import { x } from "@/lib/server/secret";' }],
    [
      "a relative path",
      { "signup/a.ts": 'import { x } from "../lib/server/secret";' },
    ],
    [
      "a relative path with .js",
      { "signup/a.ts": 'import { x } from "../lib/server/secret.js";' },
    ],
    [
      "an index.ts of another folder",
      {
        "signup/a.ts": 'import { x } from "@/shared";',
        "shared/index.ts": 'export { x } from "../lib/server/secret";',
      },
    ],
    [
      "an index.tsx of another folder",
      {
        "signup/a.ts": 'import { x } from "@/shared";',
        "shared/index.tsx": 'export { x } from "../lib/server/secret";',
      },
    ],
    [
      "a JSON file under lib/server",
      {
        "signup/a.ts": 'import data from "@/lib/server/config.json";',
        "lib/server/config.json": "{}",
      },
    ],
    [
      "a dynamic import with a quoted literal",
      { "signup/a.ts": 'const m = await import("@/lib/server/secret");' },
    ],
    [
      "a dynamic import with a literal in backticks",
      { "signup/a.ts": "const m = await import(`@/lib/server/secret`);" },
    ],
    [
      "a require",
      { "signup/a.ts": 'const m = require("@/lib/server/secret");' },
    ],
    [
      "an import-equals require",
      { "signup/a.ts": 'import m = require("@/lib/server/secret");' },
    ],
    [
      "a .mts module",
      { "signup/a.ts": 'import { x } from "@/lib/server/secret.mjs";' },
    ],
    [
      "a second hop through a folder outside lib/server",
      {
        "signup/a.ts": 'import { y } from "@/mail/rule";',
        "mail/rule.ts":
          'import { x } from "@/lib/server/secret";\nexport const y = x;',
      },
    ],
    [
      "a file in a subfolder of the sign-up folder",
      {
        "signup/ok.ts": "export const y = 1;",
        "signup/nested/b.ts": 'import { x } from "@/lib/server/secret";',
      },
    ],
    [
      "a type import",
      { "signup/a.ts": 'import type { x } from "@/lib/server/secret";' },
    ],
  ];

  it.each(FOUND)("%s", (_name, files) => {
    const reach = plantAndReach({
      ...SECRET,
      ...files,
    });

    expect(
      reach.files.filter((file) => file.startsWith(SERVER_FOLDER)),
    ).not.toEqual([]);
  });

  it.each([
    ["a dynamic import with a variable", "const p = '@/x'; await import(p);"],
    [
      "a dynamic import with a template",
      "const n = 'secret'; await import(`@/lib/server/${n}`);",
    ],
    ["a require with a variable", "const p = '@/x'; require(p);"],
  ])("%s is told as unreadable, so it can be refused", (_name, text) => {
    const reach = plantAndReach({ ...SECRET, "signup/a.ts": text });

    expect(reach.unreadable).toEqual(["signup/a.ts"]);
  });

  it("finds nothing in a tree whose sign-up folder reaches only a JSON file and a plain module outside lib/server", () => {
    const reach = plantAndReach({
      ...SECRET,
      "signup/a.ts": 'import w from "@/data/words.json"; import "@/mail/rule";',
      "data/words.json": "{}",
      "mail/rule.ts": "export const y = 1;",
    });

    expect(
      reach.files.filter((file) => file.startsWith(SERVER_FOLDER)),
    ).toEqual([]);
    expect(reach.unreadable).toEqual([]);
  });
});

describe("what the real sign-up folder reaches, read as strictly", () => {
  const reach = reachFrom(SOURCE_ROOT, filesBelow(join(SOURCE_ROOT, "signup")));

  it("starts from the sign-up folder's files and goes beyond them, so the walk proves something", () => {
    expect(reach.files).toContain("signup/signup-form-model.ts");
    expect(reach.files).toContain("mail/usable-mail-display-name.ts");
    expect(reach.files.length).toBeGreaterThan(6);
  });

  it("lies nowhere under lib/server, by any import in the folder or below it, a JSON file and a require included", () => {
    expect(
      reach.files.filter((file) => file.startsWith(SERVER_FOLDER)),
    ).toEqual([]);
  });

  it("has no import whose specifier cannot be read: no variable, no template, no computed path", () => {
    expect(reach.unreadable).toEqual([]);
  });

  it("imports from no package beyond the domain's, next-intl and React (the form of W5-S4b runs in the browser), so no driver, no `server-only` and no Node module", () => {
    // The reader is regex-based, so a sentence of a comment that says "from" and then quotes is read as a specifier too;
    // prose has whitespace and no specifier does, so only that is dropped: `node:fs` or `./x` would still be listed.
    const packages = [...reach.externals]
      .filter((specifier) => !/\s/.test(specifier))
      .sort();

    expect(packages).toEqual([
      "@lemnaria/configurator-domain",
      "next-intl",
      "next-intl/routing",
      "react",
      "react-dom",
    ]);
  });
});
