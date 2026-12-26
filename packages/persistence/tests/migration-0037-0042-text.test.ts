import { describe, expect, it } from "vitest";

import { readMigrationFiles } from "../src/migration-files.js";
import type { MigrationFile } from "../src/migration-files.js";
import { executableStatementsOf } from "../src/migration-safety.js";
import {
  M18_PLATFORM_TABLES,
  M18_TENANT_TABLES,
  M18_TENANT_TABLES_BY_FAMILY,
} from "./support/m18-tables.js";

/**
 * Migrations `0037` to `0042` read as text, with no database: each one's statements, the screen's verdict, and which
 * tables between them receive `organization_id`. What the database does with them is `qa-m18-w1-organization-tables.adversarial.test.ts`'s.
 */
const migrations = readMigrationFiles();

const COLUMN_STATEMENT =
  /^alter table (?<table>[a-z_]+) add column if not exists organization_id bigint not null default 2$/;

const EXPECTED_COLUMN_MIGRATIONS: readonly {
  readonly fileName: string;
  readonly tables: readonly string[];
}[] = [
  {
    fileName: "0037_add_organization_to_designs.sql",
    tables: M18_TENANT_TABLES_BY_FAMILY.designs,
  },
  {
    fileName: "0038_add_organization_to_accounts.sql",
    tables: M18_TENANT_TABLES_BY_FAMILY.accounts,
  },
  {
    fileName: "0039_add_organization_to_contact_and_staff.sql",
    tables: M18_TENANT_TABLES_BY_FAMILY.contactAndStaff,
  },
  {
    fileName: "0040_add_organization_to_price_dashboard.sql",
    tables: M18_TENANT_TABLES_BY_FAMILY.priceDashboard,
  },
  {
    fileName: "0041_add_organization_to_presets_and_translations.sql",
    tables: M18_TENANT_TABLES_BY_FAMILY.presetsAndTranslations,
  },
  {
    fileName: "0042_add_organization_to_telemetry.sql",
    tables: M18_TENANT_TABLES_BY_FAMILY.telemetry,
  },
];

function migrationNamed(fileName: string): MigrationFile {
  const found = migrations.find((migration) => migration.fileName === fileName);
  if (found === undefined) throw new Error(`no migration named ${fileName}`);
  return found;
}

function columnStatementsOf(migration: MigrationFile): string[] {
  return executableStatementsOf(migration.sql).filter((statement) =>
    statement.startsWith("alter table "),
  );
}

function tablesGivenAColumnBy(migration: MigrationFile): string[] {
  return columnStatementsOf(migration).map(
    (statement) => COLUMN_STATEMENT.exec(statement)?.groups?.["table"] ?? "",
  );
}

function everyTableCreatedBefore0036(): string[] {
  return migrations
    .filter((migration) => migration.version < 36)
    .flatMap((migration) =>
      executableStatementsOf(migration.sql).flatMap((statement) => {
        const created = /^create table if not exists (?<table>[a-z_]+) /.exec(
          statement,
        )?.groups?.["table"];
        return created === undefined ? [] : [created];
      }),
    );
}

describe("migrations 0037 to 0042 follow 0036 without a gap", () => {
  it("are the next six versions, under the names of what they extend", () => {
    expect(
      migrations
        .filter((migration) => migration.version >= 37)
        .slice(0, 6)
        .map((migration) => [migration.version, migration.fileName]),
    ).toEqual(
      EXPECTED_COLUMN_MIGRATIONS.map(({ fileName }, index) => [
        37 + index,
        fileName,
      ]),
    );
  });
});

describe.each(EXPECTED_COLUMN_MIGRATIONS)(
  "$fileName",
  ({ fileName, tables }) => {
    const migration = migrationNamed(fileName);

    it("adds organization_id bigint not null default 2 to its tables, in the plan's order, one statement each", () => {
      expect(tablesGivenAColumnBy(migration)).toEqual(tables);
      for (const statement of columnStatementsOf(migration)) {
        expect(statement).toMatch(COLUMN_STATEMENT);
      }
    });

    it("is a column or an index and nothing else: no foreign key, check, grant, drop, update or delete", () => {
      const statements = executableStatementsOf(migration.sql);

      for (const statement of statements) {
        expect(statement).toMatch(
          /^(?:alter table [a-z_]+ add column if not exists organization_id |create unique index if not exists )/,
        );
      }
      expect(statements.join("\n")).not.toMatch(
        /\b(?:references|foreign|check|grant|drop|update|delete|truncate)\b/,
      );
    });
  },
);

describe("0042's keys", () => {
  const statements = executableStatementsOf(
    migrationNamed("0042_add_organization_to_telemetry.sql").sql,
  );

  it("adds a per-organization unique index beside each old key, as an index so that a later contract can promote it", () => {
    expect(statements).toContain(
      "create unique index if not exists csp_reports_organization_slot_unique on csp_reports (organization_id, slot)",
    );
    expect(statements).toContain(
      "create unique index if not exists csp_report_cursor_organization_unique on csp_report_cursor (organization_id)",
    );
  });

  it("adds no index to rate_limit_counters, whose key is per organization by digest", () => {
    expect(statements.join("\n")).not.toMatch(/\bon rate_limit_counters\b/);
  });

  it("names its indexes within Postgres's 63-character limit", () => {
    for (const statement of statements) {
      const name = /^create unique index if not exists (?<name>[a-z_]+) /.exec(
        statement,
      )?.groups?.["name"];
      if (name !== undefined) expect(name.length).toBeLessThanOrEqual(63);
    }
  });
});

describe("the tenant tables, in both directions", () => {
  const tablesGivenAColumn = EXPECTED_COLUMN_MIGRATIONS.flatMap(
    ({ fileName }) => tablesGivenAColumnBy(migrationNamed(fileName)),
  );

  it("are the 27 tables the plan's section 3 lists", () => {
    expect(tablesGivenAColumn).toHaveLength(27);
    expect([...tablesGivenAColumn].sort()).toEqual(
      [...M18_TENANT_TABLES].sort(),
    );
  });

  it("every table created before 0036 receives the column exactly once, except the runner's ledger, which no migration creates", () => {
    expect([...tablesGivenAColumn].sort()).toEqual(
      [...everyTableCreatedBefore0036()].sort(),
    );
  });

  it("no platform table receives it, and 0036 creates exactly the platform tables a migration makes", () => {
    for (const table of M18_PLATFORM_TABLES) {
      expect(tablesGivenAColumn).not.toContain(table);
    }
    expect(
      executableStatementsOf(
        migrationNamed("0036_create_organizations.sql").sql,
      )
        .filter((statement) => statement.startsWith("create table"))
        .map((statement) => /exists ([a-z_]+)/.exec(statement)?.[1]),
    ).toEqual(M18_PLATFORM_TABLES.slice(0, 2));
  });
});
