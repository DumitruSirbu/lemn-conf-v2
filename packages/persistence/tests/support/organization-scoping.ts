import type { OrganizationId } from "../../src/organization-directory.js";
import type { RecordedStatement } from "./recording-scoped-executor.js";

/** The tenant tables of the account family, whose every reference a statement must scope. */
export const ACCOUNT_FAMILY_TABLES = [
  "accounts",
  "account_email_tokens",
  "account_sessions",
] as const;

const ORGANIZATION_PARAMETER = "?::bigint";

export function normalisedText(statement: RecordedStatement): string {
  return statement.text.replace(/\s+/g, " ").trim().toLowerCase();
}

/** A reference to a tenant table: how it is named in the statement and what the statement must say to scope it. */
interface TableReference {
  readonly table: string;
  readonly kind: "insert" | "update" | "read";
  /** The alias it is read through, or `undefined` when the statement names the table itself. */
  readonly alias: string | undefined;
}

const REFERENCE = new RegExp(
  `\\b(insert into|update|from|join) (${ACCOUNT_FAMILY_TABLES.join("|")})(?: as)?(?: (?!set\\b|on\\b|where\\b|for\\b|union\\b|join\\b|returning\\b|\\()([a-z_]+))?`,
  "g",
);

function referencesIn(text: string): TableReference[] {
  return [...text.matchAll(REFERENCE)].flatMap((match) => {
    const [, verb, table, alias] = match;
    if (verb === undefined || table === undefined) return [];
    const kind =
      verb === "insert into" ? "insert" : verb === "update" ? "update" : "read";
    return [{ table, kind, alias }];
  });
}

/** What is wrong with the way the statement scopes its tenant tables: nothing when the list is empty. */
export function unscopedReferencesIn(statement: RecordedStatement): string[] {
  const text = normalisedText(statement);
  const references = referencesIn(text);
  const problems: string[] = [];
  const countOf = (pattern: string): number => text.split(pattern).length - 1;
  for (const [alias, uses] of countsByAlias(references)) {
    const scopings = countAliasScopings(text, alias);
    if (scopings < uses) {
      problems.push(
        `${alias}: ${String(uses)} references, ${String(scopings)} scoped`,
      );
    }
  }
  const unaliased = references.filter(
    (reference) => reference.alias === undefined && reference.kind !== "insert",
  );
  const bare = countOf(` organization_id = ${ORGANIZATION_PARAMETER}`);
  if (bare < unaliased.length) {
    problems.push(
      `unaliased: ${String(unaliased.length)} references, ${String(bare)} scoped`,
    );
  }
  for (const insert of references.filter(
    (reference) => reference.kind === "insert",
  )) {
    const listed = new RegExp(
      `insert into ${insert.table}(?: as [a-z_]+)? \\(\\s*organization_id,`,
    );
    if (!listed.test(text))
      problems.push(
        `insert into ${insert.table}: organization_id is not first in the column list`,
      );
  }
  return problems;
}

/** Counts `alias.organization_id = ?::bigint` only where `alias` starts at an identifier boundary, so `holder.…` is not `r.…`. */
function countAliasScopings(text: string, alias: string): number {
  const scoping = new RegExp(
    `(?<![a-z0-9_$.])${alias}\\.organization_id = ${escapeRegExp(ORGANIZATION_PARAMETER)}`,
    "g",
  );
  return [...text.matchAll(scoping)].length;
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function countsByAlias(
  references: readonly TableReference[],
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { alias } of references) {
    if (alias !== undefined) counts.set(alias, (counts.get(alias) ?? 0) + 1);
  }
  return counts;
}

/** Every value bound as `?::bigint` is the executor's organization and nothing else. */
export function organizationParametersOf(
  statement: RecordedStatement,
): unknown[] {
  const found: unknown[] = [];
  let position = -1;
  for (const [index, part] of statement.text.split("?").entries()) {
    if (index === 0) continue;
    position += 1;
    if (part.startsWith("::bigint")) found.push(statement.values[position]);
  }
  return found;
}

export function everyOrganizationParameterIs(
  statement: RecordedStatement,
  organizationId: OrganizationId,
): boolean {
  const parameters = organizationParametersOf(statement);
  return (
    parameters.length > 0 &&
    parameters.every((value) => value === organizationId)
  );
}
