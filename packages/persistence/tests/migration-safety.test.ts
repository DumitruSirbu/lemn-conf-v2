import { describe, expect, it } from "vitest";

import { readMigrationFiles } from "../src/migration-files.js";
import type { MigrationFile } from "../src/migration-files.js";
import {
  executableStatementsOf,
  unattendedMigrationRefusals,
} from "../src/migration-safety.js";

/**
 * ADR 0096 decision 5, enforced rather than documented: additive and idempotent migrations may run
 * unattended in the pipeline, and everything that can destroy or rewrite data stays a deliberate
 * operator action with the owner's authorisation.
 */

/**
 * Each of these drops a key or changes row security (0054), which the screen refuses (ADR 0096 decision 5), so the
 * owner applies it by hand. Written out and not derived from the screen's output, which would agree with itself. A
 * later attended file is appended here.
 */
const ATTENDED_MIGRATIONS: readonly string[] = [
  "0048_accounts_keys_contract.sql",
  "0049_price_dashboard_keys_contract.sql",
  "0050_presets_and_translations_keys_contract.sql",
  "0051_organization_foreign_keys.sql",
  "0052_contact_and_digest_keys_contract.sql",
  "0053_csp_keys_contract.sql",
  "0054_enable_row_level_security.sql",
];

function shippedFileNamed(fileName: string): MigrationFile {
  const found = readMigrationFiles().find((file) => file.fileName === fileName);
  if (found === undefined) throw new Error(`no migration named ${fileName}`);
  return found;
}

function fileContaining(sql: string): MigrationFile {
  return {
    version: 9,
    fileName: "0009_candidate.sql",
    sql,
    checksum: "checksum-of-candidate",
  };
}

function refusalsFor(sql: string): string[] {
  return unattendedMigrationRefusals([fileContaining(sql)]);
}

describe("unattendedMigrationRefusals", () => {
  it("clears every migration this repository ships except the attended ones, which it refuses by name", () => {
    const files = readMigrationFiles();
    const refusedFileNames = files
      .filter((file) => unattendedMigrationRefusals([file]).length > 0)
      .map((file) => file.fileName);

    expect(files.length).toBeGreaterThanOrEqual(ATTENDED_MIGRATIONS.length + 4);
    expect(refusedFileNames).toEqual([...ATTENDED_MIGRATIONS]);
  });

  it.each(ATTENDED_MIGRATIONS)(
    "begins every refusal of %s with the file's own name, in double quotes",
    (fileName) => {
      const file = shippedFileNamed(fileName);

      const refusals = unattendedMigrationRefusals([file]);

      expect(refusals.length).toBeGreaterThan(0);
      for (const refusal of refusals) {
        expect(refusal.startsWith(`"${fileName}" `)).toBe(true);
      }
    },
  );

  it("gives every other shipped file no refusal at all", () => {
    const others = readMigrationFiles().filter(
      (file) => !ATTENDED_MIGRATIONS.includes(file.fileName),
    );

    expect(others.length).toBeGreaterThanOrEqual(47);
    for (const file of others) {
      expect(unattendedMigrationRefusals([file]), file.fileName).toEqual([]);
    }
  });

  it("refuses a dropped column", () => {
    const refusals = refusalsFor("alter table designs drop column revision;");

    expect(refusals).toHaveLength(1);
    expect(refusals[0]).toContain("drops a schema object");
    expect(refusals[0]).toContain("0009_candidate.sql");
  });

  it("refuses a dropped table", () => {
    expect(refusalsFor("drop table designs;")[0]).toContain(
      "drops a schema object",
    );
  });

  it("refuses a truncate", () => {
    expect(refusalsFor("truncate designs;")[0]).toContain("truncates a table");
  });

  it("refuses a delete over existing rows", () => {
    expect(
      refusalsFor("delete from designs where schema_version = 1;")[0],
    ).toContain("rewrites existing rows");
  });

  it("refuses an update over existing rows", () => {
    expect(refusalsFor("update designs set schema_version = 5;")[0]).toContain(
      "rewrites existing rows",
    );
  });

  it("refuses a column type change", () => {
    expect(
      refusalsFor("alter table designs alter column revision type text;")[0],
    ).toContain("changes a column's type");
  });

  it("refuses a not-null column added without a default", () => {
    expect(
      refusalsFor("alter table designs add column owner_id text not null;")[0],
    ).toContain("adds a not-null column with no default");
  });

  it("allows a not-null column added with a default, which is how 0004 is written", () => {
    expect(
      refusalsFor(
        "alter table designs add column if not exists revision bigint not null default 1;",
      ),
    ).toEqual([]);
  });

  it("refuses a statement Postgres will not run inside a transaction block", () => {
    // migrate.ts wraps each file in one transaction with its own ledger row, so this fails with a
    // bare "cannot run inside a transaction block" that explains nothing.
    expect(
      refusalsFor(
        "create index concurrently designs_revision_idx on designs (revision);",
      )[0],
    ).toContain("cannot run inside a transaction block");
  });

  it("refuses an enum value added to an existing type", () => {
    expect(
      refusalsFor("alter type design_state add value 'archived';")[0],
    ).toContain("cannot run inside a transaction block");
  });

  it("reports every reason a file is disqualified, not only the first", () => {
    const refusals = refusalsFor(
      "drop table old_designs; delete from designs where id = 'x';",
    );

    expect(refusals).toHaveLength(2);
  });

  it("does not read prose headers as SQL", () => {
    // Every migration in this repository carries a long comment header, and 0003's discusses
    // "drop constraint if exists" by name. Screening raw bytes would refuse the existing set.
    const refusals = refusalsFor(
      "-- The alternative, drop constraint if exists followed by add, would truncate nothing.\n" +
        "/* We considered delete from designs and rejected it. */\n" +
        "alter table designs add column if not exists note text;",
    );

    expect(refusals).toEqual([]);
  });

  // M7 wave 7E3c, D2: a `create table if not exists` may carry an `on delete` referential action
  // without tripping the "rewrites existing rows" diagnosis — this is `0006`'s own shape, a foreign
  // key to `designs` that cascades. `0006` is checked verbatim in the shipped-migrations test above;
  // these exercise the exemption's edges directly.
  describe("a create table if not exists may carry an on delete referential action", () => {
    it("allows the exact shape 0006 ships", () => {
      expect(
        refusalsFor(
          "create table if not exists design_share_links (\n" +
            "  token_hash text primary key,\n" +
            "  design_id text not null references designs (id) on delete cascade,\n" +
            "  created_at timestamptz not null default now()\n" +
            ");",
        ),
      ).toEqual([]);
    });

    it.each(["cascade", "restrict", "no action", "set null", "set default"])(
      "allows on delete %s",
      (action) => {
        expect(
          refusalsFor(
            `create table if not exists t (id text, parent_id text references t (id) on delete ${action});`,
          ),
        ).toEqual([]);
      },
    );

    it("still refuses update, unexempted, inside the same create table", () => {
      // D2 exempts only `on delete`. `on update cascade` inside a fresh `create table if not
      // exists` is still refused, because nothing needs the broader exemption and D2 did not
      // promise one.
      const refusals = refusalsFor(
        "create table if not exists t (id text, parent_id text references t (id) on update cascade);",
      );

      expect(refusals[0]).toContain("rewrites existing rows");
    });

    it("still refuses a delete smuggled elsewhere in the same create table statement", () => {
      // The exemption strips only the `on delete <action>` phrase and re-tests; a bare `delete`
      // anywhere else in the statement survives that strip and still trips the diagnosis.
      const refusals = refusalsFor(
        "create table if not exists t (id text default 'please delete nothing');",
      );

      expect(refusals[0]).toContain("rewrites existing rows");
    });
  });
});

describe("executableStatementsOf", () => {
  it("drops comments, lowercases, and splits on the statement separator", () => {
    const statements = executableStatementsOf(
      "-- a header\nCREATE TABLE t (id TEXT);\n\nALTER TABLE t ADD COLUMN x TEXT;\n",
    );

    expect(statements).toEqual([
      "create table t (id text)",
      "alter table t add column x text",
    ]);
  });

  it("keeps nothing from a file that is only comments", () => {
    expect(executableStatementsOf("-- nothing here\n/* nor here */\n")).toEqual(
      [],
    );
  });
});
