import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * The platform command writes `organizations.status` as the owner, so the web app must never be able to call it. The
 * package's one entry is `src/index.ts`, and nothing the entry reaches may import these modules, directly or through
 * another one (a transitive import would put the owner's statements in the application's bundle).
 */
const SOURCE = fileURLToPath(new URL("../src/", import.meta.url));
const PLATFORM_MODULES = /^platform-org(anization(-[a-z]+)*)?\.ts$/;
const PACKAGE = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as {
  exports: Record<string, unknown>;
};

function relativeImportsOf(file: string): string[] {
  const parsed = ts.createSourceFile(
    file,
    readFileSync(join(SOURCE, file), "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const specifiers: string[] = [];
  const visit = (node: ts.Node): void => {
    const target =
      ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
        ? node.moduleSpecifier
        : undefined;
    if (
      target !== undefined &&
      ts.isStringLiteralLike(target) &&
      target.text.startsWith("./")
    ) {
      specifiers.push(target.text.replace(/^\.\//, "").replace(/\.js$/, ".ts"));
    }
    ts.forEachChild(node, visit);
  };
  visit(parsed);
  return specifiers;
}

function reachedFrom(entry: string): Set<string> {
  const reached = new Set<string>();
  const pending = [entry];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    if (reached.has(next)) continue;
    reached.add(next);
    pending.push(...relativeImportsOf(next));
  }
  return reached;
}

describe("the platform command is not part of the package's public surface", () => {
  it("finds the platform modules and the entry's modules, so the scan reads real source", () => {
    const names = readdirSync(SOURCE).filter((name) =>
      PLATFORM_MODULES.test(name),
    );

    expect(names.sort()).toEqual([
      "platform-org.ts",
      "platform-organization-report.ts",
      "platform-organization-statements.ts",
      "platform-organization.ts",
    ]);
    expect(reachedFrom("index.ts").size).toBeGreaterThan(100);
    expect(relativeImportsOf("platform-org.ts")).toContain(
      "platform-organization.ts",
    );
    expect([...reachedFrom("platform-org.ts")]).toContain(
      "platform-organization-statements.ts",
    );
  });

  it("is reached by nothing the package entry reaches", () => {
    const reached = [...reachedFrom("index.ts")];

    expect(reached.filter((name) => PLATFORM_MODULES.test(name))).toEqual([]);
  });

  it("is imported by no module outside the platform command's own", () => {
    const importers = readdirSync(SOURCE)
      .filter((name) => name.endsWith(".ts") && !PLATFORM_MODULES.test(name))
      .filter((name) =>
        relativeImportsOf(name).some((target) => PLATFORM_MODULES.test(target)),
      );

    expect(importers).toEqual([]);
  });

  it("is named by no export of the package: the one entry is the index", () => {
    expect(Object.keys(PACKAGE.exports)).toEqual(["."]);
    expect(readFileSync(join(SOURCE, "index.ts"), "utf8")).not.toMatch(
      /platform-org/,
    );
  });
});
