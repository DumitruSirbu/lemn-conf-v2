import type { OrganizationId } from "../../src/organization-directory.js";
import type { RecordedStatement } from "./recording-scoped-executor.js";

/**
 * The statement rule at text level (M18 plan section 5.2, W4a criterion A-2): every reference a statement makes to one of
 * `tables` names `organization_id`, with the executor's id. A reference is a `from`, a `join`, an `update` or an `insert
 * into` of the table. A `from`, `join`, `update` or `delete` reference needs `<alias or table>.organization_id = $n`,
 * where `$n` is a parameter whose value is `organizationId`. An insert needs `organization_id` in its column list, and
 * the value in that position, in its `values` row or its `select` list, must be such a parameter. A count of parameters alone would pass a statement that drops one
 * join's predicate and binds the id twice elsewhere.
 */
export interface OrganizationRuleReading {
  /** How many references to `tables` the text holds: a test pins it, so a pattern that finds none cannot pass. */
  readonly referenceCount: number;
  /** One line per reference that does not name the organization; empty when the rule holds. */
  readonly violations: readonly string[];
}

/** Words that may follow a table name and are not an alias for it. */
const NOT_AN_ALIAS = new Set([
  "where",
  "on",
  "join",
  "inner",
  "left",
  "right",
  "full",
  "cross",
  "set",
  "for",
  "order",
  "group",
  "limit",
  "using",
  "returning",
  "union",
  "values",
]);

export function readOrganizationRule(
  statement: RecordedStatement,
  organizationId: OrganizationId,
  tables: readonly string[],
): OrganizationRuleReading {
  const text = statement.numberedText.replace(/\s+/g, " ");
  const alternatives = tables.join("|");
  const readsOf = [...text.matchAll(readingPattern(alternatives))];
  const insertsOf = [...text.matchAll(insertPattern(alternatives))];
  const namesOrganization = (alias: string): boolean =>
    isBoundTo(statement, organizationId, predicatePattern(alias), text);
  const violations = [
    ...readsOf.flatMap(([, table = "", alias]) => {
      const key =
        alias !== undefined && !NOT_AN_ALIAS.has(alias) ? alias : table;
      return namesOrganization(key)
        ? []
        : [
            `${table} (as ${key}) has no ${key}.organization_id = <the organization> predicate`,
          ];
    }),
    ...insertsOf.flatMap(([, table = "", columns = "", tail = ""]) =>
      insertNamesOrganization(statement, organizationId, columns, tail)
        ? []
        : [
            `insert into ${table} does not put the organization in organization_id`,
          ],
    ),
  ];
  return { referenceCount: readsOf.length + insertsOf.length, violations };
}

function readingPattern(alternatives: string): RegExp {
  return new RegExp(
    `\\b(?:from|join|update)\\s+(${alternatives})\\b(?:\\s+(?:as\\s+)?([a-z_][a-z0-9_]*))?`,
    "g",
  );
}

function insertPattern(alternatives: string): RegExp {
  return new RegExp(
    `\\binsert\\s+into\\s+(${alternatives})\\s*\\(([^)]*)\\)(.*)`,
    "g",
  );
}

function predicatePattern(key: string): RegExp {
  return new RegExp(
    `\\b${key}\\.organization_id\\s*=\\s*\\$(\\d+)(?:::bigint)?`,
    "g",
  );
}

/** Whether some predicate of `pattern` binds a parameter holding the organization's id. */
function isBoundTo(
  statement: RecordedStatement,
  organizationId: OrganizationId,
  pattern: RegExp,
  text: string,
): boolean {
  return [...text.matchAll(pattern)].some(
    ([, position = ""]) =>
      statement.values[Number(position) - 1] === organizationId,
  );
}

function insertNamesOrganization(
  statement: RecordedStatement,
  organizationId: OrganizationId,
  columns: string,
  tail: string,
): boolean {
  const names = columns.split(",").map((name) => name.trim());
  const slot = names.indexOf("organization_id");
  if (slot < 0) return false;
  const [, position = ""] =
    /^\s*\$(\d+)(?:::bigint)?\s*$/.exec(
      insertedValuesOf(tail).split(",")[slot] ?? "",
    ) ?? [];
  return statement.values[Number(position) - 1] === organizationId;
}

/** What an insert puts into its columns, as a comma list: its `values (...)` row, or the select list of an `insert ...
 *  select`, which is how a credentialed insert takes its design's id from the row it authorises. */
function insertedValuesOf(tail: string): string {
  const [, valueList] = /^\s*values\s*\(([^)]*)\)/.exec(tail) ?? [];
  const [, selectList] = /^\s*select\s+(.*?)\s+from\b/.exec(tail) ?? [];
  return valueList ?? selectList ?? "";
}
