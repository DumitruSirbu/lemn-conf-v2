import { readFileSync } from "node:fs";
import { join, relative } from "node:path";

import ts from "typescript";

import { filesUnder } from "./files-under";

const SOURCE_ROOT = join(import.meta.dirname, "../../src");
const DECLARATION_FILE_SUFFIX = ".d.ts";
const CONSOLE = "console";
const WHOLE_OBJECT = "(the object itself)";
const GLOBAL_OBJECTS: ReadonlySet<string> = new Set([
  "globalThis",
  "window",
  "self",
  "global",
]);
const SERVER_ONLY_IMPORTS: readonly RegExp[] = [
  /^server-only$/,
  /^next\/(headers|server)$/,
  /^node:/,
];

export interface ConsoleSite {
  /** What is taken off `console`: `error` for `console.error(...)`, `[...]` for an element access. */
  readonly member: string;
  readonly line: number;
}

export interface SourceFileOfSrc {
  /** Path relative to `apps/web/src`, forward slashes. */
  readonly path: string;
  readonly source: string;
}

/**
 * Every place a module reaches for `console`: a call, a reference kept in a variable or a conditional
 * (`const write = isError ? console.error : console.warn`), a destructuring, an element access, and `globalThis.console`.
 * Reading the syntax tree means a comment or a string that says "console" is not a site.
 */
export function consoleSitesIn(
  fileName: string,
  source: string,
): readonly ConsoleSite[] {
  const tree = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  const sites: ConsoleSite[] = [];
  const visit = (node: ts.Node): void => {
    const member = consoleMemberReadAt(node);
    if (member !== undefined) {
      sites.push({
        member,
        line: tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1,
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return sites;
}

function consoleMemberReadAt(node: ts.Node): string | undefined {
  if (ts.isIdentifier(node) && node.text === CONSOLE) {
    return isReadOfConsole(node) ? memberTakenFrom(node) : undefined;
  }
  return isGlobalConsole(node) ? memberTakenFrom(node) : undefined;
}

function isGlobalConsole(node: ts.Node): node is ts.PropertyAccessExpression {
  return (
    ts.isPropertyAccessExpression(node) &&
    node.name.text === CONSOLE &&
    ts.isIdentifier(node.expression) &&
    GLOBAL_OBJECTS.has(node.expression.text)
  );
}

/** An identifier named `console` that is a value being read, and not a name being declared or a member's name. */
function isReadOfConsole(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (ts.isPropertyAccessExpression(parent)) return parent.expression === node;
  if (ts.isPropertyAssignment(parent) || ts.isPropertySignature(parent)) {
    return parent.name !== node;
  }
  if (ts.isPropertyDeclaration(parent) || ts.isMethodDeclaration(parent)) {
    return parent.name !== node;
  }
  if (ts.isVariableDeclaration(parent) || ts.isParameter(parent)) {
    return parent.name !== node;
  }
  if (ts.isBindingElement(parent)) return parent.name !== node;
  if (ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent))
    return false;
  return !ts.isTypeReferenceNode(parent) && !ts.isTypeQueryNode(parent);
}

function memberTakenFrom(consoleReference: ts.Node): string {
  const holder = consoleReference.parent;
  if (
    ts.isPropertyAccessExpression(holder) &&
    holder.expression === consoleReference
  ) {
    return holder.name.text;
  }
  if (
    ts.isElementAccessExpression(holder) &&
    holder.expression === consoleReference
  ) {
    return "[...]";
  }
  return WHOLE_OBJECT;
}

/** Every TypeScript module under `apps/web/src`, declaration files left out. */
export function sourceFilesOfSrc(): readonly SourceFileOfSrc[] {
  return filesUnder(SOURCE_ROOT)
    .filter((path) => !path.endsWith(DECLARATION_FILE_SUFFIX))
    .map((path) => ({
      path: relative(SOURCE_ROOT, path).split("\\").join("/"),
      source: readFileSync(path, "utf8"),
    }));
}

/**
 * Whether a module runs on the server, by rule: it sits under `lib/server` or `app`, is the proxy, or imports a module
 * only the server can (`server-only`, `next/headers`, `next/server`, `node:*`). A file that opens with `"use client"` is
 * never a server module, whatever its path.
 */
export function isServerModule({ path, source }: SourceFileOfSrc): boolean {
  if (hasUseClientDirective(path, source)) return false;
  return (
    path.startsWith("lib/server/") ||
    path.startsWith("app/") ||
    path === "proxy.ts" ||
    importsServerOnlyModule(source)
  );
}

function hasUseClientDirective(fileName: string, source: string): boolean {
  const tree = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest);
  for (const statement of tree.statements) {
    if (!ts.isExpressionStatement(statement)) return false;
    if (!ts.isStringLiteral(statement.expression)) return false;
    if (statement.expression.text === "use client") return true;
  }
  return false;
}

function importsServerOnlyModule(source: string): boolean {
  return ts
    .preProcessFile(source, true, true)
    .importedFiles.some(({ fileName: specifier }) =>
      SERVER_ONLY_IMPORTS.some((pattern) => pattern.test(specifier)),
    );
}
