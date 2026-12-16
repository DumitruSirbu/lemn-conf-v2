import type { MigrationFile } from "../../src/migration-files.js";
import { executableStatementsOf } from "../../src/migration-safety.js";
import { migration0054Sql } from "./migration-0054-tables.js";
import { PLATFORM_TABLES, TENANT_TABLES } from "./tenant-tables.js";

/** The last migration written before this rule: a file after it is held to the rule (M18 W9-4, ADR 0197 decision 2). */
const LAST_UNCHECKED_VERSION = 55;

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
/** A DML keyword that begins a statement or a parenthesised group: not `do update`, `for update`, `on delete`. */
const DML_START = /(?<=(?:^|[()])\s*)(?:insert into|update|delete from)\b/g;
const SUBQUERY_OPENING = /^\s*(?:select|with|values)\b/;
const SINGLE_QUOTED_STRING = /'(?:[^']|'')*'/g;

/**
 * Every way a migration after `afterVersion` opens a hole under row security: a new table, not a platform table
 * (`PLATFORM_TABLES`), that the same file does not enable, force and give the canonical `organization_isolation` policy; or an
 * `insert`, `update` or `delete` on a tenant table (listed, or created by the file) that does not name its
 * organization. A DML keyword is read wherever it begins a statement or a parenthesised group, so a CTE prefix
 * (`with s as (…) update …`) and a data-modifying CTE body (`with x as (insert into …)`) are read too.
 *
 * Lexical, like the unattended screen, so these stay unread (the QA file records each as a surviving `it.fails`):
 * - a statement inside a `do` block or a function body, a `merge into`, a `copy … from`, a `truncate`;
 * - a `create table` inside a `do` block;
 * - a predicate that names `organization_id` and does not constrain it (`where organization_id is not null`,
 *   `organization_id = organization_id`): a lexical check cannot judge what a predicate means;
 * - an `update … from u where u.organization_id = …`, whose `where` names the other table's column and not the target's
 *   (any `organization_id` in the `where` passes);
 * - a second permissive policy on a table the file creates, beside the canonical one (`using (true)` under another
 *   name): W9-3's exactly-one-policy catalogue check is the backstop, not this function.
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
  return statements.flatMap((statement) =>
    violationsOf(statement, {
      tenantTables,
      isIsolated: (table) =>
        isIsolatedIn(table, statements, canonicalExpression),
    }).map((violation) => ({
      fileName: file.fileName,
      ...violation,
      statement,
    })),
  );
}

interface FileContext {
  readonly tenantTables: ReadonlySet<string>;
  readonly isIsolated: (table: string) => boolean;
}

function violationsOf(statement: string, context: FileContext): Violation[] {
  const [createdTable] = createdTableOf(statement);
  if (createdTable !== undefined) {
    return context.isIsolated(createdTable)
      ? []
      : [{ rule: "table-without-isolation", table: createdTable }];
  }
  return dmlSegmentsOf(statement).flatMap((segment) => {
    const violation = dmlViolationOf(segment, context.tenantTables);
    return violation === undefined ? [] : [violation];
  });
}

/**
 * Each DML statement of a statement, from its keyword to the end of the parenthesis group that holds it (or of the
 * statement), so a CTE body is read as the statement it is and a CTE prefix is not part of the one it precedes.
 */
function dmlSegmentsOf(statement: string): string[] {
  const text = statement.replace(SINGLE_QUOTED_STRING, "''");
  return [...text.matchAll(DML_START)].map((start) =>
    text.slice(start.index, endOfEnclosingGroup(text, start.index)),
  );
}

function endOfEnclosingGroup(text: string, from: number): number {
  let depth = 0;
  for (let index = from; index < text.length; index += 1) {
    if (text[index] === "(") depth += 1;
    else if (text[index] === ")" && depth === 0) return index;
    else if (text[index] === ")") depth -= 1;
  }
  return text.length;
}

interface DmlRule {
  readonly rule: IsolationRule;
  readonly pattern: RegExp;
  /** Whether the statement, matched by `pattern`, constrains itself to an organization. */
  readonly namesOrganization: (
    match: RegExpExecArray,
    statement: string,
  ) => boolean;
}

const isFilteredByOrganization = (_match: RegExpExecArray, statement: string) =>
  ORGANIZATION_COLUMN.test(topLevelWhereOf(statement));

const DML_RULES: readonly DmlRule[] = [
  {
    rule: "insert-without-organization",
    pattern: INSERT,
    namesOrganization: (match) => namesOrganizationColumn(match[2] ?? ""),
  },
  {
    rule: "update-without-organization",
    pattern: UPDATE,
    namesOrganization: isFilteredByOrganization,
  },
  {
    rule: "delete-without-organization",
    pattern: DELETE,
    namesOrganization: isFilteredByOrganization,
  },
];

/** A DML statement on a tenant table that does not name its organization; a statement of any other kind has none. */
function dmlViolationOf(
  statement: string,
  tenantTables: ReadonlySet<string>,
): Violation | undefined {
  for (const { rule, pattern, namesOrganization } of DML_RULES) {
    const match = pattern.exec(statement);
    if (match === null) continue;
    const table = nameOf(match[1] ?? "");
    const isViolation =
      tenantTables.has(table) && !namesOrganization(match, statement);
    return isViolation ? { rule, table } : undefined;
  }
  return undefined;
}

/** True when the text after the table is `(columns…) …` with `organization_id` among them; `values`/`select` is not. */
function namesOrganizationColumn(afterTable: string): boolean {
  const columns = /^\((?!\s*(?:select|with|values)\b)([^()]*)\)/.exec(
    afterTable,
  );
  return columns?.[1] !== undefined && ORGANIZATION_COLUMN.test(columns[1]);
}

/**
 * What lies between the statement's own `where` and its `returning`, outside any string and any subquery; empty when it
 * has no `where`. A subquery's `where` or `organization_id`, or an `organization_id` only returned, is not the
 * statement's. A plain parenthesised group (`where (organization_id = 3 and id = 'x')`) is kept.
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
      return withoutSubqueries(withoutStrings.slice(whereEnd, token.index));
  }
  return whereEnd === undefined
    ? ""
    : withoutSubqueries(withoutStrings.slice(whereEnd));
}

/** The text with every parenthesis group that opens with `select`, `with` or `values` removed, however deeply nested. */
function withoutSubqueries(text: string): string {
  let result = "";
  let index = 0;
  while (index < text.length) {
    if (text[index] === "(" && SUBQUERY_OPENING.test(text.slice(index + 1))) {
      index = endOfEnclosingGroup(text, index + 1) + 1;
    } else {
      result += text.charAt(index);
      index += 1;
    }
  }
  return result;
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
  return table === undefined || PLATFORM_TABLES.includes(table) ? [] : [table];
}

/** `public."designs"` is `designs`. */
function nameOf(reference: string): string {
  return reference.replace(/"/g, "").replace(/^public\./, "");
}
