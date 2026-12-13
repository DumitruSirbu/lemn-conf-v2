import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * M18 W4b-10, read from the syntax tree of the whole application source rather than from mocks: every call that picks
 * a per-organization store, reads a session or asks the exemption is handed an organization that a request resolved,
 * never a literal, a constant naming Lemnaria, or a second resolution made on the spot. A mock that records the
 * organization a getter was asked for can only see the paths a test drives; this sees every call site.
 */
const SOURCE = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../src",
);

/** Callee name to the position of the organization among its arguments, or `"object"` for a named member. */
const POSITIONAL: Readonly<Record<string, number>> = {
  getAccountStore: 0,
  getSessionStore: 0,
  getAccountKitchenStore: 0,
  getSentMarkStore: 0,
  readCurrentSession: 0,
  readCurrentSessionOrThrow: 0,
  readSeenSessionOrThrow: 0,
  touchCurrentSession: 0,
  limitExemptionOf: 0,
  isExemptFromTheCustomerLimits: 0,
  readingAccountOf: 0,
  editingAccountIdOf: 0,
  readRequestDesignAccess: 0,
  accountIdToOwnNewDesign: 0,
};
const BY_MEMBER = ["startSession", "endSession", "endAllSessions"];

function sourceFiles(directory: string): string[] {
  return (readdirSync(directory, { recursive: true }) as string[])
    .filter((path) => /\.tsx?$/.test(path))
    .map((path) => join(directory, path));
}

interface Site {
  readonly file: string;
  readonly callee: string;
  readonly argument: string;
}

function sitesIn(file: string): Site[] {
  const tree = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const sites: Site[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const callee = node.expression.text;
      const position = Object.hasOwn(POSITIONAL, callee)
        ? POSITIONAL[callee]
        : undefined;
      if (position !== undefined) {
        const argument = node.arguments[position];
        sites.push({
          file,
          callee,
          argument: argument?.getText(tree) ?? "<missing>",
        });
      } else if (BY_MEMBER.includes(callee)) {
        sites.push({ file, callee, argument: memberOf(node, tree) });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return sites;
}

function memberOf(call: ts.CallExpression, tree: ts.SourceFile): string {
  const [object] = call.arguments;
  if (object === undefined) return "<missing>";
  if (!ts.isObjectLiteralExpression(object))
    return `spread:${object.getText(tree)}`;
  for (const property of object.properties) {
    if (
      ts.isShorthandPropertyAssignment(property) &&
      property.name.text === "organization"
    )
      return "organization";
    if (
      ts.isPropertyAssignment(property) &&
      property.name.getText(tree) === "organization"
    ) {
      return property.initializer.getText(tree);
    }
    if (ts.isSpreadAssignment(property))
      return `spread:${property.expression.getText(tree)}`;
  }
  return "<missing>";
}

const ALL_SITES = sourceFiles(SOURCE)
  .filter(
    (file) =>
      !/[\\/]lib[\\/]server[\\/]account[\\/](current-session|session-lifecycle)\.ts$/.test(
        file,
      ),
  )
  .flatMap(sitesIn);

describe("every call site hands a per-organization reader the organization its request resolved", () => {
  it("finds the call sites, so the scan reads real code", () => {
    expect(ALL_SITES.length).toBeGreaterThan(60);
    for (const callee of [
      ...Object.keys(POSITIONAL).slice(0, 5),
      ...BY_MEMBER,
    ]) {
      expect(
        ALL_SITES.some((site) => site.callee === callee),
        callee,
      ).toBe(true);
    }
  });

  it("passes an identifier or a property named organization at every site: no literal, no constant, no call", () => {
    const offenders = ALL_SITES.filter(
      // A whole options object handed on (`startSession(start)`) is typed with a required organization: tsc holds it.
      ({ argument }) =>
        !/^([A-Za-z_$][\w$]*\.)*organization$/.test(argument) &&
        !/^spread:[A-Za-z_$][\w$]*$/.test(argument),
    ).map(
      ({ file, callee, argument }) =>
        `${file.slice(SOURCE.length)}: ${callee}(${argument})`,
    );

    expect(offenders).toEqual([]);
  });

  it("names no organization constant, parsed id or directory lookup in the application source outside the resolvers", () => {
    const offenders = sourceFiles(SOURCE)
      .filter((file) => !/[\\/]lib[\\/]server[\\/]organization[\\/]/.test(file))
      .flatMap((file) => {
        const text = readFileSync(file, "utf8")
          .replace(/\/\*[\s\S]*?\*\//g, "")
          .replace(/^\s*\/\/.*$/gm, "");
        return /LEMNARIA_ORGANIZATION|parseOrganizationId\(\s*\d|organization(Id)?\s*[:=]\s*2\b|OrganizationId\)\s*2\b/.test(
          text,
        )
          ? [file.slice(SOURCE.length)]
          : [];
      });

    expect(offenders).toEqual([]);
  });
});
