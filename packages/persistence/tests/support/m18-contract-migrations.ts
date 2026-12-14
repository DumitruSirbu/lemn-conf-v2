import { readMigrationFiles } from "../../src/migration-files.js";
import { executableStatementsOf } from "../../src/migration-safety.js";

/** The statements of the six contract files, as the unattended screen reads them: lower-case, one space. */

export const POSTGRES_NAME_LIMIT = 63;

export const FIRST_CONTRACT_VERSION = 48;

/** The six contract files, in order, written out and not read from the directory. */
export const CONTRACT_MIGRATION_FILE_NAMES: readonly string[] = [
  "0048_accounts_keys_contract.sql",
  "0049_price_dashboard_keys_contract.sql",
  "0050_presets_and_translations_keys_contract.sql",
  "0051_organization_foreign_keys.sql",
  "0052_contact_and_digest_keys_contract.sql",
  "0053_csp_keys_contract.sql",
];

/** What the six files do, counted once: `drop constraint`, `drop index`, promotions to a primary key, and added foreign keys. */
export const DROPPED_CONSTRAINT_COUNT = 21;
export const DROPPED_INDEX_COUNT = 1;
export const PROMOTION_COUNT = 11;
/** 27 to the organizations, four composites in 0051, two in 0052. */
export const FOREIGN_KEY_COUNT = 33;

/** An `on delete <action>` clause: referential, so not a row rewrite. Global: use it with `replace`, never `test`. */
export const REFERENTIAL_ACTION =
  /\bon delete (?:cascade|restrict|no action|set null|set default)\b/g;

const DROP_CONSTRAINT = /alter table (\S+) drop constraint if exists (\S+)/g;
const DROP_INDEX = /drop index if exists (\S+)/g;
const PROMOTION = /alter table (\S+) add primary key using index (\S+);/g;
const ADD_FOREIGN_KEY = /add constraint (\S+) foreign key/g;

export function contractStatements(): string[] {
  const files = readMigrationFiles();
  return CONTRACT_MIGRATION_FILE_NAMES.flatMap((fileName) => {
    const file = files.find((candidate) => candidate.fileName === fileName);
    if (file === undefined) throw new Error(`no migration named ${fileName}`);
    return executableStatementsOf(file.sql);
  });
}

export function droppedConstraintsOf(
  statements: readonly string[],
): { table: string; name: string }[] {
  return statements.flatMap((statement) =>
    [...statement.matchAll(DROP_CONSTRAINT)].map((match) => ({
      table: match[1] ?? "",
      name: match[2] ?? "",
    })),
  );
}

export function droppedIndexNamesOf(statements: readonly string[]): string[] {
  return statements.flatMap((statement) =>
    [...statement.matchAll(DROP_INDEX)].map((match) => match[1] ?? ""),
  );
}

export function promotionsOf(
  statements: readonly string[],
): { table: string; index: string }[] {
  return statements.flatMap((statement) =>
    [...statement.matchAll(PROMOTION)].map((match) => ({
      table: match[1] ?? "",
      index: match[2] ?? "",
    })),
  );
}

export function addedForeignKeyNamesOf(
  statements: readonly string[],
): string[] {
  return statements.flatMap((statement) =>
    [...statement.matchAll(ADD_FOREIGN_KEY)].map((match) => match[1] ?? ""),
  );
}
