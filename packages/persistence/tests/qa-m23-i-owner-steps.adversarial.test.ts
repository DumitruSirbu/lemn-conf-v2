import { readdirSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { MigrationSequenceError } from "../src/migration-errors.js";
import { readMigrationFiles } from "../src/migration-files.js";
import { planPendingMigrations } from "../src/migration-plan.js";
import type { AppliedMigration } from "../src/migration-plan.js";
import {
  describeDeployedSchemaStatus,
  isDeployedSchemaLevel,
} from "../src/migration-status.js";
import {
  collapseWhitespace,
  fencedBlocksOf,
  readRepositoryFile,
  repositoryFileExists,
} from "./support/m18-runbook-text.js";

/**
 * The owner steps of slice I, read as a careful stranger who runs each command and compares the answer: the grants
 * runbook's `0057` and `0058` section against the migrations, the migrator's own sentences, the privilege test's titles
 * and the owed-checks list. Nothing is run against a database; every claim about what Postgres answers is read.
 */
const RUNBOOK = readRepositoryFile(
  "docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md",
);
const OWED = readRepositoryFile("docs/milestones/M23-owed-database-checks.md");
const SECTION_HEADING =
  "## For `0057_create_organization_settings.sql` and `0058_create_platform_rate_limit_counters.sql`";

function sectionOfRunbook(): string {
  const start = RUNBOOK.indexOf(SECTION_HEADING);
  expect(start, "the section exists").toBeGreaterThanOrEqual(0);
  const next = RUNBOOK.indexOf("\n## ", start + SECTION_HEADING.length);
  return RUNBOOK.slice(start, next === -1 ? undefined : next);
}

const SECTION = sectionOfRunbook();

function stepText(fromMarker: string, toMarker: string): string {
  const start = SECTION.indexOf(fromMarker);
  const stop = SECTION.indexOf(toMarker, start + fromMarker.length);
  expect(start, fromMarker).toBeGreaterThanOrEqual(0);
  expect(stop, toMarker).toBeGreaterThan(start);
  return SECTION.slice(start, stop);
}

const STEP_0 = stepText("**0. Preflight.", "**1. Apply");
const STEP_2 = stepText("**2. Both grants", "**3. Read back");
const STEP_3 = stepText("**3. Read back", "### The merge: once");
const THE_MERGE = stepText(
  "### The merge: once",
  "### What an older checkout says",
);
const NAMED_COMMIT = stepText(
  "### The named commit",
  "### What each statement locks",
);
const LOCKS = stepText(
  "### What each statement locks",
  "### The order, per environment",
);
const STEP_1B = stepText("**1b. Before the grants", "**2. Both grants");

function textAfter(text: string, from: string, to: string): string {
  const start = text.indexOf(from);
  const stop = text.indexOf(to, start);
  expect(start, from).toBeGreaterThanOrEqual(0);
  expect(stop, to).toBeGreaterThan(start);
  return text.slice(start, stop);
}

/** The runbook describes the checkout as slice I leaves it: a later migration is another section's business. */
const SLICE_I_LAST_VERSION = 58;
const files = readMigrationFiles().filter(
  ({ version }) => version <= SLICE_I_LAST_VERSION,
);
const appliedUpTo = (version: number): AppliedMigration[] =>
  files
    .filter((file) => file.version <= version)
    .map(({ version: number, fileName, checksum }) => ({
      version: number,
      fileName,
      checksum,
    }));

describe("the migrator says what the runbook says it says", () => {
  it("has the 58 files from 0001 with no gap, so a database at 0055 has 55 ledger rows and highest 55 as step 0 expects", () => {
    expect(files.map(({ version }) => version)).toEqual(
      Array.from({ length: files.length }, (_, index) => index + 1),
    );
    expect(files.length).toBe(58);
    expect(appliedUpTo(55)).toHaveLength(55);
    expect(STEP_0).toContain("highest = 55 and applied = 55");
  });

  it("answers 'behind' and not level for a database at 0055, with the sentence step 0 quotes and the exit step 0 expects", () => {
    const report = describeDeployedSchemaStatus(files, {
      ledger: { kind: "present", applied: appliedUpTo(55) },
      designColumns: [],
      documentSchemaVersions: [],
    });
    const quoted =
      /\*"(This database is behind by 3 migration\(s\):[^"]*)"\*/.exec(
        collapseWhitespace(STEP_0),
      )?.[1];

    expect(report.outcome).toBe("behind");
    expect(isDeployedSchemaLevel(report)).toBe(false);
    expect(quoted).toBeDefined();
    expect(report.detail.startsWith(quoted ?? "<missing>")).toBe(true);
  });

  it("is level at version 58 after the three files, which is what step 1 asks to be quoted", () => {
    expect(() => planPendingMigrations(files, appliedUpTo(58))).not.toThrow();
    expect(planPendingMigrations(files, appliedUpTo(58))).toEqual([]);
  });

  it("refuses an older checkout with the sentence the runbook quotes, word for word, and reports it as diverged", () => {
    const older = files.filter(({ version }) => version <= 55);
    const quote = SECTION.split("\n")
      .filter((line) => line.startsWith("> "))
      .map((line) => line.slice(2))
      .join(" ");

    expect(() => planPendingMigrations(older, appliedUpTo(58))).toThrow(
      MigrationSequenceError,
    );
    const report = describeDeployedSchemaStatus(older, {
      ledger: { kind: "present", applied: appliedUpTo(58) },
      designColumns: [],
      documentSchemaVersions: [],
    });
    expect(report.outcome).toBe("diverged");
    expect(isDeployedSchemaLevel(report)).toBe(false);
    expect(report.detail).toBe(
      `MigrationSequenceError: ${collapseWhitespace(quote)}`,
    );
  });
});

describe("the two grants are exactly what the application's privilege arms expect", () => {
  const statements = fencedBlocksOf(STEP_2)
    .join("\n")
    .split(";")
    .map((statement) => collapseWhitespace(statement.replace(/--.*$/gm, "")))
    .filter((statement) => statement !== "");

  it("are two statements to app_designs, select on the settings table and the four on the counter, and nothing wider", () => {
    expect(statements).toEqual([
      "GRANT SELECT ON TABLE public.organization_settings TO app_designs",
      "GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.platform_rate_limit_counters TO app_designs",
    ]);
    for (const statement of statements) {
      expect(statement).not.toMatch(
        /\b(ALL|PUBLIC|TRUNCATE|REFERENCES|TRIGGER)\b|GRANT OPTION/,
      );
    }
  });

  it("matches the privilege test's arms: select alone on the settings table, the four on the counter, each by its table", () => {
    const arms = collapseWhitespace(
      readFileSync(
        new URL("./application-role-privileges.test.ts", import.meta.url),
        "utf8",
      ),
    );

    expect(arms).toContain(
      'privilegesHeldOn(sql, ORGANIZATION_SETTINGS, known)).toEqual( ["SELECT"], )',
    );
    expect(arms).toContain(
      'privilegesHeldOn(sql, PLATFORM_RATE_LIMIT_COUNTERS, known), ).toEqual(["DELETE", "INSERT", "SELECT", "UPDATE"])',
    );
  });
});

describe("the read-back of step 3", () => {
  const blocks = fencedBlocksOf(STEP_3);
  const privilegeProbe = blocks.find((block) => block.includes("as probe"));
  const firstQuery = blocks[0] ?? "";

  it("probes ten privileges and expects five true, which is what the two grants give", () => {
    const rows =
      (privilegeProbe ?? "").match(/select '[^']+'(?: as probe)?,/g) ?? [];
    const granted: Record<string, readonly string[]> = {
      settings: ["select"],
      platform: ["select", "insert", "update", "delete"],
    };
    const expectedTrue = rows.filter((row) => {
      const [, table = "", privilege = ""] = /'(\w+) (\w+)'/.exec(row) ?? [];
      return (granted[table] ?? []).includes(privilege);
    });

    expect(rows).toHaveLength(10);
    expect(expectedTrue).toHaveLength(5);
    expect(STEP_3).toContain("held = true on exactly five rows");
    expect(STEP_3).toContain("false on the other five");
  });

  it("names the four privilege-test arms by their titles, and every title exists in the test file", () => {
    const armsSentence = textAfter(
      collapseWhitespace(STEP_3),
      "These arms must have",
      "A skip means",
    );
    const titles = [
      ...armsSentence.replace(/\*\*[^*]+\*\*/g, "").matchAll(/\*([^*]+)\*/g),
    ].map((match) => match[1] ?? "");
    const arms = readFileSync(
      new URL("./application-role-privileges.test.ts", import.meta.url),
      "utf8",
    ).replace(/"\s*\+\s*\n\s*"/g, "");

    expect(titles).toHaveLength(4);
    for (const title of titles) expect(arms, title).toContain(title);
  });

  it("states, for its first query, the number of rows the query returns", () => {
    const comment = /-- Both tables exist: expect (\w+) rows?\b/.exec(
      firstQuery,
    )?.[1];
    const query = firstQuery
      .slice(firstQuery.indexOf("select"))
      .split(";")[0]
      ?.replace(/--.*$/gm, "");
    const returnedRows = /\bfrom\b/i.test(query ?? "") ? Number.NaN : 1;
    const words: Record<string, number> = { one: 1, two: 2 };

    expect(returnedRows, "a select with no from returns one row").toBe(1);
    expect(words[comment ?? ""], "the comment's number of rows").toBe(
      returnedRows,
    );
  });
});

describe("step 0 as a preflight of what step 1 will apply", () => {
  it("lets the stranger check the rules 0056 will refuse a row for, before the apply that runs 0056", () => {
    const queries = fencedBlocksOf(STEP_0)
      .filter((block) => /organization_domains/i.test(block))
      .join("\n");

    expect(queries, "a read-only query on organization_domains").not.toBe("");
    expect(queries).toMatch(/host/);
    expect(queries).toMatch(/is_canonical/);
  });

  it("names the migrate command with a label the migrator accepts, and never a URL", () => {
    expect(collapseWhitespace(STEP_0)).toContain(
      "migrate:status <environment>",
    );
    expect(SECTION).not.toMatch(/postgres(ql)?:\/\//);
  });
});

describe("the owed-checks list names real files and every live file slice I wrote", () => {
  const TESTS_DIRECTORY = new URL("./", import.meta.url);
  const named = [
    ...new Set(
      [...OWED.matchAll(/tests\/([\w.-]+\.test\.ts)/g)].map(
        (match) => match[1] ?? "",
      ),
    ),
  ];

  it("names only test files that exist", () => {
    expect(named.length).toBeGreaterThan(10);
    for (const file of named) {
      expect(
        repositoryFileExists(`packages/persistence/tests/${file}`),
        file,
      ).toBe(true);
    }
  });

  it("names every live file that reads one of the two new tables", () => {
    const readers = readdirSync(TESTS_DIRECTORY).filter(
      (file) =>
        file.endsWith(".live.test.ts") &&
        /organization_settings|platform_rate_limit_counters/.test(
          readFileSync(new URL(file, TESTS_DIRECTORY), "utf8"),
        ),
    );

    expect(readers.length).toBeGreaterThanOrEqual(6);
    for (const file of readers) expect(named, file).toContain(file);
  });
});

describe("the merge is made once, after both environments, and is not a step of the per-environment order", () => {
  it("has no numbered step 4 and sits after step 3's read-back", () => {
    expect(SECTION).not.toContain("**4.");
    expect(SECTION.indexOf("### The merge: once")).toBeGreaterThan(
      SECTION.indexOf("**3. Read back"),
    );
    expect(SECTION).not.toContain("Only then merge");
  });

  it("says once, after steps 0 to 3 quoted on preview and on production, and a merge to main deploys production", () => {
    const merge = collapseWhitespace(THE_MERGE);

    expect(merge).toContain("Make it **once**");
    expect(merge).toContain("on preview **and** on production");
    expect(merge).toContain("A merge to `main` deploys production");
  });

  it("asks for an empty diff of the migrations between the applied commit and the merge commit, before the merge", () => {
    const [command = ""] = fencedBlocksOf(THE_MERGE);
    const merge = collapseWhitespace(THE_MERGE);

    expect(collapseWhitespace(command)).toBe(
      "git diff <applied commit> <merge commit> -- packages/persistence/src/migrations",
    );
    expect(merge).toContain("**The answer must be empty.**");
    expect(merge.indexOf("The answer must be empty")).toBeLessThan(
      merge.indexOf("Then merge through the Git integration"),
    );
    expect(merge).toContain("`migrate:status` then reads `diverged`");
  });

  it("introduces the section by saying that steps 0 to 3 are per environment and the merge is not", () => {
    expect(collapseWhitespace(SECTION)).toContain(
      "steps 0 to 3 below are run on each. **The merge is not one of those steps**",
    );
  });
});

describe("step 0 and step 1 on locks: open transactions, the documented lock levels, and the missing timeout", () => {
  it("lists open transactions from pg_stat_activity, without the query text, and stops on a stale or idle one", () => {
    const text = collapseWhitespace(STEP_0);
    const block = (
      /select pid, usename[\s\S]*?;/.exec(STEP_0)?.[0] ?? ""
    ).replaceAll(/--.*$/gm, "");

    expect(block).toContain("from pg_stat_activity");
    // a session the role may not inspect has neither column, so a filter on xact_start alone would leave it out
    expect(block).toContain("(xact_start is not null or state is null)");
    expect(block).not.toMatch(/\bquery\b/);
    expect(text).toContain("idle in transaction");
    expect(text).toContain("**End your own SQL editor session's transaction**");
  });

  it("quotes the manual for each lock level and says that 0056 blocks reads, and the runner sets no lock_timeout", () => {
    const text = collapseWhitespace(LOCKS);

    expect(text).toContain(
      "An ACCESS EXCLUSIVE lock is acquired unless explicitly noted.",
    );
    expect(text).toContain(
      "ADD FOREIGN KEY requires only a SHARE ROW EXCLUSIVE lock",
    );
    expect(text).toContain("locks out writes (but not reads)");
    expect(text).toContain(
      "`0056` blocks reads of `organizations` and `organization_domains`",
    );
    expect(text).toContain(
      "**The runner sets no `lock_timeout` and no `statement_timeout`**",
    );
    expect(text).not.toContain("**blocks writes to it and not reads**");
  });

  it("is true that the runner sets neither timeout: no source file but the CSP report statements names one", () => {
    const sources = readdirSync(new URL("../src/", import.meta.url)).filter(
      (name) => name.endsWith(".ts"),
    );
    const naming = sources.filter((name) =>
      /lock_timeout|statement_timeout/.test(
        readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8"),
      ),
    );

    expect(naming).toEqual(["csp-report-statements.ts"]);
  });

  it("names, for each statement of 0056 that is an ALTER TABLE ADD CONSTRAINT, the lock the manual says", () => {
    const sql = readFileSync(
      new URL(
        "../src/migrations/0056_organization_host_and_id_checks.sql",
        import.meta.url,
      ),
      "utf8",
    ).toLowerCase();
    const rows = LOCKS.split("\n").filter((line) =>
      line.startsWith("| `0056`"),
    );

    expect((sql.match(/alter table \w+ add constraint/g) ?? []).length).toBe(2);
    expect(sql).toContain(
      "create unique index if not exists organization_domains_one_canonical",
    );
    expect(rows).toHaveLength(3);
    expect(rows.filter((row) => row.includes("ACCESS EXCLUSIVE"))).toHaveLength(
      2,
    );
    expect(rows.filter((row) => row.includes("| SHARE |"))).toHaveLength(1);
    expect(rows.join("\n")).toContain("`organization_domains`");
    expect(rows.join("\n")).toContain("`organizations`");
  });
});

describe("step 1b reads pg_default_acl before the grants, and the grants block still holds only the two grants", () => {
  it("has the 0009 section's query, and stops on a row naming app_designs or PUBLIC for tables", () => {
    const [query = ""] = fencedBlocksOf(STEP_1B);

    expect(collapseWhitespace(query)).toBe(
      "select defaclrole::regrole as creator, defaclnamespace::regnamespace as schema, defaclobjtype, defaclacl from pg_default_acl;",
    );
    expect(collapseWhitespace(STEP_1B)).toContain(
      "names `app_designs` or `PUBLIC` for tables",
    );
    expect(SECTION.indexOf("**1b.")).toBeLessThan(
      SECTION.indexOf("**2. Both grants"),
    );
    expect(STEP_2).not.toContain("pg_default_acl");
  });
});

describe("the section reads in order for a stranger: the named commit, then the locks, then step 0", () => {
  it("explains the named commit and the locks before step 0, and before the first command that needs the checkout", () => {
    const at = (marker: string) => SECTION.indexOf(marker);

    expect(at("### The named commit")).toBeGreaterThan(-1);
    expect(at("### The named commit")).toBeLessThan(
      at("### What each statement locks"),
    );
    expect(at("### What each statement locks")).toBeLessThan(
      at("**0. Preflight."),
    );
    expect(at("### The named commit")).toBeLessThan(at("pnpm --filter"));
    expect(collapseWhitespace(NAMED_COMMIT)).toContain(
      "check it out **before step 0**",
    );
    expect(collapseWhitespace(STEP_0)).toContain(
      "from the checkout of the named commit",
    );
  });

  it("names its queries in the Stop list and never 'the last' of them", () => {
    const text = collapseWhitespace(STEP_0);

    for (const name of [
      "the ledger query's highest version",
      "the tables query",
      "the organizations query",
      "either of the two `0056` queries",
      "the open-transactions query",
    ]) {
      expect(text, name).toContain(name);
    }
    expect(text).not.toMatch(/the last (?:two )?quer/);
  });

  it("checks both organizations' display names in step 0, as step 3 expects them", () => {
    const query = /-- Expect exactly two rows[^\n]*/.exec(STEP_0)?.[0] ?? "";

    expect(query).toContain("1 / platform / Consumer platform");
    expect(query).toContain("2 / lemnaria / Lemnaria");
    expect(collapseWhitespace(STEP_3)).toContain(
      "display name `Consumer platform`",
    );
    expect(collapseWhitespace(STEP_3)).toContain(
      "display name **exactly `Lemnaria`**",
    );
  });

  it("keeps every line of prose within 120 characters, tables, headings and statements apart", () => {
    let inFence = false;
    const tooLong = SECTION.split("\n").filter((line) => {
      if (line.startsWith("```")) inFence = !inFence;
      return (
        !inFence &&
        !line.startsWith("```") &&
        !line.startsWith("|") &&
        !line.startsWith("#") &&
        line.length > 120
      );
    });

    expect(tooLong).toEqual([]);
  });
});
