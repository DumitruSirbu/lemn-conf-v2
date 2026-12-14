import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import ts from "typescript";

import type {
  LocatedModuleStateFinding,
  ModuleStateForm,
} from "./module-state-scanner";

const MINIMUM_REASON_LENGTH = 30;
const TEST_CASE_ROOTS: ReadonlySet<string> = new Set([
  "it",
  "test",
  "describe",
]);
const SWITCHED_OFF_MODIFIERS: ReadonlySet<string> = new Set(["skip", "todo"]);

export interface TestReference {
  /** Path under `apps/web/tests`, forward slashes. */
  readonly file: string;
  /** The title as the test file writes it, `$name` and `%s` placeholders included. */
  readonly title: string;
}

export type Classification =
  /** An entry per organization, covered by a test in which B's entry never answers A's read. */
  | { readonly kind: "keyed"; readonly tests: readonly TestReference[] }
  | { readonly kind: "no-tenant-data"; readonly reason: string }
  /** Owned by a wave that has not merged; the census stays red until it is reclassified or the entry is removed. */
  | { readonly kind: "owed"; readonly owner: string; readonly reason: string };

/**
 * One finding, or with no `binding` every finding of that `form` and `via` in the module (a table of constants built
 * by one function). `form` and `via` are part of the key, so a binding whose initialiser changes from a constant to a
 * `new Map()` no longer matches and the census goes red.
 */
export interface CensusEntry {
  readonly path: string;
  readonly binding?: string;
  readonly form: ModuleStateForm;
  readonly via: string;
  readonly classification: Classification;
}

export interface CensusInput {
  readonly findings: readonly LocatedModuleStateFinding[];
  readonly entries: readonly CensusEntry[];
  /** `apps/web/tests`, where the keyed entries' test files are looked up. */
  readonly testsRoot: string;
}

/** Everything wrong with the classification of `findings` by `entries`, one sentence each; empty when it is whole. */
export function problemsOfCensus({
  findings,
  entries,
  testsRoot,
}: CensusInput): string[] {
  return [
    ...findings.flatMap((finding) => problemsOfFinding(finding, entries)),
    ...entries.flatMap((entry) => problemsOfEntry(entry, findings, testsRoot)),
  ];
}

export function describeFinding(finding: LocatedModuleStateFinding): string {
  const via = finding.via === "" ? "" : ` ${finding.via}`;
  return `${finding.path}#${finding.name} (${finding.form}${via}, line ${String(finding.line)})`;
}

function describeEntry(entry: CensusEntry): string {
  const subject = entry.binding ?? "*";
  return `${entry.path}#${subject} (${entry.form} ${entry.via})`;
}

function problemsOfFinding(
  finding: LocatedModuleStateFinding,
  entries: readonly CensusEntry[],
): string[] {
  const matching = entries.filter((entry) => entryCovers(entry, finding));
  if (matching.length === 0) {
    return [`unclassified: ${describeFinding(finding)}`];
  }
  if (matching.length > 1) {
    return [`classified more than once: ${describeFinding(finding)}`];
  }
  return [];
}

function entryCovers(
  entry: CensusEntry,
  finding: LocatedModuleStateFinding,
): boolean {
  return (
    entry.path === finding.path &&
    entry.form === finding.form &&
    entry.via === finding.via &&
    (entry.binding === undefined || entry.binding === finding.name)
  );
}

function problemsOfEntry(
  entry: CensusEntry,
  findings: readonly LocatedModuleStateFinding[],
  testsRoot: string,
): string[] {
  const label = describeEntry(entry);
  const stale = isStale(entry, findings)
    ? [`stale: ${label} matches no finding`]
    : [];
  return [...stale, ...problemsOfClassification(entry, label, testsRoot)];
}

function isStale(
  entry: CensusEntry,
  findings: readonly LocatedModuleStateFinding[],
): boolean {
  return findings.every((finding) => !entryCovers(entry, finding));
}

function problemsOfClassification(
  { classification, path }: CensusEntry,
  label: string,
  testsRoot: string,
): string[] {
  if (classification.kind === "keyed") {
    return problemsOfKeyedTests(classification.tests, path, label, testsRoot);
  }
  const reason = classification.reason;
  return reason.trim().length < MINIMUM_REASON_LENGTH
    ? [
        `no reason: ${label} gives fewer than ${String(MINIMUM_REASON_LENGTH)} characters`,
      ]
    : [];
}

function problemsOfKeyedTests(
  tests: readonly TestReference[],
  modulePath: string,
  label: string,
  testsRoot: string,
): string[] {
  if (tests.length === 0) return [`keyed with no test: ${label}`];
  return tests.flatMap((test) =>
    problemsOfTest(test, modulePath, testsRoot).map(
      (problem) => `${label}: ${problem}`,
    ),
  );
}

function problemsOfTest(
  { file, title }: TestReference,
  modulePath: string,
  testsRoot: string,
): string[] {
  const path = join(testsRoot, file);
  if (!existsSync(path)) return [`test file ${file} does not exist`];
  const tree = ts.createSourceFile(
    path,
    readFileSync(path, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const problems: string[] = [];
  if (!namesCase(tree, title)) {
    problems.push(`${file} has no live case titled "${title}"`);
  }
  if (!mentionsModule(tree, modulePath)) {
    problems.push(`${file} never names the module ${modulePath}`);
  }
  return problems;
}

/** Whether a call to `it`, `test` or `describe`, in any `.each` form and not skipped, opens with exactly `title`. */
function namesCase(tree: ts.SourceFile, title: string): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isCallExpression(node) && isLiveCaseTitled(node, title)) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

function isLiveCaseTitled(call: ts.CallExpression, title: string): boolean {
  const [first] = call.arguments;
  if (first === undefined || !ts.isStringLiteralLike(first)) return false;
  if (first.text !== title) return false;
  const names = calleeNames(call.expression);
  const [root] = names;
  return (
    root !== undefined &&
    TEST_CASE_ROOTS.has(root) &&
    names.every((name) => !SWITCHED_OFF_MODIFIERS.has(name))
  );
}

/** `it.each(rows)` and `describe.skip.each(rows)` read as their names in order: `["it", "each"]`. */
function calleeNames(callee: ts.Expression): string[] {
  if (ts.isIdentifier(callee)) return [callee.text];
  if (ts.isPropertyAccessExpression(callee)) {
    return [...calleeNames(callee.expression), callee.name.text];
  }
  if (ts.isCallExpression(callee)) return calleeNames(callee.expression);
  return [];
}

/** Whether any string in the file ends with the module's path (or, relative, its file name), extension left off. */
function mentionsModule(tree: ts.SourceFile, modulePath: string): boolean {
  const withoutExtension = modulePath.replace(/\.tsx?$/, "");
  const fileName = withoutExtension.split("/").pop() ?? withoutExtension;
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isStringLiteralLike(node)) {
      found =
        node.text.endsWith(`/${withoutExtension}`) ||
        node.text.endsWith(`/${fileName}`) ||
        node.text === withoutExtension;
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}
