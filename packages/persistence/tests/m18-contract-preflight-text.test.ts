import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { readMigrationFiles } from "../src/migration-files.js";
import { executableStatementsOf } from "../src/migration-safety.js";
import {
  FIRST_CONTRACT_VERSION,
  FOREIGN_KEY_COUNT,
  POSTGRES_NAME_LIMIT,
  addedForeignKeyNamesOf,
  contractStatements,
  droppedConstraintsOf,
  droppedIndexNamesOf,
  promotionsOf,
} from "./support/m18-contract-migrations.js";
import {
  DROPPED_CONSTRAINT_NAMES,
  DROPPED_INDEX_NAMES,
  PROMOTED_PRIMARY_KEYS,
} from "./support/m18-contract-catalogue.js";
import { M18_TENANT_TABLES } from "./support/m18-tables.js";

/**
 * The pre-flight query for migrations `0048` to `0053`, read as text with no database: that it is two `select`
 * statements and nothing else, that its name check lists every name the files drop or promote, and that its violation
 * counts cover exactly the foreign keys the files add. What the counts read from real rows is the rehearsal's.
 */
const PREFLIGHT = readFileSync(
  new URL("../../../docs/runbooks/m18-contract-preflight.sql", import.meta.url),
  "utf8",
);
const [NAME_CHECK = "", VIOLATION_COUNTS = "", ...EXTRA_STATEMENTS] =
  executableStatementsOf(PREFLIGHT);

/** `new constraint` rows must be absent, the others present; `partial index` rows must carry a predicate. */
type Kind = "constraint" | "index" | "partial index" | "new constraint";

interface NameCheckRow {
  readonly migrationFile: string;
  readonly kind: Kind;
  readonly table: string;
  readonly name: string;
}

function row(
  migrationFile: string,
  kind: Kind,
  table: string,
  name: string,
): NameCheckRow {
  return { migrationFile, kind, table, name };
}

/** Every constraint and index the six files drop, promote or point a foreign key at, written out by hand. */
const KEY_NAME_CHECKS: readonly NameCheckRow[] = [
  row("0048", "constraint", "accounts", "accounts_email_normal_form_is_unique"),
  row(
    "0048",
    "index",
    "accounts",
    "accounts_organization_email_normal_form_unique",
  ),
  row("0049", "constraint", "price_book_draft", "price_book_draft_pkey"),
  row(
    "0049",
    "index",
    "price_book_draft",
    "price_book_draft_organization_unique",
  ),
  row(
    "0049",
    "constraint",
    "catalogue_availability_head",
    "catalogue_availability_head_pkey",
  ),
  row(
    "0049",
    "index",
    "catalogue_availability_head",
    "catalogue_availability_head_organization_unique",
  ),
  row("0049", "constraint", "kitchen_defaults", "kitchen_defaults_pkey"),
  row(
    "0049",
    "index",
    "kitchen_defaults",
    "kitchen_defaults_organization_unique",
  ),
  row(
    "0049",
    "constraint",
    "price_book_versions",
    "price_book_versions_sequence_number_is_unique",
  ),
  row(
    "0049",
    "index",
    "price_book_versions",
    "price_book_versions_organization_sequence_number_unique",
  ),
  row(
    "0049",
    "constraint",
    "catalogue_availability_changes",
    "catalogue_availability_changes_pkey",
  ),
  row(
    "0049",
    "index",
    "catalogue_availability_changes",
    "catalogue_availability_changes_organization_revision_unique",
  ),
  row("0050", "partial index", "presets", "presets_sort_position_unique"),
  row(
    "0050",
    "partial index",
    "presets",
    "presets_organization_sort_position_unique",
  ),
  row(
    "0050",
    "constraint",
    "translation_versions",
    "translation_versions_sequence_number_is_unique",
  ),
  row(
    "0050",
    "index",
    "translation_versions",
    "translation_versions_organization_sequence_number_unique",
  ),
  row(
    "0050",
    "constraint",
    "translation_versions",
    "translation_versions_pkey",
  ),
  row(
    "0050",
    "index",
    "translation_versions",
    "translation_versions_organization_id_unique",
  ),
  row("0050", "constraint", "translation_draft", "translation_draft_pkey"),
  row(
    "0050",
    "index",
    "translation_draft",
    "translation_draft_organization_unique",
  ),
  row("0051", "index", "designs", "designs_organization_id_unique"),
  row("0051", "index", "accounts", "accounts_organization_id_unique"),
  row(
    "0051",
    "constraint",
    "design_share_links",
    "design_share_links_design_id_fkey",
  ),
  row(
    "0051",
    "constraint",
    "design_thumbnails",
    "design_thumbnails_design_id_fkey",
  ),
  row(
    "0051",
    "constraint",
    "account_sessions",
    "account_sessions_account_id_fkey",
  ),
  row(
    "0051",
    "constraint",
    "account_email_tokens",
    "account_email_tokens_account_id_fkey",
  ),
  row(
    "0052",
    "constraint",
    "contact_submission_views",
    "contact_submission_views_client_request_id_fkey",
  ),
  row("0052", "constraint", "contact_submissions", "contact_submissions_pkey"),
  row(
    "0052",
    "constraint",
    "contact_submissions",
    "contact_submissions_reference_is_unique",
  ),
  row(
    "0052",
    "index",
    "contact_submissions",
    "contact_submissions_organization_client_request_id_unique",
  ),
  row(
    "0052",
    "index",
    "contact_submissions",
    "contact_submissions_organization_reference_unique",
  ),
  row(
    "0052",
    "constraint",
    "staff_change_digest_entries",
    "staff_change_digest_entries_day_key_fkey",
  ),
  row(
    "0052",
    "constraint",
    "staff_change_digest_entries",
    "staff_change_digest_entries_pkey",
  ),
  row(
    "0052",
    "index",
    "staff_change_digest_entries",
    "staff_change_digest_entries_organization_day_design_unique",
  ),
  row(
    "0052",
    "constraint",
    "staff_change_digest_rounds",
    "staff_change_digest_rounds_pkey",
  ),
  row(
    "0052",
    "index",
    "staff_change_digest_rounds",
    "staff_change_digest_rounds_organization_day_key_unique",
  ),
  row("0053", "constraint", "csp_reports", "csp_reports_pkey"),
  row("0053", "index", "csp_reports", "csp_reports_organization_slot_unique"),
  row("0053", "constraint", "csp_report_cursor", "csp_report_cursor_pkey"),
  row(
    "0053",
    "index",
    "csp_report_cursor",
    "csp_report_cursor_organization_unique",
  ),
];

interface CompositeCount {
  readonly migrationFile: string;
  readonly name: string;
  readonly child: string;
  readonly parent: string;
  readonly match: string;
}

/** The six composite foreign keys, each with the join that finds a child's parent, written out by hand. */
const COMPOSITE_COUNTS: readonly CompositeCount[] = [
  {
    migrationFile: "0051",
    name: "design_share_links_organization_design_fkey",
    child: "design_share_links",
    parent: "designs",
    match:
      "p.organization_id = child.organization_id and p.id = child.design_id",
  },
  {
    migrationFile: "0051",
    name: "design_thumbnails_organization_design_fkey",
    child: "design_thumbnails",
    parent: "designs",
    match:
      "p.organization_id = child.organization_id and p.id = child.design_id",
  },
  {
    migrationFile: "0051",
    name: "account_sessions_organization_account_fkey",
    child: "account_sessions",
    parent: "accounts",
    match:
      "p.organization_id = child.organization_id and p.id = child.account_id",
  },
  {
    migrationFile: "0051",
    name: "account_email_tokens_organization_account_fkey",
    child: "account_email_tokens",
    parent: "accounts",
    match:
      "p.organization_id = child.organization_id and p.id = child.account_id",
  },
  {
    migrationFile: "0052",
    name: "contact_submission_views_organization_request_fkey",
    child: "contact_submission_views",
    parent: "contact_submissions",
    match:
      "p.organization_id = child.organization_id and p.client_request_id = child.client_request_id",
  },
  {
    migrationFile: "0052",
    name: "staff_change_digest_entries_organization_day_fkey",
    child: "staff_change_digest_entries",
    parent: "staff_change_digest_rounds",
    match:
      "p.organization_id = child.organization_id and p.day_key = child.day_key",
  },
];

/** Every foreign key the files add, which must not exist yet: the 27 to the organizations, then the six composites. */
const EXPECTED_NAME_CHECKS: readonly NameCheckRow[] = [
  ...KEY_NAME_CHECKS,
  ...M18_TENANT_TABLES.map((table) =>
    row("0051", "new constraint", table, `${table}_organization_id_fkey`),
  ),
  ...COMPOSITE_COUNTS.map(({ migrationFile, child, name }) =>
    row(migrationFile, "new constraint", child, name),
  ),
];

function organizationCountBranch(table: string): string {
  return (
    `select '${table}_organization_id_fkey' as foreign_key, count(*) as violation_count from ${table} as child ` +
    `where not exists (select 1 from organizations as o where o.id = child.organization_id)`
  );
}

function compositeCountBranch(count: CompositeCount): string {
  return (
    `select '${count.name}' as foreign_key, count(*) as violation_count from ${count.child} as child ` +
    `where not exists (select 1 from ${count.parent} as p where ${count.match})`
  );
}

const EXPECTED_VIOLATION_COUNTS =
  "select foreign_key, violation_count from ( " +
  [
    ...M18_TENANT_TABLES.map(organizationCountBranch),
    ...COMPOSITE_COUNTS.map(compositeCountBranch),
  ].join(" union all ") +
  " ) as violations order by foreign_key";

function nameCheckRowsOf(statement: string): NameCheckRow[] {
  return [
    ...statement.matchAll(
      /\('(\d{4})', '(constraint|index|partial index|new constraint)', '([^']*)', '([^']*)'\)/g,
    ),
  ].map((match) =>
    row(
      match[1] ?? "",
      (match[2] ?? "") as Kind,
      match[3] ?? "",
      match[4] ?? "",
    ),
  );
}

function violationNamesOf(statement: string): string[] {
  return [...statement.matchAll(/select '([^']*)' as foreign_key/g)].map(
    (match) => match[1] ?? "",
  );
}

const CONTRACT_STATEMENTS = contractStatements();

/** The table a dropped index was created on, read from the earlier migration that created it: `drop index` names none. */
function tableOfEarlierIndex(indexName: string): string {
  const pattern = new RegExp(
    `^create unique index if not exists ${indexName} on (\\S+) \\(`,
  );
  const earlierStatements = readMigrationFiles()
    .filter((migration) => migration.version < FIRST_CONTRACT_VERSION)
    .flatMap((migration) => executableStatementsOf(migration.sql));
  for (const statement of earlierStatements) {
    const table = pattern.exec(statement)?.[1];
    if (table !== undefined) return table;
  }
  throw new Error(`no earlier migration creates index ${indexName}`);
}

describe("the helpers that build the expected rows are pinned by hand-written rows", () => {
  it("reads one hand-written tuple of each kind into the row it names", () => {
    const tuples = [
      "('0049', 'constraint', 'kitchen_defaults', 'kitchen_defaults_pkey')",
      "('0049', 'index', 'kitchen_defaults', 'kitchen_defaults_organization_unique')",
      "('0050', 'partial index', 'presets', 'presets_sort_position_unique')",
      "('0051', 'new constraint', 'designs', 'designs_organization_id_fkey')",
    ].join(", ");

    expect(nameCheckRowsOf(tuples)).toEqual([
      row("0049", "constraint", "kitchen_defaults", "kitchen_defaults_pkey"),
      row(
        "0049",
        "index",
        "kitchen_defaults",
        "kitchen_defaults_organization_unique",
      ),
      row("0050", "partial index", "presets", "presets_sort_position_unique"),
      row("0051", "new constraint", "designs", "designs_organization_id_fkey"),
    ]);
  });

  it("builds an organization branch and a composite branch as the query writes them", () => {
    expect(organizationCountBranch("designs")).toBe(
      "select 'designs_organization_id_fkey' as foreign_key, count(*) as violation_count from designs as child " +
        "where not exists (select 1 from organizations as o where o.id = child.organization_id)",
    );
    const sessions = COMPOSITE_COUNTS.find(
      ({ child }) => child === "account_sessions",
    );

    if (sessions === undefined) throw new Error("no account_sessions entry");
    expect(compositeCountBranch(sessions)).toBe(
      "select 'account_sessions_organization_account_fkey' as foreign_key, count(*) as violation_count " +
        "from account_sessions as child where not exists (select 1 from accounts as p " +
        "where p.organization_id = child.organization_id and p.id = child.account_id)",
    );
  });

  it("derives the expected new-constraint rows from the tenant tables and the composites, in the query's order", () => {
    const newRows = EXPECTED_NAME_CHECKS.filter(
      ({ kind }) => kind === "new constraint",
    );

    expect(newRows).toHaveLength(FOREIGN_KEY_COUNT);
    expect(newRows[0]).toEqual(
      row("0051", "new constraint", "designs", "designs_organization_id_fkey"),
    );
    expect(newRows[27]).toEqual(
      row(
        "0051",
        "new constraint",
        "design_share_links",
        "design_share_links_organization_design_fkey",
      ),
    );
    expect(newRows[32]).toEqual(
      row(
        "0052",
        "new constraint",
        "staff_change_digest_entries",
        "staff_change_digest_entries_organization_day_fkey",
      ),
    );
  });

  it("reads a dropped index's table from the migration that created it", () => {
    expect(tableOfEarlierIndex("presets_sort_position_unique")).toBe("presets");
    expect(() => tableOfEarlierIndex("no_such_index_anywhere")).toThrow();
  });
});

describe("the pre-flight is two select statements and nothing else", () => {
  it("holds exactly two statements, the name check and the violation counts, each beginning with select", () => {
    expect(EXTRA_STATEMENTS).toEqual([]);
    expect(NAME_CHECK).toMatch(/^select\b/);
    expect(VIOLATION_COUNTS).toMatch(/^select\b/);
  });

  it("names no verb that writes, changes the schema, locks or sets anything", () => {
    for (const statement of [NAME_CHECK, VIOLATION_COUNTS]) {
      expect(statement).not.toMatch(
        /\b(?:insert|update|delete|drop|alter|create|grant|revoke|truncate|into|lock|set|for)\b/,
      );
    }
  });

  it("calls no function but to_regclass and count: every other word before a parenthesis is a keyword or an alias", () => {
    const keywordsAndAliases = new Set([
      "and",
      "checked",
      "exists",
      "from",
      "in",
      "values",
    ]);
    const callHeads = new Set(
      [NAME_CHECK, VIOLATION_COUNTS].flatMap((statement) =>
        [...statement.matchAll(/\b([a-z_][a-z0-9_]*) ?\(/g)].map(
          (match) => match[1] ?? "",
        ),
      ),
    );

    expect(
      [...callHeads].filter((head) => !keywordsAndAliases.has(head)).sort(),
    ).toEqual(["count", "to_regclass"]);
  });
});

describe("the name check", () => {
  const rows = nameCheckRowsOf(NAME_CHECK);

  it("lists exactly the hand-written constraints and indexes, in the files' order", () => {
    expect(rows).toEqual(EXPECTED_NAME_CHECKS);
  });

  it("reads a constraint by its name and its table, as the files' guards do, and an index by its name, table, uniqueness, validity and predicate", () => {
    expect(NAME_CHECK).toContain(
      "when checked.kind in ('constraint', 'new constraint') then exists ( select 1 from pg_constraint where conname = checked.name and conrelid = to_regclass(checked.table_name) )",
    );
    expect(NAME_CHECK).toContain(
      "else exists ( select 1 from pg_index as i join pg_class as c on c.oid = i.indexrelid where c.relname = checked.name and i.indrelid = to_regclass(checked.table_name) and i.indisunique and i.indisvalid and i.indexprs is null and (i.indpred is not null) = (checked.kind = 'partial index') ) end as is_present",
    );
  });

  it("expects every row present but a new constraint, which must be absent", () => {
    expect(NAME_CHECK).toContain(
      "found.is_present = (found.kind <> 'new constraint') as is_as_expected",
    );
  });

  it("marks as partial exactly the two presets indexes, the only partial indexes among the names", () => {
    expect(
      rows
        .filter(({ kind }) => kind === "partial index")
        .map(({ name }) => name),
    ).toEqual([
      "presets_sort_position_unique",
      "presets_organization_sort_position_unique",
    ]);
  });

  it("covers every constraint and index the six files drop or promote, and every foreign key they add", () => {
    const dropped = droppedConstraintsOf(CONTRACT_STATEMENTS).map(
      ({ table, name }) => `constraint ${table} ${name}`,
    );
    const droppedIndexes = droppedIndexNamesOf(CONTRACT_STATEMENTS).map(
      (name) => `partial index ${tableOfEarlierIndex(name)} ${name}`,
    );
    const promoted = promotionsOf(CONTRACT_STATEMENTS).map(
      ({ table, index }) => `index ${table} ${index}`,
    );
    const added = addedForeignKeyNamesOf(CONTRACT_STATEMENTS);
    const checked = new Set(
      rows.map(({ kind, table, name }) => `${kind} ${table} ${name}`),
    );
    const checkedNewConstraints = rows
      .filter(({ kind }) => kind === "new constraint")
      .map(({ name }) => name);

    expect(dropped).toHaveLength(DROPPED_CONSTRAINT_NAMES.length);
    expect(droppedIndexes).toHaveLength(DROPPED_INDEX_NAMES.length);
    expect(promoted).toHaveLength(PROMOTED_PRIMARY_KEYS.length);
    expect(added).toHaveLength(FOREIGN_KEY_COUNT);
    for (const key of [...dropped, ...droppedIndexes, ...promoted]) {
      expect(checked.has(key), key).toBe(true);
    }
    expect([...checkedNewConstraints].sort()).toEqual([...added].sort());
  });

  it("holds each name once and within Postgres's 63-character limit", () => {
    expect(new Set(rows.map(({ name }) => name)).size).toBe(rows.length);
    for (const { name } of rows) {
      expect(name.length, name).toBeLessThanOrEqual(POSTGRES_NAME_LIMIT);
    }
  });
});

describe("the violation counts", () => {
  const names = violationNamesOf(VIOLATION_COUNTS);

  it("is one row per foreign key to be added, 27 to the organizations and six composites, from a hand-written list", () => {
    expect(M18_TENANT_TABLES).toHaveLength(27);
    expect(names).toEqual([
      ...M18_TENANT_TABLES.map((table) => `${table}_organization_id_fkey`),
      ...COMPOSITE_COUNTS.map(({ name }) => name),
    ]);
    expect(names).toHaveLength(FOREIGN_KEY_COUNT);
  });

  it("counts, per key, the rows that would fail it: an organization_id with no organization, or a child with no parent in its organization", () => {
    expect(VIOLATION_COUNTS).toBe(EXPECTED_VIOLATION_COUNTS);
  });

  it("is a row for every foreign key 0051 and 0052 add, and for no other", () => {
    const added = addedForeignKeyNamesOf(CONTRACT_STATEMENTS);

    expect([...names].sort()).toEqual([...added].sort());
  });
});
