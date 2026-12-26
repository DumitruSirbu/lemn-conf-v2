import { readMigrationFiles } from "../../src/migration-files.js";
import { executableStatementsOf } from "../../src/migration-safety.js";

/**
 * What migrations' own text says of a table, read with no database: the columns a `create table` and an
 * `add column` give it, which of them are not null, a check's expression by its name, the rows a migration seeds, and
 * which tables are per organization. The text is the executable statements of the files in order, lower-cased
 * (`executableStatementsOf`), so a literal compares in lower case. The reader takes the files it reads, so a test can
 * hand it a migration that does not exist yet and see what the reading makes of it.
 *
 * It models the shapes the shipped migrations use, and nothing more. A statement that creates a table, alters one or
 * inserts into one in a shape it cannot model is not skipped: it throws, naming the file and the statement, because a
 * table the reader silently misses is a table the seed list silently misses. A new shape is then either modelled here
 * on purpose or the migration is written another way.
 */
export interface MigrationSource {
  readonly version: number;
  readonly sql: string;
  readonly fileName?: string;
}

export interface MigrationSeed {
  readonly table: string;
  readonly columns: readonly string[];
  readonly values: readonly string[];
}

/** A statement the reader cannot model: the message names the file and the statement. */
export class UnmodelledMigrationShapeError extends Error {
  constructor(fileName: string, statement: string, reason: string) {
    super(
      `${fileName}: the migration reader cannot model this statement (${reason}), so a table it affects could be missed: ${statement.slice(0, 240)}`,
    );
    this.name = "UnmodelledMigrationShapeError";
  }
}

interface TableModel {
  readonly createdAtVersion: number;
  readonly columns: Map<string, string>;
  readonly notNull: Set<string>;
}

interface Located {
  readonly fileName: string;
  readonly statement: string;
}

const PLAIN_NAME = "[a-z_][a-z0-9_]*";
const CREATE_TABLE = new RegExp(
  `^create table (?:if not exists )?(${PLAIN_NAME}) \\(`,
);
const ALTER_TABLE = new RegExp(`^alter table (${PLAIN_NAME}) (.+)$`);
const INSERT_INTO = new RegExp(
  `^insert into (${PLAIN_NAME}) \\(([^)]*)\\) (.*)$`,
);
const KINDS_OF_TABLE =
  /^create (?:(?:global |local )?(?:temp|temporary) |unlogged )?table\b/;
const NESTED_STATEMENT =
  /\b(alter table|create table|insert into|drop table)\b/g;
const TABLE_LEVEL_CONSTRAINT =
  /^(?:constraint \w+ )?(unique|check|foreign key|exclude)\b/;
const PRIMARY_KEY_COLUMNS = /^(?:constraint \w+ )?primary key \(([^)]*)\)/;
const ADD_COLUMN = new RegExp(
  `^add column (?:if not exists )?(${PLAIN_NAME}) (.*)$`,
);
const UNIQUE_INDEX = new RegExp(
  `^create unique index (?:if not exists )?(${PLAIN_NAME}) on (${PLAIN_NAME}) \\(([^)]*)\\)`,
);
const PRIMARY_KEY_USING_INDEX = new RegExp(
  `^add (?:constraint \\w+ )?primary key using index (${PLAIN_NAME})$`,
);
const ADD_PRIMARY_KEY = /^add (?:constraint \w+ )?primary key \(([^)]*)\)/;
const SET_NOT_NULL = new RegExp(`^alter column (${PLAIN_NAME}) set not null$`);
const HARMLESS_ALTER_ACTIONS: readonly RegExp[] = [
  /^add (?:constraint \w+ )?(?:check|unique|foreign key|exclude)\b/,
  /^add constraint \w+ (?:check|unique|foreign key|exclude)\b/,
  /^drop constraint (?:if exists )?\w+/,
  /^validate constraint \w+/,
  /^(?:enable|force|disable|no force) row level security$/,
  new RegExp(`^alter column ${PLAIN_NAME} (?:set default|drop default)\\b`),
];

export class MigrationText {
  private readonly tables = new Map<string, TableModel>();
  private readonly uniqueIndexColumns = new Map<string, readonly string[]>();
  private readonly seeds: MigrationSeed[] = [];
  private readonly seededTables = new Set<string>();
  private readonly writtenText: string;

  constructor(files: readonly MigrationSource[]) {
    for (const file of files) {
      const fileName =
        file.fileName ?? `migration ${String(file.version).padStart(4, "0")}`;
      for (const statement of executableStatementsOf(file.sql)) {
        this.read({ fileName, statement }, file.version);
      }
    }
    this.writtenText = files
      .map(({ sql }) =>
        sql
          .split("\n")
          .filter((line) => !line.trim().startsWith("--"))
          .join("\n"),
      )
      .join("\n");
  }

  /** Every table a `create table` makes, in order. */
  createdTables(): string[] {
    return [...this.tables.keys()];
  }

  /** The tables a migration of this version or later creates. */
  tablesCreatedFrom(version: number): ReadonlySet<string> {
    return new Set(
      [...this.tables]
        .filter(([, table]) => table.createdAtVersion >= version)
        .map(([name]) => name),
    );
  }

  /** Every column the migrations give a table, by `create table` and `add column`. */
  columnsOf(table: string): ReadonlySet<string> {
    return new Set(this.tables.get(table)?.columns.keys());
  }

  /** The definition of one column as `create table` or `add column` states it, or undefined. */
  columnDefinition(table: string, column: string): string | undefined {
    return this.tables.get(table)?.columns.get(column);
  }

  /** Whether a column is not null: by its definition, a primary key over it, or a later `set not null`. */
  isNotNull(table: string, column: string): boolean {
    return this.tables.get(table)?.notNull.has(column) ?? false;
  }

  /**
   * The tables a new organization has rows in: those whose `organization_id` is not null. A table where it may be null
   * (a sign-up row, which names an organization only once consumed) belongs to no organization until then.
   */
  tablesOwnedByAnOrganization(): string[] {
    return this.createdTables().filter((table) =>
      this.isNotNull(table, "organization_id"),
    );
  }

  /**
   * The expression of the check a migration last stated under that constraint's name, as written (capitals kept, so a
   * pattern in it still means what it says). Undefined when none does, or when the last word on the name was a drop.
   */
  checkExpression(constraintName: string): string | undefined {
    const states = new RegExp(
      `constraint ${constraintName}\\s+check\\s*\\(|drop constraint (?:if exists )?${constraintName}\\b`,
      "gi",
    );
    const last = [...this.writtenText.matchAll(states)].at(-1);
    if (last === undefined || /^drop/i.test(last[0])) return undefined;
    return balancedFrom(this.writtenText, last.index + last[0].length - 1)
      .inside;
  }

  /** Every row an `insert into <table> (columns) values (…)` of a migration seeds. */
  seedInsertsOf(table: string): MigrationSeed[] {
    return this.seeds.filter((seed) => seed.table === table);
  }

  /** Every table a migration inserts into, whatever follows the column list. */
  tablesWithASeedInsert(): ReadonlySet<string> {
    return this.seededTables;
  }

  private read(at: Located, version: number): void {
    const { statement } = at;
    if (KINDS_OF_TABLE.test(statement)) this.createTable(at, version);
    else if (statement.startsWith("create unique index")) this.uniqueIndex(at);
    else if (statement.startsWith("alter table")) this.alterTable(at);
    else if (statement.startsWith("insert into")) this.insertInto(at);
    else if (statement.startsWith("drop table"))
      refuse(at, "a table is dropped");
    else if (/^with\b.*\binsert into\b/.test(statement))
      refuse(at, "an insert behind a WITH query");
    else if (statement.startsWith("do ")) this.readBlock(at, version);
  }

  private createTable(at: Located, version: number): void {
    const { statement } = at;
    const head = CREATE_TABLE.exec(statement);
    if (head?.[1] === undefined)
      refuse(at, "a table name or a table kind it does not read");
    requireOrdinaryText(at);
    const { inside, end } = balancedFrom(statement, head[0].length - 1);
    if (statement.slice(end).trim() !== "")
      refuse(at, "text after the column list");
    const name = head[1];
    if (this.tables.has(name)) return;
    const table: TableModel = {
      createdAtVersion: version,
      columns: new Map(),
      notNull: new Set(),
    };
    for (const part of topLevelParts(inside))
      readColumnOrConstraint(at, table, part);
    this.tables.set(name, table);
  }

  private alterTable(at: Located): void {
    const head = ALTER_TABLE.exec(at.statement);
    if (head?.[1] === undefined || head[2] === undefined) {
      refuse(
        at,
        "a table name or a clause (if exists, only, a schema, quotes) it does not read",
      );
    }
    requireOrdinaryText(at);
    const table = this.tables.get(head[1]);
    if (table === undefined) refuse(at, "a table no earlier migration creates");
    for (const action of topLevelParts(head[2]))
      this.readAlterAction(at, table, action);
  }

  private uniqueIndex(at: Located): void {
    const head = UNIQUE_INDEX.exec(at.statement);
    if (head?.[1] === undefined || head[3] === undefined) {
      refuse(at, "a unique index it does not read");
    }
    this.uniqueIndexColumns.set(
      head[1],
      head[3].split(",").map((column) => column.trim()),
    );
  }

  private readAlterAction(
    at: Located,
    table: TableModel,
    action: string,
  ): void {
    const index = PRIMARY_KEY_USING_INDEX.exec(action);
    if (index?.[1] === undefined) {
      readPlainAlterAction(at, table, action);
      return;
    }
    const columns = this.uniqueIndexColumns.get(index[1]);
    if (columns === undefined)
      refuse(at, "a primary key over an index it has not seen");
    for (const column of columns) table.notNull.add(column);
  }

  private insertInto(at: Located): void {
    const head = INSERT_INTO.exec(at.statement);
    if (
      head?.[1] === undefined ||
      head[2] === undefined ||
      head[3] === undefined
    ) {
      refuse(at, "a table name without a column list, a schema or quotes");
    }
    const table = head[1];
    this.seededTables.add(table);
    const columns = head[2].split(",").map((column) => column.trim());
    for (const values of valueRowsOf(at, head[3])) {
      this.seeds.push({ table, columns, values });
    }
  }

  /**
   * A `do` block runs statements the reader would otherwise never see (the shipped migrations add keys and checks in
   * one). Its text, with string literals blanked, is searched for the statements it models, each read to its `;`.
   * Dynamic SQL cannot be read at all.
   */
  private readBlock(at: Located, version: number): void {
    const body = blankedStrings(at.statement);
    if (/\bexecute\b/.test(body)) refuse(at, "dynamic SQL in a do block");
    for (const found of body.matchAll(NESTED_STATEMENT)) {
      const rest = body.slice(found.index);
      const inner = (rest.split(";")[0] ?? "").trim();
      this.read({ fileName: at.fileName, statement: inner }, version);
    }
  }
}

function readColumnOrConstraint(
  at: Located,
  table: TableModel,
  part: string,
): void {
  if (part.startsWith("like ")) refuse(at, "a table defined like another");
  const key = PRIMARY_KEY_COLUMNS.exec(part);
  if (key?.[1] !== undefined) {
    for (const column of key[1].split(",")) table.notNull.add(column.trim());
    return;
  }
  if (TABLE_LEVEL_CONSTRAINT.test(part)) return;
  const name = part.split(" ")[0] ?? "";
  if (!new RegExp(`^${PLAIN_NAME}$`).test(name))
    refuse(at, "a column name it does not read");
  addColumn(table, name, part);
}

function addColumn(table: TableModel, name: string, definition: string): void {
  if (table.columns.has(name)) return;
  table.columns.set(name, definition);
  if (/\bnot null\b|\bprimary key\b/.test(definition)) table.notNull.add(name);
}

function readPlainAlterAction(
  at: Located,
  table: TableModel,
  action: string,
): void {
  const added = ADD_COLUMN.exec(action);
  if (added?.[1] !== undefined) {
    addColumn(table, added[1], `${added[1]} ${added[2] ?? ""}`.trim());
    return;
  }
  const key = ADD_PRIMARY_KEY.exec(action);
  if (key?.[1] !== undefined) {
    for (const column of key[1].split(",")) table.notNull.add(column.trim());
    return;
  }
  const notNull = SET_NOT_NULL.exec(action);
  if (notNull?.[1] !== undefined) {
    table.notNull.add(notNull[1]);
    return;
  }
  if (HARMLESS_ALTER_ACTIONS.some((harmless) => harmless.test(action))) return;
  refuse(at, `an alter action it does not read (${action.slice(0, 60)})`);
}

/** The rows of a `values (…), (…)` list. An insert that is not a `values` list seeds no row it can read. */
function valueRowsOf(at: Located, rest: string): string[][] {
  if (!rest.startsWith("values ")) return [];
  const rows: string[][] = [];
  let position = rest.indexOf("(");
  while (position !== -1 && position < rest.length) {
    const { inside, end } = balancedFrom(rest, position);
    rows.push(topLevelParts(inside));
    const next = rest.slice(end).trimStart();
    if (!next.startsWith(",")) break;
    position = rest.indexOf("(", end);
  }
  if (rows.length === 0) refuse(at, "a values list it does not read");
  return rows;
}

function refuse(at: Located, reason: string): never {
  throw new UnmodelledMigrationShapeError(at.fileName, at.statement, reason);
}

/** Quotes and dollar quotes are not modelled in a definition: the bracket count below follows single quotes only. */
function requireOrdinaryText(at: Located): void {
  if (/["$]/.test(blankedStrings(at.statement))) {
    refuse(at, "a quoted identifier or a dollar-quoted string in a definition");
  }
}

function blankedStrings(text: string): string {
  return text.replace(/'(?:[^']|'')*'/g, "''");
}

/** The shipped migrations as they are in the repository. */
export function shippedMigrationText(): MigrationText {
  return new MigrationText(readMigrationFiles());
}

/** The text between the parenthesis that opens at `openAt` and its match, and the index after it. */
function balancedFrom(
  text: string,
  openAt: number,
): { readonly inside: string; readonly end: number } {
  let depth = 0;
  let inQuote = false;
  for (let index = openAt; index < text.length; index += 1) {
    const character = text.charAt(index);
    if (character === "'") inQuote = !inQuote;
    if (inQuote) continue;
    if (character === "(") depth += 1;
    if (character === ")") depth -= 1;
    if (depth === 0) {
      return { inside: text.slice(openAt + 1, index), end: index + 1 };
    }
  }
  throw new Error("unbalanced parentheses in a migration statement");
}

/** The parts of a list split at the commas outside any parenthesis or quote. */
export function topLevelParts(list: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let inQuote = false;
  let start = 0;
  for (let index = 0; index < list.length; index += 1) {
    const character = list.charAt(index);
    if (character === "'") inQuote = !inQuote;
    if (inQuote) continue;
    if (character === "(") depth += 1;
    if (character === ")") depth -= 1;
    if (character === "," && depth === 0) {
      parts.push(list.slice(start, index).trim());
      start = index + 1;
    }
  }
  parts.push(list.slice(start).trim());
  return parts.filter((part) => part !== "");
}

/** The numbers a check states, in order of appearance: `between 1 and 80` gives 1 and 80. */
export function numbersIn(expression: string): number[] {
  return [...expression.matchAll(/-?\d+/g)].map((match) => Number(match[0]));
}

/** The single-quoted strings of a check, as written: `in ('a', 'b')` gives `a` and `b`. */
export function quotedIn(expression: string): string[] {
  return [...expression.matchAll(/'([^']*)'/g)].map((match) => match[1] ?? "");
}
