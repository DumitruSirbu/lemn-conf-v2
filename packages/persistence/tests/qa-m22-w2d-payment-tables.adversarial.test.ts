// M22 W2-D, adversarial (no database). Each group names what the other tests leave open.
// - `billing-table-plants.test.ts` judges the entry and the balance plant only, and nothing judges the values of the
//   intent and event plants, or of any W2 role probe, against the column checks: a refused value would show only on a
//   database.
// - The text tests judge the patterns with JavaScript's RegExp, which takes a repetition bound that Postgres refuses.
// - The privilege lists are held equal to the runbook's grants; nothing holds an UPDATE grant off the primary keys.
// - The runbook's index read-back, and the tables each of its read-backs covers, are unchecked.
// - The break-glass table's line counts are pinned as literal text; nothing derives them from the files.
// Nothing here reads a catalogue or sends a statement.
import { fc, test as propertyTest } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import { readMigrationFiles } from "../src/migration-files.js";
import { billingPlantStatements } from "./support/billing-table-plants.js";
import {
  collapseWhitespace,
  readRepositoryFile,
  sorted,
} from "./support/m18-runbook-text.js";
import {
  quotedIn,
  topLevelParts,
} from "./support/provisioning-migration-text.js";
import { INSERT_STATEMENTS } from "./support/tenant-insert-probes.js";

const LEDGER = "credit_ledger_entries";
const BALANCES = "credit_balances";
const INTENTS = "payment_intents";
const EVENTS = "provider_events";
const W2_TABLES = [LEDGER, BALANCES, INTENTS, EVENTS] as const;

const migrations = readMigrationFiles();

/** The file's statements with the comment lines cut, in the case the database will read them. */
function codeOf(table: string): string {
  const found = migrations.find((file) =>
    file.fileName.endsWith(`_create_${table}.sql`),
  );
  if (found === undefined) throw new Error(`no migration creates ${table}`);
  return found.sql
    .split("\n")
    .filter((line) => !line.startsWith("--"))
    .join("\n");
}

/** What stands between the parenthesis at `open` and the one that closes it. */
function enclosedAt(text: string, open: number): string {
  let depth = 0;
  let inQuote = false;
  for (let index = open; index < text.length; index += 1) {
    const character = text.charAt(index);
    if (character === "'") inQuote = !inQuote;
    if (inQuote) continue;
    if (character === "(") depth += 1;
    if (character === ")") depth -= 1;
    if (depth === 0) return text.slice(open + 1, index);
  }
  throw new Error("a parenthesis is never closed");
}

interface Check {
  readonly name: string;
  readonly expression: string;
}

function checksOf(code: string): Check[] {
  return [...code.matchAll(/\bconstraint (\w+)\s+check \(/g)].map((match) => ({
    name: match[1] ?? "",
    expression: collapseWhitespace(
      enclosedAt(code, match.index + match[0].length - 1),
    ),
  }));
}

interface Column {
  readonly name: string;
  readonly isMandatory: boolean;
}

function columnsOf(code: string, table: string): Column[] {
  const head = `create table if not exists ${table} `;
  const body = enclosedAt(code, code.indexOf(head) + head.length);
  return topLevelParts(body)
    .filter((part) => !/^(constraint|primary key)\b/.test(part))
    .map((part) => ({
      name: part.split(/\s/)[0] ?? "",
      isMandatory: /\bnot null\b/.test(part) && !/\bdefault\b/.test(part),
    }));
}

type Row = Readonly<Record<string, string | null>>;

interface Insert {
  readonly table: string;
  readonly row: Row;
}

function insertOf(statement: string): Insert {
  const parsed =
    /^\s*insert into (\w+)\s*\(([^)]*)\)\s*values\s*\((.*)\)\s*$/s.exec(
      statement,
    );
  if (parsed === null) throw new Error(`not a one-row insert: ${statement}`);
  const [, table = "", columns = "", values = ""] = parsed;
  const names = columns.split(",").map((name) => name.trim());
  const literals = topLevelParts(values);
  if (names.length !== literals.length)
    throw new Error(`columns and values differ in number: ${statement}`);
  const row = Object.fromEntries(
    names.map((name, index) => [name, valueOf(literals[index] ?? "")]),
  );
  return { table, row };
}

function valueOf(literal: string): string | null {
  if (literal === "null") return null;
  return literal.startsWith("'") ? literal.slice(1, -1) : literal;
}

const CROSS_COLUMN_CHECKS: Readonly<Record<string, (row: Row) => boolean>> = {
  "(reverses_key is not null) = (kind = 'reversal')": (row) =>
    ((row["reverses_key"] ?? null) !== null) === (row["kind"] === "reversal"),
  "effect_ref is null or kind = 'spend'": (row) =>
    (row["effect_ref"] ?? null) === null || row["kind"] === "spend",
};

/** As Postgres judges a check: a null operand of a one-column check passes. An unread expression is an error. */
function passes(expression: string, row: Row): boolean {
  const crossColumn = CROSS_COLUMN_CHECKS[expression];
  if (crossColumn !== undefined) return crossColumn(row);

  const pattern = /^(\w+) ~ '([^']+)'$/.exec(expression);
  const range = /^(\w+) between (-?\d+) and (-?\d+)$/.exec(expression);
  const list = /^(\w+) in \(([^)]*)\)$/.exec(expression);
  const column = (pattern ?? range ?? list)?.[1];
  if (column === undefined)
    throw new Error(`no judge for the check: ${expression}`);
  const value = row[column] ?? null;
  if (value === null) return true;
  if (pattern !== null) return new RegExp(pattern[2] ?? "").test(value);
  if (range !== null)
    return (
      BigInt(value) >= BigInt(range[2] ?? "") &&
      BigInt(value) <= BigInt(range[3] ?? "")
    );
  return quotedIn(list?.[2] ?? "").includes(value);
}

/** The names of the checks the row breaks, and the mandatory columns it leaves out or nulls. */
function refusalsOf(statement: string, sqlOf = codeOf): string[] {
  const { table, row } = insertOf(statement);
  const code = sqlOf(table);
  const broken = checksOf(code)
    .filter(({ expression }) => !passes(expression, row))
    .map(({ name }) => name);
  const missing = columnsOf(code, table)
    .filter(
      ({ name, isMandatory }) => isMandatory && (row[name] ?? null) === null,
    )
    .map(({ name }) => `${name} is not given`);
  return [...broken, ...missing];
}

function probeInsertsOf(organizationId: string): string[] {
  return INSERT_STATEMENTS.filter(({ table }) =>
    (W2_TABLES as readonly string[]).includes(table),
  ).map(({ statement }) => statement(organizationId));
}

const FIRST_TEST_ID = 3;
const testOrganizationId = fc.integer({
  min: FIRST_TEST_ID,
  max: Number.MAX_SAFE_INTEGER,
});

describe("the planted and probe rows of W2's tables against the files' own checks", () => {
  it("reads every check the four files write, and has a judge for each", () => {
    for (const table of W2_TABLES) {
      const code = codeOf(table);
      const checks = checksOf(code);

      // The policy's `with check (…)` is not a column check.
      expect(checks).toHaveLength(
        [...code.matchAll(/(?<!with )\bcheck \(/g)].length,
      );
      expect(checks.length).toBeGreaterThan(0);
      for (const { expression } of checks) {
        expect(() => passes(expression, {})).not.toThrow();
      }
    }
  });

  propertyTest.prop([testOrganizationId], { numRuns: 200 })(
    "plants one row in each table that every check accepts, for any test organization",
    (id) => {
      const statements = billingPlantStatements(id);

      expect(statements.map((statement) => insertOf(statement).table)).toEqual([
        ...W2_TABLES,
      ]);
      expect(statements.flatMap((statement) => refusalsOf(statement))).toEqual(
        [],
      );
    },
  );

  it("probes each table with a row every check accepts, so that only a key or the policy can refuse it", () => {
    const probes = probeInsertsOf("7");

    expect(probes.map((statement) => insertOf(statement).table)).toEqual([
      ...W2_TABLES,
    ]);
    expect(probes.flatMap((statement) => refusalsOf(statement))).toEqual([]);
  });

  it.each([
    [
      2,
      "'bill-plant-pack'",
      "'bill_plant_pack'",
      "payment_intents_pack_id_shape",
    ],
    [2, "'MDL'", "'mdl'", "payment_intents_currency_shape"],
    [2, "'pending'", "'paid'", "payment_intents_status_is_known"],
    [2, ", 100, ", ", 0, ", "payment_intents_amount_minor_in_range"],
    [3, "'pending'", "'unknown'", "provider_events_event_status_is_known"],
    [3, "'mock'", "'Mock'", "provider_events_provider_shape"],
    [
      3,
      "'bill-plant-event-7'",
      "'two words'",
      "provider_events_dedupe_key_shape",
    ],
  ])(
    "sees plant %i refused when %s becomes %s",
    (index, from, to, constraint) => {
      const plant = billingPlantStatements(7)[index] ?? "";

      expect(plant).toContain(from);
      expect(refusalsOf(plant.replace(from, to))).toEqual([constraint]);
    },
  );

  it("sees a plant refused when the file narrows a check, and when a mandatory column is left out", () => {
    const [, , , event = ""] = billingPlantStatements(7);
    const narrowed = (table: string): string =>
      codeOf(table).replace("('pending', 'succeeded',", "('succeeded',");

    expect(refusalsOf(event, narrowed)).toEqual([
      "provider_events_event_status_is_known",
    ]);
    expect(
      refusalsOf("insert into provider_events (provider) values ('mock')"),
    ).toEqual([
      "organization_id is not given",
      "dedupe_key is not given",
      "event_status is not given",
    ]);
  });

  // Both keys lead with no organization (ADR 0200 d3), so a repeat across organizations refuses the second plant.
  propertyTest.prop(
    [fc.uniqueArray(testOrganizationId, { minLength: 2, maxLength: 5 })],
    { numRuns: 200 },
  )(
    "gives the global keys of any organizations' plants, and of the probe, no value twice",
    (ids) => {
      const inserts = [
        ...ids.flatMap((id) => billingPlantStatements(id)),
        ...probeInsertsOf("7"),
      ].map(insertOf);
      const globalKeys = inserts.flatMap(({ table, row }) => {
        const own =
          table === INTENTS
            ? row["provider_payment_id"]
            : table === EVENTS
              ? row["dedupe_key"]
              : undefined;
        return own === undefined || own === null
          ? []
          : [`${table} ${String(row["provider"])} ${own}`];
      });

      expect(globalKeys).toHaveLength(2 * ids.length + 1);
      expect(new Set(globalKeys).size).toBe(globalKeys.length);
    },
  );
});

// The PostgreSQL manual, "Regular Expression Details": the numbers of a bound run from 0 to 255. A check's pattern is
// compiled when a row is judged, so a larger bound would pass the apply and fail every insert after the file froze.
const LARGEST_POSTGRES_BOUND = 255;
const LARGEST_POSTGRES_IDENTIFIER = 63;

function boundsOf(code: string): number[] {
  return checksOf(code).flatMap(({ expression }) =>
    [...expression.matchAll(/\{(\d+)(?:,(\d*))?\}/g)]
      .flatMap(([, low, high]) => [low, high])
      .filter((bound) => bound !== undefined && bound !== "")
      .map(Number),
  );
}

describe("what Postgres would take and then refuse, or cut short, once the files are frozen", () => {
  it.each(W2_TABLES)(
    "keeps every repetition bound of %s within what a Postgres pattern may state",
    (table) => {
      expect(
        boundsOf(codeOf(table)).filter(
          (bound) => bound > LARGEST_POSTGRES_BOUND,
        ),
      ).toEqual([]);
    },
  );

  it("reads the bounds: the event key is at the limit, and one more is seen", () => {
    const code = codeOf(EVENTS);

    expect(Math.max(...boundsOf(code))).toBe(LARGEST_POSTGRES_BOUND);
    expect(
      Math.max(...boundsOf(code.replace("{1,255}", "{1,256}"))),
    ).toBeGreaterThan(LARGEST_POSTGRES_BOUND);
    expect(new RegExp("^[!-~]{1,256}$").test("a")).toBe(true);
  });

  // A longer name is cut with a notice, and then neither a read-back nor a store's match by name would find it.
  it("names no constraint or index longer than an identifier holds", () => {
    const names = W2_TABLES.flatMap((table) => [
      ...keyIndexNamesOf(table),
      ...checksOf(codeOf(table)).map(({ name }) => name),
    ]);

    expect(names.length).toBeGreaterThan(W2_TABLES.length);
    expect(
      names.filter((name) => name.length > LARGEST_POSTGRES_IDENTIFIER),
    ).toEqual([]);
  });
});

const runbook = readRepositoryFile(
  "docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md",
);
const sectionStart = runbook.indexOf(
  "## For `0064_create_credit_ledger_entries.sql`",
);
const section = runbook.slice(
  sectionStart,
  runbook.indexOf("\n## ", sectionStart + 1),
);

const sqlStatements = [...section.matchAll(/```sql\n([\s\S]*?)```/g)]
  .flatMap(([, block = ""]) => block.replace(/--.*$/gm, "").split(";"))
  .map(collapseWhitespace)
  .filter((statement) => statement !== "");

function primaryKeyOf(table: string): string[] {
  const columns = /primary key \(([^)]*)\)/.exec(codeOf(table))?.[1];
  if (columns === undefined) throw new Error(`${table} states no primary key`);
  return columns.split(", ");
}

interface GrantedColumns {
  readonly table: string;
  readonly privilege: string;
  readonly columns: readonly string[];
}

function columnGrantsIn(statements: readonly string[]): GrantedColumns[] {
  return statements.flatMap((statement) => {
    const table = /^GRANT .+ ON TABLE public\.(\w+) /i.exec(statement)?.[1];
    if (table === undefined) return [];
    return [...statement.matchAll(/(\w+) \(([^)]*)\)/g)].map(
      ([, privilege = "", columns = ""]) => ({
        table,
        privilege: privilege.toUpperCase(),
        columns: columns.split(", "),
      }),
    );
  });
}

function movedKeyColumns(statements: readonly string[]): string[] {
  return columnGrantsIn(statements)
    .filter(({ privilege }) => privilege === "UPDATE")
    .flatMap(({ table, columns }) =>
      columns
        .filter((column) => primaryKeyOf(table).includes(column))
        .map((column) => `${table}.${column}`),
    );
}

describe("what D15's grants must never give, read against the files' keys", () => {
  it("lets no column of any primary key move, and no ledger or event column at all", () => {
    const updates = columnGrantsIn(sqlStatements).filter(
      ({ privilege }) => privilege === "UPDATE",
    );

    expect(movedKeyColumns(sqlStatements)).toEqual([]);
    expect(updates.map(({ table }) => table)).toEqual([BALANCES, INTENTS]);
  });

  it("sees a grant that would move a key", () => {
    expect(
      movedKeyColumns([
        "GRANT UPDATE (status, order_ref) ON TABLE public.payment_intents TO app_designs",
      ]),
    ).toEqual(["payment_intents.order_ref"]);
  });
});

/** The indexes a file makes: its primary key's, each unique constraint's, and each index it creates. */
function keyIndexNamesOf(table: string): string[] {
  const code = codeOf(table);
  const named = (pattern: RegExp): string[] =>
    [...code.matchAll(pattern)].map((match) => match[1] ?? "");
  return [
    `${table}_pkey`,
    ...named(/\bconstraint (\w+) unique\b/g),
    ...named(/\bcreate (?:unique )?index if not exists (\w+)/g),
  ];
}

function tablesNamedBy(statement: string): string[] {
  return W2_TABLES.filter((table) =>
    new RegExp(`'(?:public\\.)?${table}'`).test(statement),
  );
}

/** The statements that read some of W2's tables and leave another of them out. */
function partialReadsAmong(statements: readonly string[]): string[] {
  return statements.filter((statement) => {
    const named = tablesNamedBy(statement).length;
    return named > 0 && named < W2_TABLES.length;
  });
}

describe("the runbook's read-backs for W2's tables", () => {
  it("expects exactly the indexes the four files make", () => {
    const start = section.indexOf("-- Indexes: expect exactly six");
    const comment = section.slice(
      start,
      section.indexOf("select tablename, indexname, indexdef", start),
    );
    const listed = comment.match(
      /\b(?:credit|payment|provider)_\w+_(?:pkey|unique|grant)\b/g,
    );
    const made = W2_TABLES.flatMap(keyIndexNamesOf);

    expect(start).toBeGreaterThan(-1);
    expect(made).toHaveLength(6);
    expect(sorted(listed ?? [])).toEqual(sorted(made));
  });

  // A read-back that left a table out would answer clean for a table nobody looked at. A `GRANT` names its table
  // unquoted, so none is counted here.
  it("covers all four tables in every statement that reads any of them", () => {
    const reads = sqlStatements.filter(
      (statement) => tablesNamedBy(statement).length > 0,
    );
    const short =
      "select count(*) from pg_class where oid in ('public.payment_intents'::regclass)";

    expect(reads.length).toBeGreaterThanOrEqual(12);
    expect(partialReadsAmong(reads)).toEqual([]);
    expect(partialReadsAmong([short])).toEqual([short]);
  });
});

const M18_TENANT_TABLE_COUNT = 27;
// Three lines for each of M18's tables and two for each later one, whose default is not given back.
const LINES_PER_M18_TABLE = 3;
const LINES_PER_LATER_TABLE = 2;
/** The files, from M23 on, that each add a tenant table. */
const LATER_TABLE_VERSIONS = [57, 61, 62, 64, 65, 66, 67];

const breakGlass = readRepositoryFile("docs/runbooks/m18-break-glass.md");
const LEDGER_ROW =
  /^\| (\d+)[^|]*after-`0055` form \| [^|]+ \| (\d+) \| (\d+) \|$/gm;

describe("the break-glass table of lines emitted", () => {
  it("names, in the version list, every file that creates a tenant table after 0054", () => {
    const creating = migrations
      .filter(
        ({ version, sql }) =>
          version > 54 &&
          /^ {2}organization_id bigint [^,]*references organizations/m.test(
            sql,
          ) &&
          /^alter table \w+ force row level security;/m.test(sql),
      )
      .map(({ version }) => version);

    expect(creating).toEqual(LATER_TABLE_VERSIONS);
  });

  it("states the tables and lines that follow from the files at every ledger level it lists", () => {
    const rows = [...breakGlass.matchAll(LEDGER_ROW)].map(
      ([, ledger, tables, lines]) => ({
        ledger: Number(ledger),
        tables: Number(tables),
        lines: Number(lines),
      }),
    );
    const derived = rows.map(({ ledger }) => {
      const later = LATER_TABLE_VERSIONS.filter(
        (version) => version <= ledger,
      ).length;
      return {
        ledger,
        tables: M18_TENANT_TABLE_COUNT + later,
        lines:
          LINES_PER_M18_TABLE * M18_TENANT_TABLE_COUNT +
          LINES_PER_LATER_TABLE * later,
      };
    });

    expect(rows.map(({ ledger }) => ledger)).toEqual([
      55, 57, 61, 62, 64, 65, 66, 67,
    ]);
    expect(rows).toEqual(derived);
  });
});
