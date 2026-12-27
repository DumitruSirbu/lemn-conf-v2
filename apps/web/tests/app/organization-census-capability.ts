import { posix } from "node:path";

import ts from "typescript";

import {
  NO_RESOLUTIONS,
  keyOf,
  resolutionsOfAll,
  type EntrySource,
  type Resolutions,
} from "./organization-census-calls";

/**
 * The capability half of the census. The organization census asks whether a route resolves its
 * organization; this one asks whether every method of a staff route judges a capability, by reaching one of the three
 * admissions of `staff-admission`, directly or through the handler it calls.
 *
 * It reuses the census scanner (`organization-census-calls.ts`) and adds only the walk across modules:
 * - a route method's live calls are the scanner's, narrowed to that one exported method (a judged `PUT` does not vouch
 *   for a `DELETE` of the same file);
 * - a call into another module is followed by scanning that module's export of the name called, the same way, so a
 *   handler that judges in a helper it calls is judged, and a sibling export of the same module is not credited;
 * - a path is credited when it reaches an admission key, so the three admissions are named once.
 *
 * What this does not prove, as the scanner does not: that the refusal is honoured, or that the capability asked is one
 * the caller can lack. It proves a staff route does not forget to ask.
 *
 * It reads syntax, so it also credits an admission that is conditional on the request, one in a `finally` after the
 * answer, one in a closure that is referenced and never called, and one whose refusal is ignored or whose capability
 * every client holds. Review of a new staff route covers those.
 */

export const ADMISSION_MODULE = "lib/server/staff/staff-admission";
export const ADMISSION_NAMES: readonly string[] = [
  "admitStaff",
  "admitStaffUnder",
  "admitStaffWithoutKeepAlive",
];

const HTTP_METHODS: readonly string[] = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
];

/** The source of a module of the application, by its path under `src` with no extension; `undefined` for anything else. */
export type ModuleReader = (module: string) => EntrySource | undefined;

export interface CapabilityRules {
  readonly admissions: ReadonlySet<string>;
  /** `METHOD path` of the methods that answer a fixed refusal and run nothing, so they judge nothing. */
  readonly refusals: ReadonlySet<string>;
}

export const REAL_ADMISSIONS: ReadonlySet<string> = new Set(
  ADMISSION_NAMES.map((name) => keyOf(ADMISSION_MODULE, name)),
);

export interface CapabilityVerdict {
  /** `METHOD path` of every method that reaches an admission, with the chain of keys that gets it there. */
  readonly judged: ReadonlyMap<string, readonly string[]>;
  readonly problems: readonly string[];
}

export function judgeCapabilities(
  routes: readonly EntrySource[],
  readModule: ModuleReader,
  rules: CapabilityRules,
): CapabilityVerdict {
  const graph = new CallGraph(readModule);
  const judged = new Map<string, readonly string[]>();
  const problems: string[] = [];
  for (const route of routes) {
    if (reExportsEverything(route)) {
      problems.push(
        `${route.path}: re-exports every export of another module (export *), so its methods cannot be told`,
      );
    }
    const methods = exportedNamesOf(route).filter((name) =>
      HTTP_METHODS.includes(name),
    );
    const owed = methods.filter(
      (method) => !rules.refusals.has(`${method} ${route.path}`),
    );
    if (owed.length === 0) {
      problems.push(`${route.path}: has no method that judges a capability`);
    }
    for (const method of owed) {
      const label = `${method} ${route.path}`;
      const chain = graph.chainToAdmission(route, method, rules.admissions);
      if (chain === undefined) {
        problems.push(`${label}: judges no capability (reaches no admission)`);
      } else {
        judged.set(label, chain);
      }
    }
  }
  return { judged, problems };
}

/** Every call and handed-on handler, as `module#name`, of one export. */
function keysOf({ calls, handedOn }: Resolutions): readonly string[] {
  return [...calls, ...handedOn];
}

class CallGraph {
  private readonly edges = new Map<string, readonly string[]>();

  constructor(private readonly readModule: ModuleReader) {}

  /** The first path of keys from the route's method to an admission key, or `undefined` when there is none. */
  chainToAdmission(
    route: EntrySource,
    method: string,
    admissions: ReadonlySet<string>,
  ): readonly string[] | undefined {
    const start = keysOf(
      resolutionsOfAll([route], { exportName: method }).get(route.path) ??
        NO_RESOLUTIONS,
    );
    const parentOf = new Map<string, string | undefined>(
      start.map((key) => [key, undefined]),
    );
    const queue = [...start];
    for (const key of queue) {
      if (admissions.has(key)) return pathTo(key, parentOf);
      for (const next of this.edgesOf(key)) {
        if (parentOf.has(next)) continue;
        parentOf.set(next, key);
        queue.push(next);
      }
    }
    return undefined;
  }

  private edgesOf(key: string): readonly string[] {
    const known = this.edges.get(key);
    if (known !== undefined) return known;
    const edges = this.scanEdgesOf(key);
    this.edges.set(key, edges);
    return edges;
  }

  private scanEdgesOf(key: string): readonly string[] {
    const separator = key.lastIndexOf("#");
    const module = key.slice(0, separator);
    const name = key.slice(separator + 1);
    const file = this.readModule(module);
    if (file === undefined) return [];
    const source = withApplicationImports(file);
    const read = resolutionsOfAll([source], { exportName: name }).get(
      source.path,
    );
    return read === undefined ? [] : keysOf(read);
  }
}

function pathTo(
  key: string,
  parentOf: ReadonlyMap<string, string | undefined>,
): readonly string[] {
  const chain: string[] = [];
  for (
    let step: string | undefined = key;
    step !== undefined;
    step = parentOf.get(step)
  ) {
    chain.unshift(step);
  }
  return chain;
}

const RELATIVE_SPECIFIER =
  /(\bfrom\s+|\bimport\s*\(\s*)(["'])(\.{1,2}\/[^"']*)\2/g;

/**
 * The scanner names a relative import by the importer's place under `src/app`; a module of `src/lib` is not there, so
 * its relative specifiers are written as the `@/` path they mean before it is scanned.
 */
function withApplicationImports(file: EntrySource): EntrySource {
  const directory = posix.dirname(file.path);
  const source = file.source.replace(
    RELATIVE_SPECIFIER,
    (_whole, lead: string, quote: string, specifier: string) =>
      `${lead}${quote}@/${posix.join(directory, specifier)}${quote}`,
  );
  return { path: file.path, source };
}

/** The names a file exports, by the compiler's own reading of it. */
export function exportedNamesOf(file: EntrySource): string[] {
  const tree = ts.createSourceFile(
    file.path,
    file.source,
    ts.ScriptTarget.Latest,
    true,
    file.path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const names: string[] = [];
  for (const statement of tree.statements) {
    names.push(...namesExportedBy(statement));
  }
  return names;
}

function namesExportedBy(statement: ts.Statement): string[] {
  if (ts.isExportDeclaration(statement)) {
    const clause = statement.exportClause;
    if (statement.isTypeOnly || clause === undefined) return [];
    return ts.isNamedExports(clause)
      ? clause.elements.filter((e) => !e.isTypeOnly).map((e) => e.name.text)
      : [clause.name.text];
  }
  const isExported = ts
    .getModifiers(statement as ts.HasModifiers)
    ?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
  if (isExported !== true) return [];
  if (ts.isFunctionDeclaration(statement)) {
    return statement.name === undefined ? [] : [statement.name.text];
  }
  if (!ts.isVariableStatement(statement)) return [];
  return statement.declarationList.declarations.flatMap((declaration) =>
    bindingNamesOf(declaration.name),
  );
}

/** `POST` of `export const { POST } = handlers`, as of `export const POST = ...`. */
function bindingNamesOf(name: ts.BindingName): string[] {
  if (ts.isIdentifier(name)) return [name.text];
  return name.elements.flatMap((element) =>
    ts.isOmittedExpression(element) ? [] : bindingNamesOf(element.name),
  );
}

/** `export * from "x"`: every value export of x is the file's, and the file does not name them. */
function reExportsEverything(file: EntrySource): boolean {
  const tree = ts.createSourceFile(
    file.path,
    file.source,
    ts.ScriptTarget.Latest,
    true,
    file.path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  return tree.statements.some(
    (statement) =>
      ts.isExportDeclaration(statement) &&
      !statement.isTypeOnly &&
      statement.exportClause === undefined,
  );
}
