import type { OrganizationId } from "../../src/organization-directory.js";

/**
 * Where a statement's text puts the executor's organization, read off the words alone: the parameter positions of an
 * insert's `organization_id` slot, and of every `organization_id = $n` predicate. The two statement checkers
 * (`organization-predicate-check.ts` and `statement-organization-rule.ts`) read an insert's value through here, so a
 * column list that names `organization_id` while the value bound beside it is another number cannot pass.
 *
 * A position is a zero-based index into the statement's `values`, so `$3` is position 2.
 */

/** One `insert into <table> ...`: the columns it lists and, per `values` row or `select` arm, the expressions it fills them with. */
export interface ParsedInsert {
  readonly table: string;
  /** Empty when the insert lists no columns (`insert into t values ...`, `insert into t (select ...)`). */
  readonly columns: readonly string[];
  /** One entry per `values` row and per `select` arm; empty when the text after the columns is neither. */
  readonly rows: readonly (readonly string[])[];
}

const ORGANIZATION_COLUMN = "organization_id";
const BARE_PARAMETER = /^\$(\d+)(?:::bigint)?$/i;
const ORGANIZATION_PREDICATE =
  /(?<![\w.])(?:\w+\.)?organization_id\s*=\s*\$(\d+)(?:::bigint)?(?![\w:])/gi;
const INSERT_TARGET = /\binsert\s+into\s+([a-z_][\w."]*)/gi;
const VALUES_KEYWORD = /^\s*values\b/i;
const NOT_A_COLUMN_LIST = /^\s*(?:select|with|values)\b/i;
const SELECT_LIST_END =
  /\s(?:from|where|on\s+conflict|returning|union|order|limit|group|having)\b[\s\S]*$/i;

/** The text with every single-quoted string emptied to spaces, at the same length, so no index moves. */
export function blankStrings(text: string): string {
  return text.replace(
    /'(?:[^']|'')*'/g,
    (quoted) => ` ${" ".repeat(quoted.length - 2)} `,
  );
}

/**
 * The text from `start` to the parenthesis that closes the group the position sits in (or to the end), without what a
 * nested parenthesis holds: a predicate in a sub-select of its own ties that sub-select's table, not this one.
 */
export function topLevelTextFrom(text: string, start: number): string {
  const plain = blankStrings(text);
  let depth = 0;
  let own = "";
  for (let index = start; index < plain.length; index += 1) {
    const character = plain[index] ?? "";
    if (character === ")" && depth === 0) return own;
    if (character === "(") depth += 1;
    if (depth === 0) own += character;
    if (character === ")") depth -= 1;
  }
  return own;
}

/** The text of `topLevelTextFrom` after its own `where`; empty when it has none. */
export function topLevelWhereFrom(text: string, start: number): string {
  const own = topLevelTextFrom(text, start);
  const where = /\bwhere\b/i.exec(own);
  return where === null ? "" : own.slice(where.index + where[0].length);
}

/** The insert whose target table's name ends at `tableEnd`: its column list and what it fills them with. */
export function insertAfterTable(
  text: string,
  table: string,
  tableEnd: number,
): ParsedInsert {
  const plain = blankStrings(text);
  const afterAlias = skipAlias(plain, tableEnd);
  const listed = columnListAt(plain, afterAlias);
  return {
    table,
    columns: listed.columns,
    rows: rowsAt(plain, listed.end),
  };
}

/** Every insert in the text, whatever its table. */
export function insertsIn(text: string): ParsedInsert[] {
  const plain = blankStrings(text);
  return [...plain.matchAll(INSERT_TARGET)].map((match) =>
    insertAfterTable(plain, match[1] ?? "", match.index + match[0].length),
  );
}

/**
 * Per row of an insert, the position the `organization_id` slot is bound at: `undefined` when the slot holds anything
 * but a bare `$n` or `$n::bigint` (a `coalesce`, a literal, a column). Empty when `organization_id` is not listed.
 */
export function organizationSlotParametersOf(
  insert: ParsedInsert,
): (number | undefined)[] {
  const slot = insert.columns.indexOf(ORGANIZATION_COLUMN);
  if (slot < 0) return [];
  if (insert.rows.length === 0) return [undefined];
  return insert.rows.map((row) => positionOfParameter(row[slot]));
}

/** Whether `organization_id` is listed and every row of the insert binds `organization` in its slot. */
export function insertBindsOrganization(
  insert: ParsedInsert,
  values: readonly unknown[],
  organization: OrganizationId,
): boolean {
  const slots = organizationSlotParametersOf(insert);
  return (
    slots.length > 0 &&
    slots.every(
      (position) => position !== undefined && values[position] === organization,
    )
  );
}

/**
 * Every parameter position the text itself names as the organization, whatever the parameter holds: those of an
 * `organization_id = $n` predicate and of an insert's `organization_id` slot. Sorted, without repeats.
 */
export function organizationPositionsOf(text: string): number[] {
  const plain = blankStrings(text);
  const predicates = [...plain.matchAll(ORGANIZATION_PREDICATE)].map(
    ([, parameter = ""]) => Number(parameter) - 1,
  );
  const slots = insertsIn(plain)
    .flatMap(organizationSlotParametersOf)
    .filter((position): position is number => position !== undefined);
  return [...new Set([...predicates, ...slots])].sort((a, b) => a - b);
}

function positionOfParameter(
  expression: string | undefined,
): number | undefined {
  const [, parameter] = BARE_PARAMETER.exec(expression?.trim() ?? "") ?? [];
  return parameter === undefined ? undefined : Number(parameter) - 1;
}

/** `insert into t as alias (...)`: the index after the alias, or `from` when there is none. */
function skipAlias(plain: string, from: number): number {
  const alias = /^\s+as\s+[a-z_]\w*/i.exec(plain.slice(from));
  return alias === null ? from : from + alias[0].length;
}

function columnListAt(
  plain: string,
  from: number,
): { columns: string[]; end: number } {
  const opening = /^\s*\(/.exec(plain.slice(from));
  if (opening === null) return { columns: [], end: from };
  const listStart = from + opening[0].length;
  const closing = plain.indexOf(")", listStart);
  const inside = plain.slice(listStart, closing < 0 ? plain.length : closing);
  if (NOT_A_COLUMN_LIST.test(inside)) return { columns: [], end: from };
  return {
    columns: inside.split(",").map((column) => column.trim().toLowerCase()),
    end: closing < 0 ? plain.length : closing + 1,
  };
}

function rowsAt(plain: string, from: number): (readonly string[])[] {
  const body = plain.slice(from);
  if (VALUES_KEYWORD.test(body)) return valuesRowsAt(plain, from);
  const select = /^\s*select\b/i.exec(body);
  return select === null ? [] : selectArmsAt(plain, from + select[0].length);
}

/** Each parenthesised `values` row after the keyword, comma separated, as its expressions. */
function valuesRowsAt(plain: string, from: number): (readonly string[])[] {
  const rows: (readonly string[])[] = [];
  let index = from + (VALUES_KEYWORD.exec(plain.slice(from))?.[0].length ?? 0);
  for (;;) {
    const opening = /^\s*\(/.exec(plain.slice(index));
    if (opening === null) return rows;
    const rowStart = index + opening[0].length;
    const content = groupContentFrom(plain, rowStart);
    rows.push(expressionsOf(content));
    const after = rowStart + content.length + 1;
    const comma = /^\s*,/.exec(plain.slice(after));
    if (comma === null) return rows;
    index = after + comma[0].length;
  }
}

/** The text of the group that opens just before `start`, nested groups included, up to its closing parenthesis. */
function groupContentFrom(plain: string, start: number): string {
  let depth = 0;
  for (let index = start; index < plain.length; index += 1) {
    if (plain[index] === "(") depth += 1;
    if (plain[index] === ")" && depth === 0) return plain.slice(start, index);
    if (plain[index] === ")") depth -= 1;
  }
  return plain.slice(start);
}

/** Each `select` of a top-level `union` chain, as the expressions of its list. */
function selectArmsAt(
  plain: string,
  afterSelect: number,
): (readonly string[])[] {
  const chain = `select ${topLevelTextFrom(plain, afterSelect)}`;
  return chain
    .split(/\bunion(?:\s+all)?\b/i)
    .map((arm) => arm.replace(/^\s*select\b\s*(?:distinct\b)?/i, " "))
    .map((arm) => expressionsOf(arm.replace(SELECT_LIST_END, "")));
}

/** The comma-separated expressions of a list, without what a nested parenthesis holds, so `coalesce(a, b)` is one. */
function expressionsOf(list: string): string[] {
  const expressions: string[] = [];
  let depth = 0;
  let current = "";
  for (const character of list) {
    if (character === "(") depth += 1;
    else if (character === ")") depth -= 1;
    else if (depth === 0 && character === ",") {
      expressions.push(current.trim());
      current = "";
    } else if (depth === 0) current += character;
  }
  return [...expressions, current.trim()];
}
