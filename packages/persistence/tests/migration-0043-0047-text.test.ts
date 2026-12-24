import { describe, expect, it } from "vitest";

import { readMigrationFiles } from "../src/migration-files.js";
import type { MigrationFile } from "../src/migration-files.js";
import {
  executableStatementsOf,
  unattendedMigrationRefusals,
} from "../src/migration-safety.js";
import {
  POSTGRES_NAME_LIMIT,
  uniqueIndexOf,
  uniqueIndexesOfVersions,
} from "./support/m18-contract-migrations.js";
import type { UniqueIndex } from "./support/m18-contract-migrations.js";

/**
 * Migrations `0043` to `0047` read as text, with no database: the expand indexes of each key family, why each is
 * implied by a key that already exists, and the shape the later contract and foreign keys need. What the database does
 * with them is the live catalogue test's (`qa-m18-w1-organization-tables.adversarial.test.ts`).
 */
const migrations = readMigrationFiles();

const PRESETS_PREDICATE = "where sort_position is not null";

interface OldKey {
  /** The earlier migration that created the key. */
  readonly version: number;
  /** Its text as `executableStatementsOf` reads it (lower-case, one space). */
  readonly text: string;
  /** The columns the old key is unique over: a subset of the new index's, which is what makes the new one implied. */
  readonly columns: readonly string[];
}

interface ExpandIndex {
  readonly name: string;
  readonly table: string;
  readonly columns: readonly string[];
  readonly predicate?: string;
  readonly oldKey: OldKey;
}

const SINGLETON_KEY = "singleton boolean primary key";

const EXPECTED_EXPANDS: readonly {
  readonly fileName: string;
  readonly indexes: readonly ExpandIndex[];
}[] = [
  {
    fileName: "0043_designs_keys_expand.sql",
    indexes: [
      {
        name: "designs_organization_id_unique",
        table: "designs",
        columns: ["organization_id", "id"],
        oldKey: { version: 1, text: "id text primary key", columns: ["id"] },
      },
    ],
  },
  {
    fileName: "0044_accounts_keys_expand.sql",
    indexes: [
      {
        name: "accounts_organization_email_normal_form_unique",
        table: "accounts",
        columns: ["organization_id", "email_normal_form"],
        oldKey: {
          version: 12,
          text: "accounts_email_normal_form_is_unique unique",
          columns: ["email_normal_form"],
        },
      },
      {
        name: "accounts_organization_id_unique",
        table: "accounts",
        columns: ["organization_id", "id"],
        oldKey: { version: 12, text: "id text primary key", columns: ["id"] },
      },
    ],
  },
  {
    fileName: "0045_contact_and_digest_keys_expand.sql",
    indexes: [
      {
        name: "contact_submissions_organization_client_request_id_unique",
        table: "contact_submissions",
        columns: ["organization_id", "client_request_id"],
        oldKey: {
          version: 8,
          text: "client_request_id text primary key",
          columns: ["client_request_id"],
        },
      },
      {
        name: "contact_submissions_organization_reference_unique",
        table: "contact_submissions",
        columns: ["organization_id", "reference"],
        oldKey: {
          version: 8,
          text: "contact_submissions_reference_is_unique unique",
          columns: ["reference"],
        },
      },
      {
        name: "staff_change_digest_rounds_organization_day_key_unique",
        table: "staff_change_digest_rounds",
        columns: ["organization_id", "day_key"],
        oldKey: {
          version: 27,
          text: "day_key text primary key",
          columns: ["day_key"],
        },
      },
      {
        name: "staff_change_digest_entries_organization_day_design_unique",
        table: "staff_change_digest_entries",
        columns: ["organization_id", "day_key", "design_id"],
        oldKey: {
          version: 27,
          text: "staff_change_digest_entries_pkey primary key (day_key, design_id)",
          columns: ["day_key", "design_id"],
        },
      },
    ],
  },
  {
    fileName: "0046_price_dashboard_keys_expand.sql",
    indexes: [
      {
        name: "price_book_draft_organization_unique",
        table: "price_book_draft",
        columns: ["organization_id"],
        oldKey: { version: 24, text: SINGLETON_KEY, columns: [] },
      },
      {
        name: "catalogue_availability_head_organization_unique",
        table: "catalogue_availability_head",
        columns: ["organization_id"],
        oldKey: { version: 25, text: SINGLETON_KEY, columns: [] },
      },
      {
        name: "kitchen_defaults_organization_unique",
        table: "kitchen_defaults",
        columns: ["organization_id"],
        oldKey: { version: 29, text: SINGLETON_KEY, columns: [] },
      },
      {
        name: "price_book_versions_organization_sequence_number_unique",
        table: "price_book_versions",
        columns: ["organization_id", "sequence_number"],
        oldKey: {
          version: 23,
          text: "price_book_versions_sequence_number_is_unique unique",
          columns: ["sequence_number"],
        },
      },
      {
        name: "catalogue_availability_changes_organization_revision_unique",
        table: "catalogue_availability_changes",
        columns: ["organization_id", "revision"],
        oldKey: {
          version: 25,
          text: "revision bigint primary key",
          columns: ["revision"],
        },
      },
    ],
  },
  {
    fileName: "0047_presets_and_translations_keys_expand.sql",
    indexes: [
      {
        name: "presets_organization_sort_position_unique",
        table: "presets",
        columns: ["organization_id", "sort_position"],
        predicate: PRESETS_PREDICATE,
        oldKey: {
          version: 31,
          text: `create unique index if not exists presets_sort_position_unique on presets (sort_position) ${PRESETS_PREDICATE}`,
          columns: ["sort_position"],
        },
      },
      {
        name: "translation_versions_organization_sequence_number_unique",
        table: "translation_versions",
        columns: ["organization_id", "sequence_number"],
        oldKey: {
          version: 34,
          text: "translation_versions_sequence_number_is_unique unique",
          columns: ["sequence_number"],
        },
      },
      {
        name: "translation_versions_organization_id_unique",
        table: "translation_versions",
        columns: ["organization_id", "id"],
        oldKey: { version: 34, text: "id text primary key", columns: ["id"] },
      },
      {
        name: "translation_draft_organization_unique",
        table: "translation_draft",
        columns: ["organization_id"],
        oldKey: { version: 35, text: SINGLETON_KEY, columns: [] },
      },
    ],
  },
];

const ALL_EXPANDS = EXPECTED_EXPANDS.flatMap(({ indexes }) => indexes);

/** What migrations 0043 to 0047 create, read off their executable statements and not off the plan table above. */
const WRITTEN_INDEXES: readonly UniqueIndex[] = migrations
  .filter((migration) => migration.version >= 43 && migration.version <= 47)
  .flatMap((migration) => executableStatementsOf(migration.sql))
  .map(uniqueIndexOf);

function migrationNamed(fileName: string): MigrationFile {
  const found = migrations.find((migration) => migration.fileName === fileName);
  if (found === undefined) throw new Error(`no migration named ${fileName}`);
  return found;
}

function statementTextOfVersion(version: number): string {
  const found = migrations.find((migration) => migration.version === version);
  if (found === undefined) throw new Error(`no migration ${String(version)}`);
  return executableStatementsOf(found.sql).join(" ");
}

function expectedStatementOf(index: ExpandIndex): string {
  const head = `create unique index if not exists ${index.name} on ${index.table} (${index.columns.join(", ")})`;
  return index.predicate === undefined ? head : `${head} ${index.predicate}`;
}

describe("migrations 0043 to 0047 follow 0042 without a gap", () => {
  it("are the next five versions, under the names of the key families they expand", () => {
    expect(
      migrations
        .filter(
          (migration) => migration.version >= 43 && migration.version <= 47,
        )
        .map((migration) => [migration.version, migration.fileName]),
    ).toEqual(
      EXPECTED_EXPANDS.map(({ fileName }, position) => [
        43 + position,
        fileName,
      ]),
    );
  });
});

describe.each(EXPECTED_EXPANDS)("$fileName", ({ fileName, indexes }) => {
  const migration = migrationNamed(fileName);
  const statements = executableStatementsOf(migration.sql);

  it("holds exactly its plan's unique indexes, in the plan's order, one statement each", () => {
    expect(statements).toEqual(indexes.map(expectedStatementOf));
  });

  it("is an unattended-safe `create unique index if not exists` and nothing else: no constraint, foreign key, check, grant, drop, update or delete", () => {
    expect(unattendedMigrationRefusals([migration])).toEqual([]);
    for (const statement of statements) {
      expect(statement).toMatch(/^create unique index if not exists /);
    }
    expect(statements.join("\n")).not.toMatch(
      /\b(?:constraint|references|foreign|check|grant|drop|update|delete|truncate|concurrently)\b/,
    );
  });
});

describe("every expand index", () => {
  it("is 16 in all, each on a different name", () => {
    expect(WRITTEN_INDEXES).toHaveLength(16);
    expect(new Set(WRITTEN_INDEXES.map(({ name }) => name)).size).toBe(16);
  });

  it("leads with organization_id, and is unconditional except the presets' one", () => {
    for (const index of WRITTEN_INDEXES) {
      expect(index.columns[0], index.name).toBe("organization_id");
      expect(index.predicate !== undefined, index.name).toBe(
        index.table === "presets",
      );
    }
  });

  it("is named within Postgres's 63-character limit, which would otherwise truncate it and break the contract's reference to it", () => {
    for (const { name } of WRITTEN_INDEXES) {
      expect(name.length, name).toBeLessThanOrEqual(POSTGRES_NAME_LIMIT);
    }
  });

  it("takes a name no earlier migration already uses, so `if not exists` cannot silently skip it", () => {
    const earlierText = migrations
      .filter((migration) => migration.version < 43)
      .map((migration) => migration.sql)
      .join("\n");
    for (const { name } of ALL_EXPANDS) {
      expect(earlierText, name).not.toContain(name);
    }
  });
});

describe("why no existing row can violate an expand index: an old key it is implied by already exists", () => {
  it.each(ALL_EXPANDS.map((index) => [index.name, index] as const))(
    "%s sits beside an old key over a subset of its columns",
    (_name, index) => {
      expect(statementTextOfVersion(index.oldKey.version)).toContain(
        index.oldKey.text,
      );
      for (const column of index.oldKey.columns) {
        expect(index.columns).toContain(column);
      }
    },
  );

  it("is, for the presets, the same predicate as the old index, so the new one covers exactly the rows the old one does", () => {
    const [written] = WRITTEN_INDEXES.filter(
      ({ table }) => table === "presets",
    );
    const [old] = uniqueIndexesOfVersions(31, 31).filter(
      ({ table, columns }) =>
        table === "presets" && columns.join() === "sort_position",
    );

    expect(old?.predicate).toBeDefined();
    expect(written?.predicate).toBe(old?.predicate);
  });

  it("is, for each singleton, unique on organization_id alone, which the singleton primary key implies by allowing one row", () => {
    const singletonTables = ALL_EXPANDS.filter(
      ({ oldKey }) => oldKey.text === SINGLETON_KEY,
    ).map(({ table }) => table);
    const singletons = WRITTEN_INDEXES.filter(({ table }) =>
      singletonTables.includes(table),
    );

    expect(singletons.map(({ table }) => table)).toEqual([
      "price_book_draft",
      "catalogue_availability_head",
      "kitchen_defaults",
      "translation_draft",
    ]);
    for (const singleton of singletons) {
      expect(singleton.columns, singleton.name).toEqual(["organization_id"]);
    }
  });
});
