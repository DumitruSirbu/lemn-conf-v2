// M14 W1 static gates: A1-10 (the translation rules are client-safe), N2 (one ICU parser version) and N7 (every deployed
// key is an audit detail id).
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import ro from "@/messages/ro.json";
import ru from "@/messages/ru.json";

import { catalogueLeaves, shopCatalogueOf } from "../support/catalogues";
import { importClosureOf } from "../support/source-import-closure";

const WEB_ROOT = new URL("../../", import.meta.url);
const REPOSITORY_ROOT = new URL("../../../../", import.meta.url);
const PARSER_PACKAGE = "@formatjs/icu-messageformat-parser";

const TRANSLATION_MODULES = [
  "icu-shape",
  "text-admission",
  "text-characters",
  "text-overlay",
  "text-status",
  "editor-fields",
  "catalogue-groups",
  "created-row-keys",
  "created-row-overlay",
] as const;

/** What a client-safe module may not reach: a driver, `next/*`, React, `node:*` and `server-only`. */
const FORBIDDEN_IMPORT =
  /^(next($|\/)|react($|-dom)|server-only$|node:|pg$|postgres$|@neondatabase\/|@lemnaria\/persistence$)/;

function importedSpecifiersOf(path: string): string[] {
  return ts
    .preProcessFile(readFileSync(path, "utf8"), true, true)
    .importedFiles.map(({ fileName }) => fileName);
}

describe("A1-10 the translation rules are client-safe", () => {
  it("has the modules the plan names, each importing no driver, next/*, react, node: or server-only, nor reaching one", () => {
    const sourceRoot = fileURLToPath(new URL("src/", WEB_ROOT));
    const closure = [
      ...new Set(
        TRANSLATION_MODULES.flatMap((name) =>
          importClosureOf(`translations/${name}.ts`),
        ),
      ),
    ];
    expect(closure).toEqual(
      expect.arrayContaining(
        TRANSLATION_MODULES.map((name) => `translations/${name}.ts`),
      ),
    );
    for (const module of closure) {
      for (const specifier of importedSpecifiersOf(join(sourceRoot, module))) {
        expect(specifier, `${module} imports ${specifier}`).not.toMatch(
          FORBIDDEN_IMPORT,
        );
      }
    }
  });
});

/** The directory of the package that owns `entry`: the nearest ancestor whose `package.json` names `name`. */
function packageDirectoryOf(entry: string, name: string): string {
  for (let directory = dirname(entry); ; directory = dirname(directory)) {
    const manifest = join(directory, "package.json");
    if (
      existsSync(manifest) &&
      (JSON.parse(readFileSync(manifest, "utf8")) as { name?: string }).name ===
        name
    ) {
      return directory;
    }
    if (directory === dirname(directory))
      throw new Error(`no ${name} above ${entry}`);
  }
}

/** The parser version `intl-messageformat` resolves, from where it really lives, through the chain the runtime uses:
 *  this app's next-intl, its use-intl, its intl-messageformat, and that package's own parser. */
function runtimeParserVersion(): string {
  const fromApp = createRequire(new URL("package.json", WEB_ROOT));
  const useIntlEntry = createRequire(
    realpathSync(fromApp.resolve("next-intl")),
  ).resolve("use-intl");
  const formatterEntry = createRequire(realpathSync(useIntlEntry)).resolve(
    "intl-messageformat",
  );
  const formatterPath = realpathSync(formatterEntry);
  const formatterDirectory = packageDirectoryOf(
    formatterPath,
    "intl-messageformat",
  );
  const parserEntry = createRequire(
    join(formatterDirectory, "package.json"),
  ).resolve(PARSER_PACKAGE);
  const parserDirectory = packageDirectoryOf(
    realpathSync(parserEntry),
    PARSER_PACKAGE,
  );
  return (
    JSON.parse(readFileSync(join(parserDirectory, "package.json"), "utf8")) as {
      version: string;
    }
  ).version;
}

describe("N2 one ICU parser", () => {
  it("is declared as a pinned dependency, not a dev dependency, at the version the runtime's intl-messageformat resolves", () => {
    const manifest = JSON.parse(
      readFileSync(new URL("package.json", WEB_ROOT), "utf8"),
    ) as {
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    expect(manifest.devDependencies[PARSER_PACKAGE]).toBeUndefined();
    const declared = manifest.dependencies[PARSER_PACKAGE];
    expect(declared, "the parser is a runtime dependency").toMatch(
      /^\d+\.\d+\.\d+$/,
    );
    expect(declared).toBe(runtimeParserVersion());
  });

  it("is the version the app itself imports", () => {
    const fromApp = createRequire(new URL("package.json", WEB_ROOT));
    const directory = packageDirectoryOf(
      realpathSync(fromApp.resolve(PARSER_PACKAGE)),
      PARSER_PACKAGE,
    );
    const installed = (
      JSON.parse(readFileSync(join(directory, "package.json"), "utf8")) as {
        version: string;
      }
    ).version;
    expect(installed).toBe(runtimeParserVersion());
  });
});

describe("N7 every deployed key fits an audit detail id", () => {
  /** The shape as the domain declares it: read from its source, so there is one definition. */
  function auditDetailIdShape(): RegExp {
    const source = readFileSync(
      new URL(
        "packages/configurator-domain/src/staff/dashboard-audit-action.ts",
        REPOSITORY_ROOT,
      ),
      "utf8",
    );
    const declaration = /const AUDIT_DETAIL_ID_SHAPE = \/(.+)\/;/.exec(source);
    if (declaration?.[1] === undefined) {
      throw new Error(
        "AUDIT_DETAIL_ID_SHAPE is no longer declared as a regular-expression literal",
      );
    }
    return new RegExp(declaration[1]);
  }

  it("holds for every leaf path of both catalogues", () => {
    const shape = auditDetailIdShape();
    const keys = [
      ...catalogueLeaves(shopCatalogueOf(ro)).map(([key]) => key),
      ...catalogueLeaves(shopCatalogueOf(ru as typeof ro)).map(([key]) => key),
    ];
    // 4148 until the getting-started panel added 13 keys in each language (M20 W3) and the payment pages 17
    // (M22 W3b).
    expect(keys).toHaveLength(4208);
    expect(keys.filter((key) => !shape.test(key))).toEqual([]);
  });

  it("refuses what is not an id, so the gate cannot pass by reading a shape that accepts anything", () => {
    const shape = auditDetailIdShape();
    for (const refused of [
      "",
      "has space",
      ".leading",
      "x".repeat(65),
      "a/b",
    ]) {
      expect(shape.test(refused), JSON.stringify(refused)).toBe(false);
    }
  });
});
