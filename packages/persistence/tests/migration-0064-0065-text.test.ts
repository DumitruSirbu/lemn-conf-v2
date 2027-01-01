import { readFileSync } from "node:fs";

import {
  CREDIT_ENTRY_KINDS,
  IDEMPOTENCY_KEY_MAX_LENGTH,
  MAX_CREDITS_PER_ENTRY,
  isValidIdempotencyKey,
} from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import { ATTENDED_MIGRATIONS } from "../src/attended-migrations.js";
import type { MigrationFile } from "../src/migration-files.js";
import { readMigrationFiles } from "../src/migration-files.js";
import {
  executableStatementsOf,
  unattendedMigrationRefusals,
  unattendedPipelineRefusals,
  unmodelledConstructsOf,
} from "../src/migration-safety.js";
import { laterMigrationIsolationFindings } from "./support/later-migration-isolation.js";
import { MEASURED_POLICY_TEXT } from "./support/row-security-catalogue.js";

/**
 * Migrations `0064` and `0065` read as text, with no database (M22 W2-B, D16): the credit ledger and the balance
 * table. That the catalogue holds what the text says is a live catalogue read's to show, and none is made here.
 *
 * Statements are compared whole and written out by hand, so a dropped check, a widened policy or a default on
 * `organization_id` turns a test red.
 */
const ORGANIZATION_EXPRESSION =
  "(select nullif(current_setting('app.org_id', true), '')::bigint)";
const ACCOUNT_ID_PATTERN = "'^[a-za-z0-9_-]{21}$'";
const KEY_PATTERN = "'^[a-za-z0-9:_-]{1,200}$'";

interface TenantTableFile {
  readonly version: number;
  readonly fileName: string;
  readonly table: string;
  readonly previousFileName: string;
  readonly tableStatement: string;
  /** The statements between `create table` and the policy guard, in order. */
  readonly indexStatements: readonly string[];
}

const LEDGER_FILE: TenantTableFile = {
  version: 64,
  fileName: "0064_create_credit_ledger_entries.sql",
  table: "credit_ledger_entries",
  previousFileName: "0063_organization_settings_revision_and_shop_phone.sql",
  tableStatement:
    "create table if not exists credit_ledger_entries ( organization_id bigint not null references organizations (id), " +
    `account_id text not null constraint credit_ledger_entries_account_id_shape check (account_id ~ ${ACCOUNT_ID_PATTERN}), ` +
    `idempotency_key text not null constraint credit_ledger_entries_idempotency_key_shape check (idempotency_key ~ ${KEY_PATTERN}), ` +
    "kind text not null constraint credit_ledger_entries_kind_is_known check (kind in ('grant', 'spend', 'reversal')), " +
    "credits integer not null constraint credit_ledger_entries_credits_in_range check (credits between 1 and 1000000), " +
    `reverses_key text constraint credit_ledger_entries_reverses_key_shape check (reverses_key ~ ${KEY_PATTERN}), ` +
    `effect_ref text constraint credit_ledger_entries_effect_ref_shape check (effect_ref ~ ${KEY_PATTERN}), ` +
    "created_at timestamptz not null default now(), " +
    "constraint credit_ledger_entries_reverses_key_on_reversals_only check ((reverses_key is not null) = (kind = 'reversal')), " +
    "constraint credit_ledger_entries_effect_ref_on_spends_only check (effect_ref is null or kind = 'spend'), " +
    "primary key (organization_id, account_id, idempotency_key) )",
  indexStatements: [
    "create unique index if not exists credit_ledger_entries_one_reversal_per_grant on credit_ledger_entries (organization_id, account_id, reverses_key) where kind = 'reversal'",
  ],
};

const BALANCE_FILE: TenantTableFile = {
  version: 65,
  fileName: "0065_create_credit_balances.sql",
  table: "credit_balances",
  previousFileName: "0064_create_credit_ledger_entries.sql",
  tableStatement:
    "create table if not exists credit_balances ( organization_id bigint not null references organizations (id), " +
    `account_id text not null constraint credit_balances_account_id_shape check (account_id ~ ${ACCOUNT_ID_PATTERN}), ` +
    "balance bigint not null constraint credit_balances_balance_is_safe check (balance between -9007199254740991 and 9007199254740991), " +
    "updated_at timestamptz not null default now(), primary key (organization_id, account_id) )",
  indexStatements: [],
};

const TENANT_TABLE_FILES: readonly TenantTableFile[] = [
  LEDGER_FILE,
  BALANCE_FILE,
];

const REQUIRED_HEADER_PHRASES: readonly string[] = [
  "APPLY THIS BEFORE THE CODE THAT READS IT SHIPS, AND BEFORE THE GRANT",
  "Not in the nightly export",
  "Attended (ADR 0096 decision 5)",
  "Frozen once applied anywhere, comments included",
];

const FORBIDDEN_STATEMENT_WORDS =
  /\b(grant|insert|update|delete|function|trigger)\b/;
// A string literal is data: `kind in ('grant', …)` issues no grant.
const STRING_LITERAL = /'(?:[^']|'')*'/g;
const REFERENCE = /\breferences\s+(\S+)/g;

const migrations = readMigrationFiles();

function migrationNamed(fileName: string): MigrationFile {
  const found = migrations.find((candidate) => candidate.fileName === fileName);
  if (found === undefined) throw new Error(`no migration named ${fileName}`);
  return found;
}

function headerOf(sql: string): string {
  return sql
    .split("\n")
    .filter((line) => line.startsWith("--"))
    .map((line) => line.replace(/^--\s?/, ""))
    .join(" ")
    .replace(/\s+/g, " ");
}

/** The quoted pattern of `check (<column> ~ '…')`, as written, so that its case is the database's. */
function patternOf(sql: string, column: string): RegExp {
  const source = new RegExp(`check \\(${column} ~ '([^']+)'\\)`).exec(sql)?.[1];
  if (source === undefined) throw new Error(`no pattern check on ${column}`);
  return new RegExp(source);
}

function rowSecurityStatements(
  version: number,
  table: string,
): readonly string[] {
  const fileNumber = String(version).padStart(4, "0");
  return [
    `do $$ begin if exists (select 1 from pg_policy where polrelid = '${table}'::regclass and polname <> 'organization_isolation') then raise exception '${fileNumber}: ${table} holds a policy other than organization_isolation'; end if; end $$`,
    `alter table ${table} enable row level security`,
    `alter table ${table} force row level security`,
    `drop policy if exists organization_isolation on ${table}`,
    `create policy organization_isolation on ${table} as permissive for all to public using (organization_id = ${ORGANIZATION_EXPRESSION}) with check (organization_id = ${ORGANIZATION_EXPRESSION})`,
  ];
}

describe.each(TENANT_TABLE_FILES)("$fileName", (expected) => {
  const migration = migrationNamed(expected.fileName);
  const statements = executableStatementsOf(migration.sql);
  const [tableStatement = ""] = statements;

  it(`is version ${String(expected.version)}, directly after ${expected.previousFileName}`, () => {
    expect(migration.version).toBe(expected.version);
    expect(
      migrations.find((found) => found.version === expected.version - 1)
        ?.fileName,
    ).toBe(expected.previousFileName);
  });

  it("is exactly the table the text pins, every check named, then its index, then row security in the same file", () => {
    expect(statements).toEqual([
      expected.tableStatement,
      ...expected.indexStatements,
      ...rowSecurityStatements(expected.version, expected.table),
    ]);
    expect(unmodelledConstructsOf(migration.sql)).toEqual([]);
  });

  it("leads its primary key with organization_id and references organizations and nothing else", () => {
    expect(tableStatement).toMatch(/primary key \(organization_id, /);
    expect(
      [...tableStatement.matchAll(REFERENCE)].map((match) => match[1]),
    ).toEqual(["organizations"]);
  });

  it("checks the account id against the 21-character shape, in the case it is written", () => {
    expect(migration.sql).toContain(
      "check (account_id ~ '^[A-Za-z0-9_-]{21}$')",
    );
  });

  it("has no grant, insert, update, delete, function or trigger outside its string literals", () => {
    const code = statements.join("\n").replace(STRING_LITERAL, "''");

    expect(code).not.toMatch(FORBIDDEN_STATEMENT_WORDS);
  });

  it.each(REQUIRED_HEADER_PHRASES)("states %s in its header", (phrase) => {
    expect(headerOf(migration.sql)).toContain(phrase);
  });

  it("is refused by the unattended screen and listed as attended", () => {
    expect(unattendedMigrationRefusals([migration]).length).toBeGreaterThan(0);
    expect(ATTENDED_MIGRATIONS).toContain(expected.fileName);
    expect(unattendedPipelineRefusals(migrations, ATTENDED_MIGRATIONS)).toEqual(
      [],
    );
  });

  it("leaves laterMigrationIsolationFindings red without its force statement, and empty with it", () => {
    const sabotaged = migration.sql.replace(
      `alter table ${expected.table} force row level security;\n`,
      "",
    );

    const findings = laterMigrationIsolationFindings(
      migrations.map((file) =>
        file.fileName === expected.fileName
          ? { ...file, sql: sabotaged }
          : file,
      ),
    );

    expect(laterMigrationIsolationFindings(migrations)).toEqual([]);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      rule: "table-without-isolation",
      table: expected.table,
    });
  });
});

describe("the ledger's checks against the domain's rules", () => {
  const { sql } = migrationNamed(LEDGER_FILE.fileName);
  const probes: readonly string[] = [
    "",
    "a",
    "grant:mock:pay_1",
    "spend:mint:A-z_0:9",
    "with space",
    "dotted.key",
    // eslint-disable-next-line no-restricted-syntax -- a codepoint: a letter outside ASCII that neither side may accept
    "ă",
    "a\n",
    "k".repeat(IDEMPOTENCY_KEY_MAX_LENGTH),
    "k".repeat(IDEMPOTENCY_KEY_MAX_LENGTH + 1),
  ];

  it.each(["idempotency_key", "reverses_key", "effect_ref"])(
    "%s accepts exactly the keys isValidIdempotencyKey accepts",
    (column) => {
      const pattern = patternOf(sql, column);

      expect(probes.filter((probe) => pattern.test(probe))).toEqual(
        probes.filter(isValidIdempotencyKey),
      );
    },
  );

  it("lists exactly the domain's entry kinds", () => {
    const list = /check \(kind in \(([^)]*)\)\)/.exec(sql)?.[1] ?? "";

    expect([...list.matchAll(/'([^']+)'/g)].map((match) => match[1])).toEqual([
      ...CREDIT_ENTRY_KINDS,
    ]);
  });

  it("stops a credit amount at the domain's largest entry", () => {
    expect(sql).toContain(
      `check (credits between 1 and ${String(MAX_CREDITS_PER_ENTRY)})`,
    );
  });
});

describe("the balance's range check", () => {
  it("is the safe-integer range, both ways, with no floor at zero", () => {
    const { sql } = migrationNamed(BALANCE_FILE.fileName);

    expect(sql).toContain(
      `constraint credit_balances_balance_is_safe check (balance between ${String(Number.MIN_SAFE_INTEGER)} and ${String(Number.MAX_SAFE_INTEGER)})`,
    );
  });
});

describe("the grants runbook's section for W2's four tables (D15)", () => {
  const runbook = readFileSync(
    new URL(
      "../../../docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md",
      import.meta.url,
    ),
    "utf8",
  );
  const start = runbook.indexOf(`## For \`${LEDGER_FILE.fileName}\``);
  const section = runbook.slice(start, runbook.indexOf("\n## ", start + 1));

  it("issues exactly these statements, the ledger taking no update and no table a delete", () => {
    expect(start).toBeGreaterThan(-1);
    expect(section.match(/^GRANT .*$/gm)).toEqual([
      "GRANT SELECT ON TABLE public.credit_ledger_entries TO app_designs;",
      "GRANT INSERT (organization_id, account_id, idempotency_key, kind, credits, reverses_key, effect_ref) ON TABLE public.credit_ledger_entries TO app_designs;",
      "GRANT SELECT ON TABLE public.credit_balances TO app_designs;",
      "GRANT INSERT (organization_id, account_id, balance), UPDATE (balance, updated_at) ON TABLE public.credit_balances TO app_designs;",
      "GRANT SELECT ON TABLE public.payment_intents TO app_designs;",
      "GRANT INSERT (organization_id, account_id, order_ref, provider, pack_id, credits, amount_minor, currency, status), UPDATE (status, provider_payment_id, updated_at) ON TABLE public.payment_intents TO app_designs;",
      "GRANT SELECT ON TABLE public.provider_events TO app_designs;",
      "GRANT INSERT (organization_id, provider, dedupe_key, event_status) ON TABLE public.provider_events TO app_designs;",
    ]);
  });

  it("names every check, key and index of the two files in its read-backs", () => {
    const named = [LEDGER_FILE, BALANCE_FILE].flatMap(({ fileName }) =>
      [
        ...migrationNamed(fileName).sql.matchAll(
          /(?:constraint|index if not exists) (\w+)/g,
        ),
      ].map((match) => match[1] ?? ""),
    );

    expect(named.length).toBeGreaterThanOrEqual(10);
    for (const name of named) expect(section).toContain(name);
  });

  it("reads row security and the whole policy directly before the grants, and stops there on a difference", () => {
    const read = section.indexOf("**4b. Read row security and the policy");
    const grants = section.indexOf("**5. The grants");
    const step = section.slice(read, grants);

    expect(read).toBeGreaterThan(-1);
    expect(grants).toBeGreaterThan(read);
    expect(section.indexOf("\nGRANT ")).toBeGreaterThan(grants);
    expect(step).toContain(
      "select tablename, policyname, permissive, roles, cmd, qual, with_check from pg_policies",
    );
    expect(step).toContain("`PERMISSIVE`, roles `{public}`, cmd `ALL`");
    expect(step).toContain(MEASURED_POLICY_TEXT);
    expect(step).toContain("**Stop, and do not grant,**");
    expect(section.slice(section.indexOf("### If a step fails"))).toContain(
      "after step 4b has been repeated",
    );
  });

  it("lists every grantee of both tables, by table and by column, filtering none out", () => {
    const aclReads = section
      .split(";")
      .filter((statement) =>
        /aclexplode\((c\.relacl|att\.attacl)\)/.test(statement),
      );

    expect(aclReads).toHaveLength(2);
    for (const statement of aclReads) {
      const filter = statement.slice(statement.indexOf("\nwhere "));

      expect(filter).not.toMatch(/grantee\s*(=|<>|!=|in\b)|is_grantable/);
    }
  });

  it("stops on any other table default privilege, and keeps the files applied before a failed one", () => {
    const prose = section.replace(/\s+/g, " ");

    expect(prose).toContain(
      "`creator` is `cloud_admin` and whose `grantee` is `neon_superuser`. **Stop** on any other row",
    );
    expect(prose).toContain("**stay applied and recorded**");
    expect(prose).toContain("Run `migrate` again, from the same named commit.");
  });

  it("names the 0063 commit for a ledger at 62, reads its grant, and compares the applied files with the tested ones", () => {
    const preconditions = section.slice(
      section.indexOf("**0. Preconditions"),
      section.indexOf("**1. Preflight"),
    );

    expect(preconditions).toContain("`8cd53f3e`, never from this checkout");
    expect(preconditions).toContain(
      "has_column_privilege('app_designs', attrelid, attnum, 'UPDATE')",
    );
    expect(preconditions).toContain(
      "git diff <tested commit> <named commit> -- :/packages/persistence/src/migrations",
    );
  });
});
