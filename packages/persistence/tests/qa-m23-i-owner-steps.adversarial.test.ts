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
const STEP_3 = stepText("**3. Read back", "**4. Only then merge**");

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
