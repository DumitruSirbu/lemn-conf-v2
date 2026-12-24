import { readMigrationFiles } from "../../src/migration-files.js";
import type { MigrationFile } from "../../src/migration-files.js";
import { executableStatementsOf } from "../../src/migration-safety.js";

export const MIGRATION_0054_FILE_NAME = "0054_enable_row_level_security.sql";

const FORCE_STATEMENT = /^alter table (\w+) force row level security$/;

function migration0054File(): MigrationFile {
  const file = readMigrationFiles().find(
    ({ fileName }) => fileName === MIGRATION_0054_FILE_NAME,
  );
  if (file === undefined)
    throw new Error(`no migration named ${MIGRATION_0054_FILE_NAME}`);
  return file;
}

/** The ledger version `0054` is applied under, as the runner numbers it from the file name. */
export function migration0054Version(): number {
  return migration0054File().version;
}

/** The text of `0054` as the runner reads it from the checkout. */
export function migration0054Sql(): string {
  return migration0054File().sql;
}

/**
 * The tables a migration's text forces row security on, in file order, parsed from its `alter table … force row level
 * security` statements and from nothing else. This is the list the migration actually protects, which a live test
 * compares with the catalogue and with `TENANT_TABLES`, so neither side is derived from the other.
 */
export function tablesForcedBy(sql: string): string[] {
  return executableStatementsOf(sql).flatMap((statement) => {
    const [, table] = FORCE_STATEMENT.exec(statement) ?? [];
    return table === undefined ? [] : [table];
  });
}

export function tablesForcedBy0054(): string[] {
  return tablesForcedBy(migration0054Sql());
}
