import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import ts from "typescript";

import { filesUnder } from "./files-under";

const SOURCE_ROOT = join(import.meta.dirname, "../../src");
const SCANNED_FILE = /\.tsx?$/;
const DECLARATION_FILE_SUFFIX = ".d.ts";
const GLOBAL_THIS = "globalThis";
const DEFAULT_EXPORT = "default";
export const IMMEDIATELY_INVOKED_FUNCTION = "(function)";

/**
 * Callees whose result holds no state a request could write to. The list is short on purpose (M18 W7 D7): every other
 * call that initialises a top-level `const` is a finding, so factory-held caches are seen, and each finding is then
 * classified by the census with a reason.
 */
const PURE_CALLEES: ReadonlySet<string> = new Set([
  "Object.freeze",
  "Symbol",
  "Symbol.for",
]);

export type ModuleStateForm =
  | "let"
  | "var"
  | "new"
  | "call"
  | "empty-literal"
  | "static-member"
  | "globalThis";

export interface ModuleStateFinding {
  /** The binding the state hangs from: `cache`, `Registry.entries`, `globalThis.__store`, `default`. */
  readonly name: string;
  readonly form: ModuleStateForm;
  /** What builds the state: the constructor of a `new`, the root callee of a call, and empty for the other forms. */
  readonly via: string;
  readonly line: number;
}

export interface LocatedModuleStateFinding extends ModuleStateFinding {
  /** Path relative to the scanned `src`, forward slashes. */
  readonly path: string;
}

interface StateInitializer {
  readonly form: ModuleStateForm;
  readonly via: string;
}

/**
 * Every place a module keeps state for the lifetime of the process: top-level `let` and `var`; a top-level `const`
 * whose initialiser creates something (`new`, any call off the pure list, or an empty `{}` or `[]` a caller can fill);
 * a `static` class member or a default export built the same way; and any reference to `globalThis`, which outlives the
 * module itself. A `const` whose initialiser is a function, or only literals, is not a finding, and neither is what a
 * function body builds when it runs.
 */
export function scanModuleState(
  fileName: string,
  source: string,
): ModuleStateFinding[] {
  const file = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  return [
    ...file.statements.flatMap((statement) =>
      findingsOfStatement(file, statement),
    ),
    ...globalThisFindings(file),
  ];
}

/**
 * Every finding in the server modules under `sourceRoot` (`apps/web/src` unless a fixture tree is handed in) and in its
 * `proxy.ts`, which serves every organization's requests.
 */
export function scanServerModuleState(
  sourceRoot: string = SOURCE_ROOT,
): LocatedModuleStateFinding[] {
  return serverModulesUnder(sourceRoot).flatMap((path) => {
    const relativePath = relative(sourceRoot, path).split("\\").join("/");
    return scanModuleState(path, readFileSync(path, "utf8")).map((finding) => ({
      ...finding,
      path: relativePath,
    }));
  });
}

/** The paths the census reads, so a test can say how many modules it covered. */
export function serverModulesUnder(sourceRoot: string = SOURCE_ROOT): string[] {
  const proxyFile = join(sourceRoot, "proxy.ts");
  const serverModules = filesUnder(
    join(sourceRoot, "lib", "server"),
    SCANNED_FILE,
  );
  return [...serverModules, ...(existsSync(proxyFile) ? [proxyFile] : [])]
    .filter((path) => !path.endsWith(DECLARATION_FILE_SUFFIX))
    .sort();
}

function findingsOfStatement(
  file: ts.SourceFile,
  statement: ts.Statement,
): ModuleStateFinding[] {
  if (ts.isVariableStatement(statement)) {
    return statement.declarationList.declarations.flatMap((declaration) =>
      findingsOfDeclaration(file, statement.declarationList, declaration),
    );
  }
  if (ts.isClassDeclaration(statement)) {
    return findingsOfStaticMembers(file, statement);
  }
  if (ts.isExportAssignment(statement)) {
    return findingsOfDefaultExport(file, statement);
  }
  return [];
}

function findingsOfDeclaration(
  file: ts.SourceFile,
  list: ts.VariableDeclarationList,
  declaration: ts.VariableDeclaration,
): ModuleStateFinding[] {
  const state = stateOfDeclaration(list, declaration.initializer);
  if (state === undefined) return [];
  const line = lineOf(file, declaration);
  return namesBound(declaration.name).map((name) => ({ name, ...state, line }));
}

function stateOfDeclaration(
  list: ts.VariableDeclarationList,
  initializer: ts.Expression | undefined,
): StateInitializer | undefined {
  if (list.flags & ts.NodeFlags.Let) return { form: "let", via: "" };
  if (!(list.flags & ts.NodeFlags.Const)) return { form: "var", via: "" };
  return initializer === undefined
    ? undefined
    : stateOfInitializer(initializer);
}

function findingsOfDefaultExport(
  file: ts.SourceFile,
  assignment: ts.ExportAssignment,
): ModuleStateFinding[] {
  const state = stateOfInitializer(assignment.expression);
  if (state === undefined) return [];
  return [{ name: DEFAULT_EXPORT, ...state, line: lineOf(file, assignment) }];
}

function findingsOfStaticMembers(
  file: ts.SourceFile,
  declaration: ts.ClassDeclaration,
): ModuleStateFinding[] {
  const className = declaration.name?.text ?? DEFAULT_EXPORT;
  return declaration.members.flatMap((member) => {
    if (!ts.isPropertyDeclaration(member) || !isStatic(member)) return [];
    const state =
      member.initializer === undefined
        ? undefined
        : stateOfInitializer(member.initializer);
    if (state === undefined) return [];
    return [
      {
        name: `${className}.${member.name.getText(file)}`,
        form: "static-member" as const,
        via: state.via,
        line: lineOf(file, member),
      },
    ];
  });
}

function isStatic(member: ts.PropertyDeclaration): boolean {
  return (
    ts
      .getModifiers(member)
      ?.some((modifier) => modifier.kind === ts.SyntaxKind.StaticKeyword) ??
    false
  );
}

/** The first state the initialiser creates when it runs, or `undefined` when it only builds constants. */
function stateOfInitializer(
  initializer: ts.Expression,
): StateInitializer | undefined {
  if (isEmptyFillableLiteral(withoutWrappers(initializer))) {
    return { form: "empty-literal", via: "" };
  }
  let found: StateInitializer | undefined;
  const visit = (node: ts.Node): void => {
    if (found !== undefined || isDeferredCode(node)) return;
    found = stateOfNode(node);
    if (found === undefined) ts.forEachChild(node, visit);
  };
  visit(initializer);
  return found;
}

function stateOfNode(node: ts.Node): StateInitializer | undefined {
  if (ts.isNewExpression(node)) {
    return { form: "new", via: node.expression.getText() };
  }
  if (ts.isCallExpression(node) && !isPureCall(node)) {
    return { form: "call", via: rootCalleeOf(node) };
  }
  if (ts.isTaggedTemplateExpression(node)) {
    return { form: "call", via: node.tag.getText() };
  }
  return undefined;
}

/** `{} as Cache`, `({})` and `<Cache>{}` hold the same empty literal as `{}`. */
function withoutWrappers(expression: ts.Expression): ts.Expression {
  let current = expression;
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isTypeAssertionExpression(current) ||
    ts.isNonNullExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

/** Function and class bodies run later, not when the module loads, so what they build is not module state. */
function isDeferredCode(node: ts.Node): boolean {
  return (
    ts.isArrowFunction(node) ||
    ts.isFunctionExpression(node) ||
    ts.isClassExpression(node)
  );
}

function isPureCall(call: ts.CallExpression): boolean {
  return PURE_CALLEES.has(call.expression.getText());
}

/** `membersOf<Book>()(keys)` is built by `membersOf`, and `(() => build())()` by the function it names or none. */
function rootCalleeOf(call: ts.CallExpression): string {
  let callee: ts.Expression = call.expression;
  while (ts.isCallExpression(callee) || ts.isParenthesizedExpression(callee)) {
    callee = callee.expression;
  }
  return ts.isArrowFunction(callee) || ts.isFunctionExpression(callee)
    ? IMMEDIATELY_INVOKED_FUNCTION
    : callee.getText();
}

function isEmptyFillableLiteral(node: ts.Node): boolean {
  if (ts.isObjectLiteralExpression(node)) return node.properties.length === 0;
  return ts.isArrayLiteralExpression(node) && node.elements.length === 0;
}

function namesBound(name: ts.BindingName): string[] {
  if (ts.isIdentifier(name)) return [name.text];
  return name.elements.flatMap((element) =>
    ts.isOmittedExpression(element) ? [] : namesBound(element.name),
  );
}

function globalThisFindings(file: ts.SourceFile): ModuleStateFinding[] {
  const found = new Map<string, ModuleStateFinding>();
  const visit = (node: ts.Node): void => {
    if (
      ts.isIdentifier(node) &&
      node.text === GLOBAL_THIS &&
      isReference(node)
    ) {
      const name = globalThisNameOf(node);
      if (!found.has(name)) {
        found.set(name, {
          name,
          form: "globalThis",
          via: "",
          line: lineOf(file, node),
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return [...found.values()];
}

/** `x.globalThis` and `{ globalThis: 1 }` name a member, not the global object. */
function isReference(identifier: ts.Identifier): boolean {
  const parent = identifier.parent;
  if (ts.isPropertyAccessExpression(parent)) {
    return parent.expression === identifier;
  }
  if (ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent)) {
    return parent.name !== identifier;
  }
  return true;
}

/** `globalThis.__store` is named by its member, so two globals in one file are two findings. */
function globalThisNameOf(identifier: ts.Identifier): string {
  const parent = identifier.parent;
  if (
    ts.isPropertyAccessExpression(parent) &&
    parent.expression === identifier
  ) {
    return `${GLOBAL_THIS}.${parent.name.text}`;
  }
  if (
    ts.isElementAccessExpression(parent) &&
    parent.expression === identifier &&
    ts.isStringLiteralLike(parent.argumentExpression)
  ) {
    return `${GLOBAL_THIS}.${parent.argumentExpression.text}`;
  }
  return GLOBAL_THIS;
}

function lineOf(file: ts.SourceFile, node: ts.Node): number {
  return file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
}
