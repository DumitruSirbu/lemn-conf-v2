import { describe, expect, it } from "vitest";

import {
  pruneDaysBeforeStatement,
  spendOneStatement,
  usedOnStatement,
} from "../src/daily-allowance-statements.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import { expiryOfStatement } from "../src/premium-pass-statements.js";
import {
  collapseWhitespace,
  fencedBlocksOf,
  readRepositoryFile,
  textBetween,
} from "./support/m18-runbook-text.js";
import { statementsBuiltUnder } from "./support/recording-scoped-executor.js";

/**
 * M21 W3 slices S2a to S2d, adversarial (no database): the two migrations against `0054`'s canonical text and against
 * each other, the four statements against the tables those migrations create, and the grants the runbook tells the owner
 * to issue against what the statements need. Each source is read where it lives, so a change in one that the others do
 * not follow turns a case red. Every analysis takes its text as an argument, and a mutant case shows it bites.
 */
const MIGRATIONS = "packages/persistence/src/migrations/";
const USAGE_FILE = "0061_create_daily_allowance_usage.sql";
const PASS_FILE = "0062_create_account_premium_passes.sql";
const CANONICAL_FILE = "0054_enable_row_level_security.sql";
const GRANTS_RUNBOOK =
  "docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md";
const M21_SECTION_HEADING =
  "## For `0061_create_daily_allowance_usage.sql` and `0062_create_account_premium_passes.sql` (M21 wave W3, added 2026-12-26)";
const STEP_5_START = "**5. The three grants, as the owner role";
const STEP_5_END = "**6. Read back, as the owner";
const APPLICATION_ROLE = "app_designs";
const ORGANIZATION = parseOrganizationId(41_017);
const ACCOUNT_ID = "B".repeat(21);
const DAY = "2025-03-10";

interface TableFacts {
  readonly table: string;
  readonly file: string;
  readonly columns: readonly string[];
  readonly primaryKey: readonly string[];
}

const USAGE = tableFactsOf("daily_allowance_usage", USAGE_FILE);
const PASSES = tableFactsOf("account_premium_passes", PASS_FILE);

describe("the policy both files write is 0054's, byte for byte", () => {
  const canonical = policyExpressionsIn(migrationText(CANONICAL_FILE));

  it("takes 0054 as one expression, the same in `using` and in `with check`, over all its tables", () => {
    expect(canonical.length).toBeGreaterThanOrEqual(27);
    expect(new Set(canonical.map(({ using }) => using)).size).toBe(1);
    expect(canonical.every(({ using, withCheck }) => using === withCheck)).toBe(
      true,
    );
  });

  it.each([USAGE_FILE, PASS_FILE])(
    "%s writes one policy, named as 0054's, with 0054's expression in both halves",
    (file) => {
      const [only, ...others] = policyExpressionsIn(migrationText(file));

      expect(others).toEqual([]);
      expect(only).toEqual({
        ...canonical[0],
        table: tableOfFile(file),
      });
    },
  );

  it("sees a widened policy: the extractor returns the changed text, so the comparison above would fail", () => {
    const widened = migrationText(USAGE_FILE).replace(
      "with check (organization_id = (select",
      "with check (true or organization_id = (select",
    );

    expect(policyExpressionsIn(widened)[0]?.withCheck).not.toBe(
      canonical[0]?.withCheck,
    );
  });
});

describe("neither file names the other's table, and each guards its own", () => {
  it.each([
    [USAGE_FILE, USAGE, PASSES],
    [PASS_FILE, PASSES, USAGE],
  ])(
    "%s mentions %s's table and never the other's, not even in a comment",
    (file, own, other) => {
      const text = migrationText(file);

      expect(text).toContain(own.table);
      expect(text).not.toContain(other.table);
    },
  );

  it.each([
    [USAGE_FILE, USAGE, "0061"],
    [PASS_FILE, PASSES, "0062"],
  ])(
    "%s resolves only its own table through `regclass`, and raises under its own number",
    (file, own, number) => {
      const text = migrationText(file);

      expect([...text.matchAll(/'(\w+)'::regclass/g)].map((m) => m[1])).toEqual(
        [own.table],
      );
      expect(text).toContain(`raise exception '${number}: ${own.table} `);
      expect(
        [...text.matchAll(/raise exception '(\d{4}): /g)].map((m) => m[1]),
      ).toEqual([number]);
    },
  );

  it.each([
    [USAGE_FILE, USAGE],
    [PASS_FILE, PASSES],
  ])(
    "%s runs each statement that changes row security on its own table, and no other",
    (file, own) => {
      const statements = migrationText(file)
        .split("\n")
        .filter((line) => !line.startsWith("--"))
        .join("\n")
        .split(";");
      const touching = statements.filter((statement) =>
        /\b(enable|force|disable)\s+row\s+level|\bpolicy\b/.test(statement),
      );

      expect(touching.length).toBeGreaterThanOrEqual(4);
      for (const statement of touching) {
        expect(statement).toMatch(new RegExp(`\\b${own.table}\\b`));
      }
    },
  );

  it("gives the second table's header no word that describes the first (a pasted header would be a lie)", () => {
    const usageHeader = headerOf(migrationText(USAGE_FILE));
    const passHeader = headerOf(migrationText(PASS_FILE));

    expect(usageHeader).not.toMatch(/premium|pass\b/i);
    expect(passHeader).not.toMatch(/allowance|nightly prune/i);
  });
});

describe("the primary key is the conflict target the spend names, and every column a statement names exists", () => {
  it("lists the usage table's key as organization, account, day", () => {
    expect(USAGE.primaryKey).toEqual(["organization_id", "account_id", "day"]);
    expect(PASSES.primaryKey).toEqual(["organization_id", "account_id"]);
  });

  it("names, in the spend's `on conflict`, exactly the columns of the usage table's primary key, in order", async () => {
    const spend = await spendText();

    expect(conflictTargetOf(spend)).toEqual(USAGE.primaryKey);
  });

  it.each([
    ["the spend", spendText, USAGE],
    ["the read", usedOnText, USAGE],
    ["the prune", pruneText, USAGE],
    ["the pass read", expiryText, PASSES],
  ])(
    "%s names only columns its table has, every other word being SQL or the table",
    async (_name, textOf, table) => {
      const text = await textOf();
      const named = identifiersIn(text).filter(
        (word) => !SQL_WORDS.has(word) && word !== table.table,
      );

      expect(named.length).toBeGreaterThan(0);
      for (const word of named)
        expect(table.columns, `${word} in: ${text}`).toContain(word);
    },
  );

  it("writes in the spend's insert only columns the table has, with the organization first", async () => {
    const written = insertColumnsOf(await spendText());

    expect(written).toEqual(["organization_id", "account_id", "day", "used"]);
    for (const column of written) expect(USAGE.columns).toContain(column);
  });

  it("holds a check on every column the checks promise, so a stray pre-existing table cannot stand in", () => {
    const usage = migrationText(USAGE_FILE);
    const passes = migrationText(PASS_FILE);

    for (const name of [
      "daily_allowance_usage_account_id_shape",
      "daily_allowance_usage_used_is_positive",
    ]) {
      expect(
        usage.match(new RegExp(`constraint ${name} check`, "g")),
      ).toHaveLength(1);
    }
    for (const name of [
      "account_premium_passes_account_id_shape",
      "account_premium_passes_expires_at_in_range",
    ]) {
      expect(
        passes.match(new RegExp(`constraint ${name}\\b`, "g")),
      ).toHaveLength(1);
    }
    // Neither file adds a key or a check outside `create table if not exists`, which Postgres skips over a table of the
    // same name: so the grants runbook's preflight, which stops on an existing table, is the only guard.
    for (const text of [usage, passes]) {
      expect(text).not.toMatch(/\balter\s+table\b[^;]*\badd\b/);
      expect(text).not.toMatch(/\bcreate\s+(unique\s+)?index\b[^;]*\bunique\b/);
    }
  });

  it("sends the figure into the statement as the only number the guard compares: `used < figure` and `figure >= 1`", async () => {
    const spend = await spendText();

    expect(spend).toContain("where ?::int >= 1");
    expect(spend).toContain("where allowance.used < ?::int");
  });
});

describe("the grants the runbook tells the owner to issue cover what each statement needs, and no more", () => {
  const grants = grantsOfRunbook();

  it("parses D7's three statements: table-level select and delete, four insert columns and update of used, select on passes", () => {
    expect(grants.get("daily_allowance_usage")).toEqual({
      tablePrivileges: ["DELETE", "SELECT"],
      columnPrivileges: {
        INSERT: ["account_id", "day", "organization_id", "used"],
        UPDATE: ["used"],
      },
    });
    expect(grants.get("account_premium_passes")).toEqual({
      tablePrivileges: ["SELECT"],
      columnPrivileges: {},
    });
  });

  it.each([
    ["the spend", spendText, USAGE],
    ["the read", usedOnText, USAGE],
    ["the prune", pruneText, USAGE],
    ["the pass read", expiryText, PASSES],
  ])("%s needs nothing the grants leave out", async (_name, textOf, table) => {
    const needed = privilegesNeededBy(await textOf(), table);
    const held = grants.get(table.table);

    expect(held).toBeDefined();
    expect(unmetNeeds(needed, held)).toEqual([]);
  });

  it("holds an update of `used` and of nothing else for the usage table, which is all the spend's do-update writes", async () => {
    const needed = privilegesNeededBy(await spendText(), USAGE);

    expect(needed.columns["UPDATE"]).toEqual(["used"]);
    expect(
      grants.get("daily_allowance_usage")?.columnPrivileges["UPDATE"],
    ).toEqual(["used"]);
  });

  it("asks for select on every column the spend reads: the conflict target, the do-update's where and the returning", async () => {
    const needed = privilegesNeededBy(await spendText(), USAGE);

    expect(needed.columns["SELECT"]).toEqual([
      "account_id",
      "day",
      "organization_id",
      "used",
    ]);
  });

  it("grants no privilege that no statement of the two stores uses (a widening would be unexplained)", async () => {
    const usage = grants.get("daily_allowance_usage");
    const everyUsageNeed = [
      privilegesNeededBy(await spendText(), USAGE),
      privilegesNeededBy(await usedOnText(), USAGE),
      privilegesNeededBy(await pruneText(), USAGE),
    ];
    const tableNeeds = new Set(everyUsageNeed.flatMap(tableLevelNeedsOf));

    expect([...(usage?.tablePrivileges ?? [])].sort()).toEqual(
      [...tableNeeds].sort(),
    );
    expect(grants.get("account_premium_passes")?.tablePrivileges).toEqual([
      ...new Set(
        tableLevelNeedsOf(privilegesNeededBy(await expiryText(), PASSES)),
      ),
    ]);
  });

  describe("the analysis bites", () => {
    it("reports an insert column the grant leaves out", async () => {
      const needed = privilegesNeededBy(await spendText(), USAGE);

      expect(
        unmetNeeds(needed, {
          tablePrivileges: ["DELETE", "SELECT"],
          columnPrivileges: {
            INSERT: ["account_id", "day", "organization_id"],
            UPDATE: ["used"],
          },
        }),
      ).toEqual(["INSERT(used)"]);
    });

    it("reports a missing select, a missing delete and a missing update", async () => {
      const spend = privilegesNeededBy(await spendText(), USAGE);
      const prune = privilegesNeededBy(await pruneText(), USAGE);
      const all = {
        INSERT: ["account_id", "day", "organization_id", "used"],
        UPDATE: ["used"],
      };

      expect(
        unmetNeeds(spend, {
          tablePrivileges: ["DELETE"],
          columnPrivileges: all,
        }),
      ).toEqual([
        "SELECT(account_id)",
        "SELECT(day)",
        "SELECT(organization_id)",
        "SELECT(used)",
      ]);
      expect(
        unmetNeeds(prune, {
          tablePrivileges: ["SELECT"],
          columnPrivileges: all,
        }),
      ).toEqual(["DELETE"]);
      expect(
        unmetNeeds(spend, {
          tablePrivileges: ["SELECT"],
          columnPrivileges: { INSERT: all.INSERT },
        }),
      ).toEqual(["UPDATE(used)"]);
    });
  });
});

// ---------------------------------------------------------------------------------------------------------------------

/** What the four statements say that is not a column: keywords, types, functions and the aliases they define. */
const SQL_WORDS = new Set([
  "insert",
  "into",
  "as",
  "allowance",
  "select",
  "where",
  "on",
  "conflict",
  "do",
  "update",
  "set",
  "returning",
  "from",
  "and",
  "bigint",
  "text",
  "date",
  "int",
  "count",
  "with",
  "removed",
  "delete",
  "excluded",
]);

function migrationText(fileName: string): string {
  return readRepositoryFile(`${MIGRATIONS}${fileName}`);
}

function tableOfFile(file: string): string {
  return file === USAGE_FILE ? USAGE.table : PASSES.table;
}

function headerOf(sql: string): string {
  return sql
    .split("\n")
    .filter((line) => line.startsWith("--"))
    .join(" ");
}

interface PolicyExpressions {
  readonly table?: string;
  readonly using: string;
  readonly withCheck: string;
}

/** Every `create policy organization_isolation` of a text, with its two expressions as written, whitespace gathered. */
function policyExpressionsIn(sql: string): PolicyExpressions[] {
  const found: PolicyExpressions[] = [];
  const pattern =
    /create policy organization_isolation on (\w+) as permissive for all to public\s+using \(([\s\S]*?)\)\s+with check \(([\s\S]*?)\);/g;
  for (const match of sql.matchAll(pattern)) {
    found.push({
      table: match[1] ?? "",
      using: collapseWhitespace(match[2] ?? ""),
      withCheck: collapseWhitespace(match[3] ?? ""),
    });
  }
  return found;
}

function tableFactsOf(table: string, file: string): TableFacts {
  const sql = migrationText(file);
  const body = bodyOfCreateTable(sql, table);
  const items = splitAtDepthZero(body);
  const columns = items
    .map((item) => /^(\w+)\s/.exec(collapseWhitespace(item))?.[1] ?? "")
    .filter(
      (name) => name !== "" && name !== "primary" && name !== "constraint",
    );
  const keyItem = items
    .map(collapseWhitespace)
    .find((item) => item.startsWith("primary key"));
  const primaryKey = (/\(([^)]*)\)/.exec(keyItem ?? "")?.[1] ?? "")
    .split(",")
    .map((name) => name.trim());
  return { table, file, columns, primaryKey };
}

function bodyOfCreateTable(sql: string, table: string): string {
  const start = sql.indexOf(`create table if not exists ${table} (`);
  if (start === -1) throw new Error(`no create table for ${table}`);
  const open = sql.indexOf("(", start);
  let depth = 0;
  for (let index = open; index < sql.length; index += 1) {
    if (sql[index] === "(") depth += 1;
    if (sql[index] === ")") depth -= 1;
    if (depth === 0) return sql.slice(open + 1, index);
  }
  throw new Error(`unbalanced create table for ${table}`);
}

function splitAtDepthZero(text: string): string[] {
  const items: string[] = [];
  let depth = 0;
  let current = "";
  for (const character of text) {
    if (character === "(") depth += 1;
    if (character === ")") depth -= 1;
    if (character === "," && depth === 0) {
      items.push(current);
      current = "";
    } else {
      current += character;
    }
  }
  items.push(current);
  return items;
}

async function textsOfStatements(): Promise<Record<string, string>> {
  const recorded = await statementsBuiltUnder(ORGANIZATION, (scope) => [
    spendOneStatement(scope, { accountId: ACCOUNT_ID, day: DAY, figure: 3 }),
    usedOnStatement(scope, { accountId: ACCOUNT_ID, day: DAY }),
    pruneDaysBeforeStatement(scope, DAY),
    expiryOfStatement(scope, ACCOUNT_ID),
  ]);
  const [spend, usedOn, prune, expiry] = recorded.map((statement) =>
    collapseWhitespace(statement.text),
  );
  return {
    spend: spend ?? "",
    usedOn: usedOn ?? "",
    prune: prune ?? "",
    expiry: expiry ?? "",
  };
}

const spendText = async () => (await textsOfStatements())["spend"] ?? "";
const usedOnText = async () => (await textsOfStatements())["usedOn"] ?? "";
const pruneText = async () => (await textsOfStatements())["prune"] ?? "";
const expiryText = async () => (await textsOfStatements())["expiry"] ?? "";

function identifiersIn(text: string): string[] {
  return [...text.matchAll(/\b[a-z_][a-z0-9_]*\b/g)].map((match) => match[0]);
}

function conflictTargetOf(text: string): string[] {
  const target = /on conflict \(([^)]*)\)/.exec(text)?.[1];
  if (target === undefined) throw new Error("no conflict target");
  return target.split(",").map((name) => name.trim());
}

function insertColumnsOf(text: string): string[] {
  const list = /insert into \w+(?: as \w+)? \(([^)]*)\)/.exec(text)?.[1];
  if (list === undefined) throw new Error("no insert column list");
  return list.split(",").map((name) => name.trim());
}

interface PrivilegeNeeds {
  readonly table: string[];
  readonly columns: Record<string, string[]>;
}

/**
 * What a statement needs under PostgreSQL's rules: `INSERT` of the listed columns, `UPDATE` of each `set` target,
 * `DELETE` for a delete, and `SELECT` of every column it reads anywhere else (a conflict target, a `where`, a
 * `returning`, a select list). Read from the statement's own text.
 */
function privilegesNeededBy(text: string, table: TableFacts): PrivilegeNeeds {
  const table_: string[] = [];
  const columns: Record<string, string[]> = {};
  const add = (privilege: string, column: string) => {
    const list = columns[privilege] ?? [];
    if (!list.includes(column)) list.push(column);
    columns[privilege] = list.sort();
  };

  const inserted = /insert into \w+(?: as \w+)? \(([^)]*)\)/.exec(text)?.[1];
  let readable = text;
  if (inserted !== undefined) {
    for (const column of inserted.split(",")) add("INSERT", column.trim());
    readable = readable.replace(/insert into \w+(?: as \w+)? \([^)]*\)/, "");
  }
  for (const target of text.matchAll(/\bset (\w+) =/g)) {
    add("UPDATE", target[1] ?? "");
    readable = readable.replace(`set ${target[1] ?? ""} =`, "set =");
  }
  if (/\bdelete from\b/.test(text)) table_.push("DELETE");
  for (const word of identifiersIn(readable)) {
    if (table.columns.includes(word)) add("SELECT", word);
  }
  return { table: table_, columns };
}

/** `SELECT` is held at table level when any column is read: the grant is one statement for the whole table. */
function tableLevelNeedsOf(needs: PrivilegeNeeds): string[] {
  return [
    ...needs.table,
    ...(needs.columns["SELECT"] === undefined ? [] : ["SELECT"]),
  ];
}

interface GrantedPrivileges {
  readonly tablePrivileges: readonly string[];
  readonly columnPrivileges: Readonly<Record<string, readonly string[]>>;
}

function unmetNeeds(
  needed: PrivilegeNeeds,
  held: GrantedPrivileges | undefined,
): string[] {
  const unmet: string[] = [];
  for (const privilege of needed.table) {
    if (!held?.tablePrivileges.includes(privilege)) unmet.push(privilege);
  }
  for (const [privilege, columns] of Object.entries(needed.columns)) {
    if (held?.tablePrivileges.includes(privilege)) continue;
    for (const column of columns) {
      if (!held?.columnPrivileges[privilege]?.includes(column)) {
        unmet.push(`${privilege}(${column})`);
      }
    }
  }
  return unmet;
}

/** The `GRANT` statements of step 5 of the M21 section, parsed: table-level privileges and column lists by privilege. */
function grantsOfRunbook(): Map<string, GrantedPrivileges> {
  const section = readRepositoryFile(GRANTS_RUNBOOK).slice(
    readRepositoryFile(GRANTS_RUNBOOK).indexOf(M21_SECTION_HEADING),
  );
  const [block] = fencedBlocksOf(
    textBetween(section, STEP_5_START, STEP_5_END),
  );
  if (block === undefined) throw new Error("step 5 holds no code block");
  const parsed = new Map<string, GrantedPrivileges>();
  for (const statement of block
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean)) {
    const match = /^GRANT (.+) ON TABLE public\.(\w+) TO (\w+)$/s.exec(
      collapseWhitespace(statement),
    );
    if (match === null) throw new Error(`not a grant: ${statement}`);
    expect(match[3]).toBe(APPLICATION_ROLE);
    const tablePrivileges: string[] = [];
    const columnPrivileges: Record<string, string[]> = {};
    for (const item of splitAtDepthZero(match[1] ?? "").map((s) => s.trim())) {
      const columnItem = /^(\w+) \(([^)]*)\)$/.exec(item);
      if (columnItem === null) {
        tablePrivileges.push(item);
      } else {
        columnPrivileges[columnItem[1] ?? ""] = (columnItem[2] ?? "")
          .split(",")
          .map((name) => name.trim())
          .sort();
      }
    }
    const table = match[2] ?? "";
    const before = parsed.get(table);
    parsed.set(table, {
      tablePrivileges: [
        ...(before?.tablePrivileges ?? []),
        ...tablePrivileges,
      ].sort(),
      columnPrivileges: { ...before?.columnPrivileges, ...columnPrivileges },
    });
  }
  return parsed;
}
