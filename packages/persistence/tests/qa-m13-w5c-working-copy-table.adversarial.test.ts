import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { isDesignId } from "@lemnaria/configurator-domain";
import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import { readMigrationFiles } from "../src/migration-files.js";
import { executableStatementsOf } from "../src/migration-safety.js";
import { isIdShape } from "../src/preset-validation.js";
import { idCandidate } from "./support/qa-m13-w5c-id-candidates.js";

/**
 * Adversarial tests of the working-copy table as text: where the code and the migrations name it, which verbs reach it,
 * and that its id checks are the shape of the other id columns. No database. **Not shown here:** that Postgres reads the shape pattern as JavaScript does
 * (inference: both are POSIX-style classes over ASCII ranges, with `$` matching only at the end of the string).
 */
const REPOSITORY_ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const TABLE = "preset_working_copies";

function sourceFilesUnder(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    if (entry === "node_modules" || entry === "dist" || entry === ".next") {
      return [];
    }
    if (statSync(path).isDirectory()) return sourceFilesUnder(path);
    return /\.(?:ts|tsx|sql|mts|js|mjs)$/.test(entry) ? [path] : [];
  });
}

function sourceRoots(): string[] {
  const roots = [];
  for (const group of ["packages", "apps"]) {
    for (const name of readdirSync(join(REPOSITORY_ROOT, group))) {
      const root = join(REPOSITORY_ROOT, group, name, "src");
      if (statSync(root, { throwIfNoEntry: false })?.isDirectory() === true) {
        roots.push(root);
      }
    }
  }
  return roots;
}

function withoutComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !/^\s*(?:\/\/|--)/.test(line))
    .join("\n");
}

/** A migration names the table in its header too, and that is how it is meant to read; other sources only in code. */
function withoutCommentsOf(path: string, text: string): string {
  return path.endsWith(".sql") ? text : withoutComments(text);
}

const migrations = readMigrationFiles();
const workingCopies = migrations.find(({ version }) => version === 33);
const TENANT_KEY_MIGRATION_VERSION = 41;
const ORGANIZATION_FOREIGN_KEY_MIGRATION_VERSION = 51;
const ROW_LEVEL_SECURITY_MIGRATION_VERSION = 54;
const NO_DEFAULT_MIGRATION_VERSION = 55;

describe("which source names preset_working_copies", () => {
  const namingFiles = sourceRoots()
    .flatMap(sourceFilesUnder)
    .filter((path) =>
      withoutCommentsOf(path, readFileSync(path, "utf8")).includes(TABLE),
    )
    .map((path) => relative(REPOSITORY_ROOT, path))
    .sort();

  it("is the migration that creates it, the one that adds its tenant key, its foreign key to the organizations, its row security, its dropped default, and the staff preset statements, and no other source of any package or app", () => {
    expect(namingFiles).toEqual([
      "packages/persistence/src/migrations/0033_create_preset_working_copies.sql",
      "packages/persistence/src/migrations/0041_add_organization_to_presets_and_translations.sql",
      "packages/persistence/src/migrations/0051_organization_foreign_keys.sql",
      "packages/persistence/src/migrations/0054_enable_row_level_security.sql",
      "packages/persistence/src/migrations/0055_organization_has_no_default.sql",
      "packages/persistence/src/staff-preset-statements.ts",
    ]);
  });

  it("is named by no other migration but 0041, 0051, 0054 and 0055, in a comment or a statement", () => {
    const others = migrations
      .filter(({ version }) => version !== 33)
      .filter(({ version }) => version !== TENANT_KEY_MIGRATION_VERSION)
      .filter(
        ({ version }) => version !== ORGANIZATION_FOREIGN_KEY_MIGRATION_VERSION,
      )
      .filter(({ version }) => version !== ROW_LEVEL_SECURITY_MIGRATION_VERSION)
      .filter(({ version }) => version !== NO_DEFAULT_MIGRATION_VERSION)
      .filter(({ sql }) => sql.includes(TABLE))
      .map(({ fileName }) => fileName);

    expect(others).toEqual([]);
  });

  it("is named by 0041 only in the one statement that adds organization_id with a constant default", () => {
    const tenantKey = migrations.find(
      ({ version }) => version === TENANT_KEY_MIGRATION_VERSION,
    );
    const statementsNamingTheTable = executableStatementsOf(
      tenantKey?.sql ?? "",
    ).filter((statement) => statement.includes(TABLE));

    expect(tenantKey).toBeDefined();
    expect(statementsNamingTheTable).toEqual([
      `alter table ${TABLE} add column if not exists organization_id bigint not null default 2`,
    ]);
  });

  it("is named by 0051 only in the one guarded foreign key from its organization_id to organizations", () => {
    const foreignKeys = migrations.find(
      ({ version }) => version === ORGANIZATION_FOREIGN_KEY_MIGRATION_VERSION,
    );
    const statementsNamingTheTable = executableStatementsOf(
      foreignKeys?.sql ?? "",
    ).filter((statement) => statement.includes(TABLE));

    expect(foreignKeys).toBeDefined();
    expect(statementsNamingTheTable).toEqual([
      `do $$ begin if not exists (select 1 from pg_constraint where conname = '${TABLE}_organization_id_fkey' and conrelid = '${TABLE}'::regclass) then alter table ${TABLE} add constraint ${TABLE}_organization_id_fkey foreign key (organization_id) references organizations (id); end if; end $$`,
    ]);
  });

  it("is named by 0054 only in its guard block, `enable` and `force`, the guard creating the one organization_isolation policy on it", () => {
    const rowSecurity = migrations.find(
      ({ version }) => version === ROW_LEVEL_SECURITY_MIGRATION_VERSION,
    );
    const [guard = "", ...rest] = executableStatementsOf(
      rowSecurity?.sql ?? "",
    ).filter((statement) => statement.includes(TABLE));

    expect(rowSecurity).toBeDefined();
    expect(guard).toContain(
      `create policy organization_isolation on ${TABLE} as permissive for all to public`,
    );
    expect(rest).toEqual([
      `alter table ${TABLE} enable row level security`,
      `alter table ${TABLE} force row level security`,
    ]);
  });

  it("is named by 0055 only in the one statement that drops the default of its organization_id", () => {
    const noDefault = migrations.find(
      ({ version }) => version === NO_DEFAULT_MIGRATION_VERSION,
    );
    const statementsNamingTheTable = executableStatementsOf(
      noDefault?.sql ?? "",
    ).filter((statement) => statement.includes(TABLE));

    expect(noDefault).toBeDefined();
    expect(statementsNamingTheTable).toEqual([
      `alter table ${TABLE} alter column organization_id drop default`,
    ]);
  });

  it("is written by exactly one statement, an insert of the three granted columns and the organization, and read by exactly one select; no other verb reaches it", () => {
    const statements = withoutComments(
      readFileSync(
        join(
          REPOSITORY_ROOT,
          "packages/persistence/src/staff-preset-statements.ts",
        ),
        "utf8",
      ),
    )
      .replace(/\s+/g, " ")
      .toLowerCase();

    const mentions = [...statements.matchAll(new RegExp(TABLE, "g"))];
    const verbPhrases = [
      ...statements.matchAll(
        new RegExp(
          `\\b(insert into|from|update|delete from|truncate table|truncate|join) ${TABLE}`,
          "g",
        ),
      ),
    ].map(([, verbPhrase]) => verbPhrase);

    expect(mentions).toHaveLength(2);
    expect(verbPhrases).toEqual(["insert into", "from"]);
    expect(statements).toContain(
      `insert into ${TABLE} (organization_id, design_id, preset_id, created_by_account_id)`,
    );
    expect(statements).not.toMatch(
      new RegExp(`(?:update|delete from|truncate(?: table)?)\\s+${TABLE}`),
    );
    expect(statements).not.toMatch(/do update/);
  });
});

describe("0033's id checks are the shape of the domain's id check", () => {
  const rawStatement = (workingCopies?.sql ?? "")
    .split("\n")
    .filter((line) => !line.startsWith("--"))
    .join("\n");
  const patternsOf = (sql: string): string[] =>
    [...sql.matchAll(/ check \(\w+ ~ '([^']*)'\)/g)].map(
      ([, pattern]) => pattern ?? "",
    );
  const patterns = patternsOf(rawStatement);

  it("has three id checks, all of one pattern", () => {
    expect(patterns).toHaveLength(3);
    expect(new Set(patterns).size).toBe(1);
  });

  it("is the pattern of presets.id (0011) and of accounts' id as the audit table checks it (0020)", () => {
    const patternOf = (version: number, column: string): string | undefined =>
      new RegExp(`check \\(${column} ~ '([^']*)'\\)`).exec(
        migrations.find((migration) => migration.version === version)?.sql ??
          "",
      )?.[1];

    expect(patternOf(11, "id")).toBe(patterns[0]);
    expect(patternOf(20, "actor_account_id")).toBe(patterns[0]);
  });

  it("accepts and refuses every candidate as isDesignId and isIdShape do (JavaScript pattern semantics)", () => {
    const pattern = new RegExp(patterns[0] ?? "$^");

    fc.assert(
      fc.property(idCandidate, (candidate) => {
        expect(pattern.test(candidate)).toBe(isDesignId(candidate));
        expect(pattern.test(candidate)).toBe(isIdShape(candidate));
      }),
      { numRuns: 500 },
    );
  });
});

describe("0033 has no foreign key and nothing beyond its one create table, in any spelling", () => {
  const statements = executableStatementsOf(workingCopies?.sql ?? "").join(
    "\n",
  );

  it("names no reference to another table: no references, foreign key or _fkey, in any case", () => {
    expect(statements).not.toMatch(/\breferences\b/i);
    expect(statements).not.toMatch(/\bforeign\b/i);
    expect(statements).not.toMatch(/_fkey/i);
    expect(statements).not.toMatch(/\bpresets\b|\baccounts\b|\bdesigns\b/i);
  });

  it("is idempotent in its own text: the table is created if it does not exist, and no index, trigger, function or view is created beside it", () => {
    expect(statements).toMatch(/^create table if not exists \w+/i);
    expect(statements).not.toMatch(
      /\bcreate\s+(?!table if not exists)(?:unique\s+)?(?:index|trigger|function|view|policy|rule|extension|type)\b/i,
    );
    expect(statements).not.toMatch(/\b(?:enable|force)\s+row\s+level\b/i);
  });

  it("carries every constraint inline, named, and no deferred or exclusion constraint", () => {
    expect(statements).not.toMatch(/\bdeferrable\b|\bexclude\b|\bunique\b/i);
    expect(
      [...statements.matchAll(/\bconstraint (\S+)/g)].map(([, name]) => name),
    ).toEqual([
      "preset_working_copies_design_id_shape",
      "preset_working_copies_preset_id_shape",
      "preset_working_copies_created_by_account_id_shape",
    ]);
  });
});
