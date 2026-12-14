import { join, relative, sep } from "node:path";

import ts from "typescript";

const WEB_ROOT = join(import.meta.dirname, "..", "..");
const SOURCE_ROOT = join(WEB_ROOT, "src");
const ORGANIZATION_MEMBER = "organizationId";
const CONSOLE = "console";
const MOST_FORWARDS = 4;

/** Where a function that reaches `console` gets its organization from, as the compiler sees it. */
export type WriterGuarantee =
  /** A parameter's type requires `organizationId` (or the parameter is one), so a call that names none does not compile. */
  | "typed"
  /** No parameter requires it, but every call site's argument carries it: a call that forgot it would compile. */
  | "loose"
  /** No parameter requires it and some call site's argument has none. */
  | "uncarrying";

export interface ConsoleWriter {
  /** Path relative to `apps/web/src`, forward slashes. */
  readonly path: string;
  /** The function's name, or `(anonymous)`. */
  readonly name: string;
  readonly line: number;
  readonly guarantee: WriterGuarantee;
  /** For `uncarrying` and `loose`, the 1-based lines of the call sites, and which of them carry the organization. */
  readonly sites: readonly {
    readonly line: number;
    readonly carries: boolean;
  }[];
  /** Lines (in any module) where a call hands this writer an argument cast to a type, or one the compiler cannot see into. */
  readonly castSites: readonly {
    readonly path: string;
    readonly line: number;
  }[];
}

export interface WriterProgram {
  readonly program: ts.Program;
  /** Relative paths of the files whose writers are reported. */
  readonly reported: ReadonlySet<string>;
}

/** The application's own program over `apps/web/src`: types are real, so a path alias and a union resolve as in `tsc`. */
export function programOfSource(): WriterProgram {
  const options = compilerOptionsOfApplication();
  const files = ts.sys
    .readDirectory(SOURCE_ROOT, [".ts", ".tsx"], undefined, undefined)
    .filter((file) => !file.endsWith(".d.ts"));
  const program = ts.createProgram(files, options);
  return {
    program,
    reported: new Set(files.map((file) => relativePathOf(file))),
  };
}

/** A program over one planted module, with the real library types, for the census's own controls. */
export function programOfPlantedModule(source: string): WriterProgram {
  const options = compilerOptionsOfApplication();
  const planted = join(SOURCE_ROOT, "lib", "server", "planted-module.ts");
  const host = ts.createCompilerHost(options);
  const readFile = host.readFile.bind(host);
  const getSourceFile = host.getSourceFile.bind(host);
  host.fileExists = (file) => file === planted || ts.sys.fileExists(file);
  host.readFile = (file) => (file === planted ? source : readFile(file));
  host.getSourceFile = (file, languageVersion, onError) =>
    file === planted
      ? ts.createSourceFile(file, source, languageVersion, true)
      : getSourceFile(file, languageVersion, onError);
  const program = ts.createProgram([planted], options, host);
  return { program, reported: new Set([relativePathOf(planted)]) };
}

function compilerOptionsOfApplication(): ts.CompilerOptions {
  const read = ts.readConfigFile(join(WEB_ROOT, "tsconfig.json"), (file) =>
    ts.sys.readFile(file),
  );
  const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, WEB_ROOT);
  return { ...parsed.options, noEmit: true, incremental: false };
}

function relativePathOf(file: string): string {
  return relative(SOURCE_ROOT, file).split(sep).join("/");
}

/** Every function in the reported files that reaches `console`, with what makes its lines name an organization. */
export function consoleWritersOf({
  program,
  reported,
}: WriterProgram): readonly ConsoleWriter[] {
  const checker = program.getTypeChecker();
  return program
    .getSourceFiles()
    .filter((file) => reported.has(relativePathOf(file.fileName)))
    .flatMap((file) =>
      functionsReachingConsole(file).map((fn) =>
        describedWriter({ program, checker, file, fn }),
      ),
    );
}

function functionsReachingConsole(
  file: ts.SourceFile,
): readonly ts.FunctionLikeDeclaration[] {
  const found = new Set<ts.FunctionLikeDeclaration>();
  const visit = (node: ts.Node): void => {
    if (isReadOfConsole(node)) {
      const holder = enclosingFunction(node);
      if (holder !== undefined) found.add(holder);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return [...found];
}

function isReadOfConsole(node: ts.Node): boolean {
  if (!ts.isIdentifier(node) || node.text !== CONSOLE) return false;
  const parent = node.parent;
  if (ts.isPropertyAccessExpression(parent)) return parent.expression === node;
  return !ts.isTypeReferenceNode(parent) && !ts.isTypeQueryNode(parent);
}

function enclosingFunction(
  node: ts.Node,
): ts.FunctionLikeDeclaration | undefined {
  return ts.findAncestor(node.parent, ts.isFunctionLike) as
    | ts.FunctionLikeDeclaration
    | undefined;
}

interface WriterContext {
  readonly program: ts.Program;
  readonly checker: ts.TypeChecker;
  readonly file: ts.SourceFile;
  readonly fn: ts.FunctionLikeDeclaration;
}

function describedWriter(context: WriterContext): ConsoleWriter {
  const { file, fn } = context;
  const base = {
    path: relativePathOf(file.fileName),
    name: nameOf(fn),
    line: file.getLineAndCharacterOfPosition(fn.getStart()).line + 1,
  };
  const castSites = castSitesOf(context, fn);
  if (isTyped(context, fn)) {
    return { ...base, guarantee: "typed", sites: [], castSites };
  }
  const sites = callSitesOf(context, fn, 0);
  const guarantee = sites.every(({ carries }) => carries)
    ? "loose"
    : "uncarrying";
  return { ...base, guarantee, sites, castSites };
}

function nameOf(fn: ts.FunctionLikeDeclaration): string {
  if (fn.name !== undefined) return fn.name.getText();
  const parent = fn.parent;
  return ts.isVariableDeclaration(parent)
    ? parent.name.getText()
    : "(anonymous)";
}

/** A parameter that is the organization, or whose type has `organizationId` as a required member of every alternative. */
function isTyped(
  { checker }: WriterContext,
  fn: ts.FunctionLikeDeclaration,
): boolean {
  return fn.parameters.some(
    (parameter) =>
      parameter.name.getText() === ORGANIZATION_MEMBER ||
      requiresOrganization(checker, checker.getTypeAtLocation(parameter)),
  );
}

function requiresOrganization(checker: ts.TypeChecker, type: ts.Type): boolean {
  const alternatives = type.isUnion() ? type.types : [type];
  return alternatives.every((alternative) => {
    const member = checker.getPropertyOfType(alternative, ORGANIZATION_MEMBER);
    return (
      member !== undefined && (member.flags & ts.SymbolFlags.Optional) === 0
    );
  });
}

function callSitesOf(
  context: WriterContext,
  fn: ts.FunctionLikeDeclaration,
  forwards: number,
): readonly { readonly line: number; readonly carries: boolean }[] {
  const symbol = symbolOfFunction(context.checker, fn);
  if (symbol === undefined) return [];
  const sites: { line: number; carries: boolean }[] = [];
  for (const file of context.program.getSourceFiles()) {
    if (file.isDeclarationFile) continue;
    visitNodes(file, (node) => {
      const line = file.getLineAndCharacterOfPosition(node.getStart()).line + 1;
      if (ts.isCallExpression(node)) {
        if (context.checker.getSymbolAtLocation(node.expression) !== symbol)
          return;
        sites.push({ line, carries: argumentsCarry(context, node, forwards) });
      } else if (isHandedOn(context.checker, node, symbol)) {
        sites.push({ line, carries: callbackCarries(context.checker, node) });
      }
    });
  }
  return sites;
}

/** A reference to the writer that is not a call: it is passed as a callback (`report: writeLine`). */
function isHandedOn(
  checker: ts.TypeChecker,
  node: ts.Node,
  symbol: ts.Symbol,
): node is ts.Identifier {
  if (!ts.isIdentifier(node) || checker.getSymbolAtLocation(node) !== symbol) {
    return false;
  }
  const parent = node.parent;
  const isCallee = ts.isCallExpression(parent) && parent.expression === node;
  const isDeclaration =
    ts.isFunctionDeclaration(parent) || ts.isVariableDeclaration(parent);
  return !isCallee && !isDeclaration;
}

/** Whether the callback's first parameter, as the receiver declares it, requires the organization in every alternative. */
function callbackCarries(
  checker: ts.TypeChecker,
  reference: ts.Identifier,
): boolean {
  const expected = checker.getContextualType(reference);
  const [signature] = expected?.getCallSignatures() ?? [];
  const [parameter] = signature?.getParameters() ?? [];
  if (parameter === undefined) return false;
  const type = checker.getTypeOfSymbolAtLocation(parameter, reference);
  return requiresOrganization(checker, type);
}

function visitNodes(
  file: ts.SourceFile,
  onNode: (node: ts.Node) => void,
): void {
  const visit = (node: ts.Node): void => {
    onNode(node);
    ts.forEachChild(node, visit);
  };
  visit(file);
}

function visitCalls(
  file: ts.SourceFile,
  onCall: (call: ts.CallExpression) => void,
): void {
  visitNodes(file, (node) => {
    if (ts.isCallExpression(node)) onCall(node);
  });
}

function symbolOfFunction(
  checker: ts.TypeChecker,
  fn: ts.FunctionLikeDeclaration,
): ts.Symbol | undefined {
  const named =
    fn.name ??
    (ts.isVariableDeclaration(fn.parent) ? fn.parent.name : undefined);
  return named === undefined ? undefined : checker.getSymbolAtLocation(named);
}

/** Some argument's type requires the organization, or is a parameter of a function whose own call sites all carry it. */
function argumentsCarry(
  context: WriterContext,
  call: ts.CallExpression,
  forwards: number,
): boolean {
  return call.arguments.some((argument) => {
    if (
      requiresOrganization(
        context.checker,
        context.checker.getTypeAtLocation(argument),
      )
    ) {
      return true;
    }
    return forwardsToCarrier(context, argument, forwards);
  });
}

function forwardsToCarrier(
  context: WriterContext,
  argument: ts.Expression,
  forwards: number,
): boolean {
  if (forwards >= MOST_FORWARDS || !ts.isIdentifier(argument)) return false;
  const declaration =
    context.checker.getSymbolAtLocation(argument)?.valueDeclaration;
  if (declaration === undefined || !ts.isParameter(declaration)) return false;
  const forwarder = declaration.parent;
  if (!ts.isFunctionLike(forwarder)) return false;
  const holder = forwarder as ts.FunctionLikeDeclaration;
  if (isTyped(context, holder)) return true;
  const sites = callSitesOf(context, holder, forwards + 1);
  return sites.length > 0 && sites.every(({ carries }) => carries);
}

/** Every call of `fn` whose argument is an assertion (`x as T`, `<T>x`), or whose type is `any` or `never`. */
function castSitesOf(
  context: WriterContext,
  fn: ts.FunctionLikeDeclaration,
): readonly { readonly path: string; readonly line: number }[] {
  const symbol = symbolOfFunction(context.checker, fn);
  if (symbol === undefined) return [];
  const sites: { path: string; line: number }[] = [];
  for (const file of context.program.getSourceFiles()) {
    if (file.isDeclarationFile) continue;
    visitCalls(file, (call) => {
      if (context.checker.getSymbolAtLocation(call.expression) !== symbol)
        return;
      if (
        !call.arguments.some((argument) =>
          isCastOrBlind(context.checker, argument),
        )
      )
        return;
      sites.push({
        path: relativePathOf(file.fileName),
        line: file.getLineAndCharacterOfPosition(call.getStart()).line + 1,
      });
    });
  }
  return sites;
}

function isCastOrBlind(
  checker: ts.TypeChecker,
  argument: ts.Expression,
): boolean {
  if (ts.isAsExpression(argument) || ts.isTypeAssertionExpression(argument)) {
    return true;
  }
  return (checker.getTypeAtLocation(argument).flags & BLIND_TYPE_FLAGS) !== 0;
}

const BLIND_TYPE_FLAGS = ts.TypeFlags.Any | ts.TypeFlags.Never;
