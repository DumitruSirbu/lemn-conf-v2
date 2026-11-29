import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { readMigrationFiles } from "../src/migration-files.js";
import { executableStatementsOf } from "../src/migration-safety.js";

/**
 * Migration `0031` (the preset order column) read as text, with no database: it follows `0030`, holds exactly the three
 * shapes ADR 0186 decision 1 names, carries no grant and no backfill, and the grant its header prescribes is the one the
 * runbook gives the owner, and no wider. That the unattended screen clears it is `preset-order.adversarial.test.ts`.
 * What a database does with the check and the index is the live order files; what the application role is granted is
 * the privilege test.
 */
const migrations = readMigrationFiles();
const SORT_POSITION = (() => {
  const found = migrations.find((migration) =>
    migration.fileName.startsWith("0031_"),
  );
  if (found === undefined) throw new Error("no migration starts with 0031_");
  return found;
})();

const statementList = executableStatementsOf(SORT_POSITION.sql);
const statements = statementList.join("\n");

const headerGrants = SORT_POSITION.sql
  .split("\n")
  .filter((line) => /^--\s+GRANT /.test(line))
  .map((line) => line.replace(/^--\s+/, "").trim());

describe("migration 0031 is the next version of the ledger", () => {
  it("follows 0030 without a gap, under the name of what it adds", () => {
    expect(SORT_POSITION.version).toBe(31);
    expect(
      migrations.map((migration) => migration.version).slice(29, 31),
    ).toEqual([30, 31]);
    expect(SORT_POSITION.fileName).toBe("0031_add_preset_sort_position.sql");
  });
});

describe("0031 is additive and re-runnable", () => {
  it("is exactly three statements: a bare added column, a guarded check, a partial unique index", () => {
    expect(statementList).toHaveLength(3);
    expect(statementList[0]).toBe(
      "alter table presets add column if not exists sort_position integer",
    );
    expect(statementList[1]).toMatch(/^do \$\$ begin if not exists \(/);
    expect(statementList[2]).toMatch(
      /^create unique index if not exists presets_sort_position_unique on presets \(sort_position\) where sort_position is not null$/,
    );
  });

  it("puts no check, default, not null or key on the added column itself, which the screen would refuse", () => {
    expect(statementList[0]).not.toMatch(
      /\b(?:check|default|not\s+null|primary|unique|references)\b/,
    );
  });

  it("has no grant, revoke, drop, truncate, update or delete in its statements, and no backfill", () => {
    expect(statements).not.toMatch(
      /\b(?:grant|revoke|drop|truncate|update|delete|insert|backfill)\b/,
    );
    expect(SORT_POSITION.sql).not.toMatch(/^\s*grant\b/im);
  });
});

describe("0031 adds one nullable whole number, positive when present, held by no two presets", () => {
  it("guards the check on pg_constraint, under one name used twice, on presets", () => {
    const check = statementList[1] ?? "";

    expect(check).toContain(
      "where conname = 'presets_sort_position_is_positive' and conrelid = 'presets'::regclass",
    );
    expect(check).toContain(
      "alter table presets add constraint presets_sort_position_is_positive check (sort_position is null or sort_position > 0)",
    );
  });

  it("admits null and 1 and refuses 0 and below, by the condition it states", () => {
    const condition = /check \((.*)\); end if/.exec(
      statementList[1] ?? "",
    )?.[1];

    expect(condition).toBe("sort_position is null or sort_position > 0");
  });

  it("makes the index unique and partial, so no two presets share a position and a null is never compared", () => {
    expect(statementList[2]).toContain("create unique index");
    expect(statementList[2]).toContain("where sort_position is not null");
  });

  it("keeps every name within the 63 bytes Postgres keeps", () => {
    for (const name of [
      "presets_sort_position_is_positive",
      "presets_sort_position_unique",
    ]) {
      expect(statements, name).toContain(name);
      expect(name.length, name).toBeLessThanOrEqual(63);
    }
  });
});

describe("the grant 0031's header prescribes", () => {
  it("is one statement: update of status and sort_position, and nothing else", () => {
    expect(headerGrants).toEqual([
      "GRANT UPDATE (status, sort_position) ON TABLE public.presets TO app_designs;",
    ]);
  });
});

describe("the owner's runbook for 0031", () => {
  const RUNBOOK = readFileSync(
    new URL(
      "../../../docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md",
      import.meta.url,
    ),
    "utf8",
  );
  const SECTION_OPENING = "## For `0031_add_preset_sort_position.sql`";

  function section(): string {
    const start = RUNBOOK.indexOf(SECTION_OPENING);
    expect(start, "the runbook has a section for 0031").toBeGreaterThan(-1);
    const end = RUNBOOK.indexOf("\n## ", start + 1);
    return RUNBOOK.slice(start, end === -1 ? undefined : end);
  }

  function grantFencesOf(text: string): string[][] {
    return [...text.matchAll(/```sql\n([\s\S]*?)```/g)]
      .map(([, body]) =>
        (body ?? "")
          .split("\n")
          .map((line) => line.trim())
          .filter((line) => line !== ""),
      )
      .filter((lines) => lines.some((line) => line.startsWith("GRANT ")));
  }

  it("prescribes the grant of the migration's header, word for word, and nothing else", () => {
    expect(headerGrants).toHaveLength(1);
    expect(grantFencesOf(section())).toEqual([headerGrants]);
  });

  it("grants no more than that one statement, in any form", () => {
    const [grants] = grantFencesOf(section());

    expect(grants?.join("\n")).not.toMatch(
      /\b(?:DELETE|TRUNCATE|REFERENCES|TRIGGER|ALL\s+PRIVILEGES|WITH\s+GRANT\s+OPTION)\b|\bTO\s+PUBLIC\b|\bGRANT\s+ALL\b|\bINSERT\b/i,
    );
    expect(grants?.every((line) => line.endsWith("TO app_designs;"))).toBe(
      true,
    );
  });

  it("no longer gives the preset grant the number 0023, which is price_book_versions", () => {
    expect(RUNBOOK).not.toMatch(
      /preset visibility and position grant is `0023`/,
    );
    expect(RUNBOOK).toContain(
      "The preset visibility and position grant is `0031`",
    );
  });
});
