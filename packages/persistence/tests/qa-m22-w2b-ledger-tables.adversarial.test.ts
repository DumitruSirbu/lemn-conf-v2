// M22 W2-B, adversarial (no database). Each group names what the other tests leave open.
// - `migration-0064-0065-text.test.ts` compares statements after lower-casing them, so the case of a string literal is
//   not pinned; it reads a `GRANT` only at the start of a line; it asks that the read-backs mention the constraint
//   names, not that they list exactly them.
// - `application-role-privileges.test.ts` writes D15 and the table names out again, which no offline test reads, and
//   its cases skip where the named table is absent, so a mistyped name would skip for ever.
// - The offline arms of `test-organization-cleanup.live.test.ts` and of the application-role foreign-key file sit in
//   files that are run only beside a database.
// - `qa-m21-w3-s2-every-list-knows-the-tables` looks for the entitlement plant helper alone.
// Nothing here reads a catalogue: what a database holds after `0064` and `0065` is not shown by this file.
import { readFileSync, readdirSync } from "node:fs";

import { isValidIdempotencyKey } from "@lemnaria/configurator-domain";
import { fc, test as propertyTest } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import { requireAccountIdShape } from "../src/account-id-shape.js";
import { readMigrationFiles } from "../src/migration-files.js";
import { executableStatementsOf } from "../src/migration-safety.js";
import { billingPlantStatements } from "./support/billing-table-plants.js";
import {
  INSERT_STATEMENTS,
  TABLES_THE_ROLE_CANNOT_INSERT_INTO,
} from "./support/tenant-insert-probes.js";
import { TENANT_TABLES } from "./support/tenant-tables.js";
import { ORGANIZATION_CLEANUP_TABLES } from "./support/test-organizations.js";
import {
  SURVIVOR_SLUG_PREFIX,
  survivorStatements,
} from "./support/w9-survivor.js";

const LEDGER = "credit_ledger_entries";
const BALANCES = "credit_balances";
const W2B_TABLES = [LEDGER, BALANCES] as const;

const REPOSITORY_ROOT = new URL("../../../", import.meta.url);
const TESTS_DIRECTORY = new URL("./", import.meta.url);

function repositoryText(path: string): string {
  return readFileSync(new URL(path, REPOSITORY_ROOT), "utf8");
}

const migrations = readMigrationFiles();

function migrationCreating(table: string): string {
  const found = migrations.find((file) =>
    file.fileName.endsWith(`_create_${table}.sql`),
  );
  if (found === undefined) throw new Error(`no migration creates ${table}`);
  return found.sql;
}

function collapsed(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function sortedCopy(values: readonly string[]): string[] {
  return [...values].sort();
}

// ---------------------------------------------------------------------------------------------------------------------
// The literals of 0064 and 0065, in the case the database will compare them.

const STRING_LITERAL = /'(?:[^']|'')*'/g;
const ACCOUNT_ID = "'^[A-Za-z0-9_-]{21}$'";
const KEY = "'^[A-Za-z0-9:_-]{1,200}$'";
const ORGANIZATION_SETTING = ["'app.org_id'", "''", "'app.org_id'", "''"];

function literalsOf(sql: string): string[] {
  const code = sql
    .split("\n")
    .filter((line) => !line.startsWith("--"))
    .join("\n");
  return code.match(STRING_LITERAL) ?? [];
}

function policyGuardLiterals(version: string, table: string): string[] {
  return [
    `'${table}'`,
    "'organization_isolation'",
    `'${version}: ${table} holds a policy other than organization_isolation'`,
    ...ORGANIZATION_SETTING,
  ];
}

const LEDGER_LITERALS: readonly string[] = [
  ACCOUNT_ID,
  KEY,
  "'grant'",
  "'spend'",
  "'reversal'",
  KEY,
  KEY,
  "'reversal'",
  "'spend'",
  "'reversal'",
  ...policyGuardLiterals("0064", LEDGER),
];

describe("the string literals of 0064 and 0065, case included", () => {
  it("are these in 0064, in order", () => {
    expect(literalsOf(migrationCreating(LEDGER))).toEqual(LEDGER_LITERALS);
  });

  it("are these in 0065, in order", () => {
    expect(literalsOf(migrationCreating(BALANCES))).toEqual([
      ACCOUNT_ID,
      ...policyGuardLiterals("0065", BALANCES),
    ]);
  });

  // `where kind = 'Reversal'` would index no row, so a grant could be reversed any number of times.
  it("tell apart an index predicate that the lower-cased statement comparison cannot", () => {
    const sql = migrationCreating(LEDGER);
    const miscased = sql.replace(
      "where kind = 'reversal';",
      "where kind = 'Reversal';",
    );

    expect(miscased).not.toBe(sql);
    expect(executableStatementsOf(miscased)).toEqual(
      executableStatementsOf(sql),
    );
    expect(literalsOf(miscased)).not.toEqual(LEDGER_LITERALS);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// D15: the runbook's grants against the files' columns, the privilege test's constants and the probe inserts.

interface Column {
  readonly name: string;
  readonly type: string;
  readonly isNotNull: boolean;
  readonly defaultValue: string | undefined;
}

/** The parts of `text` between its top-level commas: commas inside parentheses do not separate. */
function topLevelParts(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let part = "";
  for (const character of text) {
    if (character === "(") depth += 1;
    if (character === ")") depth -= 1;
    if (character === "," && depth === 0) {
      parts.push(part.trim());
      part = "";
    } else part += character;
  }
  return [...parts, part.trim()];
}

function columnsOf(table: string): Column[] {
  const [create = ""] = executableStatementsOf(migrationCreating(table));
  const body = create.slice(create.indexOf("(") + 1, create.lastIndexOf(")"));
  return topLevelParts(body)
    .filter((part) => !/^(constraint|primary key)\b/.test(part))
    .map((part) => {
      const [name = "", type = ""] = part.split(" ");
      return {
        name,
        type,
        isNotNull: /\bnot null\b/.test(part),
        defaultValue: / default (\S+)/.exec(part)?.[1],
      };
    });
}

interface Grants {
  readonly onTable: readonly string[];
  readonly onColumns: Readonly<Record<string, readonly string[]>>;
}

const RUNBOOK_PATH =
  "docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md";

function runbookSection(): string {
  const runbook = repositoryText(RUNBOOK_PATH);
  const start = runbook.indexOf(
    "## For `0064_create_credit_ledger_entries.sql`",
  );
  if (start === -1) throw new Error("the runbook has no section for 0064");
  return runbook.slice(start, runbook.indexOf("\n## ", start + 1));
}

const section = runbookSection();

/** Every statement of the section's SQL blocks that changes a privilege, in whatever case and over however many lines. */
function privilegeStatementsOf(markdown: string): string[] {
  return [...markdown.matchAll(/```sql\n([\s\S]*?)```/g)]
    .flatMap(([, block = ""]) =>
      block.replace(/--.*$/gm, "").split(";").map(collapsed),
    )
    .filter((statement) => /^(grant|revoke|alter)\b/i.test(statement));
}

function grantsIn(markdown: string, table: string): Grants {
  const onTable: string[] = [];
  const onColumns: Record<string, string[]> = {};
  for (const statement of privilegeStatementsOf(markdown)) {
    const [, list = "", target] =
      /^GRANT (.+) ON TABLE public\.(\w+) TO app_designs$/.exec(statement) ??
      [];
    if (target !== table) continue;
    for (const [, privilege = "", columns] of list.matchAll(
      /(\w+)(?: \(([^)]*)\))?/g,
    )) {
      if (columns === undefined) onTable.push(privilege);
      else onColumns[privilege] = columns.split(", ");
    }
  }
  return { onTable, onColumns };
}

const PRIVILEGE_TEST = repositoryText(
  "packages/persistence/tests/application-role-privileges.test.ts",
);

function constantListOf(name: string): string[] {
  const body = new RegExp(`const ${name} = \\[([^\\]]*)\\];`).exec(
    PRIVILEGE_TEST,
  )?.[1];
  if (body === undefined) throw new Error(`no list named ${name}`);
  return [...body.matchAll(/"([^"]+)"/g)].map((match) => match[1] ?? "");
}

function constantTextOf(name: string): string {
  const value = new RegExp(`const ${name} = "([^"]+)";`).exec(
    PRIVILEGE_TEST,
  )?.[1];
  if (value === undefined) throw new Error(`no constant named ${name}`);
  return value;
}

describe("the runbook's grant step for 0064 and 0065 (D15)", () => {
  it("changes privileges with the eight D15 statements and no other, in any case or layout", () => {
    const statements = privilegeStatementsOf(section);

    expect(statements).toHaveLength(8);
    for (const statement of statements) {
      expect(statement).toMatch(
        /^GRANT .+ ON TABLE public\.\w+ TO app_designs$/,
      );
    }
    expect(
      privilegeStatementsOf(
        "```sql\n  grant delete\n on public.credit_balances to app_designs;\n```",
      ),
    ).toEqual(["grant delete on public.credit_balances to app_designs"]);
  });

  it.each(W2B_TABLES)(
    "grants only columns %s has, every column an insert must supply, and none the database defaults",
    (table) => {
      const columns = columnsOf(table);
      const names = columns.map((column) => column.name);
      const { onColumns } = grantsIn(section, table);
      const insertable = onColumns["INSERT"] ?? [];
      const mustBeSupplied = columns
        .filter(
          (column) => column.isNotNull && column.defaultValue === undefined,
        )
        .map((column) => column.name);
      const defaulted = columns
        .filter((column) => column.defaultValue !== undefined)
        .map((column) => column.name);

      expect(Object.values(onColumns).flat()).not.toEqual([]);
      for (const granted of Object.values(onColumns).flat()) {
        expect(names).toContain(granted);
      }
      expect(insertable).toEqual(expect.arrayContaining(mustBeSupplied));
      expect(insertable.filter((name) => defaulted.includes(name))).toEqual([]);
    },
  );

  it("agrees with the lists the privilege test writes out, table by table", () => {
    expect(grantsIn(section, LEDGER)).toEqual({
      onTable: ["SELECT"],
      onColumns: {
        INSERT: constantListOf("CREDIT_LEDGER_INSERTABLE_COLUMNS"),
      },
    });
    expect(grantsIn(section, BALANCES)).toEqual({
      onTable: ["SELECT"],
      onColumns: {
        INSERT: constantListOf("CREDIT_BALANCE_INSERTABLE_COLUMNS"),
        UPDATE: constantListOf("CREDIT_BALANCE_UPDATABLE_COLUMNS"),
      },
    });
  });

  it("names, in the privilege test, the tables the two files create, so no case can skip for a mistyped name", () => {
    expect(constantTextOf("CREDIT_LEDGER_ENTRIES")).toBe(`public.${LEDGER}`);
    expect(constantTextOf("CREDIT_BALANCES")).toBe(`public.${BALANCES}`);
    for (const table of W2B_TABLES) {
      expect(columnsOf(table).length).toBeGreaterThan(0);
    }
  });

  it("quotes, in step 4, three case titles that the privilege test holds", () => {
    const step = section
      .slice(
        section.indexOf("**4. Run the privilege test"),
        section.indexOf("**5. The grants"),
      )
      .replace(/\*\*[^*]+\*\*/g, "");
    const quoted = [...step.matchAll(/\*([^*]+)\*/g)]
      .map((match) => collapsed(match[1] ?? ""))
      .filter((title) => title.includes("public.credit_"));
    const titles = [
      ...PRIVILEGE_TEST.matchAll(/guardedTest\(\s*"([^"]+)"/g),
    ].map((match) => match[1]);

    expect(quoted).toHaveLength(3);
    for (const title of quoted) expect(titles).toContain(title);
  });

  it.each(W2B_TABLES)(
    "lets the role's probe insert into %s name only granted columns",
    (table) => {
      const probe = INSERT_STATEMENTS.find((entry) => entry.table === table);
      const named = /\(([^)]*)\) values/.exec(probe?.statement("7") ?? "")?.[1];
      const granted = grantsIn(section, table).onColumns["INSERT"] ?? [];

      expect(named).toBeDefined();
      for (const column of (named ?? "").split(", ")) {
        expect(granted).toContain(column);
      }
    },
  );
});

// ---------------------------------------------------------------------------------------------------------------------
// The runbook's read-backs: the expected answers follow from the files and the grants, so a wrong one stops the owner.

const PRIVILEGES = [
  "SELECT",
  "INSERT",
  "UPDATE",
  "DELETE",
  "TRUNCATE",
  "REFERENCES",
  "TRIGGER",
];

const PROBE =
  /has_(table|any_column)_privilege\('app_designs', 'public\.(\w+)', '(\w+)'\)/g;

describe("the expected answers of the runbook's read-backs", () => {
  it("probes all seven privileges of both tables, five held and twelve not", () => {
    const probes = [...section.matchAll(PROBE)].map(
      ([, scope, table = "", privilege = ""]) => {
        const grants = grantsIn(section, table);
        const held =
          grants.onTable.includes(privilege) ||
          (scope === "any_column" && privilege in grants.onColumns);
        return { table, privilege, held };
      },
    );

    expect(probes.filter((probe) => probe.held)).toHaveLength(5);
    expect(probes.filter((probe) => !probe.held)).toHaveLength(12);
    for (const table of W2B_TABLES) {
      const probed = probes
        .filter((probe) => probe.table === table)
        .map((probe) => probe.privilege);

      expect(sortedCopy([...new Set(probed)])).toEqual(sortedCopy(PRIVILEGES));
    }
    expect(collapsed(section)).toContain(
      "on exactly **five** rows (ledger select",
    );
    expect(collapsed(section)).toContain("and false on the other twelve");
  });

  it("expects as many column-grant rows as D15 grants columns", () => {
    const rows = W2B_TABLES.flatMap((table) =>
      Object.values(grantsIn(section, table).onColumns).flat(),
    );

    expect(rows).toHaveLength(12);
    expect(section).toContain("Expect exactly **twelve rows**");
  });

  it("lists exactly the constraints the two files make, the keys Postgres names included", () => {
    const made = W2B_TABLES.flatMap((table) => [
      ...[...migrationCreating(table).matchAll(/\bconstraint (\w+)/g)].map(
        (match) => match[1] ?? "",
      ),
      `${table}_pkey`,
      `${table}_organization_id_fkey`,
    ]);
    const listed = section.slice(
      section.indexOf("expect exactly these fourteen names"),
      section.indexOf("select conrelid::regclass as table_name"),
    );
    const named = listed.match(/\bcredit_\w+/g) ?? [];

    expect(made).toHaveLength(14);
    expect(sortedCopy(named)).toEqual(sortedCopy(made));
  });

  it("lists every column of both files, in order, with its type and default", () => {
    const text = collapsed(
      section
        .slice(
          section.indexOf("-- Columns: expect twelve rows."),
          section.indexOf("select c.relname as table_name, a.attname"),
        )
        .replace(/^-- ?/gm, ""),
    );
    const typeName: Readonly<Record<string, string>> = {
      timestamptz: "timestamp with time zone",
    };

    for (const table of W2B_TABLES) {
      const listed = columnsOf(table)
        .map(({ name, type, defaultValue }) => {
          const suffix =
            defaultValue === undefined ? "" : `, default ${defaultValue}`;
          return `${name} ${typeName[type] ?? type}${suffix}`;
        })
        .join(" | ");

      expect(text).toContain(`${table}: ${listed}.`);
    }
    expect(
      W2B_TABLES.flatMap(columnsOf)
        .filter((column) => !column.isNotNull)
        .map((column) => column.name),
    ).toEqual(["reverses_key", "effect_ref"]);
    expect(text).toContain(
      "not_null is false on reverses_key and effect_ref alone",
    );
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The checks against the shapes the stores refuse by, over generated strings.

function patternOfColumn(table: string, column: string): RegExp {
  const source = new RegExp(`check \\(${column} ~ '([^']+)'\\)`).exec(
    migrationCreating(table),
  )?.[1];
  if (source === undefined) throw new Error(`no pattern check on ${column}`);
  return new RegExp(source);
}

function storeAccepts(accountId: string): boolean {
  try {
    requireAccountIdShape(accountId, "probe");
    return true;
  } catch {
    return false;
  }
}

/** Letters, digits and the punctuation either side of each boundary, among them a newline and a non-ASCII letter. */
const SHAPE_ALPHABET = fc.constantFrom(
  "a",
  "Z",
  "0",
  "_",
  "-",
  ":",
  ".",
  " ",
  "\n",
  // eslint-disable-next-line no-restricted-syntax -- a codepoint: a letter outside ASCII that neither side may accept
  "\u0103",
);

function textAround(length: number): fc.Arbitrary<string> {
  return fc.oneof(
    fc.string({ unit: SHAPE_ALPHABET, maxLength: 8 }),
    fc.string({
      unit: SHAPE_ALPHABET,
      minLength: length - 2,
      maxLength: length + 2,
    }),
    fc.string({
      unit: fc.constantFrom("a", "Z", "0", "_", "-"),
      minLength: length - 2,
      maxLength: length + 2,
    }),
  );
}

describe("the shape checks against the stores' own (swept)", () => {
  propertyTest.prop([textAround(21)], { numRuns: 500 })(
    "both tables accept exactly the account ids the ledger store accepts",
    (accountId) => {
      for (const table of W2B_TABLES) {
        expect(patternOfColumn(table, "account_id").test(accountId)).toBe(
          storeAccepts(accountId),
        );
      }
    },
  );

  propertyTest.prop([textAround(200)], { numRuns: 500 })(
    "the ledger's three key columns accept exactly the domain's keys",
    (key) => {
      for (const column of ["idempotency_key", "reverses_key", "effect_ref"]) {
        expect(patternOfColumn(LEDGER, column).test(key)).toBe(
          isValidIdempotencyKey(key),
        );
      }
    },
  );
});

// ---------------------------------------------------------------------------------------------------------------------
// Registry arms that otherwise run only beside a database.

function insertedTableOf(statement: string): string {
  return /^\s*insert into (\w+)/.exec(statement)?.[1] ?? "";
}

describe("the registries' offline arms", () => {
  it("gives the W9 survivor a row in every cleanup table and in no other", () => {
    const statements = survivorStatements(
      1234,
      `${SURVIVOR_SLUG_PREFIX}0123456789`,
    );

    expect(sortedCopy([...new Set(statements.map(insertedTableOf))])).toEqual(
      sortedCopy(ORGANIZATION_CLEANUP_TABLES),
    );
  });

  it("splits the tenant tables into 25 the role inserts into, in list order, and 7 it does not", () => {
    const reachable = TENANT_TABLES.filter(
      (table) => !TABLES_THE_ROLE_CANNOT_INSERT_INTO.includes(table),
    );

    expect(INSERT_STATEMENTS.map(({ table }) => table)).toEqual(reachable);
    expect(reachable).toHaveLength(25);
    expect(TABLES_THE_ROLE_CANNOT_INSERT_INTO).toHaveLength(7);
    expect(reachable.slice(-2)).toEqual([...W2B_TABLES]);
  });

  it("keeps the sign-up e2e's list of an organization's tables the same as the cleanup list", () => {
    const source = repositoryText(
      "apps/web/tests/e2e-signup/support/owner-database.ts",
    );
    const body =
      /TABLES_OF_AN_ORGANIZATION: readonly string\[\] = \[([^\]]*)\]/.exec(
        source,
      )?.[1] ?? "";

    expect([...body.matchAll(/"(\w+)"/g)].map((match) => match[1])).toEqual([
      ...ORGANIZATION_CLEANUP_TABLES,
    ]);
  });

  it("plants the billing rows wherever the entitlement rows are planted", () => {
    const own = "entitlement-table-plants";
    const planters = readdirSync(TESTS_DIRECTORY, {
      recursive: true,
      encoding: "utf8",
    })
      .filter((path) => path.endsWith(".ts") && !path.includes(own))
      .map((path) => ({
        path,
        text: readFileSync(new URL(path, TESTS_DIRECTORY), "utf8"),
      }))
      .filter(({ text }) =>
        new RegExp(`from "[./]+(?:support/)?${own}\\.js"`).test(text),
      );

    expect(planters.length).toBeGreaterThanOrEqual(5);
    expect(
      planters
        .filter(({ text }) => !text.includes("billingPlantStatements("))
        .map(({ path }) => path),
    ).toEqual([]);
    expect(billingPlantStatements(3).map(insertedTableOf)).toEqual([
      ...W2B_TABLES,
    ]);
  });
});
