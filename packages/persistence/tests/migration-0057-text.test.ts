import { describe, expect, it } from "vitest";

import { ATTENDED_MIGRATIONS } from "../src/attended-migrations.js";
import type { MigrationFile } from "../src/migration-files.js";
import { readMigrationFiles } from "../src/migration-files.js";
import {
  executableStatementsOf,
  unattendedMigrationRefusals,
  unattendedPipelineRefusals,
} from "../src/migration-safety.js";
import { readableSettingsOf } from "../src/organization-settings.js";
import type { UncheckedOrganizationSettings } from "../src/organization-settings.js";
import { laterMigrationIsolationFindings } from "./support/later-migration-isolation.js";
import { TENANT_TABLES } from "./support/tenant-tables.js";

/**
 * Migration `0057` read as text, with no database (M23 W2, the plan's section 5): its statements and their order, the
 * unattended screen's refusal and the attended list that answers it, the two seeds under their own context, and the
 * isolation rule of `0054` read against the file. That the table then refuses what its checks name, and that a re-run is
 * a no-op, are `migration-0057.live.test.ts`'s; nothing here shows a constraint working in a database.
 */
const FILE_NAME = "0057_create_organization_settings.sql";
const TABLE = "organization_settings";

const migrations = readMigrationFiles();
const migration = migrationNamed(FILE_NAME);
const rawSql = migration.sql;
const statements = executableStatementsOf(rawSql);

function migrationNamed(fileName: string): MigrationFile {
  const found = migrations.find((candidate) => candidate.fileName === fileName);
  if (found === undefined) throw new Error(`no migration named ${fileName}`);
  return found;
}

function withSql(sql: string): MigrationFile {
  return { ...migration, sql };
}

const KINDS: readonly [string, RegExp][] = [
  ["create table", /^create table if not exists organization_settings /],
  ["set context", /^select set_config\('app\.org_id', /],
  ["policy guard", /^do \$\$ begin if exists \(select 1 from pg_policy /],
  ["insert", /^insert into organization_settings /],
  ["enable row security", /^alter table \w+ enable row level security$/],
  ["force row security", /^alter table \w+ force row level security$/],
  ["drop policy", /^drop policy if exists /],
  ["create policy", /^create policy organization_isolation on /],
];

function kindOf(statement: string): string {
  return KINDS.find(([, pattern]) => pattern.test(statement))?.[0] ?? statement;
}

function createTableStatement(): string {
  const [first] = statements;
  if (first === undefined) throw new Error("0057 holds no statement");
  return first;
}

function bounds(constraintName: string): { least: number; most: number } {
  const match = new RegExp(
    `constraint ${constraintName} check \\( ?char_length\\(\\w+\\) between (\\d+) and (\\d+)\\)`,
  ).exec(createTableStatement());
  if (match?.[1] === undefined || match[2] === undefined) {
    throw new Error(`0057 states no length range under ${constraintName}`);
  }
  return { least: Number(match[1]), most: Number(match[2]) };
}

describe("the file follows 0056 and is the first of M23's tables", () => {
  it("is version 57, directly after 0056_organization_host_and_id_checks.sql", () => {
    expect(migration.version).toBe(57);
    expect(migrations.find((found) => found.version === 56)?.fileName).toBe(
      "0056_organization_host_and_id_checks.sql",
    );
  });
});

describe("the unattended screen's verdict and the attended list", () => {
  it("refuses the file, because it changes row security, which is what makes it attended", () => {
    expect(unattendedMigrationRefusals([migration]).length).toBeGreaterThan(0);
  });

  it("lists it, and the pipeline's list rule agrees with the whole checkout", () => {
    expect(ATTENDED_MIGRATIONS).toContain(FILE_NAME);
    expect(unattendedPipelineRefusals(migrations, ATTENDED_MIGRATIONS)).toEqual(
      [],
    );
  });

  it("is held back by the list rule the moment it is unlisted", () => {
    const withoutIt = ATTENDED_MIGRATIONS.filter((name) => name !== FILE_NAME);

    const refusals = unattendedPipelineRefusals(migrations, withoutIt);

    expect(refusals.length).toBeGreaterThan(0);
    expect(refusals.every((refusal) => refusal.includes(FILE_NAME))).toBe(true);
  });
});

describe("the statements, in the order the plan fixes: create, seed, guard, enable, force, policy", () => {
  it("are eleven, by kind", () => {
    expect(statements.map(kindOf)).toEqual([
      "create table",
      "set context",
      "insert",
      "set context",
      "insert",
      "set context",
      "policy guard",
      "enable row security",
      "force row security",
      "drop policy",
      "create policy",
    ]);
  });

  it("enables, then forces, row security on the table, then replaces the policy with the canonical one", () => {
    expect(statements.slice(7, 10)).toEqual([
      `alter table ${TABLE} enable row level security`,
      `alter table ${TABLE} force row level security`,
      `drop policy if exists organization_isolation on ${TABLE}`,
    ]);
    expect(statements[10]).toBe(
      `create policy organization_isolation on ${TABLE} as permissive for all to public ` +
        "using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint)) " +
        "with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))",
    );
  });

  it("refuses, before it touches row security, a policy of any other name on the table, as 0054 does for each of its tables", () => {
    const guard = statements[6] ?? "";

    expect(guard).toContain(
      "if exists (select 1 from pg_policy where polrelid = 'organization_settings'::regclass and polname <> 'organization_isolation') then raise exception",
    );
    expect(guard).toContain(
      "0057: organization_settings holds a policy other than organization_isolation",
    );
    expect(statements.indexOf(guard)).toBeLessThan(
      statements.indexOf(`alter table ${TABLE} enable row level security`),
    );
    expect(statements.indexOf(guard)).toBeGreaterThan(
      statements.indexOf("select set_config('app.org_id', '', true)"),
    );
  });

  it("names no grant, no numeric organization id and no schema", () => {
    const text = statements.join("\n");

    expect(text).not.toMatch(/\b(?:grant|revoke|truncate|update|delete)\b/);
    expect(text).not.toMatch(/\borganization_id\s*=\s*\d/);
    expect(rawSql.match(/\bpublic\./g)).toBeNull();
  });
});

describe("the table", () => {
  const create = createTableStatement();

  it("has the plan's columns, with the organization as its primary key and a reference to organizations", () => {
    expect(create).toContain(
      "organization_id bigint not null primary key references organizations (id)",
    );
    for (const column of [
      "locales text[] not null",
      "default_locale text not null",
      "display_name text not null",
      "uses_deployment_notification_address boolean not null default false",
      "uses_deployment_shop_phone boolean not null default false",
      "uses_deployment_origin boolean not null default false",
    ]) {
      expect(create, column).toContain(column);
    }
    expect(create).toMatch(/notification_address text constraint/);
    expect(create).not.toMatch(/organization_id bigint not null default/);
  });

  it("names the four checks as the plan does, each once", () => {
    for (const name of [
      "organization_settings_locales_shape",
      "organization_settings_display_name_length",
      "organization_settings_notification_address_length",
      "organization_settings_default_is_offered",
    ]) {
      expect(create.split(`constraint ${name} check`), name).toHaveLength(2);
    }
  });

  it("checks the languages in the plan's six lines, the last two being the ones S2 added", () => {
    expect(create).toContain("cardinality(locales) between 1 and 8");
    expect(create).toContain("array_ndims(locales) = 1");
    expect(create).toContain("array_position(locales, null) is null");
    expect(create).toContain(
      "array_to_string(locales, ',') ~ '^[a-z]{2}(,[a-z]{2})*$'",
    );
    expect(create).toContain(
      "char_length(array_to_string(locales, ',')) = 3 * cardinality(locales) - 1",
    );
    expect(create).toContain(
      "constraint organization_settings_default_is_offered check (default_locale = any (locales))",
    );
  });
});

describe("the table and the store read the same rows", () => {
  const OFFERED = ["ro", "ru"];

  function fieldsWith(
    change: Partial<UncheckedOrganizationSettings>,
  ): UncheckedOrganizationSettings {
    return {
      locales: OFFERED,
      defaultLocale: "ro",
      displayName: "Name",
      notificationAddress: null,
      usesDeploymentNotificationAddress: false,
      usesDeploymentShopPhone: false,
      usesDeploymentOrigin: false,
      ...change,
    };
  }

  function isReadable(change: Partial<UncheckedOrganizationSettings>): boolean {
    return readableSettingsOf(fieldsWith(change)) !== "unreadable";
  }

  it("admits a display name of exactly the length range the table states, and refuses one either side", () => {
    const { least, most } = bounds("organization_settings_display_name_length");

    expect([least, most]).toEqual([1, 120]);
    expect(isReadable({ displayName: "a".repeat(least) })).toBe(true);
    expect(isReadable({ displayName: "a".repeat(most) })).toBe(true);
    expect(isReadable({ displayName: "a".repeat(least - 1) })).toBe(false);
    expect(isReadable({ displayName: "a".repeat(most + 1) })).toBe(false);
  });

  it("admits a notification address of exactly the length range the table states, and a null one", () => {
    const { least, most } = bounds(
      "organization_settings_notification_address_length",
    );

    expect([least, most]).toEqual([3, 254]);
    expect(isReadable({ notificationAddress: "a".repeat(least) })).toBe(true);
    expect(isReadable({ notificationAddress: "a".repeat(most) })).toBe(true);
    expect(isReadable({ notificationAddress: "a".repeat(least - 1) })).toBe(
      false,
    );
    expect(isReadable({ notificationAddress: "a".repeat(most + 1) })).toBe(
      false,
    );
    expect(isReadable({ notificationAddress: null })).toBe(true);
  });

  it("admits one to eight languages, as the table's cardinality check states, and refuses none and nine", () => {
    const eight = ["aa", "bb", "cc", "dd", "ee", "ff", "gg", "hh"];

    expect(createTableStatement()).toContain("between 1 and 8");
    expect(isReadable({ locales: eight, defaultLocale: "aa" })).toBe(true);
    expect(isReadable({ locales: [...eight, "ii"], defaultLocale: "aa" })).toBe(
      false,
    );
    expect(isReadable({ locales: [], defaultLocale: "ro" })).toBe(false);
  });

  it("refuses a default the languages do not offer, as the table's default check does", () => {
    expect(isReadable({ defaultLocale: "ru" })).toBe(true);
    expect(isReadable({ defaultLocale: "en" })).toBe(false);
  });

  it("refuses the shapes the table's languages check refuses: one element holding a comma, a code of the wrong shape", () => {
    expect(isReadable({ locales: ["ro,ru"], defaultLocale: "ro,ru" })).toBe(
      false,
    );
    expect(isReadable({ locales: ["RO"], defaultLocale: "RO" })).toBe(false);
    expect(isReadable({ locales: ["rom"], defaultLocale: "rom" })).toBe(false);
  });
});

describe("the two seeds", () => {
  const SEEDS = [
    { slug: "lemnaria", contextIndex: 1, insertIndex: 2 },
    { slug: "platform", contextIndex: 3, insertIndex: 4 },
  ];

  it.each(SEEDS)(
    "puts $slug's own context in place immediately before its insert, and the insert names that slug only",
    ({ slug, contextIndex, insertIndex }) => {
      expect(statements[contextIndex]).toBe(
        `select set_config('app.org_id', id::text, true) from organizations where slug = '${slug}'`,
      );
      const insert = statements[insertIndex] ?? "";
      expect(insert).toMatch(
        /^insert into organization_settings \(organization_id, /,
      );
      expect(insert).toContain(
        `from organizations where slug = '${slug}' on conflict (organization_id) do nothing`,
      );
      expect(insert.match(/where slug = '[^']*'/g)).toEqual([
        `where slug = '${slug}'`,
      ]);
    },
  );

  it("sets every context for the transaction only, and empties it before row security is switched on", () => {
    const contexts = statements.filter((statement) =>
      statement.startsWith("select set_config("),
    );

    expect(contexts).toHaveLength(3);
    for (const context of contexts) expect(context).toMatch(/, true\)/);
    expect(statements[5]).toBe("select set_config('app.org_id', '', true)");
    expect(
      statements.indexOf(`alter table ${TABLE} enable row level security`),
    ).toBeGreaterThan(5);
  });

  it("seeds Lemnaria with the three deployment flags on, and the platform with none", () => {
    expect(statements[2]).toContain(
      "uses_deployment_notification_address, uses_deployment_shop_phone, uses_deployment_origin) select id, array['ro', 'ru'], 'ro', display_name, true, true, true",
    );
    expect(statements[4]).toContain(
      "(organization_id, locales, default_locale, display_name) select id, array['ro', 'ru'], 'ro', display_name from",
    );
  });
});

describe("the isolation rule of M18 W9-4", () => {
  const rule = (file: MigrationFile) =>
    laterMigrationIsolationFindings([file], 55);

  it("finds nothing in the file: the table is enabled, forced and given the canonical policy, and each insert names its organization", () => {
    expect(TENANT_TABLES).toContain(TABLE);
    expect(rule(migration)).toEqual([]);
  });

  it("finds nothing in the whole checkout after 0055", () => {
    expect(laterMigrationIsolationFindings(migrations)).toEqual([]);
  });

  it("still finds the table when the policy statement is removed", () => {
    const withoutPolicy = rawSql.replace(/create policy[\s\S]*$/, "");

    expect(rule(withSql(withoutPolicy)).map((finding) => finding.rule)).toEqual(
      ["table-without-isolation"],
    );
  });

  it("still finds the table when the force statement is removed", () => {
    const withoutForce = rawSql.replace(
      `alter table ${TABLE} force row level security;\n`,
      "",
    );

    expect(withoutForce).not.toBe(rawSql);
    expect(rule(withSql(withoutForce)).map((finding) => finding.rule)).toEqual([
      "table-without-isolation",
    ]);
  });

  it("still finds a seed that no longer lists organization_id", () => {
    const unnamed = rawSql.replace(
      "insert into organization_settings (organization_id, locales, default_locale, display_name,\n  uses_deployment",
      "insert into organization_settings (locales, default_locale, display_name,\n  uses_deployment",
    );

    expect(unnamed).not.toBe(rawSql);
    expect(rule(withSql(unnamed)).map((finding) => finding.rule)).toEqual([
      "insert-without-organization",
    ]);
  });
});

describe("the header", () => {
  const headerLines = rawSql
    .split("\n")
    .filter((line) => line.startsWith("--"));
  const header = headerLines.join("\n");
  const flat = header.replaceAll(/\n-- ?/g, " ");

  it("says it is attended, to be applied before the code and the grant, and frozen once applied", () => {
    expect(header).toContain("Attended");
    expect(header).toContain(
      "APPLY THIS BEFORE THE CODE THAT READS IT SHIPS, AND BEFORE THE GRANT.",
    );
    expect(header).toContain(
      "Frozen once applied anywhere, comments included.",
    );
  });

  it("says why each seed sets its own context, and that the refusal holds for a role that row security binds", () => {
    expect(flat).toContain("forgets and re-applies every file from 0036");
    expect(flat).toContain(
      "That holds for a role that row security binds; a role that bypasses it (the owner may) is not refused either way.",
    );
  });

  it("names what happens to the context before the switches by the two statements it is emptied before", () => {
    expect(flat).toContain(
      "emptied before row security is enabled and forced.",
    );
    expect(flat).not.toContain("switches");
  });

  it("says once, in one passage, that setting the three deployment flags is the owner's alone and no write grant to another role may include them", () => {
    expect(flat.match(/uses_deployment_\*/g) ?? []).toHaveLength(1);
    expect(flat).toContain(
      "Setting the flags is the owner's alone: no grant of insert or update to any other role may include them, whether a table grant or a column list.",
    );
  });

  it("says what a missing table, grant or row does today: the phone hidden, all mail stopped, the export failing", () => {
    expect(flat).toContain("hides the shop's phone");
    expect(flat).toContain("all mail stops, Lemnaria's included");
    expect(flat).toContain(
      "The nightly price-dashboard export fails for every organization while the table or the grant is missing, and for any organization that has no row.",
    );
  });

  it("says which statements act on a re-run in short sentences: the policy gets a new oid, a deleted Lemnaria row is seeded again, a policy of another name stops it", () => {
    expect(flat).toContain(
      "Re-running it leaves every row that exists as it is, because the seeds do nothing on conflict.",
    );
    expect(flat).toContain(
      "It drops and creates the policy again, so the policy gets a new oid.",
    );
    expect(flat).toContain(
      "A Lemnaria row deleted in the meantime is seeded again with its three flags true.",
    );
    expect(flat).toContain(
      "A policy of another name on the table stops the file, as in 0054.",
    );
  });

  it("names no plan section, wave or slice, only decisions and paths that last, and keeps every comment line within 120 characters", () => {
    expect(header).not.toMatch(
      /\b(?:W\d+b?|S\d+[ab]?|wave|slice|section \d+|plan)\b/i,
    );
    expect(headerLines.filter((line) => line.length > 120)).toEqual([]);
  });
});
