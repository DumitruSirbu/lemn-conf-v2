import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import ts from "typescript";

/**
 * What a source with no file behind it is parsed as. A file on disk is parsed under its own name, so that a `.tsx` file's
 * JSX text (an apostrophe, a backtick, a double slash) is not read as a string, a template or a comment, which would hide
 * the code after it.
 */
const DEFAULT_FILE_NAME = "scanned.ts";

/**
 * Where a named environment variable is read from in source, found in the syntax tree so that a comment, a message that
 * mentions it and a type-only mention never count. A site is a string-like literal that is exactly the name (an index
 * of `process.env`, or a constant that holds the name), or an identifier or property of that name (`process.env.NAME`,
 * `{ NAME }`, `{ NAME: x }`). A name built at run time (a concatenation, a computed key) cannot be found, and is the
 * reason one module reads the variable: a second one is a review question before it is a test failure.
 */
export function variableSitesIn(
  source: string,
  name: string,
  fileName: string = DEFAULT_FILE_NAME,
): string[] {
  const file = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  const sites: string[] = [];
  const visit = (node: ts.Node): void => {
    const site = siteOf(node, name);
    if (site !== undefined) sites.push(site);
    ts.forEachChild(node, visit);
  };
  visit(file);
  return sites;
}

function siteOf(node: ts.Node, name: string): string | undefined {
  if (ts.isStringLiteralLike(node) && node.text === name) {
    return isInsideATypeLiteral(node) ? undefined : `the text "${name}"`;
  }
  if (ts.isIdentifier(node) && node.text === name) {
    return `the identifier ${name}`;
  }
  return undefined;
}

/** `"NAME"` as a member of a union or as a literal type is a name in the type system: it reads nothing. */
function isInsideATypeLiteral(node: ts.Node): boolean {
  return ts.isLiteralTypeNode(node.parent);
}

/**
 * The `src` of every package and of every app under the repository, relative to its root and found on disk, so that one
 * added later is scanned too and a census does not name the apps it knows of.
 */
export function sourceRootsUnder(repositoryRoot: string): string[] {
  return ["packages", "apps"]
    .flatMap((group) =>
      existsSync(join(repositoryRoot, group))
        ? readdirSync(join(repositoryRoot, group)).map((name) =>
            join(group, name, "src"),
          )
        : [],
    )
    .filter((root) => existsSync(join(repositoryRoot, root)))
    .sort();
}

const SCRIPT_SOURCE = /\.(?:[cm]?[jt]s|[jt]sx)$/;

/** Every script under `directory`, at any depth, with a site of the name, as `path: site` lines, sorted. */
export function variableSitesUnder(directory: string, name: string): string[] {
  return (readdirSync(directory, { recursive: true }) as string[])
    .filter((path) => SCRIPT_SOURCE.test(path))
    .flatMap((path) =>
      variableSitesIn(
        readFileSync(join(directory, path), "utf8"),
        name,
        path,
      ).map((site) => `${path}: ${site}`),
    )
    .sort();
}

/** The number of scripts under `directory`: a census that scanned none has found nothing by looking at nothing. */
export function scriptCountUnder(directory: string): number {
  return (readdirSync(directory, { recursive: true }) as string[]).filter(
    (path) => SCRIPT_SOURCE.test(path),
  ).length;
}

/**
 * The modules in `source` that name `moduleName` as the end of an import, a re-export or a dynamic import with a literal
 * path, type-only ones included: `./open-provisioning-database.js` is named by `open-provisioning-database`. Read from the
 * syntax tree, so a comment or a string that is not a specifier never counts.
 */
export function importsOfModule(
  source: string,
  moduleName: string,
  fileName: string = DEFAULT_FILE_NAME,
): boolean {
  const file = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  let found = false;
  const visit = (node: ts.Node): void => {
    if (isSpecifierOf(node, moduleName)) found = true;
    if (!found) ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

function isSpecifierOf(node: ts.Node, moduleName: string): boolean {
  const specifier = specifierOf(node);
  if (specifier === undefined) return false;
  const lastPart = specifier.split("/").pop() ?? "";
  return lastPart.replace(/\.[cm]?[jt]s$/, "") === moduleName;
}

function specifierOf(node: ts.Node): string | undefined {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
    return literalTextOf(node.moduleSpecifier);
  }
  if (ts.isImportTypeNode(node)) {
    return ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteralLike(node.argument.literal)
      ? node.argument.literal.text
      : undefined;
  }
  if (
    ts.isImportEqualsDeclaration(node) &&
    ts.isExternalModuleReference(node.moduleReference)
  ) {
    return literalTextOf(node.moduleReference.expression);
  }
  if (
    ts.isCallExpression(node) &&
    (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node.expression) && node.expression.text === "require"))
  ) {
    return literalTextOf(node.arguments[0]);
  }
  return undefined;
}

function literalTextOf(node: ts.Node | undefined): string | undefined {
  return node !== undefined && ts.isStringLiteralLike(node)
    ? node.text
    : undefined;
}

/** The scripts under `directory` that import the module, as paths relative to it, sorted. */
export function importersOfModuleUnder(
  directory: string,
  moduleName: string,
): string[] {
  return (readdirSync(directory, { recursive: true }) as string[])
    .filter(
      (path) =>
        SCRIPT_SOURCE.test(path) &&
        importsOfModule(
          readFileSync(join(directory, path), "utf8"),
          moduleName,
          path,
        ),
    )
    .sort();
}
