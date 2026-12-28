import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Reads the persistence source, no database. The application role holds `DELETE` and a column `UPDATE` on
 * `daily_allowance_usage` and only `SELECT` on `account_premium_passes` (W3-7), so the code must not write more than
 * the grants allow: this reads statement text, and its controls feed the detector a planted statement it must flag.
 */
const PERSISTENCE_SRC = join(
  fileURLToPath(new URL("..", import.meta.url)),
  "src",
);
const GUARDED_TABLES = ["daily_allowance_usage", "account_premium_passes"];

function withoutComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");
}

function statementTextsIn(code: string): string[] {
  return code
    .split("`")
    .filter((_, index) => index % 2 === 1)
    .map((text) => text.replace(/\s+/g, " ").toLowerCase());
}

/** The write a statement text makes on a guarded table, as `verb table`; an upsert's `do update` is an update. */
function writesOf(statement: string): string[] {
  const writes: string[] = [];
  const inserted = [...statement.matchAll(/\binsert into (\w+)/g)].map(
    (match) => match[1] ?? "",
  );
  for (const table of inserted) writes.push(`insert ${table}`);
  if (/\bdo update set\b/.test(statement)) {
    for (const table of inserted) writes.push(`update ${table}`);
  }
  for (const [pattern, verb] of [
    [/\bdelete from (\w+)/g, "delete"],
    [/\bupdate (\w+)(?: as \w+)? set\b/g, "update"],
    [/\btruncate (?:table )?(\w+)/g, "truncate"],
  ] as const) {
    for (const match of statement.matchAll(pattern)) {
      writes.push(`${verb} ${match[1] ?? ""}`);
    }
  }
  return writes.filter((write) =>
    GUARDED_TABLES.includes(write.split(" ")[1] ?? ""),
  );
}

/** `function: verb table` for every write on a guarded table in the source, by the last function declared before it, or
 *  `(top level)` before the first one, where a store's class usually stands. */
function writeSitesIn(source: string): string[] {
  const code = withoutComments(source);
  const declared = [...code.matchAll(/\bfunction\s+(\w+)/g)].map((match) => ({
    name: match[1] ?? "",
    index: match.index,
  }));
  const starts = [{ name: "(top level)", index: 0 }, ...declared];
  return starts.flatMap(({ name, index }, position) => {
    const end = starts[position + 1]?.index ?? code.length;
    return statementTextsIn(code.slice(index, end)).flatMap((statement) =>
      writesOf(statement).map((write) => `${name}: ${write}`),
    );
  });
}

function persistenceSourceWrites(): { files: number; sites: string[] } {
  const files = readdirSync(PERSISTENCE_SRC, { withFileTypes: true }).filter(
    (entry) => entry.isFile() && entry.name.endsWith(".ts"),
  );
  const sites = files.flatMap(({ name }) =>
    writeSitesIn(readFileSync(join(PERSISTENCE_SRC, name), "utf8")).map(
      (site) => `${name}: ${site}`,
    ),
  );
  return { files: files.length, sites };
}

describe("the write sites of the two entitlement tables, read from source", () => {
  const PLANTED_DELETE =
    "function wipe(scope) { return scope.sql`delete from daily_allowance_usage where true`; }";
  const PLANTED_UPDATE =
    "function grant(scope) { return scope.sql`update account_premium_passes set expires_at = 'infinity'`; }";
  const PLANTED_UPSERT =
    "function bump(scope) { return scope.sql`insert into account_premium_passes (a) select 1 on conflict (a) do update set a = 2`; }";

  const PLANTED_IN_A_CLASS =
    "class Store { wipe(scope) { return scope.sql`delete from daily_allowance_usage`; } }";

  it("flags a write in a class method, with and without a function declared after it (control)", () => {
    const expected = ["(top level): delete daily_allowance_usage"];

    expect(writeSitesIn(PLANTED_IN_A_CLASS)).toEqual(expected);
    expect(
      writeSitesIn(`${PLANTED_IN_A_CLASS}\nfunction later() { return 1; }`),
    ).toEqual(expected);
  });

  it("flags a planted delete, update and upsert, and skips prose and another table (control)", () => {
    expect(writeSitesIn(PLANTED_DELETE)).toEqual([
      "wipe: delete daily_allowance_usage",
    ]);
    expect(writeSitesIn(PLANTED_UPDATE)).toEqual([
      "grant: update account_premium_passes",
    ]);
    expect(writeSitesIn(PLANTED_UPSERT)).toEqual([
      "bump: insert account_premium_passes",
      "bump: update account_premium_passes",
    ]);
    expect(
      writeSitesIn(
        "// delete from daily_allowance_usage\nfunction f(s) { return s.sql`delete from rate_limit_counters`; }",
      ),
    ).toEqual([]);
  });

  it("holds that daily_allowance_usage is deleted from only by pruneDaysBeforeStatement, updated only by spendOneStatement's upsert, and account_premium_passes never written", () => {
    const { files, sites } = persistenceSourceWrites();

    expect(files).toBeGreaterThan(50);
    expect(sites.sort()).toEqual([
      "daily-allowance-statements.ts: pruneDaysBeforeStatement: delete daily_allowance_usage",
      "daily-allowance-statements.ts: spendOneStatement: insert daily_allowance_usage",
      "daily-allowance-statements.ts: spendOneStatement: update daily_allowance_usage",
    ]);
  });
});
