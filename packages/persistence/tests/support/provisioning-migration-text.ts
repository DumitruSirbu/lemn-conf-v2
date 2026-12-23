import { readMigrationFiles } from "../../src/migration-files.js";
import { executableStatementsOf } from "../../src/migration-safety.js";

/**
 * What migrations' own text says of a table, read with no database: the columns a `create table` and an
 * `add column` give it, a check's expression by its name, the rows a migration seeds, and which tables are per
 * organization. The text is the executable statements of the files in order, lower-cased (`executableStatementsOf`),
 * so a literal compares in lower case. The reader takes the files it reads, so a test can hand it a migration that
 * does not exist yet and see what the reading makes of it.
 */
export interface MigrationSource {
  readonly version: number;
  readonly sql: string;
}

export interface MigrationSeed {
  readonly table: string;
  readonly columns: readonly string[];
  readonly values: readonly string[];
}

const NOT_A_COLUMN = /^(constraint|primary|unique|check|foreign|exclude)\b/;
const CREATE_TABLE = /^create table (?:if not exists )?(\w+) \(/;

export class MigrationText {
  private readonly statements: readonly string[];
  private readonly statementsByVersion: readonly {
    readonly version: number;
    readonly statements: readonly string[];
  }[];
  private readonly writtenText: string;

  constructor(files: readonly MigrationSource[]) {
    this.statementsByVersion = files.map(({ version, sql }) => ({
      version,
      statements: executableStatementsOf(sql),
    }));
    this.statements = this.statementsByVersion.flatMap(
      ({ statements }) => statements,
    );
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
    return this.statements.flatMap((statement) => {
      const found = CREATE_TABLE.exec(statement);
      return found?.[1] === undefined ? [] : [found[1]];
    });
  }

  /** The tables a migration of this version or later creates. */
  tablesCreatedFrom(version: number): ReadonlySet<string> {
    return new Set(
      this.statementsByVersion
        .filter((file) => file.version >= version)
        .flatMap(({ statements }) => statements)
        .flatMap((statement) => {
          const found = CREATE_TABLE.exec(statement);
          return found?.[1] === undefined ? [] : [found[1]];
        }),
    );
  }

  /** Every column the migrations give a table, by `create table` and `add column`. */
  columnsOf(table: string): ReadonlySet<string> {
    const columns = new Set<string>();
    for (const part of this.createBodyParts(table)) {
      if (!NOT_A_COLUMN.test(part)) columns.add(part.split(" ")[0] ?? "");
    }
    for (const statement of this.statements) {
      const added = new RegExp(
        `^alter table ${table} add column (?:if not exists )?(\\w+)`,
      ).exec(statement);
      if (added?.[1] !== undefined) columns.add(added[1]);
    }
    return columns;
  }

  /** The definition of one column as `create table` or `add column` states it, or undefined. */
  columnDefinition(table: string, column: string): string | undefined {
    const created = this.createBodyParts(table).find((part) =>
      part.startsWith(`${column} `),
    );
    if (created !== undefined) return created;
    for (const statement of this.statements) {
      const added = new RegExp(
        `^alter table ${table} add column (?:if not exists )?(${column} .*)$`,
      ).exec(statement);
      if (added?.[1] !== undefined) return added[1];
    }
    return undefined;
  }

  /** Whether a column is declared `not null`, in its definition or by a later `set not null`. */
  isNotNull(table: string, column: string): boolean {
    if (/\bnot null\b/.test(this.columnDefinition(table, column) ?? "")) {
      return true;
    }
    const later = `alter table ${table} alter column ${column} set not null`;
    return this.statements.includes(later);
  }

  /**
   * The tables a new organization has rows in: those whose `organization_id` is declared `not null`. A table where it
   * may be null (a sign-up row, which names an organization only once consumed) belongs to no organization until then.
   */
  tablesOwnedByAnOrganization(): string[] {
    return this.createdTables().filter((table) =>
      /\bnot null\b/.test(
        this.columnDefinition(table, "organization_id") ?? "",
      ),
    );
  }

  /**
   * The expression of the check a migration names, by the constraint's name, as written (capitals kept, so a pattern
   * in it still means what it says). Undefined when no migration states one under that name.
   */
  checkExpression(constraintName: string): string | undefined {
    const marker = new RegExp(
      `constraint ${constraintName}\\s+check\\s*\\(`,
      "i",
    ).exec(this.writtenText);
    if (marker === null) return undefined;
    return balancedFrom(this.writtenText, marker.index + marker[0].length - 1)
      .inside;
  }

  /** Every `insert into <table> (columns) values (…)` a migration makes. */
  seedInsertsOf(table: string): MigrationSeed[] {
    return this.statements.flatMap((statement) => {
      const found = new RegExp(
        `^insert into ${table} \\(([^)]*)\\) values `,
      ).exec(statement);
      if (found?.[1] === undefined) return [];
      const open = statement.indexOf("(", found[0].length - 1);
      return [
        {
          table,
          columns: found[1].split(",").map((column) => column.trim()),
          values: topLevelParts(balancedFrom(statement, open).inside),
        },
      ];
    });
  }

  /** Every table a migration inserts into, whatever follows the table's name. */
  tablesWithASeedInsert(): ReadonlySet<string> {
    return new Set(
      this.statements.flatMap((statement) => {
        const found = /^insert into (\w+) /.exec(statement);
        return found?.[1] === undefined ? [] : [found[1]];
      }),
    );
  }

  private createBodyParts(table: string): string[] {
    return this.statements.flatMap((statement) => {
      const created = CREATE_TABLE.exec(statement);
      if (created?.[1] !== table) return [];
      return topLevelParts(
        balancedFrom(statement, created[0].length - 1).inside,
      );
    });
  }
}

/** The migrations as they are in the repository. */
export function shippedMigrationText(): MigrationText {
  return new MigrationText(readMigrationFiles());
}

/** The text between the parenthesis that opens at `openAt` and its match. */
function balancedFrom(
  text: string,
  openAt: number,
): { readonly inside: string } {
  let depth = 0;
  let inQuote = false;
  for (let index = openAt; index < text.length; index += 1) {
    const character = text.charAt(index);
    if (character === "'") inQuote = !inQuote;
    if (inQuote) continue;
    if (character === "(") depth += 1;
    if (character === ")") depth -= 1;
    if (depth === 0) return { inside: text.slice(openAt + 1, index) };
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
