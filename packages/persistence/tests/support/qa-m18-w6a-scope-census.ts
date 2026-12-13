import type { OrganizationId } from "../../src/organization-directory.js";
import type { RecordedStatement } from "./recording-scoped-executor.js";
import { TENANT_TABLES } from "./tenant-tables.js";

/**
 * A second, independent reading of the statement rule (M18 W6a plan W6a-2). `organization-predicate-census.ts` counts
 * predicates over the whole text; this one asks each reference of its own scope:
 *
 * - the predicate stands at the **same parenthesis depth** as the reference, after it and before its group closes, so a
 *   predicate of a sibling CTE, or one inside a sub-select the reference does not own, does not count;
 * - it is qualified by the reference's own alias (or its table name), unless the reference is unaliased and the only
 *   one of its group, when a bare `organization_id` is unambiguous;
 * - it is not in an `or` of its scope;
 * - its parameter is bound to the organization the scope was built under (`$k` is `values[k - 1]` in `numberedText`);
 * - an insert lists `organization_id` first and takes the organization as its first value;
 * - a tenant table named in any other position (a comma join, `using`, a bare mention) is refused outright.
 *
 * It reads text, not a parse tree, and its own test proves it refuses each shape it was written for.
 */
const TABLES = TENANT_TABLES.join("|");
const NOT_AN_ALIAS = new Set([
  "set",
  "where",
  "on",
  "join",
  "cross",
  "left",
  "inner",
  "order",
  "limit",
  "for",
  "group",
  "returning",
  "select",
  "using",
  "values",
  "from",
  "offset",
]);

interface Reference {
  readonly table: string;
  readonly isInsert: boolean;
  readonly alias: string | undefined;
  readonly tableStart: number;
  readonly tableEnd: number;
  readonly endOfReference: number;
}

export type CensusStatement = Pick<
  RecordedStatement,
  "numberedText" | "values"
>;

/** One entry per reference, or mention, that the rule is not met for; empty when the statement names its organization. */
export function scopeProblemsIn(
  statement: CensusStatement,
  organization: OrganizationId,
): string[] {
  const text = readableText(statement.numberedText);
  const references = referencesIn(text);
  const problems = unreadMentionsIn(text, references);
  for (const reference of references) {
    const problem = reference.isInsert
      ? insertProblem(text, reference, statement.values, organization)
      : selectProblem(
          text,
          reference,
          references,
          statement.values,
          organization,
        );
    if (problem !== undefined) problems.push(problem);
  }
  return problems;
}

function readableText(numberedText: string): string {
  return numberedText
    .toLowerCase()
    .replace(/'(?:[^']|'')*'/g, "''")
    .replace(/\s+/g, " ")
    .replace(/\( /g, "(")
    .replace(/ \)/g, ")");
}

function referencesIn(text: string): Reference[] {
  const pattern = new RegExp(
    `\\b(from|join|update|into)\\s+(${TABLES})\\b(?:\\s+(?:as\\s+)?(?!(?:${[...NOT_AN_ALIAS].join("|")})\\b)([a-z_][a-z0-9_]*))?`,
    "dg",
  );
  return [...text.matchAll(pattern)].map((match) => {
    const [whole, keyword = "", table = "", next] = match;
    const [tableStart = 0, tableEnd = 0] = match.indices?.[2] ?? [];
    const hasAlias = next !== undefined;
    return {
      table,
      isInsert: keyword === "into",
      alias: hasAlias ? next : undefined,
      tableStart,
      tableEnd,
      endOfReference: hasAlias ? match.index + whole.length : tableEnd,
    };
  });
}

function unreadMentionsIn(text: string, references: Reference[]): string[] {
  const mention = new RegExp(`(?<![.\\w$])(${TABLES})\\b(?!\\.)`, "g");
  return [...text.matchAll(mention)]
    .filter((match) => !/\bas\s+$/.test(text.slice(0, match.index)))
    .filter((match) => !references.some((r) => r.tableStart === match.index))
    .map((match) => `${match[1] ?? ""}: named where no reference is read`);
}

/** The text of the reference's own group after the reference, with nested groups blanked, up to where its group closes. */
function scopeAfter(text: string, from: number): string {
  let depth = 0;
  let scope = "";
  for (const character of text.slice(from)) {
    if (character === "(") depth += 1;
    if (character === ")") depth -= 1;
    if (depth < 0) return scope;
    scope += depth === 0 && character !== ")" ? character : " ";
  }
  return scope;
}

function depthAt(text: string, index: number): number {
  let depth = 0;
  for (const character of text.slice(0, index)) {
    if (character === "(") depth += 1;
    if (character === ")") depth -= 1;
  }
  return depth;
}

/** Whether another select reference shares this one's group: then a bare `organization_id` could be either's. */
function sharesItsGroup(
  text: string,
  reference: Reference,
  all: readonly Reference[],
): boolean {
  const depth = depthAt(text, reference.tableStart);
  return all.some((other) => {
    if (other === reference || other.isInsert) return false;
    if (depthAt(text, other.tableStart) !== depth) return false;
    const [first, second] =
      other.tableStart < reference.tableStart
        ? [other, reference]
        : [reference, other];
    return !isGroupClosedBetween(text, first.tableEnd, second.tableStart);
  });
}

function isGroupClosedBetween(text: string, from: number, to: number): boolean {
  let depth = 0;
  for (const character of text.slice(from, to)) {
    if (character === "(") depth += 1;
    if (character === ")") depth -= 1;
    if (depth < 0) return true;
  }
  return false;
}

function selectProblem(
  text: string,
  reference: Reference,
  all: readonly Reference[],
  values: readonly unknown[],
  organization: OrganizationId,
): string | undefined {
  const label = [reference.table, reference.alias].filter(Boolean).join(" ");
  const scope = scopeAfter(text, reference.endOfReference);
  const qualifier = reference.alias ?? reference.table;
  const predicate = (prefix: string) =>
    new RegExp(`${prefix}organization_id = \\$(\\d+)::bigint`, "g");
  let found = [...scope.matchAll(predicate(`(?<![\\w.])${qualifier}\\.`))];
  const isBareAllowed =
    reference.alias === undefined && !sharesItsGroup(text, reference, all);
  if (found.length === 0 && isBareAllowed) {
    found = [...scope.matchAll(predicate("(?<![\\w.])"))];
  }
  if (found.length === 0) return `${label}: no predicate in its own scope`;
  if (/\bor\b/.test(scope.slice(Math.max(scope.indexOf("where"), 0)))) {
    return `${label}: its scope holds an or`;
  }
  const isBound = found.some(
    (match) => values[Number(match[1]) - 1] === organization,
  );
  return isBound
    ? undefined
    : `${label}: predicate is not bound to the organization`;
}

function insertProblem(
  text: string,
  reference: Reference,
  values: readonly unknown[],
  organization: OrganizationId,
): string | undefined {
  const rest = text.slice(reference.endOfReference);
  if (!/^\s*\(organization_id,/.test(rest)) {
    return `insert into ${reference.table}: organization_id is not listed first`;
  }
  const first =
    /^\s*\([^)]*\)\s*(?:values\s*\(|select\s+)\s*\$(\d+)::bigint\b/.exec(rest);
  if (first === null) {
    return `insert into ${reference.table}: its first value is not a bound bigint`;
  }
  return values[Number(first[1]) - 1] === organization
    ? undefined
    : `insert into ${reference.table}: its first value is not the organization`;
}
