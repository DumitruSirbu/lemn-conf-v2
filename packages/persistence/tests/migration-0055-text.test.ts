import { describe, expect, it } from "vitest";

import { readMigrationFiles } from "../src/migration-files.js";
import {
  executableStatementsOf,
  unattendedMigrationRefusals,
} from "../src/migration-safety.js";
import { LEMNARIA_ORGANIZATION } from "./support/lemnaria-organization.js";
import {
  M18_PLATFORM_TABLES,
  M18_TENANT_TABLES,
} from "./support/m18-tables.js";

const SET_DEFAULT_OF_DESIGNS = `alter table designs alter column organization_id set default ${String(LEMNARIA_ORGANIZATION)}`;
const UPDATE_OF_DESIGNS = `update designs set organization_id = ${String(LEMNARIA_ORGANIZATION)}`;

/**
 * Migration `0055` read as text, with no database (M18 W9, ADR 0197 decision 2). Its table list is compared with two
 * independent lists, `M18_TENANT_TABLES` (hand-written test support) and the organization foreign keys of `0051`, which
 * the test parses from that file; `0055`'s own list is never the reference a list is checked against. What the
 * database does once the defaults are gone is the live files' (W9-2): nothing here shows a default absent.
 */
const FILE_NAME = "0055_organization_has_no_default.sql";

const DROP_DEFAULT_STATEMENT =
  /^alter table (\S+) alter column organization_id drop default$/;

const migrations = readMigrationFiles();
const rawSql = migrationNamed(FILE_NAME).sql;

function migrationNamed(fileName: string) {
  const found = migrations.find((migration) => migration.fileName === fileName);
  if (found === undefined) throw new Error(`no migration named ${fileName}`);
  return found;
}

function dropDefaultStatementFor(table: string): string {
  return `alter table ${table} alter column organization_id drop default`;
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

/** In file order. `\S+`, so a qualified or quoted name reaches the comparison instead of being skipped. */
function tablesWithDroppedDefaultIn(sql: string): string[] {
  return executableStatementsOf(sql).flatMap((statement) => {
    const [, table] = DROP_DEFAULT_STATEMENT.exec(statement) ?? [];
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

/** Every executable statement that is not exactly a `drop default` of `organization_id`: DML, `set default`, the rest. */
function foreignStatementFindingsIn(sql: string): string[] {
  return executableStatementsOf(sql)
    .filter((statement) => !DROP_DEFAULT_STATEMENT.test(statement))
    .map((statement) => `not a drop default of organization_id: ${statement}`);
}

function platformTableFindingsIn(sql: string): string[] {
  const statements = executableStatementsOf(sql).join("\n");
  return M18_PLATFORM_TABLES.filter((table) =>
    new RegExp(`(?<![\\w])${table}(?![\\w])`).test(statements),
  ).map((table) => `platform table ${table} appears`);
}

/** Every reason the text of a `0055` candidate is wrong; empty for the shipped file. Each check names itself. */
function findingsIn(sql: string): string[] {
  const tables = tablesWithDroppedDefaultIn(sql);
  return [
    ...disagreement("M18_TENANT_TABLES", tables, M18_TENANT_TABLES),
    ...disagreement(
      "0051's foreign keys",
      tables,
      organizationForeignKeyTablesOf0051(),
    ),
    ...platformTableFindingsIn(sql),
    ...foreignStatementFindingsIn(sql),
  ];
}

describe("the file follows 0054 without a gap", () => {
  it("is version 55, directly after 0054_enable_row_level_security.sql", () => {
    expect(migrationNamed(FILE_NAME).version).toBe(55);
    expect(
      migrations.find((migration) => migration.version === 54)?.fileName,
    ).toBe("0054_enable_row_level_security.sql");
  });

  it("is refused by the unattended screen, each refusal beginning with its own name in double quotes", () => {
    const refusals = unattendedMigrationRefusals([migrationNamed(FILE_NAME)]);

    expect(refusals.length).toBeGreaterThan(0);
    for (const refusal of refusals) {
      expect(refusal.startsWith(`"${FILE_NAME}" `)).toBe(true);
    }
  });
});

describe(FILE_NAME, () => {
  it("holds 27 statements, each exactly `alter table <t> alter column organization_id drop default`, in M18_TENANT_TABLES' order", () => {
    const statements = executableStatementsOf(rawSql);

    expect(M18_TENANT_TABLES).toHaveLength(27);
    expect(statements).toHaveLength(27);
    expect(statements).toEqual(M18_TENANT_TABLES.map(dropDefaultStatementFor));
  });

  it("names the same 27 tables as M18_TENANT_TABLES and as 0051's organization foreign keys, each once, in both directions and in 0051's order", () => {
    const fromTheForeignKeys = organizationForeignKeyTablesOf0051();
    const droppedIn0055 = tablesWithDroppedDefaultIn(rawSql);

    expect(fromTheForeignKeys).toHaveLength(27);
    expect(disagreement("0051", droppedIn0055, fromTheForeignKeys)).toEqual([]);
    expect(
      disagreement("M18_TENANT_TABLES", droppedIn0055, M18_TENANT_TABLES),
    ).toEqual([]);
    expect(
      disagreement(
        "0051 against M18_TENANT_TABLES",
        fromTheForeignKeys,
        M18_TENANT_TABLES,
      ),
    ).toEqual([]);
    expect(droppedIn0055).toEqual(fromTheForeignKeys);
  });

  it("names no platform table in any statement", () => {
    expect(M18_PLATFORM_TABLES).toEqual([
      "organizations",
      "organization_domains",
      "schema_migrations",
    ]);
    expect(platformTableFindingsIn(rawSql)).toEqual([]);
  });

  it("holds no write to data, no `set default`, no constraint, policy, grant or any statement but the drops", () => {
    for (const statement of executableStatementsOf(rawSql)) {
      expect(statement).not.toMatch(
        /^(?:insert|update|delete|grant|revoke|truncate|create|drop)\b|\bset default\b|\bnot null\b|\bpolicy\b/,
      );
    }
    expect(foreignStatementFindingsIn(rawSql)).toEqual([]);
  });

  it("begins and ends its header as the plan's section 4 says: ADR 0197, the parent plan's section 5.1, attended, frozen once applied", () => {
    const header = rawSql
      .split("\n")
      .filter((line) => line.startsWith("--"))
      .join("\n");

    expect(rawSql.startsWith("-- M18 wave W9, ADR 0197 decision 2.")).toBe(
      true,
    );
    expect(header).toContain("the M18 plan's section 5.1, row 0055");
    expect(header).not.toContain("M18-W9-no-default-plan");
    expect(header).toContain("Attended (ADR 0096 decision 5)");
    expect(header).toContain("The first apply is always the migration runner");
    expect(header).toContain("only break-glass re-enable");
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
  const DESIGNS_LINE =
    "alter table designs alter column organization_id drop default;\n";

  function sabotaged(edit: (sql: string) => string): string {
    const edited = edit(rawSql);
    expect(edited).not.toBe(rawSql);
    return edited;
  }

  it("fixes the line it cuts and the order it relies on, so a changed file layout turns this arm red and not green", () => {
    expect(rawSql).toContain(DESIGNS_LINE);
    expect(rawSql.split(DESIGNS_LINE)).toHaveLength(2);
  });

  it("reports a 26-table file against both lists", () => {
    const withoutDesigns = sabotaged((sql) => sql.replace(DESIGNS_LINE, ""));

    expect(tablesWithDroppedDefaultIn(withoutDesigns)).toHaveLength(26);
    expect(findingsIn(withoutDesigns)).toEqual([
      "M18_TENANT_TABLES: designs is missing from the file",
      "0051's foreign keys: designs is missing from the file",
    ]);
  });

  it("reports a file that adds organization_domains", () => {
    const withPlatformTable = sabotaged(
      (sql) =>
        `${sql}${DESIGNS_LINE.replace("designs", "organization_domains")}`,
    );

    expect(findingsIn(withPlatformTable)).toEqual([
      "M18_TENANT_TABLES: organization_domains is in the file and not in the list",
      "0051's foreign keys: organization_domains is in the file and not in the list",
      "platform table organization_domains appears",
    ]);
  });

  it("reports a `set default 2` added", () => {
    const withSetDefault = sabotaged(
      (sql) => `${sql}${SET_DEFAULT_OF_DESIGNS};\n`,
    );

    expect(findingsIn(withSetDefault)).toEqual([
      `not a drop default of organization_id: ${SET_DEFAULT_OF_DESIGNS}`,
    ]);
  });

  it("reports a `set default 2` that takes the place of a drop, as the statement and as a missing table", () => {
    const swapped = sabotaged((sql) =>
      sql.replace(DESIGNS_LINE, `${SET_DEFAULT_OF_DESIGNS};\n`),
    );

    expect(findingsIn(swapped)).toEqual([
      "M18_TENANT_TABLES: designs is missing from the file",
      "0051's foreign keys: designs is missing from the file",
      `not a drop default of organization_id: ${SET_DEFAULT_OF_DESIGNS}`,
    ]);
  });

  it("reports a write to data added", () => {
    const withUpdate = sabotaged((sql) => `${sql}${UPDATE_OF_DESIGNS};\n`);

    expect(findingsIn(withUpdate)).toEqual([
      `not a drop default of organization_id: ${UPDATE_OF_DESIGNS}`,
    ]);
  });

  it("reports a table named twice", () => {
    const withDesignsTwice = sabotaged((sql) => `${sql}${DESIGNS_LINE}`);

    expect(findingsIn(withDesignsTwice)).toEqual([
      "M18_TENANT_TABLES: designs is named twice",
      "0051's foreign keys: designs is named twice",
    ]);
  });
});
