import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { readMigrationFiles } from "../src/migration-files.js";
import { executableStatementsOf } from "../src/migration-safety.js";
import { TENANT_TABLES } from "./support/tenant-tables.js";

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

const POSTGRES_NAME_LIMIT = 63;
const FIRST_CONTRACT_VERSION = 48;

type Kind = "constraint" | "index";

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
const EXPECTED_NAME_CHECKS: readonly NameCheckRow[] = [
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
  row("0050", "index", "presets", "presets_sort_position_unique"),
  row("0050", "index", "presets", "presets_organization_sort_position_unique"),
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
  readonly name: string;
  readonly child: string;
  readonly parent: string;
  readonly match: string;
}

/** The six composite foreign keys, each with the join that finds a child's parent, written out by hand. */
const COMPOSITE_COUNTS: readonly CompositeCount[] = [
  {
    name: "design_share_links_organization_design_fkey",
    child: "design_share_links",
    parent: "designs",
    match:
      "p.organization_id = child.organization_id and p.id = child.design_id",
  },
  {
    name: "design_thumbnails_organization_design_fkey",
    child: "design_thumbnails",
    parent: "designs",
    match:
      "p.organization_id = child.organization_id and p.id = child.design_id",
  },
  {
    name: "account_sessions_organization_account_fkey",
    child: "account_sessions",
    parent: "accounts",
    match:
      "p.organization_id = child.organization_id and p.id = child.account_id",
  },
  {
    name: "account_email_tokens_organization_account_fkey",
    child: "account_email_tokens",
    parent: "accounts",
    match:
      "p.organization_id = child.organization_id and p.id = child.account_id",
  },
  {
    name: "contact_submission_views_organization_request_fkey",
    child: "contact_submission_views",
    parent: "contact_submissions",
    match:
      "p.organization_id = child.organization_id and p.client_request_id = child.client_request_id",
  },
  {
    name: "staff_change_digest_entries_organization_day_fkey",
    child: "staff_change_digest_entries",
    parent: "staff_change_digest_rounds",
    match:
      "p.organization_id = child.organization_id and p.day_key = child.day_key",
  },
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
    ...TENANT_TABLES.map(organizationCountBranch),
    ...COMPOSITE_COUNTS.map(compositeCountBranch),
  ].join(" union all ") +
  " ) as violations order by foreign_key";

function nameCheckRowsOf(statement: string): NameCheckRow[] {
  return [
    ...statement.matchAll(
      /\('(\d{4})', '(constraint|index)', '([^']*)', '([^']*)'\)/g,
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

const CONTRACT_STATEMENTS = readMigrationFiles()
  .filter((migration) => migration.version >= FIRST_CONTRACT_VERSION)
  .flatMap((migration) => executableStatementsOf(migration.sql));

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

  it("calls no function but to_regclass and count; `from`, `exists` and `values` are keywords before a parenthesis, and `checked` is an alias", () => {
    const callHeads = new Set(
      [NAME_CHECK, VIOLATION_COUNTS].flatMap((statement) =>
        [...statement.matchAll(/\b([a-z_][a-z0-9_]*) ?\(/g)].map(
          (match) => match[1],
        ),
      ),
    );

    expect([...callHeads].sort()).toEqual([
      "checked",
      "count",
      "exists",
      "from",
      "to_regclass",
      "values",
    ]);
  });
});

describe("the name check", () => {
  const rows = nameCheckRowsOf(NAME_CHECK);

  it("lists exactly the hand-written constraints and indexes, in the files' order", () => {
    expect(rows).toEqual(EXPECTED_NAME_CHECKS);
  });

  it("reads a constraint by its name and its table, and an index by its name, as the files' guards do", () => {
    expect(NAME_CHECK).toContain(
      "when 'constraint' then exists ( select 1 from pg_constraint where conname = checked.name and conrelid = to_regclass(checked.table_name) )",
    );
    expect(NAME_CHECK).toContain(
      "else to_regclass(checked.name) is not null end as is_present",
    );
  });

  it("covers every constraint and index the six files drop or promote", () => {
    const dropped = CONTRACT_STATEMENTS.flatMap((statement) =>
      [
        ...statement.matchAll(
          /alter table (\S+) drop constraint if exists (\S+)/g,
        ),
      ].map((match) => `constraint ${match[1] ?? ""} ${match[2] ?? ""}`),
    );
    const droppedIndexes = CONTRACT_STATEMENTS.flatMap((statement) =>
      [...statement.matchAll(/drop index if exists (\S+)/g)].map(
        (match) => `index presets ${match[1] ?? ""}`,
      ),
    );
    const promoted = CONTRACT_STATEMENTS.flatMap((statement) =>
      [
        ...statement.matchAll(
          /alter table (\S+) add primary key using index (\S+);/g,
        ),
      ].map((match) => `index ${match[1] ?? ""} ${match[2] ?? ""}`),
    );
    const checked = new Set(
      rows.map(({ kind, table, name }) => `${kind} ${table} ${name}`),
    );

    expect(dropped).toHaveLength(21);
    expect(droppedIndexes).toHaveLength(1);
    expect(promoted).toHaveLength(11);
    for (const key of [...dropped, ...droppedIndexes, ...promoted]) {
      expect(checked.has(key), key).toBe(true);
    }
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
    expect(TENANT_TABLES).toHaveLength(27);
    expect(names).toEqual([
      ...TENANT_TABLES.map((table) => `${table}_organization_id_fkey`),
      ...COMPOSITE_COUNTS.map(({ name }) => name),
    ]);
    expect(names).toHaveLength(33);
  });

  it("counts, per key, the rows that would fail it: an organization_id with no organization, or a child with no parent in its organization", () => {
    expect(VIOLATION_COUNTS).toBe(EXPECTED_VIOLATION_COUNTS);
  });

  it("is a row for every foreign key 0051 and 0052 add, and for no other", () => {
    const added = CONTRACT_STATEMENTS.flatMap((statement) =>
      [...statement.matchAll(/add constraint (\S+) foreign key/g)].map(
        (match) => match[1] ?? "",
      ),
    );

    expect([...names].sort()).toEqual([...added].sort());
  });
});
