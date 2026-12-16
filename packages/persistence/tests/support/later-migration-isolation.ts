import type { MigrationFile } from "../../src/migration-files.js";
import { executableStatementsOf } from "../../src/migration-safety.js";
import { migration0054Sql } from "./migration-0054-tables.js";
import { TENANT_TABLES } from "./tenant-tables.js";

/** The last migration written before this rule: a file after it is held to the rule (M18 W9-4, ADR 0197 decision 2). */
const LAST_UNCHECKED_VERSION = 55;

/** Tables that carry no organization, written out by hand and never read from the catalogue (ADR 0197 decision 9). */
const PLATFORM_TABLE_ALLOWLIST: readonly string[] = [
  "organizations",
  "organization_domains",
  "schema_migrations",
];

export type IsolationRule =
  | "table-without-isolation"
  | "insert-without-organization"
  | "update-without-organization"
  | "delete-without-organization";

export interface IsolationFinding {
  readonly fileName: string;
  readonly rule: IsolationRule;
  readonly table: string;
  /** As `executableStatementsOf` returns it: lowercased, whitespace normalised, no trailing semicolon. */
  readonly statement: string;
}

interface Violation {
  readonly rule: IsolationRule;
  readonly table: string;
}

const TABLE_REFERENCE = String.raw`([\w".]+)`;
const CREATE_TABLE = new RegExp(
  String.raw`^create (?:unlogged )?table (?:if not exists )?${TABLE_REFERENCE}`,
);
const INSERT = new RegExp(
  String.raw`^insert into ${TABLE_REFERENCE}(?: as \w+)?\s*(.*)$`,
);
const UPDATE = new RegExp(String.raw`^update (?:only )?${TABLE_REFERENCE}`);
const DELETE = new RegExp(
  String.raw`^delete from (?:only )?${TABLE_REFERENCE}`,
);
const ROW_SECURITY_SWITCH = new RegExp(
  String.raw`^alter table ${TABLE_REFERENCE} (enable|force) row level security$`,
);
const CREATE_POLICY = new RegExp(
  String.raw`create policy organization_isolation on ${TABLE_REFERENCE}(?: as permissive)? for all to public ` +
    String.raw`using (\(.+?\)) with check (\(.+?\))(?:;|$)`,
  "g",
);
const ORGANIZATION_COLUMN = /\borganization_id\b/;
const SINGLE_QUOTED_STRING = /'(?:[^']|'')*'/g;

/**
 * Every way a migration after `afterVersion` opens a hole under row security: a new table, not on the platform
 * allowlist, that the same file does not enable, force and give the canonical `organization_isolation` policy; or an
 * `insert`, `update` or `delete` on a tenant table (listed, or created by the file) that does not name its
 * organization. Lexical, like the unattended screen: a `do` block, or a `with … insert`, is not read.
 */
export function laterMigrationIsolationFindings(
  files: readonly MigrationFile[],
  afterVersion: number = LAST_UNCHECKED_VERSION,
): IsolationFinding[] {
  const canonicalExpression = canonicalPolicyExpression();
  return files
    .filter((file) => file.version > afterVersion)
    .flatMap((file) => findingsOfFile(file, canonicalExpression));
}

function findingsOfFile(
  file: MigrationFile,
  canonicalExpression: string,
): IsolationFinding[] {
  const statements = executableStatementsOf(file.sql);
  const created = statements.flatMap(createdTableOf);
  const tenantTables = new Set([...TENANT_TABLES, ...created]);
  return statements.flatMap((statement) => {
    const violation = violationOf(statement, {
      tenantTables,
      isIsolated: (table) =>
        isIsolatedIn(table, statements, canonicalExpression),
    });
    return violation === undefined
      ? []
      : [{ fileName: file.fileName, ...violation, statement }];
  });
}

interface FileContext {
  readonly tenantTables: ReadonlySet<string>;
  readonly isIsolated: (table: string) => boolean;
}

function violationOf(
  statement: string,
  context: FileContext,
): Violation | undefined {
  const [createdTable] = createdTableOf(statement);
  if (createdTable !== undefined) {
    return context.isIsolated(createdTable)
      ? undefined
      : { rule: "table-without-isolation", table: createdTable };
  }
  return dmlViolationOf(statement, context.tenantTables);
}

function dmlViolationOf(
  statement: string,
  tenantTables: ReadonlySet<string>,
): Violation | undefined {
  const insert = INSERT.exec(statement);
  if (insert !== null) {
    const table = nameOf(insert[1] ?? "");
    const isViolation =
      tenantTables.has(table) && !namesOrganization(insert[2] ?? "");
    return isViolation
      ? { rule: "insert-without-organization", table }
      : undefined;
  }
  const update = UPDATE.exec(statement);
  if (update !== null) {
    return rowFilterViolationOf(
      update,
      "update-without-organization",
      statement,
      tenantTables,
    );
  }
  const deletion = DELETE.exec(statement);
  if (deletion !== null) {
    return rowFilterViolationOf(
      deletion,
      "delete-without-organization",
      statement,
      tenantTables,
    );
  }
  return undefined;
}

/** An `update` or `delete` on a tenant table is a violation unless its own `where` mentions `organization_id`. */
function rowFilterViolationOf(
  match: RegExpExecArray,
  rule: IsolationRule,
  statement: string,
  tenantTables: ReadonlySet<string>,
): Violation | undefined {
  const table = nameOf(match[1] ?? "");
  const isViolation =
    tenantTables.has(table) &&
    !ORGANIZATION_COLUMN.test(topLevelWhereOf(statement));
  return isViolation ? { rule, table } : undefined;
}

/** True when the text after the table is `(columns…) …` with `organization_id` among them; `values`/`select` is not. */
function namesOrganization(afterTable: string): boolean {
  const columns = /^\((?!\s*(?:select|with|values)\b)([^()]*)\)/.exec(
    afterTable,
  );
  return columns?.[1] !== undefined && ORGANIZATION_COLUMN.test(columns[1]);
}

/**
 * What lies between the statement's own `where` and its `returning`, outside any parenthesis and string; empty when it
 * has no `where`. A subquery's `where`, or an `organization_id` only returned, is not the statement's.
 */
function topLevelWhereOf(statement: string): string {
  const withoutStrings = statement.replace(SINGLE_QUOTED_STRING, "''");
  let depth = 0;
  let whereEnd: number | undefined;
  for (const token of withoutStrings.matchAll(
    /[()]|\bwhere\b|\breturning\b/g,
  )) {
    if (token[0] === "(") depth += 1;
    else if (token[0] === ")") depth -= 1;
    else if (depth === 0 && token[0] === "where")
      whereEnd = token.index + token[0].length;
    else if (depth === 0 && whereEnd !== undefined)
      return withoutStrings.slice(whereEnd, token.index);
  }
  return whereEnd === undefined ? "" : withoutStrings.slice(whereEnd);
}

function isIsolatedIn(
  table: string,
  statements: readonly string[],
  canonicalExpression: string,
): boolean {
  const hasSwitch = (verb: "enable" | "force"): boolean =>
    statements.some((statement) => {
      const [, switched, switchVerb] =
        ROW_SECURITY_SWITCH.exec(statement) ?? [];
      return (
        switched !== undefined &&
        nameOf(switched) === table &&
        switchVerb === verb
      );
    });
  const hasCanonicalPolicy = statements.some((statement) =>
    [...statement.matchAll(CREATE_POLICY)].some(
      ([, policyTable, using, withCheck]) =>
        nameOf(policyTable ?? "") === table &&
        using === canonicalExpression &&
        withCheck === canonicalExpression,
    ),
  );
  return hasSwitch("enable") && hasSwitch("force") && hasCanonicalPolicy;
}

/**
 * The expression `0054` writes in every tenant table's policy, taken from its own `create policy` statements, so a
 * later file is held to what the migration shipped and not to the catalogue's deparsed text.
 */
function canonicalPolicyExpression(): string {
  const expressions = new Set(
    executableStatementsOf(migration0054Sql()).flatMap((statement) =>
      [...statement.matchAll(CREATE_POLICY)].flatMap(
        ([, , using, withCheck]) => [using, withCheck],
      ),
    ),
  );
  const [only, ...others] = [...expressions];
  if (only === undefined || others.length > 0) {
    throw new Error(
      `0054 must write one inline expression in every policy's using and with check; found ${String(expressions.size)}`,
    );
  }
  return only;
}

/** The new table of a `create table` the allowlist does not exempt; empty for any other statement. */
function createdTableOf(statement: string): string[] {
  const reference = CREATE_TABLE.exec(statement)?.[1];
  const table = reference === undefined ? undefined : nameOf(reference);
  return table === undefined || PLATFORM_TABLE_ALLOWLIST.includes(table)
    ? []
    : [table];
}

/** `public."designs"` is `designs`. */
function nameOf(reference: string): string {
  return reference.replace(/"/g, "").replace(/^public\./, "");
}
