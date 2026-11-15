import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { readMigrationFiles } from "../src/migration-files.js";
import {
  executableStatementsOf,
  unattendedMigrationRefusals,
} from "../src/migration-safety.js";

/** Migration `0032` read as text, with no database: its statements, and the grants its header and the runbook prescribe. */
const migrations = readMigrationFiles();
const CONTENT_REVISION = (() => {
  const found = migrations.find((migration) =>
    migration.fileName.startsWith("0032_"),
  );
  if (found === undefined) throw new Error("no migration starts with 0032_");
  return found;
})();

const statementList = executableStatementsOf(CONTENT_REVISION.sql);
const statements = statementList.join("\n");

const headerGrants = CONTENT_REVISION.sql
  .split("\n")
  .filter((line) => /^--\s+GRANT /.test(line))
  .map((line) => line.replace(/^--\s+/, "").trim());

const ROOM_AND_IDENTITY_COLUMNS = [
  "id",
  "created_at",
  "shape",
  "wall_a_mm",
  "wall_b_mm",
  "wall_c_mm",
  "height_mm",
];

describe("migration 0032 is the next version of the ledger", () => {
  it("follows 0031 without a gap, under the name of what it adds", () => {
    expect(CONTENT_REVISION.version).toBe(32);
    expect(
      migrations.map((migration) => migration.version).slice(30, 32),
    ).toEqual([31, 32]);
    expect(CONTENT_REVISION.fileName).toBe(
      "0032_add_preset_content_revision.sql",
    );
  });
});

describe("0032 is additive, re-runnable, and clears the unattended screen", () => {
  it("is exactly four statements: a bare column and its guarded check, twice", () => {
    expect(statementList).toHaveLength(4);
    expect(statementList[0]).toBe(
      "alter table presets add column if not exists content_revision integer not null default 1",
    );
    expect(statementList[1]).toMatch(/^do \$\$ begin if not exists \(/);
    expect(statementList[2]).toBe(
      "alter table presets add column if not exists finish jsonb",
    );
    expect(statementList[3]).toMatch(/^do \$\$ begin if not exists \(/);
  });

  it("is refused by nothing in the unattended screen", () => {
    expect(unattendedMigrationRefusals([CONTENT_REVISION])).toEqual([]);
  });

  it("puts no check or key on either added column itself, which the screen would refuse", () => {
    for (const added of [statementList[0], statementList[2]]) {
      expect(added).not.toMatch(/\b(?:check|primary|unique|references)\b/);
    }
    expect(statementList[2]).not.toMatch(/\b(?:default|not\s+null)\b/);
  });

  it("has no grant, revoke, drop, truncate, update, delete or insert in its statements, and no backfill", () => {
    expect(statements).not.toMatch(
      /\b(?:grant|revoke|drop|truncate|update|delete|insert|backfill)\b/,
    );
    expect(CONTENT_REVISION.sql).not.toMatch(/^\s*grant\b/im);
  });

  it("touches no room column, id or created_at", () => {
    for (const column of ROOM_AND_IDENTITY_COLUMNS) {
      expect(statements, column).not.toMatch(new RegExp(`\\b${column}\\b`));
    }
  });
});

describe("0032 adds a revision that starts at 1 and is positive, and a finish that is null or one small object", () => {
  it("defaults the revision to 1 and refuses 0 and below, by the condition it states", () => {
    const condition = /check \((.*)\); end if/.exec(
      statementList[1] ?? "",
    )?.[1];

    expect(statementList[0]).toContain("integer not null default 1");
    expect(condition).toBe("content_revision > 0");
  });

  it("guards each check on pg_constraint under one name used twice, on presets", () => {
    expect(statementList[1]).toContain(
      "where conname = 'presets_content_revision_is_positive' and conrelid = 'presets'::regclass",
    );
    expect(statementList[1]).toContain(
      "alter table presets add constraint presets_content_revision_is_positive check (",
    );
    expect(statementList[3]).toContain(
      "where conname = 'presets_finish_is_a_small_object' and conrelid = 'presets'::regclass",
    );
    expect(statementList[3]).toContain(
      "alter table presets add constraint presets_finish_is_a_small_object check (",
    );
  });

  it("keeps every name within the 63 bytes Postgres keeps", () => {
    for (const name of [
      "presets_content_revision_is_positive",
      "presets_finish_is_a_small_object",
    ]) {
      expect(statements, name).toContain(name);
      expect(name.length, name).toBeLessThanOrEqual(63);
    }
  });

  describe("the finish check, read with the same pattern semantics for the values the product writes", () => {
    const condition = /check \((.*)\); end if/.exec(
      statementList[3] ?? "",
    )?.[1];
    const pattern = /~ '(.*)'$/.exec(condition ?? "")?.[1];

    function admits(finishText: string): boolean {
      expect(pattern, "the check states a pattern").toBeDefined();
      return new RegExp(pattern ?? "").test(finishText);
    }

    it("admits SQL null and states one pattern for everything else", () => {
      expect(condition).toMatch(/^finish is null or finish::text ~ '/);
    });

    it.each([
      ['{"kind": "palette-entry", "entryId": "pal.alb"}'],
      ['{"kind": "palette-entry", "entryId": "veneer.stejar"}'],
      ['{"kind": "free-colour", "value": "#b8c4a1"}'],
    ])(
      "admits the finish %s, as the database prints a jsonb object",
      (text) => {
        expect(admits(text)).toBe(true);
      },
    );

    it.each([
      ["a JSON null, which is not the spelling of no finish", "null"],
      ["a JSON string", '"pal.alb"'],
      ["an array", '[{"kind": "free-colour"}]'],
      ["an empty object", "{}"],
      ["an object holding an object", '{"kind": {"nested": 1}}'],
      ["an object past 202 characters", `{"kind": "${"x".repeat(200)}"}`],
    ])("refuses %s", (_name, text) => {
      expect(admits(text)).toBe(false);
    });

    it("admits an object of exactly 202 characters and refuses one of 203", () => {
      expect(admits(`{${"x".repeat(200)}}`)).toBe(true);
      expect(admits(`{${"x".repeat(201)}}`)).toBe(false);
    });
  });
});

describe("the grants 0032's header prescribes", () => {
  it("are two statements: update of the seven content columns, and insert of finish alone", () => {
    expect(headerGrants).toEqual([
      "GRANT UPDATE (design_document, schema_version, typed_name, thumbnail, thumbnail_type, content_revision, finish) ON TABLE public.presets TO app_designs;",
      "GRANT INSERT (finish) ON TABLE public.presets TO app_designs;",
    ]);
  });

  it("name no room column, id or created_at, and never insert the revision", () => {
    const granted = headerGrants.join("\n");

    for (const column of ROOM_AND_IDENTITY_COLUMNS) {
      expect(granted, column).not.toMatch(new RegExp(`\\b${column}\\b`));
    }
    expect(granted).not.toMatch(/INSERT \([^)]*content_revision/);
    expect(granted).not.toMatch(
      /\b(?:DELETE|TRUNCATE|REFERENCES|TRIGGER|ALL\s+PRIVILEGES|WITH\s+GRANT\s+OPTION)\b|\bTO\s+PUBLIC\b|\bGRANT\s+ALL\b/i,
    );
  });
});

describe("the owner's runbook for 0032", () => {
  const RUNBOOK = readFileSync(
    new URL(
      "../../../docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md",
      import.meta.url,
    ),
    "utf8",
  );
  const SECTION_OPENING = "## For `0032_add_preset_content_revision.sql`";

  function section(): string {
    const start = RUNBOOK.indexOf(SECTION_OPENING);
    expect(start, "the runbook has a section for 0032").toBeGreaterThan(-1);
    const end = RUNBOOK.indexOf("\n## ", start + 1);
    return RUNBOOK.slice(start, end === -1 ? undefined : end);
  }

  function grantStatementsOf(text: string): string[] {
    return [...text.matchAll(/```sql\n([\s\S]*?)```/g)]
      .flatMap(([, body]) =>
        (body ?? "").split("\n").map((line) => line.trim()),
      )
      .filter((line) => line.startsWith("GRANT "));
  }

  it("prescribes the grants of the migration's header, word for word, and nothing else", () => {
    expect(grantStatementsOf(section())).toEqual(headerGrants);
  });

  it("grants no more than those two statements, in any form", () => {
    const grants = grantStatementsOf(section()).join("\n");

    expect(grants).not.toMatch(
      /\b(?:DELETE|TRUNCATE|REFERENCES|TRIGGER|ALL\s+PRIVILEGES|WITH\s+GRANT\s+OPTION)\b|\bTO\s+PUBLIC\b|\bGRANT\s+ALL\b/i,
    );
    expect(grants).not.toMatch(/INSERT \([^)]*content_revision/);
  });

  it("keeps the rollout order: preview first, the migration and grant before the code, and never deploy.yml", () => {
    const text = section();

    expect(text).toContain("preview first");
    expect(text).toMatch(/Do not use `\.github\/workflows\/deploy\.yml`/);
    expect(text).toMatch(/migration, then the grant, then the privilege test/);
  });

  it("names the privilege-test arms that must have run and passed, not skipped", () => {
    const text = section().replace(/\s+/g, " ");

    expect(text).toContain(
      "can have the staff preset store's content replacement with its audit row planned, once 0032 is applied",
    );
    expect(text).toContain(
      "may update the content columns and the revision on public.presets and no other column, and may insert finish but not content_revision, once 0032 is applied",
    );
  });

  it("names the arms by the titles the privilege test really has, so the owner is not told to look for a test that is not there", () => {
    const privilegeTest = readFileSync(
      new URL("./application-role-privileges.test.ts", import.meta.url),
      "utf8",
    );

    expect(privilegeTest).toContain(
      "may update the content columns and the revision on public.presets and no other column, and may insert finish but not content_revision, once 0032 is applied",
    );
    expect(privilegeTest).toContain(
      "can have the staff preset store's content replacement with its audit row planned, once 0032 is applied",
    );
  });
});
