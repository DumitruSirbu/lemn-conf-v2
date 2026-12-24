import type { OrganizationId } from "../../src/organization-directory.js";
import {
  insertAfterTable,
  insertBindsOrganization,
  topLevelTextFrom,
  topLevelWhereFrom,
} from "./organization-bound-positions.js";
import { TENANT_TABLES } from "./tenant-tables.js";
import type { RecordedStatement } from "./recording-scoped-executor.js";

/**
 * M18's statement rule (parent plan section 5.2), read off a statement's text: every tenant table the statement names is
 * tied to the executor's organization, and every parameter that does so holds that organization.
 *
 * - A table read or updated (`from`, `join`, `using`, `update`) needs `<alias>.organization_id = $n` (or, with no alias,
 *   `organization_id = $n`) inside the sub-select that names it, with `$n` bound to the organization. An update's
 *   equality counts only after its own `where`: one in its `set` is the value it writes, not a filter.
 * - A table written (`insert into`) needs `organization_id` in its column list, and the value in that position, in
 *   every `values` row or `select` arm, must be a parameter bound to the organization.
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
  readonly verb: "from" | "join" | "using" | "update" | "into";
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
    `\\b(from|join|using|update|into)\\s+(${TENANT_TABLES.join("|")})\\b`,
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
    const insert = insertAfterTable(text, reference.table, reference.end);
    return insertBindsOrganization(insert, statement.values, organization);
  }
  const scope = predicateScopeOf(reference, text);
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

/** Where a predicate that ties the reference may stand: the sub-select that names it, and for an update, its `where`. */
function predicateScopeOf(reference: TenantReference, text: string): string {
  return reference.verb === "update"
    ? topLevelWhereFrom(text, reference.end)
    : topLevelTextFrom(text, reference.end);
}
