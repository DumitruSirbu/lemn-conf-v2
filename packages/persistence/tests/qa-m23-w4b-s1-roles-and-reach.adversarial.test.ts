import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { fc, test as propertyTest } from "@fast-check/vitest";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { NeonProvisioningStore } from "../src/neon-provisioning-store.js";
import type { AttemptFailureFact } from "../src/neon-provisioning-store.js";
import { PROVISIONING_ROLE_NAME } from "../src/provisioning-role.js";
import {
  WELL_FORMED_UNREACHABLE_VALUE,
  markersFoundOn,
} from "./support/leaked-connection-markers.js";
import { provisioningRequestOf } from "./support/provisioning-contract.js";
import {
  LinkWorld,
  PLATFORM_SIGN_UP_HOST,
  TENANT_APEX,
  TOKEN_HASH,
} from "./support/qa-m23-w4-store-world.js";
import {
  INT8_OID,
  TEXT_OID,
  installScriptedFetch,
  resetScriptedFetch,
  restoreFetch,
} from "./support/scripted-neon-fetch.js";
import type { ScriptedResult } from "./support/scripted-neon-fetch.js";
import {
  importsOfModule,
  sourceRootsUnder,
  variableSitesIn,
  variableSitesUnder,
} from "./support/variable-census-scanner.js";

/**
 * Adversarial QA of M23 W4b-S1: the draw's two roles (`current_user` and `session_user`, plan item 5) and how far the
 * store can reach (M-4, plan section 4.1): what the package's index lets out and where in the repository the store, its
 * sign-up siblings and the variable could be named.
 */
const FOUND_ROLE_MARKER = "neondb_owner_FOUNDROLE";

const facts: AttemptFailureFact[] = [];

beforeEach(() => {
  resetScriptedFetch();
  installScriptedFetch();
  facts.length = 0;
});

afterEach(() => {
  restoreFetch();
});

function drawWith(
  fields: ScriptedResult["fields"],
  rows: ScriptedResult["rows"],
): ScriptedResult {
  return { fields, rows };
}

const THE_ROLE = PROVISIONING_ROLE_NAME;
const ROLE_FIELDS = [
  ["organization_id", TEXT_OID],
  ["connected_role", TEXT_OID],
  ["session_role", TEXT_OID],
] as const;

async function provisionWithDraw(draw: ScriptedResult) {
  const world = new LinkWorld("live");
  world.drawReplies = [draw];
  world.install();
  const store = new NeonProvisioningStore({
    tenantApex: TENANT_APEX,
    platformSignUpHost: PLATFORM_SIGN_UP_HOST,
    directory: world.directory(),
    connectionUrl: WELL_FORMED_UNREACHABLE_VALUE,
    mintId: () => "mintedId0000000000001",
    onAttemptFailure: (fact) => {
      facts.push(fact);
    },
  });

  const outcome = await store.provisionOrganization(
    provisioningRequestOf(TOKEN_HASH),
  );

  return { outcome, batches: world.batches };
}

describe("the draw's two roles", () => {
  const NOT_THE_ROLE: [string, string | null][] = [
    ["the owner", FOUND_ROLE_MARKER],
    ["empty", ""],
    ["null", null],
    ["the role in capitals", THE_ROLE.toUpperCase()],
    ["the role and a trailing space", `${THE_ROLE} `],
    ["the role and a leading space", ` ${THE_ROLE}`],
    ["the role and a newline", `${THE_ROLE}\n`],
    ["the role and a zero-width space", `${THE_ROLE}\u200b`],
    ["the role with a dotless i", THE_ROLE.replace("i", "\u0131")],
    ["the role and a second role", `${THE_ROLE},app_m18`],
    ["a longer role that starts with it", `${THE_ROLE}_2`],
    ["a quoted role", `"${THE_ROLE}"`],
    ["the role's prefix", THE_ROLE.slice(0, -1)],
    ["the literal text null", "null"],
  ];

  it.each(NOT_THE_ROLE)(
    "refuses a session_user that is %s whatever the current_user says: no batch, try-again, a draw-stage fact that names none of it",
    async (_name, found) => {
      const { outcome, batches } = await provisionWithDraw(
        drawWith(ROLE_FIELDS, [["42", THE_ROLE, found]]),
      );

      expect(outcome).toEqual({ kind: "try-again" });
      expect(batches).toEqual([]);
      expect(facts).toHaveLength(1);
      expect(facts[0]?.stage).toBe("draw");
      expect(markersFoundOn(facts, [FOUND_ROLE_MARKER])).toEqual([]);
    },
  );

  it.each(NOT_THE_ROLE)(
    "refuses a current_user that is %s whatever the session_user says: no batch, try-again, a draw-stage fact that names none of it",
    async (_name, found) => {
      const { outcome, batches } = await provisionWithDraw(
        drawWith(ROLE_FIELDS, [["42", found, THE_ROLE]]),
      );

      expect(outcome).toEqual({ kind: "try-again" });
      expect(batches).toEqual([]);
      expect(facts).toHaveLength(1);
      expect(facts[0]?.stage).toBe("draw");
      expect(markersFoundOn(facts, [FOUND_ROLE_MARKER])).toEqual([]);
    },
  );

  it.each([
    [
      "no session_user column",
      drawWith(ROLE_FIELDS.slice(0, 2), [["42", THE_ROLE]]),
    ],
    [
      "no current_user column",
      drawWith([ROLE_FIELDS[0], ROLE_FIELDS[2]], [["42", THE_ROLE]]),
    ],
    ["no role column at all", drawWith(ROLE_FIELDS.slice(0, 1), [["42"]])],
    [
      "a session_user that is a number",
      drawWith(
        [ROLE_FIELDS[0], ROLE_FIELDS[1], ["session_role", INT8_OID]],
        [["42", THE_ROLE, "7"]],
      ),
    ],
    [
      "a session_user that is a boolean",
      drawWith(
        [ROLE_FIELDS[0], ROLE_FIELDS[1], ["session_role", 16]],
        [["42", THE_ROLE, "t"]],
      ),
    ],
    [
      "two rows, the second naming another session_user",
      drawWith(ROLE_FIELDS, [
        ["42", THE_ROLE, THE_ROLE],
        ["43", THE_ROLE, FOUND_ROLE_MARKER],
      ]),
    ],
    ["no row", drawWith(ROLE_FIELDS, [])],
    ["an id of 2", drawWith(ROLE_FIELDS, [["2", THE_ROLE, THE_ROLE]])],
    ["an id of 1", drawWith(ROLE_FIELDS, [["1", THE_ROLE, THE_ROLE]])],
    ["an id of 0", drawWith(ROLE_FIELDS, [["0", THE_ROLE, THE_ROLE]])],
    ["a negative id", drawWith(ROLE_FIELDS, [["-4", THE_ROLE, THE_ROLE]])],
    ["a null id", drawWith(ROLE_FIELDS, [[null, THE_ROLE, THE_ROLE]])],
    [
      "an id past the safe integers",
      drawWith(ROLE_FIELDS, [["9007199254740993", THE_ROLE, THE_ROLE]]),
    ],
    [
      "an id with a leading zero",
      drawWith(ROLE_FIELDS, [["042", THE_ROLE, THE_ROLE]]),
    ],
  ])(
    "sends no batch for a draw with %s, and tells the visitor to try again",
    async (_name, draw) => {
      const { outcome, batches } = await provisionWithDraw(draw);

      expect(outcome).toEqual({ kind: "try-again" });
      expect(batches).toEqual([]);
      expect(facts.map(({ stage }) => stage)).toEqual(["draw"]);
      expect(markersFoundOn(facts, [FOUND_ROLE_MARKER])).toEqual([]);
    },
  );

  const anyRole = fc.oneof(
    fc.constant(THE_ROLE),
    fc.constantFrom(...NOT_THE_ROLE.map(([, role]) => role)),
    fc.string({ maxLength: 24 }),
  );

  propertyTest.prop([anyRole, anyRole], { numRuns: 200 })(
    "sends the batch exactly when both users are the provisioning role, whatever else the two columns hold",
    async (connected, session) => {
      resetScriptedFetch();
      facts.length = 0;

      const { batches } = await provisionWithDraw(
        drawWith(ROLE_FIELDS, [["42", connected, session]]),
      );

      const isTheRole = connected === THE_ROLE && session === THE_ROLE;
      expect(batches).toHaveLength(isTheRole ? 1 : 0);
    },
  );
});

describe("what the package's index lets out of the store", () => {
  const REPOSITORY_ROOT = resolve(
    dirname(fileURLToPath(import.meta.url)),
    "../../..",
  );
  const INDEX = readFileSync(
    join(REPOSITORY_ROOT, "packages/persistence/src/index.ts"),
    "utf8",
  );

  /** Every name `index.ts` takes from `moduleName`, as `value` or `type`, and as which public name. */
  function exportedFrom(moduleName: string) {
    const file = ts.createSourceFile(
      "index.ts",
      INDEX,
      ts.ScriptTarget.Latest,
      true,
    );
    const found: string[] = [];
    for (const statement of file.statements) {
      if (
        !ts.isExportDeclaration(statement) ||
        statement.moduleSpecifier === undefined ||
        !ts.isStringLiteral(statement.moduleSpecifier) ||
        statement.moduleSpecifier.text !== moduleName
      ) {
        continue;
      }
      const kind = statement.isTypeOnly ? "type" : "value";
      const clause = statement.exportClause;
      if (clause === undefined || !ts.isNamedExports(clause)) {
        found.push(`${kind} *`);
        continue;
      }
      for (const element of clause.elements) {
        const local = (element.propertyName ?? element.name).text;
        const exportedAs = element.name.text;
        const elementKind = element.isTypeOnly ? "type" : kind;
        found.push(
          `${elementKind} ${local}${local === exportedAs ? "" : ` as ${exportedAs}`}`,
        );
      }
    }
    return found.sort();
  }

  it("takes exactly these names from the store module: the class, the three typed errors' two, the two state readers and four types, so no factory, no opener and no alias comes out beside the class", () => {
    expect(exportedFrom("./neon-provisioning-store.js")).toEqual(
      [
        "value NeonProvisioningStore",
        "value ProvisioningDatabaseMismatchError",
        "value ProvisioningDatabaseUrlMissingError",
        "value isProvisioningConnectionConfigured",
        "value provisioningConnectionState",
        "type AttemptFailureFact",
        "type AttemptStage",
        "type NeonProvisioningStoreOptions",
        "type ProvisioningConnectionState",
      ].sort(),
    );
  });

  it("takes nothing from the opener module, the role module's name or any `export *`", () => {
    expect(exportedFrom("./open-provisioning-database.js")).toEqual([]);
    expect(INDEX).not.toMatch(/open-provisioning-database/);
    const file = ts.createSourceFile(
      "index.ts",
      INDEX,
      ts.ScriptTarget.Latest,
      true,
    );
    expect(
      file.statements.filter(
        (statement) =>
          ts.isExportDeclaration(statement) &&
          statement.exportClause === undefined,
      ),
    ).toEqual([]);
  });

  it("names `openProvisioningDatabase` nowhere in the index: no helper that hands out the provisioning connection", () => {
    expect(variableSitesIn(INDEX, "openProvisioningDatabase")).toEqual([]);
    expect(variableSitesIn(INDEX, "PROVISIONING_DATABASE_URL")).toEqual([]);
  });
});

describe(
  "where in the repository the store, its siblings and the variable could be named",
  { timeout: 120_000 },
  () => {
    const REPOSITORY_ROOT = resolve(
      dirname(fileURLToPath(import.meta.url)),
      "../../..",
    );
    const THE_THREE_CLASSES = [
      "NeonProvisioningStore",
      "NeonPublicSignUpStore",
      "NeonLiveNameDirectory",
    ] as const;
    const VARIABLE = "PROVISIONING_DATABASE_URL";
    const SCRIPT = /\.(?:[cm]?[jt]s|[jt]sx)$/;
    const SKIPPED = new Set([
      "node_modules",
      ".next",
      "dist",
      "test-results",
      ".git",
    ]);

    /** The scripts outside every `src`: an app's or a package's own `scripts`, the repository's, and the files at an app's root. */
    function scriptsOutsideSource(): string[] {
      const found: string[] = [];
      const walk = (directory: string): void => {
        for (const entry of readdirSync(join(REPOSITORY_ROOT, directory), {
          withFileTypes: true,
        })) {
          if (SKIPPED.has(entry.name)) continue;
          const path = join(directory, entry.name);
          if (entry.isDirectory()) walk(path);
          else if (SCRIPT.test(entry.name)) found.push(path);
        }
      };
      for (const group of ["apps", "packages"]) {
        for (const name of readdirSync(join(REPOSITORY_ROOT, group))) {
          const root = join(group, name);
          for (const entry of readdirSync(join(REPOSITORY_ROOT, root), {
            withFileTypes: true,
          })) {
            if (entry.isFile() && SCRIPT.test(entry.name))
              found.push(join(root, entry.name));
          }
          if (existsSync(join(REPOSITORY_ROOT, root, "scripts")))
            walk(join(root, "scripts"));
        }
      }
      if (existsSync(join(REPOSITORY_ROOT, "scripts"))) walk("scripts");
      return found;
    }

    it("finds at least one script outside every src to look at, so this scan is not empty", () => {
      expect(scriptsOutsideSource().length).toBeGreaterThan(3);
    });

    it.each([...THE_THREE_CLASSES, VARIABLE])(
      "finds %s named in no script outside a src: an app's scripts and root files, a package's, the repository's",
      (name) => {
        const sites = scriptsOutsideSource().flatMap((path) =>
          variableSitesIn(
            readFileSync(join(REPOSITORY_ROOT, path), "utf8"),
            name,
            path,
          ).map((site) => `${path}: ${site}`),
        );

        expect(sites).toEqual([]);
      },
    );

    it.each(THE_THREE_CLASSES)(
      "finds %s named in no package other than the persistence package, in any src",
      (name) => {
        const others = sourceRootsUnder(REPOSITORY_ROOT).filter(
          (root) =>
            root.startsWith("packages") && !root.includes("persistence"),
        );

        const sites = others.flatMap((root) =>
          variableSitesUnder(join(REPOSITORY_ROOT, root), name).map(
            (site) => `${root}/${site}`,
          ),
        );

        expect(others.length).toBeGreaterThan(0);
        expect(sites).toEqual([]);
      },
    );

    it("finds no src outside the persistence package that imports one of its modules by a path, whatever it ends in", () => {
      const moduleNames = [
        "neon-provisioning-store",
        "neon-public-sign-up-store",
        "neon-live-name-directory",
        "open-provisioning-database",
      ];
      const outsideRoots = sourceRootsUnder(REPOSITORY_ROOT).filter(
        (root) => !root.includes("persistence"),
      );

      const importers = outsideRoots.flatMap((root) =>
        (
          readdirSync(join(REPOSITORY_ROOT, root), {
            recursive: true,
          }) as string[]
        )
          .filter((path) => SCRIPT.test(path))
          .filter((path) => {
            const source = readFileSync(
              join(REPOSITORY_ROOT, root, path),
              "utf8",
            );
            return moduleNames.some(
              (name) =>
                source.includes(name) && importsOfModule(source, name, path),
            );
          })
          .map((path) => `${root}/${path}`),
      );

      expect(outsideRoots.length).toBeGreaterThan(0);
      expect(importers).toEqual([]);
    });
  },
);

/**
 * The census by name finds an identifier or a literal, and cannot find a name built at run time: `p["Neon" + "..."]`,
 * `Reflect.get`, `Object.values(p)` and a computed destructuring all reach a class it never reads. They all need the
 * package's namespace in hand, so the way to close the blind spot is to allow only named imports of the package.
 */
describe(
  "how a source outside the persistence package may take names from the package",
  { timeout: 120_000 },
  () => {
    const REPOSITORY_ROOT = resolve(
      dirname(fileURLToPath(import.meta.url)),
      "../../..",
    );
    const PACKAGE = "@lemnaria/persistence";
    const SCRIPT = /\.(?:[cm]?[jt]s|[jt]sx)$/;

    /** What in `source` hands out the package's whole namespace, found in the syntax tree. */
    function namespaceTakingsOf(source: string, fileName: string): string[] {
      const file = ts.createSourceFile(
        fileName,
        source,
        ts.ScriptTarget.Latest,
        true,
      );
      const found: string[] = [];
      const isThePackage = (node: ts.Node | undefined): boolean =>
        node !== undefined &&
        ts.isStringLiteralLike(node) &&
        node.text === PACKAGE;
      const visit = (node: ts.Node): void => {
        if (
          ts.isImportDeclaration(node) &&
          isThePackage(node.moduleSpecifier)
        ) {
          const clause = node.importClause;
          if (clause?.name !== undefined) found.push("a default import");
          if (
            clause?.namedBindings !== undefined &&
            ts.isNamespaceImport(clause.namedBindings)
          ) {
            found.push("a namespace import");
          }
        }
        if (
          ts.isExportDeclaration(node) &&
          isThePackage(node.moduleSpecifier) &&
          (node.exportClause === undefined ||
            ts.isNamespaceExport(node.exportClause))
        ) {
          found.push("an export of the whole namespace");
        }
        if (
          ts.isImportEqualsDeclaration(node) &&
          ts.isExternalModuleReference(node.moduleReference)
        ) {
          if (isThePackage(node.moduleReference.expression))
            found.push("an import-equals");
        }
        if (
          ts.isCallExpression(node) &&
          (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
            (ts.isIdentifier(node.expression) &&
              node.expression.text === "require")) &&
          isThePackage(node.arguments[0])
        ) {
          found.push("a dynamic import or a require");
        }
        ts.forEachChild(node, visit);
      };
      visit(file);
      return found;
    }

    it.each([
      [
        "a namespace import",
        `import * as persistence from "${PACKAGE}";`,
        "a namespace import",
      ],
      [
        "a default import",
        `import persistence from "${PACKAGE}";`,
        "a default import",
      ],
      [
        "an export of everything",
        `export * from "${PACKAGE}";`,
        "an export of the whole namespace",
      ],
      [
        "a named namespace export",
        `export * as persistence from "${PACKAGE}";`,
        "an export of the whole namespace",
      ],
      [
        "a dynamic import",
        `const p = await import("${PACKAGE}");`,
        "a dynamic import or a require",
      ],
      [
        "a require",
        `const p = require("${PACKAGE}");`,
        "a dynamic import or a require",
      ],
      [
        "an import-equals",
        `import p = require("${PACKAGE}");`,
        "an import-equals",
      ],
    ])("recognises %s", (_name, source, expected) => {
      expect(namespaceTakingsOf(source, "planted.ts")).toContain(expected);
    });

    it.each([
      [
        "a named import",
        `import { NeonOrganizationDirectory } from "${PACKAGE}";`,
      ],
      [
        "a type-only named import",
        `import type { LiveNameDirectory } from "${PACKAGE}";`,
      ],
      [
        "a named re-export",
        `export { FakeProvisioningStore } from "${PACKAGE}";`,
      ],
      ["another package's namespace", `import * as ts from "typescript";`],
    ])("lets %s through", (_name, source) => {
      expect(namespaceTakingsOf(source, "planted.ts")).toEqual([]);
    });

    it("finds that no source of an app or of another package takes the persistence package's whole namespace, so no class of it can be reached by a name built at run time", () => {
      const takings = sourceRootsUnder(REPOSITORY_ROOT)
        .filter((root) => !root.includes("persistence"))
        .flatMap((root) =>
          (
            readdirSync(join(REPOSITORY_ROOT, root), {
              recursive: true,
            }) as string[]
          )
            .filter((path) => SCRIPT.test(path))
            .flatMap((path) =>
              namespaceTakingsOf(
                readFileSync(join(REPOSITORY_ROOT, root, path), "utf8"),
                path,
              ).map((taking) => `${root}/${path}: ${taking}`),
            ),
        );

      expect(takings).toEqual([]);
    });
  },
);
