import { describe, expect, it } from "vitest";

import { ATTENDED_MIGRATIONS } from "../src/attended-migrations.js";
import type { MigrationFile } from "../src/migration-files.js";
import { readMigrationFiles } from "../src/migration-files.js";
import {
  executableStatementsOf,
  unattendedMigrationRefusals,
  unattendedPipelineRefusals,
} from "../src/migration-safety.js";
import { PLATFORM_WINDOW_CHECK_NAME } from "../src/platform-rate-limit-statements.js";
import { laterMigrationIsolationFindings } from "./support/later-migration-isolation.js";
import { PLATFORM_TABLES, TENANT_TABLES } from "./support/tenant-tables.js";

/**
 * Migration `0058` read as text, with no database (M23 W3, the plan's section 5): `0007`'s shape under new names, cleared
 * by the unattended screen and not listed, with no organization, no row security and no grant. That the window check
 * fires through `do update`, the lock order, concurrent counts and the grants are `migration-0058.live.test.ts` and
 * `neon-platform-rate-limit-store.live.test.ts`'s: the statements are proved by their text only until those run.
 */
const FILE_NAME = "0058_create_platform_rate_limit_counters.sql";
const TABLE = "platform_rate_limit_counters";
const ORGANIZATION_TABLE_FILE_NAME = "0007_create_rate_limit_counters.sql";

const migrations = readMigrationFiles();
const migration = migrationNamed(FILE_NAME);
const rawSql = migration.sql;
const statements = executableStatementsOf(rawSql);

function migrationNamed(fileName: string): MigrationFile {
  const found = migrations.find((candidate) => candidate.fileName === fileName);
  if (found === undefined) throw new Error(`no migration named ${fileName}`);
  return found;
}

describe("the file follows 0057 without a gap", () => {
  it("is version 58, directly after 0057_create_organization_settings.sql", () => {
    expect(migration.version).toBe(58);
    expect(migrations.find((found) => found.version === 57)?.fileName).toBe(
      "0057_create_organization_settings.sql",
    );
  });
});

describe("the unattended screen's verdict", () => {
  it("clears the file: no refusal, which is what makes it unattended", () => {
    expect(unattendedMigrationRefusals([migration])).toEqual([]);
  });

  it("is not in ATTENDED_MIGRATIONS, and the pipeline's list rule agrees with the whole checkout", () => {
    expect(ATTENDED_MIGRATIONS).not.toContain(FILE_NAME);
    expect(unattendedPipelineRefusals(migrations, ATTENDED_MIGRATIONS)).toEqual(
      [],
    );
  });

  it("is held back by the list rule if it were listed, because the screen clears it", () => {
    const refusals = unattendedPipelineRefusals(migrations, [
      ...ATTENDED_MIGRATIONS,
      FILE_NAME,
    ]);

    expect(refusals).toHaveLength(1);
    expect(refusals[0]).toContain(FILE_NAME);
  });
});

describe("0007's shape under new names", () => {
  it("holds 0007's statements exactly, with `rate_limit_counters` renamed `platform_rate_limit_counters` and nothing else changed", () => {
    const organizationsCounters = executableStatementsOf(
      migrationNamed(ORGANIZATION_TABLE_FILE_NAME).sql,
    );

    expect(statements).toEqual(
      organizationsCounters.map((statement) =>
        statement.replace(/\brate_limit_counters/g, TABLE),
      ),
    );
  });

  it("is two statements: the table and the index the prune is served by", () => {
    expect(statements).toHaveLength(2);
    expect(statements[0]).toMatch(/^create table if not exists /);
    expect(statements[1]).toBe(
      `create index if not exists ${TABLE}_window_end on ${TABLE} (window_end)`,
    );
  });
});

describe("the table", () => {
  const [create = ""] = statements;

  it("keeps window_end, and has the primary key (bucket_key, window_start)", () => {
    expect(create).toContain("window_end timestamptz not null");
    expect(create).toContain("window_start timestamptz not null");
    expect(create).toContain("primary key (bucket_key, window_start)");
  });

  it("spells the window check platform_rate_limit_counters_window_is_not_empty, as a literal the store's constant must equal", () => {
    expect(PLATFORM_WINDOW_CHECK_NAME).toBe(
      "platform_rate_limit_counters_window_is_not_empty",
    );
    expect(create).toContain(
      "constraint platform_rate_limit_counters_window_is_not_empty check (window_end > window_start)",
    );
  });

  it("names the other two checks as the plan does", () => {
    expect(create).toContain(
      "constraint platform_rate_limit_counters_bucket_key_is_sha256 check (bucket_key ~ '^[0-9a-f]{64}$')",
    );
    expect(create).toContain(
      "constraint platform_rate_limit_counters_hits_is_positive check (hits > 0)",
    );
  });

  it("names no organization, no row security, no policy, no grant and no default", () => {
    const text = statements.join("\n");

    expect(text).not.toMatch(/organization/);
    expect(text).not.toMatch(
      /\b(?:row level security|policy|grant|revoke|default|insert|update|delete|truncate|drop)\b/,
    );
    expect(rawSql.match(/\bpublic\./g)).toBeNull();
  });
});

describe("the isolation rule of M18 W9-4, which meets the table in the commit that lists it", () => {
  it("lists the table among the platform tables and not among the tenant tables", () => {
    expect(PLATFORM_TABLES).toContain(TABLE);
    expect(TENANT_TABLES).not.toContain(TABLE);
  });

  it("finds nothing in the file, nor in the whole checkout after 0055", () => {
    expect(laterMigrationIsolationFindings([migration], 55)).toEqual([]);
    expect(laterMigrationIsolationFindings(migrations)).toEqual([]);
  });

  it("still finds a table of the same shape that is in neither list: only the listing exempts it", () => {
    const planted: MigrationFile = {
      ...migration,
      sql: rawSql.replaceAll(TABLE, "planted_unlisted_counters"),
    };

    expect(
      laterMigrationIsolationFindings([planted], 55).map((finding) => [
        finding.rule,
        finding.table,
      ]),
    ).toEqual([["table-without-isolation", "planted_unlisted_counters"]]);
  });
});

describe("the header", () => {
  const header = rawSql
    .split("\n")
    .filter((line) => line.startsWith("--"))
    .join("\n");

  it("says it is unattended, to be applied before the code and the grant, and frozen once applied", () => {
    expect(header).toContain("Unattended");
    expect(header).toContain(
      "APPLY THIS BEFORE THE CODE THAT COUNTS WITH IT SHIPS, AND BEFORE THE GRANT.",
    );
    expect(header).toContain("frozen, comments included");
  });

  it("names no plan section, wave or slice, only decisions and paths that last, and keeps every comment line within 120 characters", () => {
    expect(header).not.toMatch(
      /\b(?:W\d+b?|S\d+[ab]?|wave|slice|section \d+|plan)\b/i,
    );
    expect(header.split("\n").filter((line) => line.length > 120)).toEqual([]);
  });

  it("holds no comment inside the statements, where the screen would refuse one", () => {
    expect(statements.join("\n")).not.toMatch(/--|\/\*/);
  });
});
