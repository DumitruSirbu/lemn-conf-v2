import { expect } from "vitest";

import type { OrganizationId } from "../../src/organization-directory.js";
import { TENANT_TABLES } from "./tenant-tables.js";

/**
 * The statement rule, read from a statement's text (M18 W6a plan section 8, W6a-2): every reference to a tenant table
 * carries an `organization_id` predicate through its own alias, and every `insert` lists `organization_id` first. The
 * text is the one a recording tag gives, with each interpolation as `?`, so a predicate is `organization_id =
 * ?::bigint`; that the `?` is the executor's organization is pinned by the values a test reads beside this census.
 *
 * A heuristic over text, not a parser: it knows the shapes the family writes (`from t`, `from t alias`, `join t alias`,
 * `update t`, `insert into t (organization_id, …)`), and a test proves it can fail on a planted statement.
 */
/** Words that may follow a table's name and are never its alias. */
const NOT_AN_ALIAS = new Set([
  "as",
  "set",
  "where",
  "on",
  "join",
  "cross",
  "left",
  "right",
  "full",
  "inner",
  "outer",
  "natural",
  "lateral",
  "order",
  "limit",
  "offset",
  "for",
  "group",
  "having",
  "returning",
  "select",
  "using",
  "values",
  "union",
  "intersect",
  "except",
  "fetch",
  "window",
  "with",
  "default",
  "and",
  "or",
]);

interface TableReference {
  readonly table: string;
  /** What the predicate is qualified by: the alias, or nothing for a table named bare. */
  readonly qualifier: string | undefined;
  readonly isInsert: boolean;
  readonly listsOrganizationFirst: boolean;
}

/** The tenant tables the text names and finds no predicate for, one entry per reference left unfiltered. */
export function referencesWithoutAnOrganizationPredicate(
  statement: string,
): string[] {
  const text = normalised(statement);
  const references = tenantTableReferencesIn(text);
  const unfiltered = references
    .filter((reference) => reference.isInsert)
    .filter((reference) => !reference.listsOrganizationFirst)
    .map(({ table }) => `insert into ${table}`);
  const selected = references.filter((reference) => !reference.isInsert);
  for (const key of new Set(selected.map(qualifierKey))) {
    const needed = selected.filter((r) => qualifierKey(r) === key);
    const found = predicateCount(text, needed[0]?.qualifier);
    for (const reference of needed.slice(found)) {
      unfiltered.push(describe(reference));
    }
  }
  return unfiltered;
}

/** How many `organization_id` values a statement over tenant tables binds: one per predicate and one per insert. */
export function organizationValuesNeededBy(statement: string): number {
  return tenantTableReferencesIn(normalised(statement)).length;
}

/**
 * The statement rule as one assertion, for every suite that reads a statement a builder made: every tenant table the
 * text names carries an organization predicate or, in an insert, lists the column first, and the scope's
 * `organization` is bound once for each. A test that chooses an organization no other bound number equals can read
 * the count as the organization's alone.
 */
export function expectStatementNamesTheOrganization(
  statement: { readonly text: string; readonly values: readonly unknown[] },
  organization: OrganizationId,
  name: string = statement.text,
): void {
  expect(
    referencesWithoutAnOrganizationPredicate(statement.text),
    name,
  ).toEqual([]);
  expect(
    statement.values.filter((value) => value === organization),
    name,
  ).toHaveLength(organizationValuesNeededBy(statement.text));
}

function normalised(statement: string): string {
  return statement
    .replace(/\s+/g, " ")
    .toLowerCase()
    .replace(/\( /g, "(")
    .replace(/ \)/g, ")");
}

function tenantTableReferencesIn(text: string): TableReference[] {
  const tables = TENANT_TABLES.join("|");
  const pattern = new RegExp(
    `\\b(from|join|update|into)\\s+(${tables})\\b`,
    "g",
  );
  return [...text.matchAll(pattern)].map((match) => {
    const [whole, keyword, table] = match;
    const rest = text.slice(match.index + whole.length);
    const alias = aliasAfterTable(rest);
    return {
      table: table ?? "",
      qualifier: alias?.name,
      isInsert: keyword === "into",
      listsOrganizationFirst: listsOrganizationFirst(
        rest.slice(alias?.length ?? 0),
      ),
    };
  });
}

interface TableAlias {
  readonly name: string;
  /** How much of the text after the table the alias, and an `as` before it, took. */
  readonly length: number;
}

/**
 * The alias a table's name is followed by: `t x` or `t as x`. A keyword such as `join` or `where` is never an alias, and
 * is left in the text so the reference it opens is still read.
 */
function aliasAfterTable(rest: string): TableAlias | undefined {
  const next = /^\s+(as\s+)?([a-z_][a-z0-9_]*)/.exec(rest);
  if (next === null) return undefined;
  const [taken, asKeyword, word] = next;
  if (word === undefined) return undefined;
  const isAlias = asKeyword !== undefined || !NOT_AN_ALIAS.has(word);
  return isAlias ? { name: word, length: taken.length } : undefined;
}

/** `insert into t (organization_id, …`, once any alias is taken off the front. */
function listsOrganizationFirst(rest: string): boolean {
  return /^\s*\(organization_id,/.test(rest);
}

function qualifierKey({ qualifier }: TableReference): string {
  return qualifier ?? "";
}

function predicateCount(text: string, qualifier: string | undefined): number {
  const column =
    qualifier === undefined
      ? "(?<![.\\w])organization_id"
      : `\\b${qualifier}\\.organization_id`;
  return [...text.matchAll(new RegExp(`${column} = \\?::bigint`, "g"))].length;
}

function describe({ table, qualifier }: TableReference): string {
  return qualifier === undefined ? table : `${table} ${qualifier}`;
}
