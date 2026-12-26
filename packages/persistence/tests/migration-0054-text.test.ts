import { describe, expect, it } from "vitest";

import { readMigrationFiles } from "../src/migration-files.js";
import {
  executableStatementsOf,
  unattendedMigrationRefusals,
} from "../src/migration-safety.js";
import {
  M18_PLATFORM_TABLES,
  M18_TENANT_TABLES,
} from "./support/m18-tables.js";

/**
 * Migration `0054` read as text, with no database (M18 W8b, ADR 0197 decision 2). The expected statements are written
 * out by hand from the plan's section 4 and never read from the file they check. The table list is compared with two
 * independent lists: `M18_TENANT_TABLES` (hand-written test support) and the organization foreign keys of `0051`, which
 * the test parses from that file. What the database does with the policy is the live catalogue file's, run as the
 * application role: the owner bypasses row security, so nothing here or in an owner-run file shows the policy working.
 */
const FILE_NAME = "0054_enable_row_level_security.sql";
const POLICY_NAME = "organization_isolation";

/** What `pg_policies.qual` and `with_check` showed on PostgreSQL 18, measured on `lemn_conf_m18_w8a` (plan 3.3). */
const MEASURED_POLICY_TEXT = `(organization_id = ( SELECT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::bigint AS "nullif"))`;

/** The text as a SQL string literal: single quotes doubled, case kept. */
const QUOTED_GUARD_LITERAL = `'${MEASURED_POLICY_TEXT.replaceAll("'", "''")}'`;

const POLICY_EXPRESSION =
  "(organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))";

const migrations = readMigrationFiles();
const rawSql = migrationNamed(FILE_NAME).sql;

function migrationNamed(fileName: string) {
  const found = migrations.find((migration) => migration.fileName === fileName);
  if (found === undefined) throw new Error(`no migration named ${fileName}`);
  return found;
}

/** The statement as `executableStatementsOf` reads it: lower-case, one space between words. */
function guardStatementOf(table: string): string {
  const literal = QUOTED_GUARD_LITERAL.toLowerCase();
  return (
    `do $$ begin ` +
    `if exists (select 1 from pg_policy where polrelid = '${table}'::regclass and polname <> '${POLICY_NAME}') then ` +
    `raise exception '0054: ${table} holds a policy other than ${POLICY_NAME}'; end if; ` +
    `if not exists (select 1 from pg_policy where polrelid = '${table}'::regclass and polname = '${POLICY_NAME}' ` +
    `and polcmd = '*' and polpermissive and polroles = '{0}'::oid[] ` +
    `and pg_get_expr(polqual, polrelid) = ${literal} ` +
    `and pg_get_expr(polwithcheck, polrelid) = ${literal}) then ` +
    `drop policy if exists ${POLICY_NAME} on ${table}; ` +
    `create policy ${POLICY_NAME} on ${table} as permissive for all to public ` +
    `using ${POLICY_EXPRESSION} with check ${POLICY_EXPRESSION}; ` +
    `end if; end $$`
  );
}

function expectedStatementsFor(tables: readonly string[]): string[] {
  return tables.flatMap((table) => [
    guardStatementOf(table),
    `alter table ${table} enable row level security`,
    `alter table ${table} force row level security`,
  ]);
}

/** The tables of `0051`'s `<table>_organization_id_fkey` adds, parsed from that file and from nothing else. */
function organizationForeignKeyTablesOf0051(): string[] {
  const addKey =
    /^do \$\$ begin if not exists \(select 1 from pg_constraint where conname = '(\w+)_organization_id_fkey' and conrelid = '(\w+)'::regclass\) then alter table (\w+) add constraint \1_organization_id_fkey foreign key \(organization_id\) references organizations \(id\); end if; end \$\$$/;
  return executableStatementsOf(
    migrationNamed("0051_organization_foreign_keys.sql").sql,
  ).flatMap((statement) => {
    const [, named, guarded, altered] = addKey.exec(statement) ?? [];
    if (named === undefined) return [];
    expect([guarded, altered], statement).toEqual([named, named]);
    return [named];
  });
}

/** In file order. `\S+`, not `tablesForcedBy`'s `\w+`: a qualified or quoted name must reach the comparison. */
function forcedTablesOf(sql: string): string[] {
  return executableStatementsOf(sql).flatMap((statement) => {
    const [, table] =
      /^alter table (\S+) force row level security$/.exec(statement) ?? [];
    return table === undefined ? [] : [table];
  });
}

function disagreement(
  label: string,
  found: readonly string[],
  expected: readonly string[],
): string[] {
  const missing = expected.filter((table) => !found.includes(table));
  const unlisted = found.filter((table) => !expected.includes(table));
  const repeated = found.filter((table, at) => found.indexOf(table) !== at);
  return [
    ...missing.map((table) => `${label}: ${table} is missing from the file`),
    ...unlisted.map(
      (table) => `${label}: ${table} is in the file and not in the list`,
    ),
    ...repeated.map((table) => `${label}: ${table} is named twice`),
  ];
}

function occurrencesOf(text: string, part: string): number {
  return text.split(part).length - 1;
}

/** Every reason the text of a `0054` candidate is wrong; empty for the shipped file. Each check names itself. */
function findingsIn(sql: string): string[] {
  const tables = forcedTablesOf(sql);
  const guardLiteralCount = occurrencesOf(sql, QUOTED_GUARD_LITERAL);
  const mentionedPlatformTables = M18_PLATFORM_TABLES.filter((table) =>
    new RegExp(`(?<![\\w])${table}(?![\\w])`).test(sql),
  );
  return [
    ...disagreement("M18_TENANT_TABLES", tables, M18_TENANT_TABLES),
    ...disagreement(
      "0051's foreign keys",
      tables,
      organizationForeignKeyTablesOf0051(),
    ),
    ...mentionedPlatformTables.map(
      (table) => `platform table ${table} appears`,
    ),
    ...(guardLiteralCount === tables.length * 2
      ? []
      : [
          `raw guard literal appears ${String(guardLiteralCount)} times, expected ${String(tables.length * 2)}`,
        ]),
    ...(executableStatementsOf(sql).length === tables.length * 3
      ? []
      : ["not three statements per table"]),
  ];
}

describe("the file follows 0053 without a gap", () => {
  it("is version 54, directly after 0053_csp_keys_contract.sql", () => {
    const file = migrationNamed(FILE_NAME);

    expect(file.version).toBe(54);
    expect(
      migrations.find((migration) => migration.version === 53)?.fileName,
    ).toBe("0053_csp_keys_contract.sql");
  });

  it("is refused by the unattended screen, each refusal beginning with its own name in double quotes", () => {
    const refusals = unattendedMigrationRefusals([migrationNamed(FILE_NAME)]);

    expect(refusals.length).toBeGreaterThan(0);
    for (const refusal of refusals) {
      expect(refusal.startsWith(`"${FILE_NAME}" `)).toBe(true);
    }
  });
});

describe("the statement template is itself pinned", () => {
  it("writes the `designs` block as the plan's section 4 does, so the exact-statement test below is not a tautology", () => {
    expect(expectedStatementsFor(["designs"])).toEqual([
      "do $$ begin " +
        "if exists (select 1 from pg_policy where polrelid = 'designs'::regclass and polname <> 'organization_isolation') then " +
        "raise exception '0054: designs holds a policy other than organization_isolation'; end if; " +
        "if not exists (select 1 from pg_policy where polrelid = 'designs'::regclass and polname = 'organization_isolation' " +
        "and polcmd = '*' and polpermissive and polroles = '{0}'::oid[] " +
        `and pg_get_expr(polqual, polrelid) = '(organization_id = ( select (nullif(current_setting(''app.org_id''::text, true), ''''::text))::bigint as "nullif"))' ` +
        `and pg_get_expr(polwithcheck, polrelid) = '(organization_id = ( select (nullif(current_setting(''app.org_id''::text, true), ''''::text))::bigint as "nullif"))') then ` +
        "drop policy if exists organization_isolation on designs; " +
        "create policy organization_isolation on designs as permissive for all to public " +
        "using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint)) " +
        "with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint)); " +
        "end if; end $$",
      "alter table designs enable row level security",
      "alter table designs force row level security",
    ]);
  });

  it("doubles the single quotes of the measured text and keeps its case", () => {
    expect(QUOTED_GUARD_LITERAL).toBe(
      `'(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))'`,
    );
  });
});

describe(FILE_NAME, () => {
  it("holds 81 statements: per tenant table, in the plan's order, the guard block, `enable`, then `force`", () => {
    const statements = executableStatementsOf(rawSql);

    expect(M18_TENANT_TABLES).toHaveLength(27);
    expect(statements).toHaveLength(81);
    expect(statements).toEqual(expectedStatementsFor(M18_TENANT_TABLES));
  });

  it("names the same 27 tables as M18_TENANT_TABLES and as 0051's organization foreign keys, each once, in both directions", () => {
    const fromTheForeignKeys = organizationForeignKeyTablesOf0051();

    expect(fromTheForeignKeys).toHaveLength(27);
    expect(
      disagreement("0051", forcedTablesOf(rawSql), fromTheForeignKeys),
    ).toEqual([]);
    expect(
      disagreement(
        "M18_TENANT_TABLES",
        forcedTablesOf(rawSql),
        M18_TENANT_TABLES,
      ),
    ).toEqual([]);
    expect(
      disagreement(
        "0051 against M18_TENANT_TABLES",
        fromTheForeignKeys,
        M18_TENANT_TABLES,
      ),
    ).toEqual([]);
  });

  it("names no platform table", () => {
    expect(M18_PLATFORM_TABLES).toEqual([
      "organizations",
      "organization_domains",
      "schema_migrations",
    ]);
    for (const table of M18_PLATFORM_TABLES) {
      expect(rawSql, table).not.toMatch(
        new RegExp(`(?<![\\w])${table}(?![\\w])`),
      );
    }
  });

  it("carries the measured policy text, case and quote doubling intact, in the raw bytes: twice per table", () => {
    expect(occurrencesOf(rawSql, QUOTED_GUARD_LITERAL)).toBe(54);
    for (const block of rawSql.split("do $$ begin").slice(1)) {
      expect(block).toMatch(
        new RegExp(
          `pg_get_expr\\(polqual, polrelid\\) =\\s+${escapedForPattern(QUOTED_GUARD_LITERAL)}\\s+and pg_get_expr\\(polwithcheck, polrelid\\) =\\s+${escapedForPattern(QUOTED_GUARD_LITERAL)}\\) then`,
        ),
      );
    }
  });

  it("creates one policy per table and none of any other name", () => {
    const statements = executableStatementsOf(rawSql);
    const creations = statements.flatMap((statement) =>
      [...statement.matchAll(/create policy (\S+) on (\S+) /g)].map((match) => [
        match[1],
        match[2],
      ]),
    );

    expect(creations).toEqual(
      M18_TENANT_TABLES.map((table) => [POLICY_NAME, table]),
    );
    expect(
      statements.filter((statement) => statement.includes("alter policy")),
    ).toEqual([]);
  });

  it("holds no write to data, no function, schema, grant, role attribute or concurrent build, and no role but public", () => {
    const statements = executableStatementsOf(rawSql);

    for (const statement of statements) {
      expect(statement).not.toMatch(
        /^(?:insert|update|delete|grant|revoke|truncate|create function|create schema)\b/,
      );
      const roles = [...statement.matchAll(/\bto\s+(\S+)/g)].map(
        (match) => match[1],
      );
      for (const role of roles) expect(role, statement).toBe("public");
    }
    expect(rawSql).not.toMatch(/security definer|bypassrls|concurrently/i);
  });

  it("begins and ends its header as the plan's section 4 says: ADR 0197, attended, frozen once applied", () => {
    const header = rawSql
      .split("\n")
      .filter((line) => line.startsWith("--"))
      .join("\n");

    expect(
      rawSql.startsWith("-- M18 wave W8b, ADR 0197 decisions 2 and 11."),
    ).toBe(true);
    expect(header).toContain("Attended (ADR 0096 decision 5)");
    expect(header).toContain("The first apply is always the migration runner");
    expect(header).toContain("only break-glass re-enable");
    expect(header).toContain("wrapped as `begin; ... commit;`");
    expect(
      header
        .trimEnd()
        .endsWith("Frozen once applied anywhere, comments included."),
    ).toBe(true);
  });

  it("has no finding of its own check, so the sabotage arms below are measured against a clean control", () => {
    expect(findingsIn(rawSql)).toEqual([]);
  });
});

describe("the checks fail on a sabotaged copy", () => {
  const FIRST_BLOCK_END = "alter table designs force row level security;\n";
  const SECOND_BLOCK_START =
    "do $$ begin\n  if exists (select 1 from pg_policy where polrelid = 'design_share_links'";

  function withoutTheDesignsBlock(): string {
    const start = rawSql.indexOf("do $$ begin");
    const end = rawSql.indexOf(FIRST_BLOCK_END) + FIRST_BLOCK_END.length;
    return rawSql.slice(0, start) + rawSql.slice(end);
  }

  function withAnOrganizationDomainsBlock(): string {
    const designsBlock = rawSql.slice(
      rawSql.indexOf("do $$ begin"),
      rawSql.indexOf(FIRST_BLOCK_END) + FIRST_BLOCK_END.length,
    );
    return rawSql + designsBlock.replaceAll("designs", "organization_domains");
  }

  function withOneGuardLiteralLowercased(): string {
    return rawSql.replace(
      QUOTED_GUARD_LITERAL,
      QUOTED_GUARD_LITERAL.toLowerCase(),
    );
  }

  it("fixes the block boundaries it cuts at, so a changed file layout turns this arm red and not green", () => {
    expect(rawSql).toContain(FIRST_BLOCK_END + SECOND_BLOCK_START);
  });

  it("reports a 26-table file", () => {
    const findings = findingsIn(withoutTheDesignsBlock());

    expect(forcedTablesOf(withoutTheDesignsBlock())).toHaveLength(26);
    expect(findings).toContain(
      "M18_TENANT_TABLES: designs is missing from the file",
    );
    expect(findings).toContain(
      "0051's foreign keys: designs is missing from the file",
    );
  });

  it("reports a file that names organization_domains", () => {
    const findings = findingsIn(withAnOrganizationDomainsBlock());

    expect(findings).toContain(
      "M18_TENANT_TABLES: organization_domains is in the file and not in the list",
    );
    expect(findings).toContain("platform table organization_domains appears");
  });

  it("reports a guard literal that differs from the measured text by case alone, which the lowercasing reader cannot see", () => {
    const sabotaged = withOneGuardLiteralLowercased();

    expect(sabotaged).not.toBe(rawSql);
    expect(executableStatementsOf(sabotaged)).toEqual(
      executableStatementsOf(rawSql),
    );
    expect(findingsIn(sabotaged)).toEqual([
      "raw guard literal appears 53 times, expected 54",
    ]);
  });

  it("reports a table named twice", () => {
    const findings = findingsIn(
      rawSql +
        rawSql.slice(
          rawSql.indexOf("do $$ begin"),
          rawSql.indexOf(FIRST_BLOCK_END) + FIRST_BLOCK_END.length,
        ),
    );

    expect(findings).toContain("M18_TENANT_TABLES: designs is named twice");
  });
});

function escapedForPattern(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
