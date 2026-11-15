import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { readMigrationFiles } from "../src/migration-files.js";
import {
  executableStatementsOf,
  unattendedMigrationRefusals,
} from "../src/migration-safety.js";
import { privilegeStatementsOf } from "./support/privilege-statements.js";

/** Migration `0033` read as text, with no database: its statement, and the grant its header and the runbook prescribe. */
const migrations = readMigrationFiles();
const WORKING_COPIES = (() => {
  const found = migrations.find((migration) =>
    migration.fileName.startsWith("0033_"),
  );
  if (found === undefined) throw new Error("no migration starts with 0033_");
  return found;
})();

const statementList = executableStatementsOf(WORKING_COPIES.sql);
const statement = statementList.join("\n");

/** The file with its comment lines removed and its case kept: the screen's statements are lower-cased, which would
 *  turn the shape check's `A-Za-z` into a different pattern. */
const rawStatement = WORKING_COPIES.sql
  .split("\n")
  .filter((line) => !line.startsWith("--"))
  .join("\n");

const headerGrants = privilegeStatementsOf(WORKING_COPIES.sql);

const EXPECTED_GRANT =
  "GRANT SELECT, INSERT (design_id, preset_id, created_by_account_id) ON TABLE public.preset_working_copies TO app_designs;";

const ID_COLUMNS = ["design_id", "preset_id", "created_by_account_id"];

/** The longest header a migration of this shape needs: what it binds, why no foreign key, the grant, what is never granted. */
const LONGEST_HEADER_LINES = 9;

describe("migration 0033 is the next version of the ledger", () => {
  it("follows 0032 without a gap, under the name of what it creates", () => {
    expect(WORKING_COPIES.version).toBe(33);
    expect(
      migrations.map((migration) => migration.version).slice(31, 33),
    ).toEqual([32, 33]);
    expect(WORKING_COPIES.fileName).toBe(
      "0033_create_preset_working_copies.sql",
    );
  });
});

describe("0033 is one re-runnable create table, and clears the unattended screen", () => {
  it("is exactly one statement: create table if not exists preset_working_copies", () => {
    expect(statementList).toHaveLength(1);
    expect(statement).toMatch(
      /^create table if not exists preset_working_copies \(/,
    );
  });

  it("is refused by nothing in the unattended screen", () => {
    expect(unattendedMigrationRefusals([WORKING_COPIES])).toEqual([]);
  });

  it("has no grant, revoke, drop, truncate, update, delete, insert or alter in its statement", () => {
    expect(statement).not.toMatch(
      /\b(?:grant|revoke|drop|truncate|update|delete|insert|alter)\b/,
    );
    expect(WORKING_COPIES.sql).not.toMatch(/^\s*grant\b/im);
  });

  it("states a header of no more than nine lines, ahead of the statement", () => {
    const headerLines = WORKING_COPIES.sql
      .split("\n")
      .findIndex((line) => !line.startsWith("--"));

    expect(headerLines).toBeGreaterThan(0);
    expect(headerLines).toBeLessThanOrEqual(LONGEST_HEADER_LINES);
  });
});

describe("0033's columns", () => {
  it("are the three ids and the table's own timestamp, in that order, and no others", () => {
    const columnNames = [
      ...rawStatement.matchAll(/^ {2}([a-z_]+) (?:text|timestamptz)\b/gm),
    ].map((match) => match[1]);

    expect(columnNames).toEqual([...ID_COLUMNS, "created_at"]);
  });

  it("keys the table on design_id alone, so a design has one preset", () => {
    expect(statement).toContain("design_id text primary key");
    expect(statement.match(/\bprimary key\b/g)).toHaveLength(1);
    expect(statement).not.toMatch(/\bunique\b/);
  });

  it("makes the other two ids not null, and stamps created_at with now()", () => {
    expect(statement).toContain("preset_id text not null");
    expect(statement).toContain("created_by_account_id text not null");
    expect(statement).toContain(
      "created_at timestamptz not null default now()",
    );
  });

  it("has no foreign key, in any spelling (0015's precedent): a binding outlives its preset and its design", () => {
    expect(statement).not.toMatch(/\b(?:references|foreign)\b/);
    expect(statement).not.toMatch(/_fkey\b/);
  });
});

describe("0033's shape checks, one per id", () => {
  function checkOf(column: string): { name: string; pattern: string } {
    const found = new RegExp(
      `constraint (\\S+) check \\(${column} ~ '([^']*)'\\)`,
    ).exec(rawStatement);
    expect(found, `a shape check on ${column}`).not.toBeNull();
    return { name: found?.[1] ?? "", pattern: found?.[2] ?? "" };
  }

  it.each(ID_COLUMNS)(
    "states the 21-character URL-safe shape of an id on %s, and names it after the table and column",
    (column) => {
      const { name, pattern } = checkOf(column);

      expect(pattern).toBe("^[A-Za-z0-9_-]{21}$");
      expect(name).toBe(`preset_working_copies_${column}_shape`);
      expect(name.length).toBeLessThanOrEqual(63);
    },
  );

  describe("read with the same pattern semantics, for ids the product writes and ones it must refuse", () => {
    const pattern = checkOf("design_id").pattern;
    const admits = (id: string) => new RegExp(pattern).test(id);

    it.each([
      [
        "a 21-character id with every allowed kind of character",
        "aZ09_-aZ09_-aZ09_-aZ0",
      ],
      ["a nanoid", "V1StGXR8_Z5jdHi6B-myT"],
    ])("admits %s", (_name, id) => {
      expect(id).toHaveLength(21);
      expect(admits(id)).toBe(true);
    });

    it.each([
      ["20 characters", "a".repeat(20)],
      ["22 characters", "a".repeat(22)],
      ["a space", `${"a".repeat(10)} ${"a".repeat(10)}`],
      ["a slash", `${"a".repeat(10)}/${"a".repeat(10)}`],
      ["a trailing newline", `${"a".repeat(21)}\n`],
      ["the empty string", ""],
    ])("refuses %s", (_name, id) => {
      expect(admits(id)).toBe(false);
    });
  });
});

describe("the grant 0033's header prescribes", () => {
  it("is one statement: select, and insert of the three id columns alone", () => {
    expect(headerGrants).toEqual([EXPECTED_GRANT]);
  });

  it("is on one line of its own, because the owner copies it line by line", () => {
    expect(WORKING_COPIES.sql).toContain(`\n--   ${EXPECTED_GRANT}\n`);
  });

  it("is followed by the sentence that says what is never granted", () => {
    expect(WORKING_COPIES.sql).toMatch(
      /Never granted: UPDATE, DELETE, TRUNCATE, INSERT of `created_at`, ALL, WITH GRANT OPTION, or anything to PUBLIC\./,
    );
  });
});

describe("the owner's runbook for 0033", () => {
  const RUNBOOK = readFileSync(
    new URL(
      "../../../docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md",
      import.meta.url,
    ),
    "utf8",
  );
  const SECTION_OPENING = "## For `0033_create_preset_working_copies.sql`";

  function section(): string {
    const start = RUNBOOK.indexOf(SECTION_OPENING);
    expect(start, "the runbook has a section for 0033").toBeGreaterThan(-1);
    const end = RUNBOOK.indexOf("\n## ", start + 1);
    return RUNBOOK.slice(start, end === -1 ? undefined : end);
  }

  it("prescribes the grant of the migration's header, word for word, and nothing else", () => {
    expect(privilegeStatementsOf(section())).toEqual(headerGrants);
  });

  it("keeps the rollout order: preview first, the migration and grant before the code, and never deploy.yml", () => {
    const text = section().replace(/\s+/g, " ");

    expect(text).toContain("preview first");
    expect(text).toMatch(/Do not use `\.github\/workflows\/deploy\.yml`/);
    expect(text).toMatch(/migration, then the grant, then the privilege test/);
  });

  it("names the residuals the plan owes the owner: rows accumulate with no delete grant, and retention is a later call", () => {
    const text = section().replace(/\s+/g, " ");

    expect(text).toContain("Rows accumulate");
    expect(text).toContain("holds no `DELETE` here");
    expect(text).toContain("Retention is a later owner call");
    expect(text).toContain("1,000 bindings");
  });

  it("names the privilege-test arms by the titles the privilege test really has, so the owner is not told to look for a test that is not there", () => {
    const privilegeTest = readFileSync(
      new URL("./application-role-privileges.test.ts", import.meta.url),
      "utf8",
    ).replace(/\s+/g, " ");
    const text = section().replace(/\s+/g, " ");
    const dedicatedArm =
      "holds exactly select and insert of design_id, preset_id and created_by_account_id on public.preset_working_copies, and no update, delete, truncate, column privilege to PUBLIC or grant option, once 0033 is applied";
    const storeArm =
      "can have the staff preset store's working-copy binding and its read planned, once 0033 is applied";

    for (const title of [dedicatedArm, storeArm]) {
      expect(text, title).toContain(title);
      expect(privilegeTest, title).toContain(title);
    }
  });

  it("names the two arms of the staff table loop, whose titles the privilege test builds from its own list", () => {
    const privilegeTest = readFileSync(
      new URL("./application-role-privileges.test.ts", import.meta.url),
      "utf8",
    ).replace(/\s+/g, " ");
    const text = section().replace(/\s+/g, " ");

    expect(privilegeTest).toContain('table: "public.preset_working_copies"');
    for (const title of [
      "effectively holds select, insert and update on exactly its named columns, nothing through PUBLIC and no grant option, once it exists",
      "can have the store's write planned, and cannot have a delete, an insert or an update the grant leaves out planned, once it exists",
    ]) {
      expect(text, title).toContain(title);
      expect(privilegeTest, title).toContain(title);
    }
  });
});
