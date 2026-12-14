import type { OrganizationId } from "../../src/organization-directory.js";
import { TENANT_TABLES } from "./tenant-tables.js";
import type { RecordedStatement } from "./recording-scoped-executor.js";

/**
 * M18's statement rule (parent plan section 5.2), read off a statement's text: every tenant table the statement names is
 * tied to the executor's organization, and every parameter that does so holds that organization.
 *
 * - A table read or updated (`from`, `join`, `update`) needs `<alias>.organization_id = $n` (or, with no alias,
 *   `organization_id = $n`) inside the sub-select that names it, with `$n` bound to the organization.
 * - A table written (`insert into`) needs `organization_id` in its column list.
 *
 * An alias is read from the words after the table name; an equality with another alias's column is not accepted, so a
 * statement with a join states the organization once per table (the parent plan's rule).
 */
export function tenantTablesWithoutOrganization(
  statement: RecordedStatement,
  organization: OrganizationId,
): string[] {
  const text = normalisedTextOf(statement);
  return tenantReferencesIn(text)
    .filter(
      (reference) =>
        !isTiedToOrganization(reference, text, statement, organization),
    )
    .map(
      (reference) =>
        `${reference.verb} ${reference.table}${reference.alias === undefined ? "" : ` ${reference.alias}`}`,
    );
}

/** How many tenant table references the statement holds, so a test can tell "checked nothing" from "all tied". */
export function tenantReferenceCount(statement: RecordedStatement): number {
  return tenantReferencesIn(normalisedTextOf(statement)).length;
}

function normalisedTextOf(statement: RecordedStatement): string {
  return statement.numberedText.toLowerCase().replace(/\s+/g, " ");
}

interface TenantReference {
  readonly verb: "from" | "join" | "update" | "into";
  readonly table: string;
  readonly alias: string | undefined;
  /** The index in the text just after the table name (and its alias). */
  readonly end: number;
}

const NOT_ALIASES = new Set([
  "where",
  "on",
  "order",
  "group",
  "limit",
  "left",
  "right",
  "inner",
  "join",
  "set",
  "for",
  "returning",
  "values",
  "select",
  "using",
  "as",
  "union",
  "having",
  "offset",
  "cross",
  "full",
]);

function tenantReferencesIn(text: string): TenantReference[] {
  const pattern = new RegExp(
    `\\b(from|join|update|into)\\s+(${TENANT_TABLES.join("|")})\\b`,
    "g",
  );
  return [...text.matchAll(pattern)].map((match) => {
    const tableEnd = match.index + match[0].length;
    const alias = /^\s+(?:as\s+)?([a-z_][a-z0-9_]*)/.exec(text.slice(tableEnd));
    const aliasName = alias?.[1];
    const isAlias = aliasName !== undefined && !NOT_ALIASES.has(aliasName);
    return {
      verb: match[1] as TenantReference["verb"],
      table: match[2] ?? "",
      alias: isAlias ? aliasName : undefined,
      end: tableEnd + (isAlias ? (alias?.[0].length ?? 0) : 0),
    };
  });
}

function isTiedToOrganization(
  reference: TenantReference,
  text: string,
  statement: RecordedStatement,
  organization: OrganizationId,
): boolean {
  if (reference.verb === "into") {
    return insertedColumnsAfter(reference, text).includes("organization_id");
  }
  const scope = enclosingSelectOf(text, reference.end);
  const column =
    reference.alias === undefined
      ? "(?<![.\\w])organization_id"
      : `\\b${reference.alias}\\.organization_id`;
  const equalities = [
    ...scope.matchAll(new RegExp(`${column} = \\$(\\d+)`, "g")),
  ];
  return equalities.some(
    ([, parameter]) => statement.values[Number(parameter) - 1] === organization,
  );
}

/**
 * The text from `start` to the parenthesis that closes the sub-select the position sits in (or to the end), without what
 * a nested parenthesis holds: a predicate in a sub-select of its own ties that sub-select's table, not this one.
 */
function enclosingSelectOf(text: string, start: number): string {
  let depth = 0;
  let own = "";
  for (let index = start; index < text.length; index += 1) {
    const character = text[index] ?? "";
    if (character === ")" && depth === 0) return own;
    if (character === "(") depth += 1;
    if (depth === 0) own += character;
    if (character === ")") depth -= 1;
  }
  return own;
}

function insertedColumnsAfter(
  reference: TenantReference,
  text: string,
): string[] {
  const listed = /^\s*\(([^)]*)\)/.exec(text.slice(reference.end));
  return (listed?.[1] ?? "").split(",").map((column) => column.trim());
}
