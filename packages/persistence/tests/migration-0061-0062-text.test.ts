import { describe, expect, it } from "vitest";

import { ATTENDED_MIGRATIONS } from "../src/attended-migrations.js";
import type { MigrationFile } from "../src/migration-files.js";
import { readMigrationFiles } from "../src/migration-files.js";
import {
  executableStatementsOf,
  unattendedMigrationRefusals,
  unattendedPipelineRefusals,
  unmodelledConstructsOf,
} from "../src/migration-safety.js";
import { laterMigrationIsolationFindings } from "./support/later-migration-isolation.js";

/**
 * Migrations `0061` and `0062` read as text, with no database (M21 W3, criterion W3-1): the two tenant tables of the
 * daily allowance and the premium pass, each born with row security enabled, forced and given the canonical policy in
 * the same file. That the catalogue holds what the text says is the live catalogue file's to show.
 *
 * Statements are compared whole and written out by hand, so a dropped `force`, a dropped check, a default on
 * `organization_id` or a widened policy turns a test red.
 */
const ORGANIZATION_EXPRESSION =
  "(select nullif(current_setting('app.org_id', true), '')::bigint)";
const ACCOUNT_ID_PATTERN = "'^[a-za-z0-9_-]{21}$'";

interface TenantTableFile {
  readonly version: number;
  readonly fileName: string;
  readonly table: string;
  readonly previousFileName: string;
  /** The statements after `create table`, in order, exactly as `executableStatementsOf` returns them. */
  readonly statementsAfterTheTable: readonly string[];
  readonly tableStatement: string;
}

function rowSecurityStatements(
  fileNumber: string,
  table: string,
): readonly string[] {
  return [
    `do $$ begin if exists (select 1 from pg_policy where polrelid = '${table}'::regclass and polname <> 'organization_isolation') then raise exception '${fileNumber}: ${table} holds a policy other than organization_isolation'; end if; end $$`,
    `alter table ${table} enable row level security`,
    `alter table ${table} force row level security`,
    `drop policy if exists organization_isolation on ${table}`,
    `create policy organization_isolation on ${table} as permissive for all to public using (organization_id = ${ORGANIZATION_EXPRESSION}) with check (organization_id = ${ORGANIZATION_EXPRESSION})`,
  ];
}

const USAGE_FILE: TenantTableFile = {
  version: 61,
  fileName: "0061_create_daily_allowance_usage.sql",
  table: "daily_allowance_usage",
  previousFileName: "0060_guard_provisioning_inserts.sql",
  tableStatement:
    "create table if not exists daily_allowance_usage ( organization_id bigint not null references organizations (id), " +
    `account_id text not null constraint daily_allowance_usage_account_id_shape check (account_id ~ ${ACCOUNT_ID_PATTERN}), ` +
    "day date not null, used integer not null constraint daily_allowance_usage_used_is_positive check (used >= 1), " +
    "primary key (organization_id, account_id, day) )",
  statementsAfterTheTable: [
    "create index if not exists daily_allowance_usage_organization_day on daily_allowance_usage (organization_id, day)",
    ...rowSecurityStatements("0061", "daily_allowance_usage"),
  ],
};

const PASS_FILE: TenantTableFile = {
  version: 62,
  fileName: "0062_create_account_premium_passes.sql",
  table: "account_premium_passes",
  previousFileName: "0061_create_daily_allowance_usage.sql",
  tableStatement:
    "create table if not exists account_premium_passes ( organization_id bigint not null references organizations (id), " +
    `account_id text not null constraint account_premium_passes_account_id_shape check (account_id ~ ${ACCOUNT_ID_PATTERN}), ` +
    "expires_at timestamptz not null constraint account_premium_passes_expires_at_in_range " +
    "check (expires_at >= '2000-01-01 00:00:00+00' and expires_at < '10000-01-01 00:00:00+00'), " +
    "updated_at timestamptz not null default now(), primary key (organization_id, account_id) )",
  statementsAfterTheTable: rowSecurityStatements(
    "0062",
    "account_premium_passes",
  ),
};

const TENANT_TABLE_FILES: readonly TenantTableFile[] = [USAGE_FILE, PASS_FILE];

const REQUIRED_HEADER_PHRASES: readonly string[] = [
  "APPLY THIS BEFORE THE CODE THAT READS IT SHIPS, AND BEFORE THE GRANT",
  "Not in the nightly export",
  "Attended (ADR 0096 decision 5)",
  "Frozen once applied anywhere, comments included",
];

const FORBIDDEN_STATEMENT_WORDS =
  /\b(grant|insert|update|delete|function|trigger)\b/;
const DYNAMIC_SQL_IN_GUARD = /\bexecute\b|\bperform\b|\bformat\s*\(|\|\|/;
const REFERENCE = /\breferences\s+(\S+)/g;

const migrations = readMigrationFiles();

function migrationNamed(fileName: string): MigrationFile {
  const found = migrations.find((candidate) => candidate.fileName === fileName);
  if (found === undefined) throw new Error(`no migration named ${fileName}`);
  return found;
}

function headerOf(sql: string): string {
  return sql
    .split("\n")
    .filter((line) => line.startsWith("--"))
    .map((line) => line.replace(/^--\s?/, ""))
    .join(" ")
    .replace(/\s+/g, " ");
}

function withSqlOf(file: MigrationFile, sql: string): readonly MigrationFile[] {
  return migrations.map((candidate) =>
    candidate.fileName === file.fileName ? { ...candidate, sql } : candidate,
  );
}

describe.each(TENANT_TABLE_FILES)("$fileName", (expected) => {
  const migration = migrationNamed(expected.fileName);
  const statements = executableStatementsOf(migration.sql);
  const [tableStatement = ""] = statements;
  const afterTheTable = statements.slice(1);
  const guardStatement = afterTheTable.find((statement) =>
    statement.startsWith("do $$"),
  );

  describe("its place in the run", () => {
    it(`is version ${String(expected.version)}, directly after ${expected.previousFileName}`, () => {
      expect(migration.version).toBe(expected.version);
      expect(
        migrations.find((found) => found.version === expected.version - 1)
          ?.fileName,
      ).toBe(expected.previousFileName);
    });

    it("holds exactly one create table, and it is the first statement", () => {
      const created = statements.filter((statement) =>
        statement.startsWith("create table"),
      );

      expect(created).toEqual([tableStatement]);
      expect(tableStatement.startsWith("create table if not exists ")).toBe(
        true,
      );
    });

    it("holds nothing the lexer cannot model", () => {
      expect(unmodelledConstructsOf(migration.sql)).toEqual([]);
    });
  });

  describe("the table is born scoped", () => {
    it("is exactly the table the text pins, checks and key included", () => {
      expect(tableStatement).toBe(expected.tableStatement);
    });

    it("checks the account id against the 21-character shape, in the case it is written", () => {
      expect(migration.sql).toContain(
        "check (account_id ~ '^[A-Za-z0-9_-]{21}$')",
      );
    });

    it("has an organization_id that is not null, references organizations and has no default", () => {
      const start = tableStatement.indexOf("organization_id");
      const column = tableStatement.slice(
        start,
        tableStatement.indexOf(",", start),
      );

      expect(column).toBe(
        "organization_id bigint not null references organizations (id)",
      );
    });

    it("leads its primary key with organization_id", () => {
      expect(tableStatement).toMatch(/primary key \(organization_id, /);
    });

    it("references organizations once and nothing else, so never accounts", () => {
      const referenced = [...tableStatement.matchAll(REFERENCE)].map(
        (match) => match[1],
      );

      expect(referenced).toEqual(["organizations"]);
    });
  });

  describe("row security is switched on in the same file", () => {
    it("follows the table with exactly the statements pinned, in order", () => {
      expect(afterTheTable).toEqual(expected.statementsAfterTheTable);
    });

    it("guards against a policy of another name without dynamic SQL, raising with its own number", () => {
      expect(guardStatement).toBeDefined();
      expect(guardStatement).toContain(
        `raise exception '${String(expected.version).padStart(4, "0")}: ${expected.table} `,
      );
      expect(guardStatement).not.toMatch(DYNAMIC_SQL_IN_GUARD);
    });

    it("leaves laterMigrationIsolationFindings empty over the real files", () => {
      expect(laterMigrationIsolationFindings(migrations)).toEqual([]);
    });

    it("turns laterMigrationIsolationFindings red when force row level security is deleted", () => {
      const sabotaged = migration.sql.replace(
        new RegExp(
          `^alter table ${expected.table} force row level security;\n`,
          "m",
        ),
        "",
      );
      expect(sabotaged).not.toBe(migration.sql);

      const findings = laterMigrationIsolationFindings(
        withSqlOf(migration, sabotaged),
      );

      expect(findings).toHaveLength(1);
      expect(findings[0]).toMatchObject({
        fileName: expected.fileName,
        rule: "table-without-isolation",
        table: expected.table,
      });
    });
  });

  describe("what the file does not hold", () => {
    it("has no grant, insert, update, delete, function or trigger", () => {
      expect(statements.join("\n")).not.toMatch(FORBIDDEN_STATEMENT_WORDS);
    });
  });

  describe("its header", () => {
    it.each(REQUIRED_HEADER_PHRASES)("states %s", (phrase) => {
      expect(headerOf(migration.sql)).toContain(phrase);
    });
  });

  describe("the unattended screen's verdict and the attended list", () => {
    it("is refused by the unattended screen, so the file is attended", () => {
      expect(unattendedMigrationRefusals([migration]).length).toBeGreaterThan(
        0,
      );
    });

    it("is listed, and the pipeline's list rule agrees with the whole checkout", () => {
      expect(ATTENDED_MIGRATIONS).toContain(expected.fileName);
      expect(
        unattendedPipelineRefusals(migrations, ATTENDED_MIGRATIONS),
      ).toEqual([]);
    });

    it("is held back by the list rule the moment it is unlisted", () => {
      const withoutIt = ATTENDED_MIGRATIONS.filter(
        (name) => name !== expected.fileName,
      );

      const refusals = unattendedPipelineRefusals(migrations, withoutIt);

      expect(refusals.length).toBeGreaterThan(0);
      expect(
        refusals.every((refusal) => refusal.includes(expected.fileName)),
      ).toBe(true);
    });
  });
});
