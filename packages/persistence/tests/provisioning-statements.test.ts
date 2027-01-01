import { describe, expect, it } from "vitest";

import { parseOrganizationId } from "../src/organization-directory.js";
import {
  PROVISIONING_STEPS,
  provisioningStatements,
} from "../src/provisioning-batch.js";
import type { ProvisioningInput } from "../src/provisioning-batch.js";
import {
  TEMPLATE_VERSION_LABEL,
  TEMPLATE_VERSION_NOTE,
} from "../src/provisioning-template-price-book.js";
import {
  SEED_VERSION_LABEL,
  SEED_VERSION_NOTE,
} from "../src/seed-price-book.js";
import {
  MigrationText,
  numbersIn,
  quotedIn,
  shippedMigrationText,
} from "./support/provisioning-migration-text.js";
import { readMigrationFiles } from "../src/migration-files.js";
import { statementsBuiltUnder } from "./support/recording-scoped-executor.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";
import {
  TABLES_A_NEW_ORGANIZATION_HOLDS_NO_ROW_IN,
  needsASeededRow,
} from "./support/tables-without-a-seeded-row.js";

/**
 * The provisioning batch's statements read as text and held against the migrations' own text, with no database
 * (M23 W4, the part that needs none): every table and column a statement names exists in a migration, the literals are
 * the migrations' own, every check a literal meets is read from the migration that states it, and no per-organization
 * table that a migration seeds, or that a later migration adds, is left unseeded. That a database accepts any of it is
 * W4's probes and live suite, not shown here.
 */
const ORGANIZATION = parseOrganizationId(424_242);
const INPUT: ProvisioningInput = {
  signUpId: "signUpIdForTheTest00",
  accountId: "accountIdForTheTest01",
  passwordHash:
    "$argon2id$v=19$m=1,t=1,p=1$c2VudGluZWxzYWx0c2VudGluZWw$c2VudGluZWxoYXNoc2VudGluZWw",
  consentVersion: "1.0",
  versionId: "versionIdForTheTest01",
  tenantApex: "tenants.example.test",
};

const migrations = shippedMigrationText();

function migrationFilesAsShipped(): { version: number; sql: string }[] {
  return readMigrationFiles().map(({ version, sql }) => ({ version, sql }));
}

/** The one platform table that has a not-null `organization_id` and is not seeded per organization: it is written once. */
const DOMAIN_TABLE = "organization_domains";
/** The migration after M18's last (`0055`): a tenant table created from here on is one the frozen list does not hold. */
const FIRST_MIGRATION_AFTER_M18 = 56;
const SIGN_UP_TABLE = "organization_signups";
const NEVER_WRITTEN = [
  "status",
  "is_fallback_for_unmapped_hosts",
  "created_at",
  "uses_deployment_notification_address",
  "uses_deployment_shop_phone",
  "uses_deployment_origin",
];

async function theBatch(): Promise<readonly RecordedStatement[]> {
  return statementsBuiltUnder(ORGANIZATION, (scope) => [
    ...provisioningStatements(scope, INPUT),
  ]);
}

interface Insert {
  readonly table: string;
  readonly columns: readonly string[];
  readonly text: string;
}

const INSERT_HEAD = /^insert into (\w+) \(([^)]*)\)/;

function insertsOf(statements: readonly RecordedStatement[]): Insert[] {
  return statements.flatMap(({ text }) => {
    const flat = text.replace(/\s+/g, " ").trim().toLowerCase();
    const found = INSERT_HEAD.exec(flat);
    if (found?.[1] === undefined || found[2] === undefined) return [];
    return [
      {
        table: found[1],
        columns: found[2].split(",").map((column) => column.trim()),
        text: flat,
      },
    ];
  });
}

/** The top-level values of an insert's `values ( … )`, as the flattened text gives them. */
function valuesOf(flatText: string): string[] {
  const at = flatText.indexOf(" values (");
  if (at === -1) return [];
  const body = flatText.slice(at + " values (".length);
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  let inQuote = false;
  for (let index = 0; index < body.length; index += 1) {
    const character = body.charAt(index);
    if (character === "'") inQuote = !inQuote;
    if (inQuote) continue;
    if (character === "(") depth += 1;
    if (character === ")") {
      if (depth === 0) {
        parts.push(body.slice(start, index).trim());
        return parts;
      }
      depth -= 1;
    }
    if (character === "," && depth === 0) {
      parts.push(body.slice(start, index).trim());
      start = index + 1;
    }
  }
  return parts;
}

/** The tables a new organization has rows in, other than its domain: from the migrations' own text. */
function tenantTablesOf(text: MigrationText): string[] {
  return text
    .tablesOwnedByAnOrganization()
    .filter((table) => table !== DOMAIN_TABLE);
}

/**
 * The tables a batch must write: every tenant table a migration seeds, and every one a migration after M18 adds, so a
 * table added later that nobody seeds is named here. The two tables that a new organization holds no row in are the
 * named exceptions (`TABLES_A_NEW_ORGANIZATION_HOLDS_NO_ROW_IN`), and no other table is.
 */
function tablesTheBatchMustSeed(text: MigrationText): string[] {
  const tenant = tenantTablesOf(text);
  const seeded = text.tablesWithASeedInsert();
  const added = text.tablesCreatedFrom(FIRST_MIGRATION_AFTER_M18);
  return tenant.filter(
    (table) =>
      (seeded.has(table) || added.has(table)) && needsASeededRow(table),
  );
}

function unseededTables(
  required: Iterable<string>,
  written: Iterable<string>,
): string[] {
  const seeded = new Set(written);
  return [...new Set(required)].filter((table) => !seeded.has(table));
}

/** A check of the shapes the seeded columns meet (`> 0`, `>= 0`, `<= n`, `between a and b`), read from its text. */
function satisfies(value: number, expression: string | undefined): boolean {
  const text = expression ?? "";
  const found = /(between|>=|<=|>)\s*(-?\d+)(?:\s+and\s+(-?\d+))?/.exec(text);
  const [, operator, first, second] = found ?? [];
  const low = Number(first);
  if (operator === "between") return value >= low && value <= Number(second);
  if (operator === ">=") return value >= low;
  if (operator === ">") return value > low;
  if (operator === "<=") return value <= low;
  throw new Error(`a check this reading does not know: ${text}`);
}

describe("every table and column a provisioning statement writes", () => {
  it("is one a migration creates, and no statement writes a column the role is kept from", async () => {
    const inserts = insertsOf(await theBatch());

    expect(inserts).toHaveLength(11);
    for (const { table, columns } of inserts) {
      const known = migrations.columnsOf(table);
      expect(known.size, `${table} has no migration`).toBeGreaterThan(0);
      for (const column of columns) {
        expect(known.has(column), `${table}.${column}`).toBe(true);
        expect(NEVER_WRITTEN, `${table}.${column}`).not.toContain(column);
      }
    }
  });

  it("lists organization_id first for every tenant table, so the statement rule's reading of an insert holds", async () => {
    const tenant = tenantTablesOf(migrations);

    for (const { table, columns } of insertsOf(await theBatch())) {
      if (tenant.includes(table))
        expect(columns[0], table).toBe("organization_id");
    }
  });

  it("writes the three deployment flags of organization_settings nowhere, and the migration's default for each is false", async () => {
    const flags = NEVER_WRITTEN.filter((column) =>
      column.startsWith("uses_deployment_"),
    );
    const [settings] = insertsOf(await theBatch()).filter(
      ({ table }) => table === "organization_settings",
    );

    expect(flags).toHaveLength(3);
    for (const flag of flags) {
      expect(settings?.columns).not.toContain(flag);
      expect(
        migrations.columnDefinition("organization_settings", flag),
      ).toMatch(/boolean not null default false$/);
    }
  });

  it("copies the settings from the sign-up row and takes no flag from it", async () => {
    const [settings] = (await theBatch()).filter(({ text }) =>
      text.includes("insert into organization_settings"),
    );

    expect(settings?.text).toContain(`from ${SIGN_UP_TABLE} s`);
    expect(settings?.text).not.toMatch(/uses_deployment/);
  });
});

describe("the rows a migration seeded, written again for a new organization", () => {
  /** Derived: the tenant tables a migration seeds with a `values` row. A table seeded by a `select` is not among them. */
  const SEEDED_WITH_VALUES = tenantTablesOf(migrations).filter(
    (table) => migrations.seedInsertsOf(table).length > 0,
  );

  it("are found in the migrations, one seed row for each", () => {
    expect(SEEDED_WITH_VALUES.length).toBeGreaterThan(0);
    for (const table of SEEDED_WITH_VALUES) {
      expect(migrations.seedInsertsOf(table), table).toHaveLength(1);
    }
  });

  it.each(SEEDED_WITH_VALUES)(
    "%s: the migration's own literals, in its own columns, after the organization's id",
    async (table) => {
      const [seed] = migrations.seedInsertsOf(table);
      const [insert] = insertsOf(await theBatch()).filter(
        (candidate) => candidate.table === table,
      );
      expect(seed).toBeDefined();
      expect(insert, `the batch does not seed ${table}`).toBeDefined();
      if (seed === undefined || insert === undefined) return;

      const [, ...mine] = insert.columns;
      const [organization, ...myValues] = valuesOf(insert.text);
      expect(organization).toBe("?::bigint");
      for (const [index, column] of seed.columns.entries()) {
        const at = mine.indexOf(column);
        if (at === -1) {
          expect(seed.values[index], `${table}.${column}`).toBe("null");
          expect(
            migrations.columnDefinition(table, column),
            `${table}.${column}`,
          ).not.toMatch(/not null/);
        } else {
          expect(myValues[at], `${table}.${column}`).toBe(seed.values[index]);
        }
      }
    },
  );

  it("price_book_draft starts from version 1: base_version_id is the one column beyond the migration's, bound", async () => {
    const [insert] = insertsOf(await theBatch()).filter(
      ({ table }) => table === "price_book_draft",
    );

    expect(insert?.columns).toEqual([
      "organization_id",
      "singleton",
      "revision",
      "changes",
      "base_version_id",
    ]);
    expect(valuesOf(insert?.text ?? "").at(-1)).toBe("?::text");
  });
});

/** The pattern a `column ~ '…'` check states: the quoted text after the operator. */
function patternOf(expression: string | undefined): string {
  const found = /~\s*'([^']*)'/.exec(expression ?? "");
  if (found?.[1] === undefined) throw new Error("the check holds no pattern");
  return found[1];
}

describe("the literals meet the checks the migrations state for them", () => {
  const check = (name: string) => migrations.checkExpression(name);

  it("organizations.kind 'manufacturer' is a kind the table knows", () => {
    expect(quotedIn(check("organizations_kind_is_known") ?? "")).toContain(
      "manufacturer",
    );
  });

  it("accounts.role 'administrator' is a role the table knows", () => {
    expect(quotedIn(check("accounts_role_is_known") ?? "")).toContain(
      "administrator",
    );
  });

  it("organization_domains.kind 'subdomain' has the shape the table's check allows", () => {
    const shape = new RegExp(
      patternOf(check("organization_domains_kind_shape")),
    );

    expect(shape.test("subdomain")).toBe(true);
  });

  it("translation version 1: the id, the sequence number and the change count meet the table's checks", async () => {
    const [insert] = insertsOf(await theBatch()).filter(
      ({ table }) => table === "translation_versions",
    );
    const values = valuesOf(insert?.text ?? "");
    const at = (column: string) =>
      values[(insert?.columns ?? []).indexOf(column)] ?? "";
    const idShape = new RegExp(
      patternOf(check("translation_versions_id_shape")),
    );

    expect(idShape.test(at("id").replaceAll("'", ""))).toBe(true);
    const sequence = Number(at("sequence_number"));
    expect(
      satisfies(
        sequence,
        check("translation_versions_sequence_number_is_positive"),
      ),
    ).toBe(true);
    expect(
      satisfies(
        sequence,
        check("translation_versions_sequence_number_upper_bound"),
      ),
    ).toBe(true);
    expect(
      satisfies(
        Number(at("change_count")),
        check("translation_versions_change_count_is_a_count"),
      ),
    ).toBe(true);
  });

  it("price book version 1: every literal and bound value meets the table's checks", async () => {
    const [statement] = (await theBatch()).filter(({ text }) =>
      text.includes("insert into price_book_versions"),
    );
    const [insert] = insertsOf(statement === undefined ? [] : [statement]);
    const written = valuesOf(insert?.text ?? "");
    const literal = (column: string) =>
      written[(insert?.columns ?? []).indexOf(column)] ?? "";
    const bound = statement?.values ?? [];
    const [, versionId, label, note, bookJson, publisher] = bound.map(String);
    const [least, most] = numbersIn(
      check("price_book_versions_label_length") ?? "",
    );
    const idShape = new RegExp(
      patternOf(check("price_book_versions_id_shape")),
    );
    const publisherShape = new RegExp(
      patternOf(check("price_book_versions_published_by_account_id_shape")),
    );

    expect(idShape.test(versionId ?? "")).toBe(true);
    expect(publisherShape.test(publisher ?? "")).toBe(true);
    expect(
      satisfies(
        Number(literal("sequence_number")),
        check("price_book_versions_sequence_number_is_positive"),
      ),
    ).toBe(true);
    expect(
      satisfies(
        Number(literal("change_count")),
        check("price_book_versions_change_count_is_a_count"),
      ),
    ).toBe(true);
    expect(literal("change_summary")).toBe("'[]'::jsonb");
    expect(check("price_book_versions_change_summary_is_an_array")).toContain(
      "'array'",
    );
    expect(
      satisfies(
        (label ?? "").length,
        `between ${String(least)} and ${String(most)}`,
      ),
    ).toBe(true);
    expect(
      satisfies((note ?? "").length, check("price_book_versions_note_length")),
    ).toBe(true);
    expect(
      satisfies(
        Buffer.byteLength(bookJson ?? ""),
        check("price_book_versions_book_size"),
      ),
    ).toBe(true);
    expect(check("price_book_versions_book_is_an_object")).toContain(
      "'object'",
    );
    expect(Array.isArray(JSON.parse(bookJson ?? "null"))).toBe(false);
  });

  it("each draft starts at revision 0, which its check does not refuse, and the price book draft's base version meets its shape", async () => {
    const inserts = insertsOf(await theBatch());
    const drafts = [
      ["translation_draft", "translation_draft_revision_is_not_negative"],
      ["price_book_draft", "price_book_draft_revision_is_not_negative"],
      ["kitchen_defaults", "kitchen_defaults_revision_is_not_negative"],
      [
        "catalogue_availability_head",
        "catalogue_availability_head_revision_is_not_negative",
      ],
    ] as const;

    for (const [table, constraint] of drafts) {
      const insert = inserts.find((candidate) => candidate.table === table);
      const revision = valuesOf(insert?.text ?? "")[
        (insert?.columns ?? []).indexOf("revision")
      ];
      expect(satisfies(Number(revision), check(constraint)), table).toBe(true);
    }
    const base = new RegExp(
      patternOf(check("price_book_draft_base_version_id_shape")),
    );
    expect(base.test(INPUT.versionId)).toBe(true);
  });

  it("the label and the note equal the owner-run seed's, so a new organization's history carries no wording of its own", () => {
    expect(TEMPLATE_VERSION_LABEL).toBe(SEED_VERSION_LABEL);
    expect(TEMPLATE_VERSION_NOTE).toBe(SEED_VERSION_NOTE);
  });
});

describe("no per-organization table is left unseeded", () => {
  const A_LATER_TENANT_TABLE = `
    create table a_table_a_later_migration_adds (
      organization_id bigint not null,
      singleton boolean not null
    );`;
  const A_LATER_PLATFORM_TABLE = `
    create table ${SIGN_UP_TABLE} (
      id text primary key,
      organization_id bigint
    );`;

  function shippedWith(sql: string): MigrationText {
    return new MigrationText([
      ...migrationFilesAsShipped(),
      { version: 9999, sql },
    ]);
  }

  it("every tenant table a migration seeds, and every one a later migration adds, is written by the batch", async () => {
    const written = insertsOf(await theBatch()).map(({ table }) => table);
    const required = tablesTheBatchMustSeed(migrations);

    expect(required).toContain("csp_report_cursor");
    expect(required).toContain("organization_settings");
    expect(unseededTables(required, written)).toEqual([]);
  });

  it("excepts only tables that are tenant tables a migration after M18 added, that no migration seeds and the batch never writes", async () => {
    const written = insertsOf(await theBatch()).map(({ table }) => table);
    const excepted = Object.keys(TABLES_A_NEW_ORGANIZATION_HOLDS_NO_ROW_IN);

    expect(excepted.sort()).toEqual(
      [
        "account_premium_passes",
        "credit_balances",
        "credit_ledger_entries",
        "daily_allowance_usage",
        "payment_intents",
        "provider_events",
      ].sort(),
    );
    for (const table of excepted) {
      expect(tenantTablesOf(migrations), table).toContain(table);
      expect(
        migrations.tablesCreatedFrom(FIRST_MIGRATION_AFTER_M18),
        table,
      ).toContain(table);
      expect(migrations.tablesWithASeedInsert().has(table), table).toBe(false);
      expect(written, table).not.toContain(table);
    }
  });

  it("is red for a table that is not named an exception, even one beside the six that are", async () => {
    const written = insertsOf(await theBatch()).map(({ table }) => table);
    const required = tablesTheBatchMustSeed(
      shippedWith(`
        create table a_third_table_of_one_row_per_account (
          organization_id bigint not null,
          account_id text not null
        );`),
    );

    expect(unseededTables(required, written)).toEqual([
      "a_third_table_of_one_row_per_account",
    ]);
  });

  it("writes only tenant tables and the organization and domain rows", async () => {
    const written = insertsOf(await theBatch()).map(({ table }) => table);
    const tenant = tenantTablesOf(migrations);

    expect(
      written.filter(
        (table) =>
          !tenant.includes(table) &&
          table !== "organizations" &&
          table !== DOMAIN_TABLE,
      ),
    ).toEqual([]);
  });

  it("is red for a table a later migration adds with a not-null organization_id that nobody seeds", async () => {
    const written = insertsOf(await theBatch()).map(({ table }) => table);

    const required = tablesTheBatchMustSeed(shippedWith(A_LATER_TENANT_TABLE));

    expect(unseededTables(required, written)).toEqual([
      "a_table_a_later_migration_adds",
    ]);
  });

  it("is not red for a table whose organization_id may be null, as a sign-up row's is until it is consumed", async () => {
    const written = insertsOf(await theBatch()).map(({ table }) => table);

    const required = tablesTheBatchMustSeed(
      shippedWith(A_LATER_PLATFORM_TABLE),
    );

    expect(required).not.toContain(SIGN_UP_TABLE);
    expect(unseededTables(required, written)).toEqual([]);
  });

  it("agrees with the steps list: each insert step writes the table it names", async () => {
    const written = insertsOf(await theBatch()).map(({ table }) => table);

    expect(
      PROVISIONING_STEPS.flatMap(({ table }) =>
        table === undefined ? [] : [table],
      ),
    ).toEqual(written);
  });
});
