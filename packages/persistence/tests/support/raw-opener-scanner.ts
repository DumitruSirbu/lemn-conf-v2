import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import ts from "typescript";

/**
 * The raw openers of a Postgres connection, by the names a file imports, calls, reads off an object or destructures
 * them under; a tenant store opens none (ADR 0197 decision 7). Read from the syntax tree, so a comment, a string or a
 * type-only import never counts and an alias (`import { neon as connect }`) still does.
 */
export const RAW_OPENER_NAMES: readonly string[] = [
  "openApplicationDatabase",
  "openProvisioningDatabase",
  "openDatabase",
  "openDatabaseSession",
  "neon",
];

/** The modules whose every value import is a raw opener, whatever it is called in the importing file. */
const OPENER_MODULES: readonly string[] = [
  "open-application-database",
  "open-provisioning-database",
  "open-database",
];

/** Loaders whose argument must be a string literal: a module a store loads by a computed name is unknowable. */
const MODULE_LOADER_NAMES: readonly string[] = ["require"];

const REQUIRE_FACTORY_NAME = "createRequire";

const SCRIPT_SOURCE = /\.(?:[cm]?[jt]s|[jt]sx)$/;

/** The raw openers `source` reaches as values, each finding once, sorted. */
export function rawOpenersIn(source: string): string[] {
  const file = ts.createSourceFile(
    "scanned.ts",
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  const found = new Set<string>();
  const visit = (node: ts.Node): void => {
    for (const name of openersNamedBy(node)) found.add(name);
    ts.forEachChild(node, visit);
  };
  visit(file);
  return [...found].sort();
}

function openersNamedBy(node: ts.Node): string[] {
  if (ts.isImportDeclaration(node)) return openersImportedBy(node);
  if (ts.isImportEqualsDeclaration(node)) return openersRequiredBy(node);
  if (ts.isExportDeclaration(node)) return openersReExportedBy(node);
  if (ts.isCallExpression(node)) return openerCalledBy(node);
  if (ts.isPropertyAccessExpression(node)) return namedIfOpener(node.name.text);
  if (ts.isElementAccessExpression(node)) return openerIndexedBy(node);
  if (ts.isBindingElement(node)) return openerDestructuredBy(node);
  return [];
}

function openersImportedBy(node: ts.ImportDeclaration): string[] {
  const clause = node.importClause;
  if (
    clause === undefined ||
    clause.phaseModifier === ts.SyntaxKind.TypeKeyword
  )
    return [];
  const bindings = clause.namedBindings;
  if (bindings !== undefined && ts.isNamespaceImport(bindings)) {
    return isOpenerModule(node.moduleSpecifier)
      ? [`* from ${moduleOf(node.moduleSpecifier)}`]
      : [];
  }
  if (bindings === undefined || !ts.isNamedImports(bindings)) return [];
  return bindings.elements
    .filter((element) => !element.isTypeOnly)
    .map((element) => (element.propertyName ?? element.name).text)
    .filter(isRawOpenerName);
}

function openersRequiredBy(node: ts.ImportEqualsDeclaration): string[] {
  const reference = node.moduleReference;
  if (node.isTypeOnly || !ts.isExternalModuleReference(reference)) return [];
  return isOpenerModule(reference.expression)
    ? [`require() of ${moduleOf(reference.expression)}`]
    : [];
}

function openersReExportedBy(node: ts.ExportDeclaration): string[] {
  const clause = node.exportClause;
  if (node.isTypeOnly || clause === undefined || !ts.isNamedExports(clause))
    return [];
  return clause.elements
    .filter((element) => !element.isTypeOnly)
    .map((element) => (element.propertyName ?? element.name).text)
    .filter(isRawOpenerName);
}

function openerCalledBy(node: ts.CallExpression): string[] {
  const callee = node.expression;
  const [argument] = node.arguments;
  if (ts.isIdentifier(callee) && isRawOpenerName(callee.text)) {
    return [callee.text];
  }
  if (isRequireFactory(callee)) return [`${REQUIRE_FACTORY_NAME}()`];
  const loader = loaderNameOf(callee);
  if (loader !== undefined) return openersLoadedBy(loader, argument);
  return argument !== undefined && isOpenerModule(argument)
    ? [`load of ${moduleOf(argument)}`]
    : [];
}

function openersLoadedBy(
  loader: string,
  argument: ts.Node | undefined,
): string[] {
  if (argument === undefined || !ts.isStringLiteralLike(argument)) {
    return [`${loader}() of a module it cannot name`];
  }
  return isOpenerModule(argument)
    ? [`${loader}() of ${moduleOf(argument)}`]
    : [];
}

/** `import(...)` or a call named by {@link MODULE_LOADER_NAMES}; `undefined` for any other callee. */
function loaderNameOf(callee: ts.Expression): string | undefined {
  if (callee.kind === ts.SyntaxKind.ImportKeyword) return "import";
  return ts.isIdentifier(callee) && MODULE_LOADER_NAMES.includes(callee.text)
    ? callee.text
    : undefined;
}

function isRequireFactory(callee: ts.Expression): boolean {
  if (ts.isIdentifier(callee)) return callee.text === REQUIRE_FACTORY_NAME;
  return (
    ts.isPropertyAccessExpression(callee) &&
    callee.name.text === REQUIRE_FACTORY_NAME
  );
}

function openerIndexedBy(node: ts.ElementAccessExpression): string[] {
  const key = node.argumentExpression;
  return ts.isStringLiteralLike(key) ? namedIfOpener(key.text) : [];
}

function openerDestructuredBy(node: ts.BindingElement): string[] {
  if (!ts.isObjectBindingPattern(node.parent)) return [];
  const key = node.propertyName ?? node.name;
  if (ts.isIdentifier(key) || ts.isStringLiteralLike(key)) {
    return namedIfOpener(key.text);
  }
  return [];
}

function namedIfOpener(name: string): string[] {
  return isRawOpenerName(name) ? [name] : [];
}

function isRawOpenerName(name: string): boolean {
  return RAW_OPENER_NAMES.includes(name);
}

function isOpenerModule(specifier: ts.Node | undefined): boolean {
  return OPENER_MODULES.includes(moduleOf(specifier));
}

/** The module's file name without directory or extension: `./open-database.js` is `open-database`. */
function moduleOf(specifier: ts.Node | undefined): string {
  if (specifier === undefined || !ts.isStringLiteralLike(specifier)) return "";
  return (specifier.text.split("/").pop() ?? "").replace(/\.[cm]?[jt]s$/, "");
}

/** The script files under `directory`, relative and `/`-separated, sorted. */
function scriptFilesUnder(directory: string): string[] {
  return (readdirSync(directory, { recursive: true }) as string[])
    .filter((path) => SCRIPT_SOURCE.test(path))
    .map((path) => path.split("\\").join("/"))
    .sort();
}

/** Every file under `directory` that opens a raw connection, with the names it opens it by. */
export function filesOpeningRawConnections(
  directory: string,
): Map<string, string[]> {
  const files = new Map<string, string[]>();
  for (const path of scriptFilesUnder(directory)) {
    const openers = rawOpenersIn(readFileSync(join(directory, path), "utf8"));
    if (openers.length > 0) files.set(path, openers);
  }
  return files;
}

/** The driver's query function type: a store is handed an executor, never this (M18 plan section 7, W3 "W4b note"). */
const QUERY_FUNCTION_TYPE_NAME = "NeonQueryFunction";

/**
 * Whether `source` names the driver's `NeonQueryFunction` type, as a parameter, field, return or alias type. Read from
 * the syntax tree, so a comment or a string never counts; a renamed type import (`NeonQueryFunction as Sql`) and a
 * namespace or `import("...")` reference still do, and a local alias (`type Sql = NeonQueryFunction<...>`) names it in
 * its own declaration. The type import on its own, never used, does not count. An alias imported from another file is
 * not followed.
 */
export function namesNeonQueryFunction(source: string): boolean {
  const file = ts.createSourceFile(
    "scanned.ts",
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  const localNames = new Set([
    QUERY_FUNCTION_TYPE_NAME,
    ...localNamesOfQueryFunctionImports(file),
  ]);
  let found = false;
  const visit = (node: ts.Node): void => {
    if (isQueryFunctionTypeReference(node, localNames)) found = true;
    if (!found) ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

function localNamesOfQueryFunctionImports(file: ts.SourceFile): string[] {
  const names: string[] = [];
  for (const statement of file.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const bindings = statement.importClause?.namedBindings;
    if (bindings === undefined || !ts.isNamedImports(bindings)) continue;
    for (const element of bindings.elements) {
      if (
        (element.propertyName ?? element.name).text === QUERY_FUNCTION_TYPE_NAME
      ) {
        names.push(element.name.text);
      }
    }
  }
  return names;
}

function isQueryFunctionTypeReference(
  node: ts.Node,
  localNames: ReadonlySet<string>,
): boolean {
  if (ts.isTypeReferenceNode(node)) {
    const name = node.typeName;
    return ts.isIdentifier(name)
      ? localNames.has(name.text)
      : name.right.text === QUERY_FUNCTION_TYPE_NAME;
  }
  if (ts.isImportTypeNode(node)) {
    return (
      node.qualifier !== undefined &&
      lastNameOf(node.qualifier) === QUERY_FUNCTION_TYPE_NAME
    );
  }
  return false;
}

function lastNameOf(name: ts.EntityName): string {
  return ts.isIdentifier(name) ? name.text : name.right.text;
}

/** Every file under `directory` that names `NeonQueryFunction`, relative and `/`-separated, sorted. */
export function filesNamingNeonQueryFunction(directory: string): string[] {
  return scriptFilesUnder(directory).filter((path) =>
    namesNeonQueryFunction(readFileSync(join(directory, path), "utf8")),
  );
}
