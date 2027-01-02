import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { ATTENDED_MIGRATIONS } from "../src/attended-migrations.js";
import { readMigrationFiles } from "../src/migration-files.js";
import type { MigrationFile } from "../src/migration-files.js";
import {
  executableStatementsOf,
  unattendedMigrationRefusals,
  unattendedPipelineRefusals,
} from "../src/migration-safety.js";
import { spawnPersistenceCli } from "./support/spawn-persistence-cli.js";

/**
 * ADR 0096 decision 5, enforced rather than documented: additive and idempotent migrations may run
 * unattended in the pipeline, and everything that can destroy or rewrite data stays a deliberate
 * operator action with the owner's authorisation.
 */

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

const DESTRUCTIVE_SQL = "alter table designs drop column revision;";
const ADDITIVE_SQL = "create table if not exists t (id text);";

function namedFile(
  fileName: string,
  sql: string,
  version: number,
): MigrationFile {
  return { version, fileName, sql, checksum: `checksum-of-${fileName}` };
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

describe("unattendedPipelineRefusals, the static rule of migrate:unattended-check", () => {
  const refusedAndListed = namedFile("0001_listed.sql", DESTRUCTIVE_SQL, 1);
  const refusedAndUnlisted = namedFile("0002_unlisted.sql", DESTRUCTIVE_SQL, 2);
  const clearAndUnlisted = namedFile("0003_clear.sql", ADDITIVE_SQL, 3);
  const attended = [refusedAndListed.fileName];

  it("passes the checkout this repository ships, with the attended list as written", () => {
    expect(
      unattendedPipelineRefusals(readMigrationFiles(), ATTENDED_MIGRATIONS),
    ).toEqual([]);
  });

  it("passes a refused file that is on the list, and a clear file that is not", () => {
    expect(
      unattendedPipelineRefusals(
        [refusedAndListed, clearAndUnlisted],
        attended,
      ),
    ).toEqual([]);
  });

  it("refuses a refused file that is not on the list, naming it", () => {
    const refusals = unattendedPipelineRefusals([refusedAndUnlisted], attended);

    expect(refusals.some((r) => r.startsWith(`"0002_unlisted.sql" `))).toBe(
      true,
    );
    expect(refusals.join("\n")).toContain("not on the attended list");
  });

  it("refuses an unlisted refused file even when another refused file is listed beside it", () => {
    const refusals = unattendedPipelineRefusals(
      [refusedAndListed, refusedAndUnlisted],
      attended,
    );

    expect(refusals.length).toBeGreaterThan(0);
    for (const refusal of refusals)
      expect(refusal).toContain("0002_unlisted.sql");
    expect(refusals.join("\n")).not.toContain("0001_listed.sql");
  });

  it("refuses a listed file the screen clears, naming it", () => {
    const refusals = unattendedPipelineRefusals(
      [clearAndUnlisted],
      [clearAndUnlisted.fileName],
    );

    expect(refusals).toHaveLength(1);
    expect(refusals[0]).toContain(`"0003_clear.sql"`);
    expect(refusals[0]).toContain("screen clears it");
  });

  it("refuses a listed name that has no file, naming it", () => {
    const refusals = unattendedPipelineRefusals(
      [clearAndUnlisted],
      ["0099_renamed_or_mistyped.sql"],
    );

    expect(refusals).toHaveLength(1);
    expect(refusals[0]).toContain(`"0099_renamed_or_mistyped.sql"`);
    expect(refusals[0]).toContain("not in the migrations directory");
  });

  it("refuses the checkout when one real attended name is dropped from the list", () => {
    const [dropped, ...rest] = ATTENDED_MIGRATIONS;

    const refusals = unattendedPipelineRefusals(readMigrationFiles(), rest);

    expect(refusals.length).toBeGreaterThan(0);
    expect(refusals.every((r) => r.includes(dropped ?? "unreachable"))).toBe(
      true,
    );
  });

  it("refuses the checkout when the list carries one name too many", () => {
    const refusals = unattendedPipelineRefusals(readMigrationFiles(), [
      ...ATTENDED_MIGRATIONS,
      "0099_one_too_many.sql",
    ]);

    expect(refusals).toHaveLength(1);
    expect(refusals[0]).toContain("0099_one_too_many.sql");
  });

  it("lists exactly the seventeen attended files, 0048 to 0055, 0057 and 0060 to 0067, each of which ships", () => {
    const shipped = readMigrationFiles().map((file) => file.fileName);

    expect(ATTENDED_MIGRATIONS).toHaveLength(17);
    expect(ATTENDED_MIGRATIONS.map((name) => name.slice(0, 4))).toEqual([
      "0048",
      "0049",
      "0050",
      "0051",
      "0052",
      "0053",
      "0054",
      "0055",
      "0057",
      "0060",
      "0061",
      "0062",
      "0063",
      "0064",
      "0065",
      "0066",
      "0067",
    ]);
    for (const name of ATTENDED_MIGRATIONS) expect(shipped).toContain(name);
  });
});

describe("migrate:unattended-check, the CLI", () => {
  it("exits 0 on this checkout and says the attended files were recognised by name", async () => {
    const result = await spawnPersistenceCli("src/migration-safety.ts", [], {});

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe("");
    expect(result.stdout).toContain("17 attended files recognised by name");
  });

  it("is wired to the list rule and exits 1 on any refusal (pinned by text: the CLI reads the shipped directory)", () => {
    const source = readFileSync(
      resolve(
        dirname(fileURLToPath(import.meta.url)),
        "../src/migration-safety.ts",
      ),
      "utf8",
    );
    const cli = source.slice(
      source.indexOf("function refuseMigrationsThatNeedAnOperator"),
    );

    expect(cli).toContain(
      "unattendedPipelineRefusals(\n      readMigrationFiles(),\n      ATTENDED_MIGRATIONS,\n    )",
    );
    expect(cli).toMatch(/if \(refusals\.length > 0\) process\.exitCode = 1;/);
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
