import { describe, expect, it } from "vitest";

import { readMigrationFiles } from "../src/migration-files.js";
import type { MigrationFile } from "../src/migration-files.js";
import { executableStatementsOf } from "../src/migration-safety.js";
import {
  CONTRACT_MIGRATION_FILE_NAMES,
  FIRST_CONTRACT_VERSION,
  FOREIGN_KEY_COUNT,
  POSTGRES_NAME_LIMIT,
  REFERENTIAL_ACTION,
  contractStatements,
  droppedConstraintsOf,
  droppedIndexNamesOf,
  promotionsOf,
  uniqueIndexOf,
  uniqueIndexesOfVersions,
} from "./support/m18-contract-migrations.js";
import {
  DROPPED_CONSTRAINT_NAMES,
  PROMOTED_PRIMARY_KEYS,
} from "./support/m18-contract-catalogue.js";
import { M18_TENANT_TABLES } from "./support/m18-tables.js";

/**
 * Migrations `0048` to `0053` read as text, with no database: the contract step of every key family and the foreign
 * keys. The expected statements below are written out by hand and never read from the files they check. What the
 * database does with them is the rehearsal's and the live catalogue test's.
 */
const migrations = readMigrationFiles();

type Step =
  | {
      readonly kind: "drop-constraint";
      readonly table: string;
      readonly name: string;
    }
  | { readonly kind: "drop-index"; readonly name: string }
  | { readonly kind: "set-not-null"; readonly table: string }
  | { readonly kind: "promote"; readonly table: string; readonly index: string }
  | {
      readonly kind: "foreign-key";
      readonly table: string;
      readonly name: string;
      readonly columns: string;
      readonly parent: string;
      readonly parentColumns: string;
      readonly onDelete?: "cascade";
    };

function dropConstraint(table: string, name: string): Step {
  return { kind: "drop-constraint", table, name };
}

function setNotNull(table: string): Step {
  return { kind: "set-not-null", table };
}

function promote(table: string, index: string): Step {
  return { kind: "promote", table, index };
}

function organizationForeignKey(table: string): Step {
  return {
    kind: "foreign-key",
    table,
    name: `${table}_organization_id_fkey`,
    columns: "organization_id",
    parent: "organizations",
    parentColumns: "id",
  };
}

function guardedStatement(table: string, name: string, action: string): string {
  return (
    `do $$ begin if not exists (select 1 from pg_constraint where conname = '${name}' ` +
    `and conrelid = '${table}'::regclass) then ${action}; end if; end $$`
  );
}

/** The statement as `executableStatementsOf` reads it: lower-case, one space between words. */
function statementOf(step: Step): string {
  switch (step.kind) {
    case "drop-constraint":
      return `alter table ${step.table} drop constraint if exists ${step.name}`;
    case "drop-index":
      return `drop index if exists ${step.name}`;
    case "set-not-null":
      return `alter table ${step.table} alter column singleton set not null`;
    case "promote":
      return guardedStatement(
        step.table,
        step.index,
        `alter table ${step.table} add primary key using index ${step.index}`,
      );
    case "foreign-key": {
      const cascade =
        step.onDelete === undefined ? "" : ` on delete ${step.onDelete}`;
      return guardedStatement(
        step.table,
        step.name,
        `alter table ${step.table} add constraint ${step.name} foreign key (${step.columns}) ` +
          `references ${step.parent} (${step.parentColumns})${cascade}`,
      );
    }
  }
}

function composite(
  table: string,
  name: string,
  columns: string,
  parent: string,
  parentColumns: string,
  onDelete?: "cascade",
): Step {
  return {
    kind: "foreign-key",
    table,
    name,
    columns,
    parent,
    parentColumns,
    ...(onDelete === undefined ? {} : { onDelete }),
  };
}

const EXPECTED_FILES: readonly {
  readonly fileName: string;
  readonly steps: readonly Step[];
}[] = [
  {
    fileName: "0048_accounts_keys_contract.sql",
    steps: [dropConstraint("accounts", "accounts_email_normal_form_is_unique")],
  },
  {
    fileName: "0049_price_dashboard_keys_contract.sql",
    steps: [
      dropConstraint("price_book_draft", "price_book_draft_pkey"),
      setNotNull("price_book_draft"),
      promote("price_book_draft", "price_book_draft_organization_unique"),
      dropConstraint(
        "catalogue_availability_head",
        "catalogue_availability_head_pkey",
      ),
      setNotNull("catalogue_availability_head"),
      promote(
        "catalogue_availability_head",
        "catalogue_availability_head_organization_unique",
      ),
      dropConstraint("kitchen_defaults", "kitchen_defaults_pkey"),
      setNotNull("kitchen_defaults"),
      promote("kitchen_defaults", "kitchen_defaults_organization_unique"),
      dropConstraint(
        "price_book_versions",
        "price_book_versions_sequence_number_is_unique",
      ),
      dropConstraint(
        "catalogue_availability_changes",
        "catalogue_availability_changes_pkey",
      ),
      promote(
        "catalogue_availability_changes",
        "catalogue_availability_changes_organization_revision_unique",
      ),
    ],
  },
  {
    fileName: "0050_presets_and_translations_keys_contract.sql",
    steps: [
      { kind: "drop-index", name: "presets_sort_position_unique" },
      dropConstraint(
        "translation_versions",
        "translation_versions_sequence_number_is_unique",
      ),
      dropConstraint("translation_versions", "translation_versions_pkey"),
      promote(
        "translation_versions",
        "translation_versions_organization_id_unique",
      ),
      dropConstraint("translation_draft", "translation_draft_pkey"),
      setNotNull("translation_draft"),
      promote("translation_draft", "translation_draft_organization_unique"),
    ],
  },
  {
    fileName: "0051_organization_foreign_keys.sql",
    steps: [
      ...M18_TENANT_TABLES.map(organizationForeignKey),
      composite(
        "design_share_links",
        "design_share_links_organization_design_fkey",
        "organization_id, design_id",
        "designs",
        "organization_id, id",
        "cascade",
      ),
      dropConstraint("design_share_links", "design_share_links_design_id_fkey"),
      composite(
        "design_thumbnails",
        "design_thumbnails_organization_design_fkey",
        "organization_id, design_id",
        "designs",
        "organization_id, id",
        "cascade",
      ),
      dropConstraint("design_thumbnails", "design_thumbnails_design_id_fkey"),
      composite(
        "account_sessions",
        "account_sessions_organization_account_fkey",
        "organization_id, account_id",
        "accounts",
        "organization_id, id",
        "cascade",
      ),
      dropConstraint("account_sessions", "account_sessions_account_id_fkey"),
      composite(
        "account_email_tokens",
        "account_email_tokens_organization_account_fkey",
        "organization_id, account_id",
        "accounts",
        "organization_id, id",
        "cascade",
      ),
      dropConstraint(
        "account_email_tokens",
        "account_email_tokens_account_id_fkey",
      ),
    ],
  },
  {
    fileName: "0052_contact_and_digest_keys_contract.sql",
    steps: [
      composite(
        "contact_submission_views",
        "contact_submission_views_organization_request_fkey",
        "organization_id, client_request_id",
        "contact_submissions",
        "organization_id, client_request_id",
        "cascade",
      ),
      dropConstraint(
        "contact_submission_views",
        "contact_submission_views_client_request_id_fkey",
      ),
      dropConstraint("contact_submissions", "contact_submissions_pkey"),
      dropConstraint(
        "contact_submissions",
        "contact_submissions_reference_is_unique",
      ),
      promote(
        "contact_submissions",
        "contact_submissions_organization_client_request_id_unique",
      ),
      composite(
        "staff_change_digest_entries",
        "staff_change_digest_entries_organization_day_fkey",
        "organization_id, day_key",
        "staff_change_digest_rounds",
        "organization_id, day_key",
      ),
      dropConstraint(
        "staff_change_digest_entries",
        "staff_change_digest_entries_day_key_fkey",
      ),
      dropConstraint(
        "staff_change_digest_entries",
        "staff_change_digest_entries_pkey",
      ),
      promote(
        "staff_change_digest_entries",
        "staff_change_digest_entries_organization_day_design_unique",
      ),
      dropConstraint(
        "staff_change_digest_rounds",
        "staff_change_digest_rounds_pkey",
      ),
      promote(
        "staff_change_digest_rounds",
        "staff_change_digest_rounds_organization_day_key_unique",
      ),
    ],
  },
  {
    fileName: "0053_csp_keys_contract.sql",
    steps: [
      dropConstraint("csp_reports", "csp_reports_pkey"),
      promote("csp_reports", "csp_reports_organization_slot_unique"),
      dropConstraint("csp_report_cursor", "csp_report_cursor_pkey"),
      setNotNull("csp_report_cursor"),
      promote("csp_report_cursor", "csp_report_cursor_organization_unique"),
    ],
  },
];

/** `on delete` per foreign key, written out: the five composites that keep a cascade, everything else none. */
const CASCADING_FOREIGN_KEYS = [
  "design_share_links_organization_design_fkey",
  "design_thumbnails_organization_design_fkey",
  "account_sessions_organization_account_fkey",
  "account_email_tokens_organization_account_fkey",
  "contact_submission_views_organization_request_fkey",
];

const FOREIGN_KEYS_WITH_NO_ACTION = [
  ...M18_TENANT_TABLES.map((table) => `${table}_organization_id_fkey`),
  "staff_change_digest_entries_organization_day_fkey",
];

function migrationNamed(fileName: string): MigrationFile {
  const found = migrations.find((migration) => migration.fileName === fileName);
  if (found === undefined) throw new Error(`no migration named ${fileName}`);
  return found;
}

function statementsOfFile(fileName: string): string[] {
  return executableStatementsOf(migrationNamed(fileName).sql);
}

const ALL_STATEMENTS = contractStatements();

const FOREIGN_KEY_STATEMENT =
  /add constraint (\S+) foreign key \(([^)]*)\) references (\S+) \(([^)]*)\)( on delete \w+)?;/;

describe("migrations 0048 to 0053 follow 0047 without a gap", () => {
  it("are the next six versions, under the names of the key families they contract", () => {
    expect(
      migrations
        .filter(
          (migration) =>
            migration.version >= FIRST_CONTRACT_VERSION &&
            migration.version <
              FIRST_CONTRACT_VERSION + CONTRACT_MIGRATION_FILE_NAMES.length,
        )
        .map((migration) => [migration.version, migration.fileName]),
    ).toEqual(
      CONTRACT_MIGRATION_FILE_NAMES.map((fileName, position) => [
        FIRST_CONTRACT_VERSION + position,
        fileName,
      ]),
    );
  });

  it("holds exactly the six files this file expects, in the same order as the shared list", () => {
    expect(EXPECTED_FILES.map(({ fileName }) => fileName)).toEqual(
      CONTRACT_MIGRATION_FILE_NAMES,
    );
  });
});

describe("the statement template is itself pinned", () => {
  it("writes a promotion and a foreign key as the files do, so the exact-statement test below is not a tautology", () => {
    expect(
      statementOf(
        promote("kitchen_defaults", "kitchen_defaults_organization_unique"),
      ),
    ).toBe(
      "do $$ begin if not exists (select 1 from pg_constraint where conname = 'kitchen_defaults_organization_unique' " +
        "and conrelid = 'kitchen_defaults'::regclass) then alter table kitchen_defaults add primary key using index " +
        "kitchen_defaults_organization_unique; end if; end $$",
    );
    expect(statementOf(organizationForeignKey("designs"))).toBe(
      "do $$ begin if not exists (select 1 from pg_constraint where conname = 'designs_organization_id_fkey' " +
        "and conrelid = 'designs'::regclass) then alter table designs add constraint designs_organization_id_fkey " +
        "foreign key (organization_id) references organizations (id); end if; end $$",
    );
  });
});

describe.each(EXPECTED_FILES)("$fileName", ({ fileName, steps }) => {
  const migration = migrationNamed(fileName);

  it("holds exactly its plan's statements, in the plan's order, one statement each", () => {
    expect(executableStatementsOf(migration.sql)).toEqual(
      steps.map(statementOf),
    );
  });

  it("ends its header on the line that says it is frozen once applied, comments included", () => {
    const header = migration.sql
      .split("\n")
      .filter((line) => line.startsWith("--"))
      .join("\n");

    expect(migration.sql.startsWith("-- M18 wave W8a, ")).toBe(true);
    expect(
      header
        .trimEnd()
        .endsWith("Frozen once applied anywhere, comments included."),
    ).toBe(true);
    expect(header).toContain("Attended (ADR 0096 decision 5)");
    expect(header).toContain("0048 to 0053");
  });

  it("is free of the words a contract file must not hold anywhere, comments included", () => {
    expect(migration.sql).not.toMatch(
      /\bconcurrently\b|\bcreate table\b|\bnot valid\b/i,
    );
  });
});

describe("pre-M18 code does not tolerate the two files that drop a key it still writes with", () => {
  it.each([
    "0052_contact_and_digest_keys_contract.sql",
    "0053_csp_keys_contract.sql",
  ])("%s says so in its header", (fileName) => {
    expect(migrationNamed(fileName).sql).toContain(
      "Pre-M18 code does not tolerate it",
    );
  });
});

describe("every statement is re-runnable (ADR 0042 decision 4)", () => {
  const DROP_CONSTRAINT = /^alter table \S+ drop constraint if exists \S+$/;
  const DROP_INDEX = /^drop index if exists \S+$/;
  const SET_NOT_NULL = /^alter table \S+ alter column singleton set not null$/;
  const GUARDED_ADD =
    /^do \$\$ begin if not exists \(select 1 from pg_constraint where conname = '(\S+)' and conrelid = '(\S+)'::regclass\) then alter table (\S+) add (?:constraint (\S+) foreign key \([^)]*\) references \S+ \([^)]*\)(?: on delete \w+)?|primary key using index (\S+)); end if; end \$\$$/;

  it("is a drop with `if exists`, a `set not null`, or an add inside one `do` block, and nothing else", () => {
    for (const statement of ALL_STATEMENTS) {
      const isRerunnable =
        DROP_CONSTRAINT.test(statement) ||
        DROP_INDEX.test(statement) ||
        SET_NOT_NULL.test(statement) ||
        GUARDED_ADD.test(statement);
      expect(isRerunnable, statement).toBe(true);
    }
  });

  it("guards each add on its own constraint's name and on the table it alters, never on the name alone", () => {
    const adds = ALL_STATEMENTS.filter((statement) =>
      statement.startsWith("do $$"),
    );

    expect(adds).toHaveLength(FOREIGN_KEY_COUNT + PROMOTED_PRIMARY_KEYS.length);
    for (const statement of adds) {
      const match = GUARDED_ADD.exec(statement);
      expect(match, statement).not.toBeNull();
      const [
        ,
        guardedName,
        guardedTable,
        alteredTable,
        addedForeignKey,
        usedIndex,
      ] = match ?? [];
      expect(guardedName, statement).toBeTruthy();
      expect(guardedName, statement).toBe(addedForeignKey ?? usedIndex);
      expect(guardedTable, statement).toBe(alteredTable);
    }
  });

  it("adds a key only inside a guard: no bare `add constraint`, `add primary key` or `foreign key`", () => {
    const outsideGuards = ALL_STATEMENTS.filter(
      (statement) => !statement.startsWith("do $$"),
    );

    expect(outsideGuards.length).toBeGreaterThan(0);
    for (const statement of outsideGuards) {
      expect(statement).not.toMatch(/\badd\b|\bforeign key\b|\breferences\b/);
    }
  });

  it("never drops a name that it also adds or promotes, so a second run cannot drop the key the first run made", () => {
    const dropped = new Set(
      ALL_STATEMENTS.flatMap((statement) =>
        [
          ...statement.matchAll(/drop (?:constraint|index) if exists (\S+)/g),
        ].map((match) => match[1]),
      ),
    );
    const made = ALL_STATEMENTS.flatMap((statement) =>
      [...statement.matchAll(/conname = '([^']*)'/g)].map(
        (match) => match[1] ?? "",
      ),
    );

    expect(dropped.size).toBeGreaterThan(0);
    expect(made.length).toBeGreaterThan(0);
    for (const name of made) {
      expect(dropped.has(name), name).toBe(false);
    }
  });
});

describe("every name is within Postgres's 63-character limit, which would otherwise truncate it silently", () => {
  const NAME_PATTERNS = [
    /conname = '([^']*)'/g,
    /drop (?:constraint|index) if exists (\S+)/g,
    /using index (\S+);/g,
    /add constraint (\S+) /g,
  ];

  function namesIn(statements: readonly string[]): string[] {
    return statements.flatMap((statement) =>
      NAME_PATTERNS.flatMap((pattern) =>
        [...statement.matchAll(pattern)].map((match) => match[1] ?? ""),
      ),
    );
  }

  it("holds for every constraint and index the six files add, drop, promote or guard on, and for the longest of them", () => {
    const names = namesIn(ALL_STATEMENTS);
    const longest = Math.max(...names.map((name) => name.length));

    expect(names.length).toBeGreaterThan(100);
    for (const name of names) {
      expect(name.length, name).toBeLessThanOrEqual(POSTGRES_NAME_LIMIT);
    }
    expect(longest).toBeLessThanOrEqual(POSTGRES_NAME_LIMIT);
    expect(longest).toBeGreaterThanOrEqual(51);
  });

  it("is a control: the extractor flags a name of 64 characters", () => {
    const tooLong = "a".repeat(POSTGRES_NAME_LIMIT + 1);

    expect(
      namesIn([`alter table t drop constraint if exists ${tooLong}`]).some(
        (name) => name.length > POSTGRES_NAME_LIMIT,
      ),
    ).toBe(true);
  });
});

describe("on delete, per foreign key", () => {
  const foreignKeyStatements = ALL_STATEMENTS.filter((statement) =>
    statement.includes("foreign key"),
  );
  const actionByName = new Map(
    foreignKeyStatements.map((statement) => {
      const [, name = "", , , , clause = ""] =
        FOREIGN_KEY_STATEMENT.exec(statement) ?? [];
      return [name, clause.trim()] as const;
    }),
  );

  it("has no foreign key but the 33 the plan lists: 27 to the organizations, four composites in 0051, two in 0052", () => {
    expect(foreignKeyStatements).toHaveLength(FOREIGN_KEY_COUNT);
    expect([...actionByName.keys()].sort()).toEqual(
      [...CASCADING_FOREIGN_KEYS, ...FOREIGN_KEYS_WITH_NO_ACTION].sort(),
    );
  });

  it("cascades on the five composites that cascaded before", () => {
    for (const name of CASCADING_FOREIGN_KEYS) {
      expect(actionByName.get(name), name).toBe("on delete cascade");
    }
  });

  it("states no action on any key to the organizations and on the digest entries' composite, which fall back to no action", () => {
    for (const name of FOREIGN_KEYS_WITH_NO_ACTION) {
      expect(actionByName.get(name), name).toBe("");
    }
  });

  it("points every organization key at `organizations (id)` and every composite at its parent's unique index columns, `organization_id` first on both sides", () => {
    for (const statement of foreignKeyStatements) {
      const [, name = "", columns = "", parent = "", parentColumns = ""] =
        FOREIGN_KEY_STATEMENT.exec(statement) ?? [];
      if (name.endsWith("_organization_id_fkey")) {
        expect([columns, parent, parentColumns], name).toEqual([
          "organization_id",
          "organizations",
          "id",
        ]);
      } else {
        expect(columns.startsWith("organization_id, "), name).toBe(true);
        expect(parentColumns.startsWith("organization_id, "), name).toBe(true);
        expect(parentColumns.split(", ").length, name).toBe(
          columns.split(", ").length,
        );
      }
    }
  });

  it("gives one organization key to each of the 27 tenant tables and none to `organization_domains`", () => {
    const statementsOf0051 = statementsOfFile(
      "0051_organization_foreign_keys.sql",
    );
    const organizationKeys = statementsOf0051.filter((statement) =>
      statement.includes("references organizations (id)"),
    );

    expect(M18_TENANT_TABLES).toHaveLength(27);
    expect(organizationKeys).toHaveLength(27);
    expect(organizationKeys.join("\n")).not.toContain("organization_domains");
  });
});

describe("the W8a-1 bans", () => {
  it("has no statement that begins with insert, update, delete, grant, revoke or truncate", () => {
    expect(ALL_STATEMENTS.length).toBeGreaterThan(0);
    for (const statement of ALL_STATEMENTS) {
      expect(statement).not.toMatch(
        /^(?:insert|update|delete|grant|revoke|truncate)\b/,
      );
    }
  });

  it("holds no `delete` and no `update` once an `on delete <action>` clause is removed", () => {
    for (const statement of ALL_STATEMENTS) {
      expect(statement.replace(REFERENTIAL_ACTION, " "), statement).not.toMatch(
        /\bdelete\b|\bupdate\b/,
      );
    }
  });

  it("is a control: the strip leaves a `delete from` in place and ignores a cascade", () => {
    expect(
      "references t (id) on delete cascade".replace(REFERENTIAL_ACTION, " "),
    ).not.toMatch(/\bdelete\b/);
    expect("delete from t where true".replace(REFERENTIAL_ACTION, " ")).toMatch(
      /\bdelete\b/,
    );
  });

  it("holds no `concurrently`, `create table` or `not valid` in any statement", () => {
    for (const statement of ALL_STATEMENTS) {
      expect(statement).not.toMatch(
        /\bconcurrently\b|\bcreate table\b|\bnot valid\b/,
      );
    }
  });
});

describe("every key the files drop or promote is one that an earlier migration made", () => {
  const earlier = migrations.filter(
    (migration) => migration.version < FIRST_CONTRACT_VERSION,
  );
  const earlierStatements = earlier.flatMap((migration) =>
    executableStatementsOf(migration.sql).map((statement) => ({
      version: migration.version,
      statement,
    })),
  );

  it("promotes only a plain unique index over its own table that 0042 to 0047 created, with no predicate, which Postgres would refuse", () => {
    const promoted = promotionsOf(ALL_STATEMENTS);

    expect(promoted).toHaveLength(PROMOTED_PRIMARY_KEYS.length);
    for (const { table, index } of promoted) {
      const creating = earlierStatements.filter(
        ({ version, statement }) =>
          version >= 42 &&
          statement.startsWith(
            `create unique index if not exists ${index} on ${table} (`,
          ),
      );
      expect(creating, index).toHaveLength(1);
      expect(creating[0]?.statement, index).not.toMatch(/\bwhere\b/);
    }
  });

  function creationOf(table: string): string {
    const creation = earlierStatements.find(({ statement }) =>
      statement.startsWith(`create table if not exists ${table} (`),
    );
    expect(creation, table).toBeDefined();
    return creation?.statement ?? "";
  }

  it("drops a constraint only where an earlier migration declared one by that name on that table, or made the table with an unnamed key on that column", () => {
    const explicitlyNamed = [
      "accounts_email_normal_form_is_unique",
      "price_book_versions_sequence_number_is_unique",
      "translation_versions_sequence_number_is_unique",
      "contact_submissions_reference_is_unique",
      "staff_change_digest_entries_pkey",
      "design_thumbnails_design_id_fkey",
    ];
    const drops = droppedConstraintsOf(ALL_STATEMENTS);
    const unnamedKinds = { primaryKey: 0, foreignKey: 0, named: 0 };

    for (const { table, name } of drops) {
      const creation = creationOf(table);
      if (explicitlyNamed.includes(name)) {
        unnamedKinds.named += 1;
        expect(creation, name).toMatch(new RegExp(`\\bconstraint ${name}\\b`));
      } else if (name === `${table}_pkey`) {
        unnamedKinds.primaryKey += 1;
        expect(creation, name).toContain("primary key");
        expect(creation, name).not.toMatch(
          new RegExp(`\\bconstraint ${name}\\b`),
        );
      } else {
        unnamedKinds.foreignKey += 1;
        const column = name.slice(`${table}_`.length, -"_fkey".length);
        expect(
          name.startsWith(`${table}_`) && name.endsWith("_fkey"),
          name,
        ).toBe(true);
        expect(creation, name).toMatch(
          new RegExp(`\\b${column} text not null references \\w+ \\(`),
        );
      }
    }

    expect(drops).toHaveLength(DROPPED_CONSTRAINT_NAMES.length);
    expect(unnamedKinds.named).toBe(explicitlyNamed.length);
    expect(unnamedKinds.primaryKey).toBeGreaterThan(0);
    expect(unnamedKinds.foreignKey).toBeGreaterThan(0);
  });

  it("drops the one global sort-position index that 0031 created, with the predicate 0047's partial index repeats", () => {
    const droppedNames = droppedIndexNamesOf(ALL_STATEMENTS);
    expect(droppedNames).toHaveLength(1);

    const created = earlierStatements
      .filter(
        ({ version, statement }) =>
          version === 31 && statement.startsWith("create unique index"),
      )
      .map(({ statement }) => uniqueIndexOf(statement))
      .filter(({ name }) => droppedNames.includes(name));
    const [repeated] = uniqueIndexesOfVersions(47, 47).filter(
      ({ table }) => table === "presets",
    );

    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      table: "presets",
      columns: ["sort_position"],
    });
    expect(created[0]?.predicate).toBeDefined();
    expect(repeated?.predicate).toBe(created[0]?.predicate);
  });
});
