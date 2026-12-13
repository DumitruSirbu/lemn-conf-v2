/**
 * A stand-in for the `neon` driver that answers the price dashboard export's statements the way PostgreSQL would for the
 * three clauses a keyset walk depends on, so a test can walk the production source page by page and compare the result
 * with the table. It reads the statement text, not a hand-written expectation of it, and refuses a shape it cannot
 * interpret rather than guess.
 *
 * What it models, because each is where a keyset walk goes wrong:
 * - `where <alias>.organization_id = ?::bigint` keeps the rows of that organization, from the statement's first value
 *   (M18 W6a plan section 5.1): a row of another organization is never read, and a statement with no such predicate
 *   is refused.
 * - `and <alias>.<key> > ?` / `>= ?` compares as a `bigint`, from the bound's digits, so a bound that went through a
 *   JavaScript number loses digits past 2^53 here as it would in the application.
 * - `order by <alias>.<key>` sorts as a `bigint`; a bare `order by <key>` where the select list has `<key>::text as <key>`
 *   binds to that output column and sorts as text, the PostgreSQL rule that puts version 9 after version 10.
 * - `limit ?` takes the last bound value.
 */
export type FakeTableRow = Readonly<Record<string, unknown>>;

const WHERE_ORGANIZATION = /\bwhere\s+[a-z]\.organization_id\s*=\s*\?::bigint/;
const AND_BOUND = /\band\s+[a-z]\.([a-z_]+)\s*(>=|>)\s*\?/;
const ORDER_BY = /\border by\s+(?:([a-z])\.)?([a-z_]+)\s+limit\s+\?\s*$/;
const FROM_TABLE = /\bfrom\s+([a-z_]+)\b/;
const TEXT_OUTPUT_COLUMN = /\b[a-z]\.([a-z_]+)::text\s+as\s+([a-z_]+)/g;

export type FakeTables = Readonly<Record<string, readonly FakeTableRow[]>>;

export function answerFromTables(
  tables: FakeTables,
  statementText: string,
  values: readonly unknown[],
): FakeTableRow[] {
  const text = statementText.replace(/\s+/g, " ").trim().toLowerCase();
  const tableName = FROM_TABLE.exec(text)?.[1];
  const order = ORDER_BY.exec(text);
  const rows = tableName === undefined ? undefined : tables[tableName];
  if (rows === undefined || order === null || !WHERE_ORGANIZATION.test(text))
    throw new Error(`the fake database cannot interpret: ${text}`);

  const [, qualifier, orderedName] = order;
  const bound = AND_BOUND.exec(text);
  const ofOrganization = rows.filter(
    (row) => String(row["organization_id"]) === String(values[0]),
  );
  const kept =
    bound === null
      ? ofOrganization
      : ofOrganization.filter(
          keptBy(bound[1] ?? "", bound[2] ?? ">", values[1]),
        );
  const isTextOrder =
    qualifier === undefined && textOutputColumnsOf(text).has(orderedName ?? "");
  const sorted = kept.sort(compareBy(orderedName ?? "", isTextOrder));
  return sorted.slice(0, Number(values.at(-1)));
}

function keptBy(
  column: string,
  operator: string,
  boundValue: unknown,
): (row: FakeTableRow) => boolean {
  const bound = BigInt(String(boundValue));
  return (row) => {
    const value = BigInt(String(row[column]));
    return operator === ">" ? value > bound : value >= bound;
  };
}

function compareBy(
  column: string,
  isTextOrder: boolean,
): (left: FakeTableRow, right: FakeTableRow) => number {
  return (left, right) => {
    const leftText = String(left[column]);
    const rightText = String(right[column]);
    if (isTextOrder)
      return leftText < rightText ? -1 : leftText > rightText ? 1 : 0;
    const difference = BigInt(leftText) - BigInt(rightText);
    return difference < 0n ? -1 : difference > 0n ? 1 : 0;
  };
}

function textOutputColumnsOf(text: string): Set<string> {
  return new Set(
    [...text.matchAll(TEXT_OUTPUT_COLUMN)].map(([, , alias]) => alias ?? ""),
  );
}

/** What a walk read: the statements the source sent (not the context statement of each round trip), so a test can
 * count round trips and read each bound. */
export const fakeDatabase: {
  tables: FakeTables;
  sent: { text: string; values: readonly unknown[] }[];
} = { tables: {}, sent: [] };

export function resetFakeDatabase(tables: FakeTables = {}): void {
  fakeDatabase.tables = tables;
  fakeDatabase.sent.length = 0;
}

const CONTEXT_STATEMENT = "set_config('app.org_id'";

interface FakeQuery {
  readonly text: string;
  readonly values: readonly unknown[];
}

/**
 * `@neondatabase/serverless` with `neon` replaced by the interpreter above, reading `fakeDatabase.tables`. A
 * statement is answered inside the executor's round trip, `sql.transaction([context, statement])`, whose context
 * statement is answered with no rows and not recorded.
 */
export function withFakePriceDashboardDriver<Module extends object>(
  original: Module,
): Module {
  const tagged = (strings: TemplateStringsArray, ...values: unknown[]) => {
    const query: FakeQuery = { text: strings.join("?"), values };
    return { ...query, then: () => undefined };
  };
  const transaction = (queries: readonly FakeQuery[]) =>
    Promise.resolve(queries.map(answerOne));
  return {
    ...original,
    neon: () => Object.assign(tagged, { transaction }),
  };
}

function answerOne({ text, values }: FakeQuery): FakeTableRow[] {
  if (text.includes(CONTEXT_STATEMENT)) return [];
  fakeDatabase.sent.push({ text, values });
  return answerFromTables(fakeDatabase.tables, text, values);
}
