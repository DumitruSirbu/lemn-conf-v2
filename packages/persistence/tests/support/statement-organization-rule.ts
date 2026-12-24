import type { OrganizationId } from "../../src/organization-directory.js";
import {
  insertAfterTable,
  insertBindsOrganization,
  topLevelWhereFrom,
} from "./organization-bound-positions.js";
import type { RecordedStatement } from "./recording-scoped-executor.js";

/**
 * The statement rule at text level (M18 plan section 5.2, W4a criterion A-2): every reference a statement makes to one of
 * `tables` names `organization_id`, with the executor's id. A reference is a `from`, a `join`, an `update` or an `insert
 * into` of the table. A `from`, `join`, `using`, `update` or `delete` reference needs `<alias or table>.organization_id =
 * $n`, where `$n` is a parameter whose value is `organizationId`; an update's counts only after its own `where`. Every
 * insert into a table, however many a statement holds, needs `organization_id` in its column list, and the value in
 * that position, in each `values` row and each `select` arm, must be such a parameter. A count of parameters alone
 * would pass a statement that drops one join's predicate and binds the id twice elsewhere.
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
  const namesOrganization = (
    alias: string,
    verb: string,
    readEnd: number,
  ): boolean =>
    isBoundTo(
      statement,
      organizationId,
      predicatePattern(alias),
      predicateTextOf(verb, text, readEnd),
    );
  const violations = [
    ...readsOf.flatMap((reading) => {
      const [, verb = "", table = "", alias] = reading;
      const key =
        alias !== undefined && !NOT_AN_ALIAS.has(alias) ? alias : table;
      const readEnd = reading.index + reading[0].length;
      return namesOrganization(key, verb, readEnd)
        ? []
        : [
            `${table} (as ${key}) has no ${key}.organization_id = <the organization> predicate`,
          ];
    }),
    ...insertsOf.flatMap((insertion) =>
      insertBindsOrganization(
        insertAfterTable(
          text,
          insertion[1] ?? "",
          insertion.index + insertion[0].length,
        ),
        statement.values,
        organizationId,
      )
        ? []
        : [
            `insert into ${insertion[1] ?? ""} does not put the organization in organization_id`,
          ],
    ),
  ];
  return { referenceCount: readsOf.length + insertsOf.length, violations };
}

function readingPattern(alternatives: string): RegExp {
  return new RegExp(
    `\\b(from|join|using|update)\\s+(${alternatives})\\b(?:\\s+(?:as\\s+)?([a-z_][a-z0-9_]*))?`,
    "g",
  );
}

function insertPattern(alternatives: string): RegExp {
  return new RegExp(`\\binsert\\s+into\\s+(${alternatives})\\b`, "g");
}

function predicatePattern(key: string): RegExp {
  return new RegExp(
    `\\b${key}\\.organization_id\\s*=\\s*\\$(\\d+)(?:::bigint)?`,
    "g",
  );
}

/** The text a predicate may stand in: the whole statement, but for an update only what follows its own `where`. */
function predicateTextOf(verb: string, text: string, readEnd: number): string {
  return verb.toLowerCase() === "update"
    ? topLevelWhereFrom(text, readEnd)
    : text;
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
