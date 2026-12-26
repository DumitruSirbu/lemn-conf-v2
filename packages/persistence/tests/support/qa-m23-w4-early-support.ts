import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { parseOrganizationId } from "../../src/organization-directory.js";
import { readMigrationFiles } from "../../src/migration-files.js";
import { executableStatementsOf } from "../../src/migration-safety.js";
import { provisioningStatements } from "../../src/provisioning-batch.js";
import type { ProvisioningInput } from "../../src/provisioning-batch.js";
import { statementsBuiltUnder } from "./recording-scoped-executor.js";
import type { RecordedStatement } from "./recording-scoped-executor.js";

/**
 * Support for the adversarial reading of the early W4 statements (ADR 0201): the grant table of decision 2 read from
 * the decision's own text, the batch as recorded text, and a fold of the migrations that keeps what a later statement
 * changes (a dropped default, a dropped `not null`, a primary key's implied `not null`, several actions in one
 * `alter table`). Nothing here opens a connection.
 */

export const NEW_ORGANIZATION = parseOrganizationId(424_242);

/** In the form `accounts_password_hash_is_phc` accepts: a salt and a hash of at least 16 characters each. */
export const PASSWORD_HASH =
  "$argon2id$v=19$m=1,t=1,p=1$c2VudGluZWxzYWx0bmV2ZXJyZXR1cm5lZA$c2VudGluZWxoYXNobmV2ZXJyZXR1cm5lZA";

export const VALID_INPUT: ProvisioningInput = {
  signUpId: "signUpIdForTheTest00",
  accountId: "accountIdForTheTest01",
  passwordHash: PASSWORD_HASH,
  consentVersion: "1.0",
  versionId: "versionIdForTheTest01",
  tenantApex: "tenants.example.test",
};

export async function theBatchFor(
  input: ProvisioningInput = VALID_INPUT,
): Promise<readonly RecordedStatement[]> {
  return statementsBuiltUnder(NEW_ORGANIZATION, (scope) => [
    ...provisioningStatements(scope, input),
  ]);
}

/** A statement's text on one line, lower case, with its string literals kept as written. */
export function flat(statement: RecordedStatement): string {
  return statement.text.replace(/\s+/g, " ").trim().toLowerCase();
}

// --- ADR 0201 decision 2, as the decision writes it -------------------------------------------------------------

export type Privilege = "INSERT" | "SELECT" | "UPDATE";

export type GrantTable = ReadonlyMap<
  string,
  ReadonlyMap<Privilege, readonly string[]>
>;

const DECISIONS_DIRECTORY = join(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "..",
  "docs",
  "decisions",
);

export function adr0201Text(): string {
  const [fileName] = readdirSync(DECISIONS_DIRECTORY).filter((name) =>
    name.startsWith("0201-"),
  );
  if (fileName === undefined) throw new Error("ADR 0201 is not in the tree");
  return readFileSync(join(DECISIONS_DIRECTORY, fileName), "utf8");
}

/**
 * The column lists of every `INSERT (...)`, `SELECT (...)` and `UPDATE (...)` of decision 2's table, by table, as the
 * dated note "Q15 is ruled" leaves them: `organization_signups` has no `password_hash`, whatever the table above the
 * note still lists.
 */
export function grantsOfDecisionTwo(adr: string = adr0201Text()): GrantTable {
  const start = adr.indexOf("### 2. Exact grants");
  const end = adr.indexOf("### 3.");
  if (start === -1 || end === -1) throw new Error("decision 2 not found");
  const table = new Map<string, Map<Privilege, readonly string[]>>();
  for (const line of adr.slice(start, end).split("\n")) {
    const cells = line.split("|").map((cell) => cell.trim());
    const name = /^`([a-z_]+)`(?: \*new\*)?$/.exec(cells[1] ?? "")?.[1];
    if (name === undefined) continue;
    const privileges = new Map<Privilege, readonly string[]>();
    for (const found of (cells[2] ?? "").matchAll(
      /`(INSERT|SELECT|UPDATE) \(([^)]*)\)`/g,
    )) {
      privileges.set(
        found[1] as Privilege,
        (found[2] ?? "").split(",").map((column) => column.trim()),
      );
    }
    table.set(
      name,
      name === "organization_signups"
        ? withoutTheRemovedColumns(privileges)
        : privileges,
    );
  }
  return table;
}

/** The columns the dated notes of ADR 0201 take out of the sign-up table: the password hash and the terms version. */
export const COLUMNS_THE_NOTES_REMOVE: readonly string[] = [
  "password_hash",
  "consent_version",
];

function withoutTheRemovedColumns(
  privileges: ReadonlyMap<Privilege, readonly string[]>,
): Map<Privilege, readonly string[]> {
  return new Map(
    [...privileges].map(([privilege, columns]) => [
      privilege,
      columns.filter((column) => !COLUMNS_THE_NOTES_REMOVE.includes(column)),
    ]),
  );
}

// --- The batch's statements, taken apart ------------------------------------------------------------------------

export interface ParsedInsert {
  readonly table: string;
  readonly columns: readonly string[];
  readonly source: "values" | "select";
  readonly text: string;
}

const INSERT_HEAD = /^insert into (\w+) \(([^)]*)\) (values|select)\b/;

export function parseInsert(text: string): ParsedInsert | undefined {
  const found = INSERT_HEAD.exec(text);
  if (found?.[1] === undefined || found[2] === undefined) return undefined;
  return {
    table: found[1],
    columns: found[2].split(",").map((column) => column.trim()),
    source: found[3] === "values" ? "values" : "select",
    text,
  };
}

/** The text with every single-quoted literal replaced by `''`, so that what a literal says is not read as SQL. */
export function withoutLiterals(text: string): string {
  return text.replace(/'(?:[^']|'')*'/g, "''");
}

/** Every function-call name in the text outside literals: a word directly followed by an opening parenthesis. */
export function functionNamesIn(text: string): string[] {
  const withoutTargets = withoutLiterals(text).replace(
    /\binsert into \w+ \([^)]*\)/g,
    "insert",
  );
  const names = [...withoutTargets.matchAll(/\b([a-z_][a-z0-9_]*)\s*\(/g)]
    .map((match) => match[1] ?? "")
    .filter(
      (name) =>
        ![
          "values",
          "in",
          "as",
          "select",
          "exists",
          "and",
          "or",
          "when",
          "case",
          "then",
          "else",
          "from",
          "where",
          "on",
        ].includes(name),
    );
  return names;
}

// --- The migrations, folded --------------------------------------------------------------------------------------

export interface ColumnFacts {
  /** The declared type, as written: `bigint`, `text`, `jsonb`, `timestamptz`, `text[]`. */
  readonly type: string;
  readonly isNotNull: boolean;
  readonly hasDefault: boolean;
}

export type TableFacts = Map<string, ColumnFacts>;

/** Splits at commas outside parentheses, single quotes and double quotes. */
export function splitAtTopLevelCommas(list: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: "'" | '"' | undefined;
  let start = 0;
  for (let index = 0; index < list.length; index += 1) {
    const character = list.charAt(index);
    if (quote !== undefined) {
      if (character === quote) quote = undefined;
      continue;
    }
    if (character === "'" || character === '"') quote = character;
    else if (character === "(") depth += 1;
    else if (character === ")") depth -= 1;
    else if (character === "," && depth === 0) {
      parts.push(list.slice(start, index).trim());
      start = index + 1;
    }
  }
  parts.push(list.slice(start).trim());
  return parts.filter((part) => part !== "");
}

function bodyOfCreateTable(statement: string): string | undefined {
  const open = statement.indexOf("(");
  if (open === -1) return undefined;
  let depth = 0;
  let quote: "'" | '"' | undefined;
  for (let index = open; index < statement.length; index += 1) {
    const character = statement.charAt(index);
    if (quote !== undefined) {
      if (character === quote) quote = undefined;
      continue;
    }
    if (character === "'" || character === '"') quote = character;
    else if (character === "(") depth += 1;
    else if (character === ")") {
      depth -= 1;
      if (depth === 0) return statement.slice(open + 1, index);
    }
  }
  return undefined;
}

const TABLE_NAME = String.raw`(?:public\.)?"?(\w+)"?`;
const CREATE_TABLE = new RegExp(
  String.raw`^create table (?:if not exists )?${TABLE_NAME} \(`,
);
const ALTER_TABLE = new RegExp(
  String.raw`^alter table (?:only )?(?:if exists )?${TABLE_NAME} (.*)$`,
);

function columnFactsOf(definition: string): ColumnFacts {
  return {
    type: /^"?\w+"?\s+([a-z_]+(?:\[\])?)/.exec(definition)?.[1] ?? "",
    isNotNull:
      /\bnot null\b/.test(definition) || /\bprimary key\b/.test(definition),
    hasDefault: /\bdefault\b/.test(definition),
  };
}

/** The facts of each column of each table after every statement of the files, in order. */
export function foldedMigrationFacts(
  files: readonly {
    readonly version: number;
    readonly sql: string;
  }[] = readMigrationFiles(),
): ReadonlyMap<string, TableFacts> {
  const tables = new Map<string, TableFacts>();
  for (const { sql } of files) {
    for (const statement of executableStatementsOf(sql)) {
      applyStatement(tables, statement);
    }
  }
  return tables;
}

function applyStatement(
  tables: Map<string, TableFacts>,
  statement: string,
): void {
  const created = CREATE_TABLE.exec(statement);
  if (created?.[1] !== undefined) {
    applyCreate(tables, created[1], bodyOfCreateTable(statement) ?? "");
    return;
  }
  const altered = ALTER_TABLE.exec(statement);
  if (altered?.[1] !== undefined && altered[2] !== undefined) {
    const facts = tables.get(altered[1]);
    if (facts === undefined) return;
    for (const action of splitAtTopLevelCommas(altered[2])) {
      applyAlterAction(facts, action);
    }
    return;
  }
  const dropped = /^drop table (?:if exists )?(?:public\.)?"?(\w+)"?/.exec(
    statement,
  );
  if (dropped?.[1] !== undefined) tables.delete(dropped[1]);
}

function applyCreate(
  tables: Map<string, TableFacts>,
  table: string,
  body: string,
): void {
  const facts: TableFacts = new Map();
  const primaryKeyColumns: string[] = [];
  for (const part of splitAtTopLevelCommas(body)) {
    const key = /^(?:constraint \w+ )?primary key \(([^)]*)\)/.exec(part);
    if (key?.[1] !== undefined) {
      primaryKeyColumns.push(...key[1].split(",").map((name) => name.trim()));
      continue;
    }
    if (/^(constraint|unique|check|foreign|exclude)\b/.test(part)) continue;
    const name = /^"?(\w+)"?\s/.exec(part)?.[1];
    if (name !== undefined) facts.set(name, columnFactsOf(part));
  }
  for (const name of primaryKeyColumns) {
    const known = facts.get(name);
    if (known !== undefined) facts.set(name, { ...known, isNotNull: true });
  }
  tables.set(table, facts);
}

function applyAlterAction(facts: TableFacts, action: string): void {
  const added = /^add column (?:if not exists )?"?(\w+)"?\s+(.*)$/.exec(action);
  if (added?.[1] !== undefined) {
    if (!facts.has(added[1]))
      facts.set(added[1], columnFactsOf(`${added[1]} ${added[2] ?? ""}`));
    return;
  }
  const changed = /^alter column "?(\w+)"? (.*)$/.exec(action);
  const known = changed?.[1] === undefined ? undefined : facts.get(changed[1]);
  if (changed?.[1] === undefined || known === undefined) {
    const dropped = /^drop column (?:if exists )?"?(\w+)"?/.exec(action);
    if (dropped?.[1] !== undefined) facts.delete(dropped[1]);
    return;
  }
  const what = changed[2] ?? "";
  if (what === "set not null")
    facts.set(changed[1], { ...known, isNotNull: true });
  else if (what === "drop not null")
    facts.set(changed[1], { ...known, isNotNull: false });
  else if (what === "drop default")
    facts.set(changed[1], { ...known, hasDefault: false });
  else if (what.startsWith("set default"))
    facts.set(changed[1], { ...known, hasDefault: true });
}

/** The columns a table's rows must be given a value for: `not null` and no default, after every migration. */
export function columnsNeedingAValue(
  table: string,
  facts: ReadonlyMap<string, TableFacts> = foldedMigrationFacts(),
): string[] {
  return [...(facts.get(table) ?? [])]
    .filter(([, { isNotNull, hasDefault }]) => isNotNull && !hasDefault)
    .map(([name]) => name);
}
