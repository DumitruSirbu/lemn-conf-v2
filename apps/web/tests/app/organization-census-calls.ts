import { posix } from "node:path";

import ts from "typescript";

/**
 * The scanner of the organization census: which readers a page, a layout or a route CAN call for a request.
 *
 * A call counts only when it can run for the request and means what its name says:
 * - it sits in code Next renders or runs for the request: the default export of a page, layout or not-found, or an
 *   exported HTTP method of a route, and the local functions that code calls or mentions. `generateMetadata` and
 *   `generateViewport` are not such code: Next sends the UI without waiting for them, so a refusal there does not stop
 *   the body;
 * - it is not after an unconditional `return` or `throw`, and not under a literal that is never true;
 * - its callee is the import itself (the compiler's symbol), so a shadowing local or a type-only import is not it;
 * - the answer is used: awaited, returned, handed on as an argument or chained with `then`.
 * A reader handed on as the method or default export (`export { reader as GET } from ...`) counts as handed on.
 *
 * A layout protects no page. A page's own payload is still sent after its layout throws, and a soft navigation does not
 * render the layout, so nothing a layout does is credited to a page. The one provider credit, a server
 * `NextIntlClientProvider` of `next-intl` with no `messages` prop and no spread, which awaits the request config and
 * through it the organization, is there to class the layout file itself.
 *
 * What this scan does not prove: it reads syntax and the binder's symbols, so it cannot tell whether an element is ever
 * rendered, a callback ever run, a refusal swallowed by a `catch`, a `Promise.race` or `allSettled`, or a returned
 * refusal ignored. Where the code reads as asking and waiting, it credits the call. The runtime census
 * (`organization-census-routes.test.ts`) holds routes to account for the rest; nothing does for a page.
 */

export interface EntrySource {
  /** Relative to `src/app`, with forward slashes. */
  readonly path: string;
  readonly source: string;
}

export interface Resolutions {
  /** `module#name` of every live call. */
  readonly calls: ReadonlySet<string>;
  /** `module#name` of every reader handed on as the file's method (route) or default export (the rest). */
  readonly handedOn: ReadonlySet<string>;
  /** `module#name` of every provider element rendered in live code that takes its messages from the request config. */
  readonly renders: ReadonlySet<string>;
}

export const keyOf = (module: string, name: string): string =>
  `${module}#${name}`;

const HTTP_METHODS: ReadonlySet<string> = new Set([
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
]);
const MESSAGE_PROVIDER = {
  module: "next-intl",
  name: "NextIntlClientProvider",
};
const MESSAGES_PROP = "messages";
const USE_CLIENT = "use client";

/** The key `Resolutions.renders` holds for a server `NextIntlClientProvider` rendered without its own messages. */
export const MESSAGE_PROVIDER_KEY = `${MESSAGE_PROVIDER.module}#${MESSAGE_PROVIDER.name}`;
const DEFAULT_EXPORT = "default";
const NAMESPACE = "*";
const PROMISE_CHAIN_METHODS: ReadonlySet<string> = new Set([
  "then",
  "catch",
  "finally",
]);

/** A package specifier stays as written; `@/x` and a relative path become a path under `src` with no extension. */
export function moduleOf(
  specifier: string,
  importerPathUnderApp: string,
): string {
  if (specifier.startsWith("@/")) return applicationModule(specifier.slice(2));
  if (!specifier.startsWith(".")) return specifier;
  return applicationModule(
    posix.normalize(
      posix.join("app", posix.dirname(importerPathUnderApp), specifier),
    ),
  );
}

/** A directory of `src` that bears the package's name must not be read as the package, whose calls are credited. */
function applicationModule(pathUnderSource: string): string {
  const [topDirectory] = pathUnderSource.split("/");
  return topDirectory === MESSAGE_PROVIDER.module
    ? `@/${pathUnderSource}`
    : pathUnderSource;
}

export const NO_RESOLUTIONS: Resolutions = {
  calls: new Set(),
  handedOn: new Set(),
  renders: new Set(),
};

/** Every extension Next serves code with under `app/`, with its default `pageExtensions`. */
export const CODE_EXTENSIONS = [".tsx", ".ts", ".jsx", ".js"];
export const isCodeFile = (path: string): boolean =>
  CODE_EXTENSIONS.some((extension) => path.endsWith(extension));

/** A route handler file; replacing the match with nothing leaves the directory it answers for. */
export const ROUTE_FILE = /(^|\/)route\.(tsx?|jsx?)$/;
export const isRouteFile = (path: string): boolean => ROUTE_FILE.test(path);

/**
 * `exportName` narrows the scan to the one export of that name, whatever kind of file it is in: what that export's body,
 * and the local functions it calls, can call. The capability census asks it of one HTTP method at a time, and of a
 * handler a route calls, which sits in a module that is not an entry file.
 */
export interface ScanOptions {
  readonly exportName?: string | undefined;
}

/** A file that is not code (an icon, a sitemap.xml) calls nothing: it is in the census and no class takes it but the allowlist. */
export function resolutionsOfAll(
  files: readonly EntrySource[],
  { exportName }: ScanOptions = {},
): ReadonlyMap<string, Resolutions> {
  const codeFiles = files.filter((file) => isCodeFile(file.path));
  const program = programOf(codeFiles);
  const checker = program.getTypeChecker();
  const resolutions = new Map<string, Resolutions>(
    files.map((file) => [file.path, NO_RESOLUTIONS]),
  );
  for (const file of codeFiles) {
    const tree = program.getSourceFile(virtualNameOf(file.path));
    if (tree === undefined) throw new Error(`${file.path} was not parsed`);
    resolutions.set(
      file.path,
      new FileScan(tree, file.path, checker, exportName).scan(),
    );
  }
  return resolutions;
}

const virtualNameOf = (path: string): string => `/app/${path}`;

function programOf(files: readonly EntrySource[]): ts.Program {
  const sources = new Map<string, ts.SourceFile>();
  for (const { path, source } of files) {
    const name = virtualNameOf(path);
    sources.set(
      name,
      ts.createSourceFile(
        name,
        source,
        ts.ScriptTarget.Latest,
        true,
        scriptKindOf(path),
      ),
    );
  }
  const host: ts.CompilerHost = {
    getSourceFile: (name) => sources.get(name),
    getDefaultLibFileName: () => "lib.d.ts",
    writeFile: () => undefined,
    getCurrentDirectory: () => "/",
    getCanonicalFileName: (name) => name,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => "\n",
    fileExists: (name) => sources.has(name),
    readFile: () => undefined,
    getDirectories: () => [],
  };
  return ts.createProgram({
    rootNames: [...sources.keys()],
    host,
    options: {
      noResolve: true,
      noLib: true,
      allowJs: true,
      jsx: ts.JsxEmit.Preserve,
      target: ts.ScriptTarget.Latest,
      types: [],
    },
  });
}

function scriptKindOf(path: string): ts.ScriptKind {
  if (path.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (path.endsWith(".jsx")) return ts.ScriptKind.JSX;
  if (path.endsWith(".js")) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

interface ImportedBinding {
  readonly module: string;
  /** `*` for a namespace import. */
  readonly name: string;
}

type FunctionLike = ts.ArrowFunction | ts.FunctionExpression;

class FileScan {
  private readonly calls = new Set<string>();
  private readonly handedOn = new Set<string>();
  private readonly renders = new Set<string>();
  private readonly walkedFunctions = new Set<ts.Node>();
  private readonly isRoute: boolean;
  private readonly isClientComponent: boolean;

  constructor(
    private readonly tree: ts.SourceFile,
    private readonly path: string,
    private readonly checker: ts.TypeChecker,
    private readonly onlyExport: string | undefined,
  ) {
    this.isRoute = isRouteFile(path);
    this.isClientComponent = hasUseClientDirective(tree);
  }

  scan(): Resolutions {
    for (const statement of this.tree.statements) {
      this.scanExport(statement);
    }
    return {
      calls: this.calls,
      handedOn: this.handedOn,
      renders: this.renders,
    };
  }

  private isRequestTimeExport(name: string): boolean {
    if (this.onlyExport !== undefined) return name === this.onlyExport;
    return this.isRoute ? HTTP_METHODS.has(name) : name === DEFAULT_EXPORT;
  }

  private scanExport(statement: ts.Statement): void {
    if (ts.isFunctionDeclaration(statement) && isExported(statement)) {
      const name = isDefaultExport(statement)
        ? DEFAULT_EXPORT
        : statement.name?.text;
      if (name !== undefined && this.isRequestTimeExport(name)) {
        this.walkFunction(statement);
      }
    } else if (ts.isVariableStatement(statement) && isExported(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        const isEntry =
          ts.isIdentifier(declaration.name) &&
          this.isRequestTimeExport(declaration.name.text);
        if (isEntry && declaration.initializer !== undefined) {
          this.walkEntryExpression(declaration.initializer);
        }
      }
    } else if (ts.isExportAssignment(statement)) {
      if (this.isRequestTimeExport(DEFAULT_EXPORT)) {
        this.walkEntryExpression(statement.expression);
      }
    } else if (ts.isExportDeclaration(statement)) {
      this.scanExportDeclaration(statement);
    }
  }

  /** An exported expression is what Next runs: a function is its body, anything else is code that runs at once. */
  private walkEntryExpression(expression: ts.Expression): void {
    const inner = withoutWrappers(expression);
    if (ts.isIdentifier(inner)) {
      this.handOnImportOrWalkLocalFunction(
        this.checker.getSymbolAtLocation(inner),
      );
    } else if (isFunctionLike(inner)) {
      this.walkFunction(inner);
    } else {
      this.walk(inner);
    }
  }

  private scanExportDeclaration(declaration: ts.ExportDeclaration): void {
    const exported = declaration.exportClause;
    const isTypeExport = declaration.isTypeOnly;
    if (
      isTypeExport ||
      exported === undefined ||
      !ts.isNamedExports(exported)
    ) {
      return;
    }
    for (const element of exported.elements) {
      if (element.isTypeOnly || !this.isRequestTimeExport(element.name.text)) {
        continue;
      }
      const name = (element.propertyName ?? element.name).text;
      if (declaration.moduleSpecifier !== undefined) {
        const module = moduleOf(
          (declaration.moduleSpecifier as ts.StringLiteral).text,
          this.path,
        );
        this.handedOn.add(keyOf(module, name));
        continue;
      }
      this.handOnImportOrWalkLocalFunction(
        this.checker.getExportSpecifierLocalTargetSymbol(element),
      );
    }
  }

  /** What a name stands for: an import handed on as the handler, or a local function that then runs. */
  private handOnImportOrWalkLocalFunction(symbol: ts.Symbol | undefined): void {
    const declaration = symbol?.declarations?.[0];
    if (declaration === undefined) return;
    const binding = this.importBindingOf(declaration);
    if (binding !== undefined) {
      if (binding.name !== NAMESPACE) {
        this.handedOn.add(keyOf(binding.module, binding.name));
      }
      return;
    }
    this.walkLocalFunction(declaration);
  }

  private walkLocalFunction(declaration: ts.Declaration): void {
    if (declaration.getSourceFile() !== this.tree) return;
    if (ts.isFunctionDeclaration(declaration)) {
      this.walkFunction(declaration);
    } else if (
      ts.isVariableDeclaration(declaration) &&
      declaration.initializer !== undefined
    ) {
      const initializer = withoutWrappers(declaration.initializer);
      if (isFunctionLike(initializer)) this.walkFunction(initializer);
    }
  }

  private walkFunction(fn: ts.FunctionLikeDeclaration): void {
    if (this.walkedFunctions.has(fn)) return;
    this.walkedFunctions.add(fn);
    const body = fn.body;
    if (body === undefined) return;
    if (ts.isBlock(body)) this.walkStatements(body.statements);
    else this.walk(body);
  }

  private walkStatements(statements: readonly ts.Statement[]): void {
    for (const statement of statements) {
      this.walk(statement);
      if (alwaysExits(statement)) return;
    }
  }

  private walk(node: ts.Node): void {
    if (this.walkSpecialNode(node)) return;
    if (ts.isCallExpression(node)) this.recordCall(node);
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      this.recordProvider(node);
    }
    ts.forEachChild(node, (child) => {
      this.walk(child);
    });
  }

  /** The nodes that decide for themselves what of them runs; `true` when this one was one of them. */
  private walkSpecialNode(node: ts.Node): boolean {
    if (ts.isBlock(node)) this.walkStatements(node.statements);
    else if (ts.isIfStatement(node)) this.walkIf(node);
    else if (ts.isConditionalExpression(node)) this.walkConditional(node);
    else if (isShortCircuit(node)) this.walkShortCircuit(node);
    else if (isFunctionLike(node)) this.walkFunctionExpression(node);
    else if (ts.isVariableDeclaration(node)) this.walkInitializer(node);
    else if (ts.isIdentifier(node)) this.walkLocalFunctionNamedBy(node);
    else return isDeclarationOnly(node);
    return true;
  }

  private walkInitializer(declaration: ts.VariableDeclaration): void {
    if (declaration.initializer !== undefined)
      this.walk(declaration.initializer);
  }

  private walkIf(node: ts.IfStatement): void {
    this.walk(node.expression);
    const truth = literalTruthOf(node.expression);
    if (truth !== false) this.walk(node.thenStatement);
    if (truth !== true && node.elseStatement !== undefined) {
      this.walk(node.elseStatement);
    }
  }

  private walkConditional(node: ts.ConditionalExpression): void {
    this.walk(node.condition);
    const truth = literalTruthOf(node.condition);
    if (truth !== false) this.walk(node.whenTrue);
    if (truth !== true) this.walk(node.whenFalse);
  }

  private walkShortCircuit(node: ts.BinaryExpression): void {
    this.walk(node.left);
    const truth = literalTruthOf(node.left);
    const isAnd =
      node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken;
    const rightIsSkipped = isAnd ? truth === false : truth === true;
    if (!rightIsSkipped) this.walk(node.right);
  }

  private walkFunctionExpression(fn: FunctionLike): void {
    if (isRunByItsContext(fn)) this.walkFunction(fn);
  }

  /** A name that stands for a local function in live code is a reference to it: it may be called from there. */
  private walkLocalFunctionNamedBy(identifier: ts.Identifier): void {
    const declaration =
      this.checker.getSymbolAtLocation(identifier)?.declarations?.[0];
    if (declaration !== undefined) this.walkLocalFunction(declaration);
  }

  private recordCall(call: ts.CallExpression): void {
    const binding = this.calleeBindingOf(call.expression);
    if (binding === undefined || !isUsed(call)) return;
    this.calls.add(keyOf(binding.module, binding.name));
  }

  /** A server provider with no messages of its own awaits the request config, which resolves the organization. */
  private recordProvider(
    element: ts.JsxOpeningElement | ts.JsxSelfClosingElement,
  ): void {
    if (this.isClientComponent || !ts.isIdentifier(element.tagName)) return;
    const binding = this.bindingOfIdentifier(element.tagName);
    const isProvider =
      binding?.module === MESSAGE_PROVIDER.module &&
      binding.name === MESSAGE_PROVIDER.name;
    if (isProvider && !suppliesItsOwnMessages(element)) {
      this.renders.add(MESSAGE_PROVIDER_KEY);
    }
  }

  private calleeBindingOf(callee: ts.Expression): ImportedBinding | undefined {
    const inner = withoutWrappers(callee);
    if (ts.isIdentifier(inner)) {
      const binding = this.bindingOfIdentifier(inner);
      return binding?.name === NAMESPACE ? undefined : binding;
    }
    if (
      ts.isPropertyAccessExpression(inner) &&
      ts.isIdentifier(inner.expression)
    ) {
      const binding = this.bindingOfIdentifier(inner.expression);
      return binding?.name === NAMESPACE
        ? { module: binding.module, name: inner.name.text }
        : undefined;
    }
    return undefined;
  }

  private bindingOfIdentifier(
    identifier: ts.Identifier,
  ): ImportedBinding | undefined {
    const declaration =
      this.checker.getSymbolAtLocation(identifier)?.declarations?.[0];
    return declaration === undefined
      ? undefined
      : this.importBindingOf(declaration);
  }

  /** The import a declaration is, unless it is type-only. */
  private importBindingOf(
    declaration: ts.Declaration,
  ): ImportedBinding | undefined {
    if (ts.isImportSpecifier(declaration) && !declaration.isTypeOnly) {
      const importDeclaration = declaration.parent.parent.parent;
      if (!ts.isImportDeclaration(importDeclaration)) return undefined;
      if (isTypeOnlyClause(importDeclaration.importClause)) return undefined;
      return {
        module: this.moduleOfImport(importDeclaration),
        name: (declaration.propertyName ?? declaration.name).text,
      };
    }
    if (ts.isNamespaceImport(declaration)) {
      const importDeclaration = declaration.parent.parent;
      if (!ts.isImportDeclaration(importDeclaration)) return undefined;
      if (isTypeOnlyClause(importDeclaration.importClause)) return undefined;
      return {
        module: this.moduleOfImport(importDeclaration),
        name: NAMESPACE,
      };
    }
    return undefined;
  }

  private moduleOfImport(declaration: ts.ImportDeclaration): string {
    return moduleOf(
      (declaration.moduleSpecifier as ts.StringLiteral).text,
      this.path,
    );
  }
}

function hasUseClientDirective(tree: ts.SourceFile): boolean {
  for (const statement of tree.statements) {
    const isDirective =
      ts.isExpressionStatement(statement) &&
      ts.isStringLiteral(statement.expression);
    if (!isDirective) return false;
    if (statement.expression.text === USE_CLIENT) return true;
  }
  return false;
}

/** A `messages` attribute, or a spread that may carry one: the provider then need not ask the request config. */
function suppliesItsOwnMessages(
  element: ts.JsxOpeningElement | ts.JsxSelfClosingElement,
): boolean {
  return element.attributes.properties.some(
    (attribute) =>
      ts.isJsxSpreadAttribute(attribute) ||
      (ts.isIdentifier(attribute.name) &&
        attribute.name.text === MESSAGES_PROP),
  );
}

function isTypeOnlyClause(clause: ts.ImportClause | undefined): boolean {
  return clause?.phaseModifier === ts.SyntaxKind.TypeKeyword;
}

function isFunctionLike(node: ts.Node): node is FunctionLike {
  return ts.isArrowFunction(node) || ts.isFunctionExpression(node);
}

function isDeclarationOnly(node: ts.Node): boolean {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isClassDeclaration(node) ||
    ts.isInterfaceDeclaration(node) ||
    ts.isTypeAliasDeclaration(node) ||
    ts.isEnumDeclaration(node) ||
    ts.isImportDeclaration(node)
  );
}

function isShortCircuit(node: ts.Node): node is ts.BinaryExpression {
  return (
    ts.isBinaryExpression(node) &&
    (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
      node.operatorToken.kind === ts.SyntaxKind.BarBarToken)
  );
}

function isExported(node: ts.Node): boolean {
  return hasModifier(node, ts.SyntaxKind.ExportKeyword);
}

function isDefaultExport(node: ts.Node): boolean {
  return hasModifier(node, ts.SyntaxKind.DefaultKeyword);
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  return (
    ts.canHaveModifiers(node) &&
    (ts.getModifiers(node) ?? []).some((modifier) => modifier.kind === kind)
  );
}

/** Parentheses and type-only wrappers: they change nothing of what an expression does. */
function isWrapper(
  node: ts.Node,
): node is
  | ts.ParenthesizedExpression
  | ts.AsExpression
  | ts.NonNullExpression
  | ts.SatisfiesExpression
  | ts.TypeAssertion {
  return (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isTypeAssertionExpression(node)
  );
}

function withoutWrappers(expression: ts.Expression): ts.Expression {
  let current = expression;
  while (isWrapper(current)) current = current.expression;
  return current;
}

/** What an expression is when it is a literal that decides a condition; `undefined` when it does not. */
function literalTruthOf(expression: ts.Expression): boolean | undefined {
  const inner = withoutWrappers(expression);
  switch (inner.kind) {
    case ts.SyntaxKind.TrueKeyword:
      return true;
    case ts.SyntaxKind.FalseKeyword:
    case ts.SyntaxKind.NullKeyword:
      return false;
  }
  if (ts.isIdentifier(inner) && inner.text === "undefined") return false;
  if (ts.isNumericLiteral(inner)) return Number(inner.text) !== 0;
  if (ts.isStringLiteralLike(inner)) return inner.text !== "";
  if (
    ts.isPrefixUnaryExpression(inner) &&
    inner.operator === ts.SyntaxKind.ExclamationToken
  ) {
    const operand = literalTruthOf(inner.operand);
    return operand === undefined ? undefined : !operand;
  }
  return undefined;
}

/** A statement after which nothing in the same block runs. */
function alwaysExits(statement: ts.Statement): boolean {
  if (ts.isReturnStatement(statement) || ts.isThrowStatement(statement)) {
    return true;
  }
  if (ts.isBlock(statement)) return statement.statements.some(alwaysExits);
  if (ts.isIfStatement(statement)) {
    return (
      statement.elseStatement !== undefined &&
      alwaysExits(statement.thenStatement) &&
      alwaysExits(statement.elseStatement)
    );
  }
  return false;
}

/**
 * A function written inline runs when its context runs it: it is called where it stands, returned, or handed to a call
 * (also inside an object or array literal passed on). One assigned to a name runs only through that name.
 */
function isRunByItsContext(fn: FunctionLike): boolean {
  let child: ts.Node = fn;
  for (let parent = child.parent; ; child = parent, parent = parent.parent) {
    if (
      ts.isCallExpression(parent) ||
      ts.isNewExpression(parent) ||
      ts.isReturnStatement(parent) ||
      ts.isAwaitExpression(parent)
    ) {
      return true;
    }
    if (ts.isArrowFunction(parent)) return parent.body === child;
    if (!isTransparentContainer(parent)) return false;
  }
}

function isTransparentContainer(node: ts.Node): boolean {
  return (
    isWrapper(node) ||
    ts.isObjectLiteralExpression(node) ||
    ts.isPropertyAssignment(node) ||
    ts.isArrayLiteralExpression(node) ||
    ts.isSpreadElement(node) ||
    ts.isSpreadAssignment(node) ||
    ts.isConditionalExpression(node) ||
    isShortCircuit(node)
  );
}

/** Whether something waits for what the call answers: awaited, returned, handed on, or chained with `then`. */
function isUsed(call: ts.CallExpression): boolean {
  let child: ts.Node = call;
  for (let parent = child.parent; ; child = parent, parent = parent.parent) {
    if (ts.isAwaitExpression(parent) || ts.isReturnStatement(parent)) {
      return true;
    }
    if (ts.isArrowFunction(parent)) return parent.body === child;
    if (ts.isCallExpression(parent))
      return parent.arguments.includes(child as ts.Expression);
    if (ts.isPropertyAccessExpression(parent)) {
      return isPromiseChain(parent);
    }
    if (ts.isConditionalExpression(parent) && parent.condition === child) {
      return false;
    }
    if (!isTransparentContainer(parent)) return false;
  }
}

function isPromiseChain(access: ts.PropertyAccessExpression): boolean {
  return (
    PROMISE_CHAIN_METHODS.has(access.name.text) &&
    ts.isCallExpression(access.parent) &&
    access.parent.expression === access
  );
}
