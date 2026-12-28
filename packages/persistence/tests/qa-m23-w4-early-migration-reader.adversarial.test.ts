import { describe, expect, it } from "vitest";

import { readMigrationFiles } from "../src/migration-files.js";
import {
  MigrationText,
  shippedMigrationText,
} from "./support/provisioning-migration-text.js";
import { needsASeededRow } from "./support/tables-without-a-seeded-row.js";

/**
 * M23 W4 early statements, adversarial: the reader of the migrations' text that the seed-list tests derive from
 * (`tests/support/provisioning-migration-text.ts`), given SQL that a later migration's author could write. This is
 * a defect of the test support and not of production code; it matters because the reader is what turns "a table
 * nobody seeds" red.
 *
 * The derivation is the one `provisioning-statements.test.ts` uses: a tenant table is one whose `organization_id`
 * is not null; it must be seeded if a migration seeds it or if a migration from 0056 on creates it.
 *
 * Two directions, kept apart. The DANGEROUS one: the reader leaves out a table the batch ought to seed, so the test
 * stays green for a table nobody seeded. The LOUD one: the reader lists a table that is not one (dropped, renamed),
 * so the test fails for no reason and someone looks. The shapes this repository writes, or that the developer's report
 * says the reader handles, are plain tests of what the reader derives. The shapes this repository has not written were
 * `it.fails` while the reader missed them; the reader now throws on each, naming the file and the statement, as
 * `migration-safety.ts` does, instead of modelling more SQL, and those cases are plain tests that it throws.
 */
const FIRST_MIGRATION_AFTER_M18 = 56;
const DOMAIN_TABLE = "organization_domains";

function shippedFiles(): { version: number; sql: string }[] {
  return readMigrationFiles().map(({ version, sql }) => ({ version, sql }));
}

function withAMigration(sql: string): MigrationText {
  return new MigrationText([...shippedFiles(), { version: 9999, sql }]);
}

/** The developer's derivation, as `provisioning-statements.test.ts` writes it. */
function tablesTheBatchMustSeed(text: MigrationText): string[] {
  const tenant = text
    .tablesOwnedByAnOrganization()
    .filter((table) => table !== DOMAIN_TABLE);
  const seeded = text.tablesWithASeedInsert();
  const added = text.tablesCreatedFrom(FIRST_MIGRATION_AFTER_M18);
  return tenant.filter(
    (table) =>
      (seeded.has(table) || added.has(table)) && needsASeededRow(table),
  );
}

function derivedFrom(sql: string): string[] {
  return tablesTheBatchMustSeed(withAMigration(sql));
}

describe("the reader on the shipped migrations", () => {
  it("lists the six seeded tenant tables and organization_settings", () => {
    expect(tablesTheBatchMustSeed(shippedMigrationText()).sort()).toEqual(
      [
        "catalogue_availability_head",
        "csp_report_cursor",
        "kitchen_defaults",
        "organization_settings",
        "translation_draft",
        "translation_versions",
        "price_book_draft",
      ].sort(),
    );
  });

  it("finds every column of accounts, including the second of two added by one `alter table` (the shipped migrations write this)", () => {
    const columns = shippedMigrationText().columnsOf("accounts");

    expect(columns.has("name")).toBe(true);
    expect(columns.has("address")).toBe(true);
  });

  it("finds the second column of the other two statements that add several columns at once", () => {
    const text = shippedMigrationText();

    expect(text.columnsOf("account_email_tokens").has("new_email")).toBe(true);
    expect(
      text.columnsOf("account_email_tokens").has("new_email_normal_form"),
    ).toBe(true);
    expect(text.columnsOf("designs").has("sent_at")).toBe(true);
    expect(text.columnsOf("designs").has("hidden_by_client_at")).toBe(true);
  });
});

describe("DANGEROUS and red today: what the reader misses in shapes this repository writes or the developer's report says are handled", () => {
  const PLAIN_CONTROL = [
    "a plain table, with `not null` in the column's own definition",
    "a_plain_table",
    "create table if not exists a_plain_table (organization_id bigint not null references organizations (id), x int);",
  ] as const;

  const CASES: readonly (readonly [string, string, string])[] = [
    [
      "the column made not null by a later `alter column ... set not null` (the developer's report says this is read; `tablesOwnedByAnOrganization` never asks `isNotNull`)",
      "a_later_not_null_table",
      "create table if not exists a_later_not_null_table (organization_id bigint);\nalter table a_later_not_null_table alter column organization_id set not null;",
    ],
    [
      "the column added by a statement that adds another column first (the shipped migrations write such statements)",
      "a_two_action_table",
      "create table if not exists a_two_action_table (x int);\nalter table a_two_action_table add column y int, add column organization_id bigint not null default 2;",
    ],
    [
      "a primary key on the column, which makes it not null without saying so",
      "a_keyed_table",
      "create table if not exists a_keyed_table (organization_id bigint primary key references organizations (id), x int);",
    ],
    [
      "a table-level primary key over the column, which also makes it not null",
      "a_composite_table",
      "create table if not exists a_composite_table (organization_id bigint references organizations (id), singleton boolean, primary key (organization_id, singleton));",
    ],
  ];

  it(`${PLAIN_CONTROL[0]} (the control)`, () => {
    expect(derivedFrom(PLAIN_CONTROL[2])).toContain(PLAIN_CONTROL[1]);
  });

  it.each(CASES)("%s", (_name, table, sql) => {
    expect(derivedFrom(sql)).toContain(table);
  });

  it("reads a seed of two rows in one statement as two (the shipped migrations seed `organizations` so)", () => {
    const text = withAMigration(
      "insert into translation_versions (organization_id, id, sequence_number, texts, reviews, change_count) values (2, 'translationVersion002', 2, '{}', '{}', 0), (2, 'translationVersion003', 3, '{}', '{}', 0);",
    );

    expect(
      text
        .seedInsertsOf("translation_versions")
        .filter(({ columns }) => columns.includes("organization_id")),
    ).toHaveLength(2);
  });

  it("reads the last statement of a constraint of that name, not the first, when a later migration replaces it (the shipped migrations drop and re-add constraints)", () => {
    const text = new MigrationText([
      {
        version: 1,
        sql: "create table if not exists t (x int constraint t_x_check check (x > 0));",
      },
      {
        version: 2,
        sql: "alter table t drop constraint t_x_check;\nalter table t add constraint t_x_check check (x >= 0);",
      },
    ]);

    expect(text.checkExpression("t_x_check")?.trim()).toBe("x >= 0");
  });
});

describe("DANGEROUS, shapes this repository has not written: the reader throws, naming the file and the statement, in place of leaving the table out (these were `it.fails` while the reader missed them)", () => {
  const FOREIGN: readonly (readonly [string, string, string])[] = [
    [
      "a schema-qualified name",
      "a_qualified_table",
      "create table if not exists public.a_qualified_table (organization_id bigint not null references organizations (id));",
    ],
    [
      "a quoted name",
      "a_quoted_table",
      'create table if not exists "a_quoted_table" (organization_id bigint not null references organizations (id));',
    ],
    [
      "`alter table if exists only` before the table's name",
      "an_only_table",
      "create table if not exists an_only_table (x int);\nalter table if exists only an_only_table add column if not exists organization_id bigint not null default 2;",
    ],
    [
      "a dollar-quoted default that holds a closing parenthesis, before the column",
      "a_dollar_default_table",
      "create table if not exists a_dollar_default_table (note text default $$a)b$$, organization_id bigint not null);",
    ],
    [
      "a quoted column name that holds a closing parenthesis, before the column",
      "a_parenthesis_name_table",
      'create table if not exists a_parenthesis_name_table ("a)" text, organization_id bigint not null);',
    ],
    [
      "a table made `like` another, which gives it that table's not-null column",
      "a_like_table",
      "create table if not exists a_like_table (like csp_report_cursor including all);",
    ],
  ];

  it.each(FOREIGN)("%s: throws", (_name, table, sql) => {
    expect(() => derivedFrom(sql)).toThrow(/migration 9999.*cannot model/s);
    expect(() => derivedFrom(sql)).toThrow(new RegExp(table));
  });

  const SEEDED_LATER: readonly (readonly [string, string])[] = [
    [
      "an insert into a table that already exists, whose name is schema-qualified",
      "insert into public.presets (organization_id) values (2);",
    ],
    [
      "an insert into a quoted table name",
      'insert into "presets" (organization_id) values (2);',
    ],
    [
      "an insert that follows a WITH query",
      "with source as (select 2 as id) insert into presets (organization_id) select id from source;",
    ],
  ];

  it("lists a pre-existing table once a plain insert seeds it (the control, in `presets`, which no migration seeds today)", () => {
    expect(
      derivedFrom("insert into presets (organization_id) values (2);"),
    ).toContain("presets");
  });

  it.each(SEEDED_LATER)("%s: throws", (_name, sql) => {
    expect(() => derivedFrom(sql)).toThrow(/migration 9999.*cannot model/s);
    expect(() => derivedFrom(sql)).toThrow(/presets/);
  });
});

describe("DANGEROUS controls: shapes the reader does read", () => {
  it.each([
    [
      "a name in capitals",
      "a_capitals_table",
      "CREATE TABLE IF NOT EXISTS A_Capitals_Table (Organization_Id BIGINT NOT NULL REFERENCES organizations (id));",
    ],
    [
      "a comment that holds a keyword and a semicolon, before and inside the definition",
      "a_commented_table",
      "-- create table if not exists decoy (organization_id bigint not null);\ncreate table if not exists a_commented_table (/* x int; */ organization_id bigint not null);",
    ],
    [
      "a string literal that holds a statement",
      "a_literal_table",
      "create table if not exists a_literal_table (organization_id bigint not null, note text default 'create table if not exists decoy (organization_id bigint not null);');",
    ],
  ])("%s", (_name, table, sql) => {
    expect(derivedFrom(sql)).toContain(table);
  });

  it("does not list a decoy that a comment or a literal names", () => {
    const required = derivedFrom(
      "-- create table if not exists decoy (organization_id bigint not null);\ncreate table if not exists a_real_table (organization_id bigint not null, note text default 'create table if not exists decoy2 (organization_id bigint not null);');",
    );

    expect(required).toContain("a_real_table");
    expect(required).not.toContain("decoy");
    expect(required).not.toContain("decoy2");
  });
});

describe("LOUD: statements that would make the reader list a table that is not one: it throws on each, naming the file and the statement (these were `it.fails`)", () => {
  it("a table created and dropped in later migrations is no table to seed", () => {
    expect(() =>
      derivedFrom(
        "create table if not exists a_dropped_table (organization_id bigint not null);\ndrop table a_dropped_table;",
      ),
    ).toThrow(/migration 9999.*drop table a_dropped_table/s);
  });

  it("a table renamed away: throws on the rename", () => {
    expect(() =>
      derivedFrom(
        "create table if not exists an_old_name (organization_id bigint not null);\nalter table an_old_name rename to a_new_name;",
      ),
    ).toThrow(/migration 9999.*alter table an_old_name rename to a_new_name/s);
  });

  it("a column made nullable again: throws on the `drop not null`", () => {
    expect(() =>
      derivedFrom(
        "create table if not exists a_loosened_table (organization_id bigint not null);\nalter table a_loosened_table alter column organization_id drop not null;",
      ),
    ).toThrow(
      /migration 9999.*a_loosened_table alter column organization_id drop not null/s,
    );
  });

  it("a column that was dropped: throws on the `drop column`", () => {
    expect(() =>
      derivedFrom(
        "create table if not exists a_columnless_table (organization_id bigint not null, x int);\nalter table a_columnless_table drop column organization_id;",
      ),
    ).toThrow(
      /migration 9999.*a_columnless_table drop column organization_id/s,
    );
  });
});
