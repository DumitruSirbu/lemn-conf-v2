import { readFileSync } from "node:fs";

import {
  INTENT_STATUSES,
  MAX_CREDITS_PER_ENTRY,
  MOCK_PROVIDER,
  PAYMENT_STATUSES,
  findCreditPackProblems,
  grantKeyOf,
  isValidMoney,
  reversalKeyOf,
} from "@lemnaria/configurator-domain";
import { fc, test as propertyTest } from "@fast-check/vitest";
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

/**
 * Migrations `0066` and `0067` read as text, with no database (M22 W2-D, D16): the payment intents and the provider
 * events. That the catalogue holds what the text says is the live file's to show, and none is read here.
 *
 * Statements are compared whole and written out by hand, so a dropped check, a widened key or a default on
 * `organization_id` turns a test red.
 */
const ORGANIZATION_EXPRESSION =
  "(select nullif(current_setting('app.org_id', true), '')::bigint)";
const SHAPE_ID_PATTERN = "'^[a-za-z0-9_-]{21}$'";
const PROVIDER_PATTERN = "'^[a-z][a-z0-9-]{0,39}$'";

interface TenantTableFile {
  readonly version: number;
  readonly fileName: string;
  readonly table: string;
  readonly previousFileName: string;
  readonly tableStatement: string;
}

const INTENT_FILE: TenantTableFile = {
  version: 66,
  fileName: "0066_create_payment_intents.sql",
  table: "payment_intents",
  previousFileName: "0065_create_credit_balances.sql",
  tableStatement:
    "create table if not exists payment_intents ( organization_id bigint not null references organizations (id), " +
    `account_id text not null constraint payment_intents_account_id_shape check (account_id ~ ${SHAPE_ID_PATTERN}), ` +
    `order_ref text not null constraint payment_intents_order_ref_shape check (order_ref ~ ${SHAPE_ID_PATTERN}), ` +
    `provider text not null constraint payment_intents_provider_shape check (provider ~ ${PROVIDER_PATTERN}), ` +
    "pack_id text not null constraint payment_intents_pack_id_shape check (pack_id ~ '^[a-z0-9-]{1,40}$'), " +
    "credits integer not null constraint payment_intents_credits_in_range check (credits between 1 and 1000000), " +
    "amount_minor bigint not null constraint payment_intents_amount_minor_in_range check (amount_minor between 1 and 9007199254740991), " +
    "currency text not null constraint payment_intents_currency_shape check (currency ~ '^[a-z]{3}$'), " +
    "status text not null constraint payment_intents_status_is_known check (status in ('pending', 'succeeded', 'declined', 'unknown', 'refunded')), " +
    "provider_payment_id text constraint payment_intents_provider_payment_id_shape check (provider_payment_id ~ '^[a-za-z0-9:_-]{1,150}$'), " +
    "created_at timestamptz not null default now(), updated_at timestamptz not null default now(), " +
    "primary key (organization_id, order_ref), " +
    "constraint payment_intents_provider_payment_id_is_unique unique (provider, provider_payment_id) )",
};

const EVENT_FILE: TenantTableFile = {
  version: 67,
  fileName: "0067_create_provider_events.sql",
  table: "provider_events",
  previousFileName: "0066_create_payment_intents.sql",
  tableStatement:
    "create table if not exists provider_events ( organization_id bigint not null references organizations (id), " +
    `provider text not null constraint provider_events_provider_shape check (provider ~ ${PROVIDER_PATTERN}), ` +
    "dedupe_key text not null constraint provider_events_dedupe_key_shape check (dedupe_key ~ '^[!-~]{1,255}$'), " +
    "event_status text not null constraint provider_events_event_status_is_known check (event_status in ('pending', 'succeeded', 'declined', 'refunded')), " +
    "received_at timestamptz not null default now(), primary key (provider, dedupe_key) )",
};

const TENANT_TABLE_FILES: readonly TenantTableFile[] = [
  INTENT_FILE,
  EVENT_FILE,
];

const REQUIRED_HEADER_PHRASES: readonly string[] = [
  "APPLY THIS BEFORE THE CODE THAT READS IT SHIPS, AND BEFORE THE GRANT",
  "Not in the nightly export",
  "Attended (ADR 0096 decision 5)",
  "Frozen once applied anywhere, comments included",
];

const FORBIDDEN_STATEMENT_WORDS =
  /\b(grant|insert|update|delete|function|trigger)\b/;
// A string literal is data and issues nothing.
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
function patternOf(file: TenantTableFile, column: string): RegExp {
  const { sql } = migrationNamed(file.fileName);
  const source = new RegExp(`check \\(${column} ~ '([^']+)'\\)`).exec(sql)?.[1];
  if (source === undefined) throw new Error(`no pattern check on ${column}`);
  return new RegExp(source);
}

/** The literals of `check (<column> in (…))`. */
function listedIn(file: TenantTableFile, column: string): string[] {
  const { sql } = migrationNamed(file.fileName);
  const list = new RegExp(`check \\(${column} in \\(([^)]*)\\)\\)`).exec(sql);
  if (list === null) throw new Error(`no list check on ${column}`);
  return [...(list[1] ?? "").matchAll(/'([^']+)'/g)].map(
    (match) => match[1] ?? "",
  );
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

  it("is exactly the table the text pins, every check named, then row security in the same file", () => {
    expect(statements).toEqual([
      expected.tableStatement,
      ...rowSecurityStatements(expected.version, expected.table),
    ]);
    expect(unmodelledConstructsOf(migration.sql)).toEqual([]);
  });

  it("references organizations and nothing else, so no key names accounts", () => {
    expect(
      [...tableStatement.matchAll(REFERENCE)].map((match) => match[1]),
    ).toEqual(["organizations"]);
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

/** Whether `findCreditPackProblems` accepts `id` as a pack's id; the other fields are valid. */
function domainAcceptsPackId(id: string): boolean {
  const pack = { id, credits: 1, money: { amountMinor: 1, currency: "MDL" } };
  return findCreditPackProblems([pack]).every(
    (problem) => problem.code !== "INVALID_ID",
  );
}

function composesAGrantKey(provider: string): boolean {
  try {
    grantKeyOf(provider, "1");
    return true;
  } catch {
    return false;
  }
}

/** Characters either side of each class's boundary, among them a space, a newline, DEL and a non-ASCII letter. */
const EDGE_CHARACTER = fc.constantFrom(
  "a",
  "z",
  "A",
  "Z",
  "0",
  "9",
  "_",
  "-",
  ":",
  ".",
  "!",
  "~",
  " ",
  "\n",
  "\u007f",
  // eslint-disable-next-line no-restricted-syntax -- a codepoint: a letter outside ASCII that neither side may accept
  "\u0103",
);

function textUpTo(maxLength: number): fc.Arbitrary<string> {
  return fc.oneof(
    fc.string({ unit: EDGE_CHARACTER, maxLength: 5 }),
    fc.string({
      unit: fc.constantFrom("a", "z", "0", "-"),
      minLength: maxLength - 2,
      maxLength: maxLength + 2,
    }),
  );
}

describe("the intent's checks against the domain's rules", () => {
  it("lists exactly the domain's intent statuses (D12)", () => {
    expect(listedIn(INTENT_FILE, "status")).toEqual([...INTENT_STATUSES]);
  });

  it("bounds credits by the domain's largest entry and an amount by the safe integers", () => {
    const { sql } = migrationNamed(INTENT_FILE.fileName);

    expect(sql).toContain(
      `check (credits between 1 and ${String(MAX_CREDITS_PER_ENTRY)})`,
    );
    expect(sql).toContain(
      `check (amount_minor between 1 and ${String(Number.MAX_SAFE_INTEGER)})`,
    );
  });

  propertyTest.prop([textUpTo(40)], { numRuns: 500 })(
    "accepts exactly the pack ids a configured pack may have",
    (id) => {
      expect(patternOf(INTENT_FILE, "pack_id").test(id)).toBe(
        domainAcceptsPackId(id),
      );
    },
  );

  propertyTest.prop([textUpTo(40)], { numRuns: 500 })(
    "accepts, in both tables, exactly the provider names the key composers accept",
    (provider) => {
      for (const file of TENANT_TABLE_FILES) {
        expect(patternOf(file, "provider").test(provider)).toBe(
          composesAGrantKey(provider),
        );
      }
    },
  );

  propertyTest.prop([textUpTo(3)], { numRuns: 500 })(
    "accepts exactly the currencies money may name",
    (currency) => {
      expect(patternOf(INTENT_FILE, "currency").test(currency)).toBe(
        isValidMoney({ amountMinor: 1, currency }),
      );
    },
  );

  // W2-9 against the column checks themselves: whatever the table stores can be granted and reversed.
  propertyTest.prop(
    [
      fc.stringMatching(patternOf(INTENT_FILE, "provider")),
      fc.stringMatching(patternOf(INTENT_FILE, "provider_payment_id")),
    ],
    { numRuns: 500 },
  )(
    "stores no provider and payment id that compose no grant key or reversal key",
    (provider, paymentId) => {
      expect(() => grantKeyOf(provider, paymentId)).not.toThrow();
      expect(() => reversalKeyOf(provider, paymentId)).not.toThrow();
    },
  );

  it("stores the longest payment id under the longest provider name, and no longer one", () => {
    const provider = `p${"a".repeat(39)}`;

    expect(patternOf(INTENT_FILE, "provider").test(provider)).toBe(true);
    expect(
      patternOf(INTENT_FILE, "provider_payment_id").test("i".repeat(150)),
    ).toBe(true);
    expect(
      patternOf(INTENT_FILE, "provider_payment_id").test("i".repeat(151)),
    ).toBe(false);
    expect(reversalKeyOf(provider, "i".repeat(150)).length).toBeLessThanOrEqual(
      200,
    );
  });
});

describe("the event's checks against the domain's rules", () => {
  it("lists exactly the statuses a provider reports", () => {
    expect(listedIn(EVENT_FILE, "event_status")).toEqual([...PAYMENT_STATUSES]);
  });

  it("takes the mock's provider name and the dedupe key of its longest stored payment id", () => {
    const dedupeKey = `${"i".repeat(150)}:succeeded`;

    expect(patternOf(EVENT_FILE, "provider").test(MOCK_PROVIDER)).toBe(true);
    expect(patternOf(EVENT_FILE, "dedupe_key").test(dedupeKey)).toBe(true);
  });

  it("takes a dedupe key of 1 to 255 visible ASCII characters and no other", () => {
    const pattern = patternOf(EVENT_FILE, "dedupe_key");
    const accepted = ["!", "~", "evt_1:succeeded", "k".repeat(255)];
    const refused = ["", " ", "a b", "a\n", "\u007f", "k".repeat(256)];

    expect(accepted.filter((key) => pattern.test(key))).toEqual(accepted);
    expect(refused.filter((key) => pattern.test(key))).toEqual([]);
  });
});

describe("the grants runbook's section for the payment tables", () => {
  const runbook = readFileSync(
    new URL(
      "../../../docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md",
      import.meta.url,
    ),
    "utf8",
  );
  const start = runbook.indexOf(
    "## For `0064_create_credit_ledger_entries.sql`",
  );
  const section = runbook.slice(start, runbook.indexOf("\n## ", start + 1));

  it("names every check and key of the two files in its read-backs", () => {
    const named = TENANT_TABLE_FILES.flatMap(({ fileName }) =>
      [...migrationNamed(fileName).sql.matchAll(/\bconstraint (\w+)/g)].map(
        (match) => match[1] ?? "",
      ),
    );

    expect(start).toBeGreaterThan(-1);
    expect(named).toHaveLength(13);
    for (const name of named) expect(section).toContain(name);
    expect(section).toContain("contype in ('c', 'f', 'p', 'u')");
  });

  it("leaves no step marked as another wave's, and names the four files a tested commit applied", () => {
    const preconditions = section.slice(
      section.indexOf("**0. Preconditions"),
      section.indexOf("**1. Preflight"),
    );

    expect(section).not.toContain("added by W2-D");
    expect(section).not.toContain("Added by W2-D");
    expect(preconditions).toContain("`0064` to `0067`");
    for (const { fileName } of TENANT_TABLE_FILES) {
      expect(preconditions).toContain(fileName);
    }
  });
});
