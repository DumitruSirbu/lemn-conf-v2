import {
  ORGANIZATION_DISPLAY_NAME_MAX_LENGTH,
  ORGANIZATION_DISPLAY_NAME_MIN_LENGTH,
  RESERVED_SUBDOMAINS,
  SUBDOMAIN_MAX_LENGTH,
  SUBDOMAIN_MIN_LENGTH,
  judgeSubdomain,
} from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import { ATTENDED_MIGRATIONS } from "../src/attended-migrations.js";
import type { MigrationFile } from "../src/migration-files.js";
import { readMigrationFiles } from "../src/migration-files.js";
import {
  executableStatementsOf,
  unattendedMigrationRefusals,
  unattendedPipelineRefusals,
} from "../src/migration-safety.js";
import {
  ADDRESS_LENGTH,
  LOCALE_COUNT,
} from "../src/organization-field-bounds.js";
import { SLUG_PATTERN, TOKEN_HASH_PATTERN } from "../src/sign-up-row-rules.js";
import { laterMigrationIsolationFindings } from "./support/later-migration-isolation.js";
import {
  MigrationText,
  shippedMigrationText,
} from "./support/provisioning-migration-text.js";
import { foldedMigrationFacts } from "./support/qa-m23-w4-early-support.js";
import { PLATFORM_TABLES, TENANT_TABLES } from "./support/tenant-tables.js";

/**
 * Migration `0059` read as text, with no database (ADR 0201 decisions 2, 4 and 6, and its note that the password is
 * chosen at confirmation): the sign-up table, a platform table with no row security, no grant and no password. That each
 * check refuses a row that breaks only it, the partial index, the foreign key and the two-way rule are
 * `migration-0059.live.test.ts`'s, and the grants are `application-role-privileges.test.ts`'s: until those run, the
 * statements are proved by their text only. How the table agrees with the code that writes it is
 * `sign-up-table-agreement.test.ts`'s.
 */
const FILE_NAME = "0059_create_organization_signups.sql";
const TABLE = "organization_signups";
const LONGEST_IDENTIFIER = 63;
/** The longest a sign-up may be held: a week, so that the code may change its day without a migration. */
const WEEK_HOURS = 168;

const migrations = readMigrationFiles();
const migration = migrationNamed(FILE_NAME);
const rawSql = migration.sql;
const statements = executableStatementsOf(rawSql);
const text = shippedMigrationText();
const headerLines = rawSql.split("\n").filter((line) => line.startsWith("--"));
/** The comment as one run of words, so a phrase that wraps across two lines is still found. */
const header = headerLines
  .map((line) => line.replace(/^--\s?/, ""))
  .join(" ")
  .replace(/\s+/g, " ");

function migrationNamed(fileName: string): MigrationFile {
  const found = migrations.find((candidate) => candidate.fileName === fileName);
  if (found === undefined) throw new Error(`no migration named ${fileName}`);
  return found;
}

function flat(expression: string | undefined): string {
  return (expression ?? "").replace(/\s+/g, " ").trim();
}

function between(column: string, least: number, most: number): string {
  return `char_length(${column}) between ${String(least)} and ${String(most)}`;
}

describe("the file follows 0058 without a gap", () => {
  it("is version 59, directly after 0058_create_platform_rate_limit_counters.sql", () => {
    expect(migration.version).toBe(59);
    expect(migrations.find((found) => found.version === 58)?.fileName).toBe(
      "0058_create_platform_rate_limit_counters.sql",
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

describe("the statements", () => {
  it("are the table and the partial unique index on the slug of unconsumed rows, and nothing else", () => {
    expect(statements).toHaveLength(2);
    expect(statements[0]).toMatch(
      /^create table if not exists organization_signups \(/,
    );
    expect(statements[1]).toBe(
      "create unique index if not exists organization_signups_one_unconsumed_per_slug on organization_signups (slug) where consumed_at is null",
    );
  });

  it("name no row security, policy, grant, trigger, function, default privilege or seed", () => {
    expect(statements.join("\n")).not.toMatch(
      /\b(?:row level security|policy|grant|revoke|trigger|function|insert|update|delete|truncate|drop|alter)\b/,
    );
    expect(rawSql.match(/\bpublic\./g)).toBeNull();
  });

  it("keep every constraint and index name within PostgreSQL's 63 characters, which it would otherwise truncate", () => {
    const names = [
      ...statements
        .join("\n")
        .matchAll(/\b(?:constraint|index(?: if not exists)?) (\w+)/g),
    ].map((found) => found[1] ?? "");

    expect(names).toHaveLength(15);
    expect(names.filter((name) => name.length > LONGEST_IDENTIFIER)).toEqual(
      [],
    );
    expect(names.filter((name) => !name.startsWith(`${TABLE}_`))).toEqual([]);
  });
});

describe("the columns", () => {
  it("are exactly these twelve, in this order", () => {
    expect([...text.columnsOf(TABLE)]).toEqual([
      "id",
      "token_hash",
      "slug",
      "display_name",
      "email",
      "email_normal_form",
      "locales",
      "default_locale",
      "expires_at",
      "created_at",
      "consumed_at",
      "organization_id",
    ]);
  });

  it("are not null except the two addresses, the consumption time and the organization", () => {
    const nullable = [...text.columnsOf(TABLE)].filter(
      (column) => !text.isNotNull(TABLE, column),
    );

    expect(nullable).toEqual([
      "email",
      "email_normal_form",
      "consumed_at",
      "organization_id",
    ]);
  });

  it("have the types QA pinned: text arrays, timestamptz, and a bigint organization", () => {
    const facts = foldedMigrationFacts().get(TABLE);
    const typeOf = (column: string): string | undefined =>
      facts?.get(column)?.type;

    expect(typeOf("locales")).toBe("text[]");
    expect(typeOf("expires_at")).toBe("timestamptz");
    expect(typeOf("created_at")).toBe("timestamptz");
    expect(typeOf("consumed_at")).toBe("timestamptz");
    expect(typeOf("organization_id")).toBe("bigint");
    for (const column of [
      "id",
      "token_hash",
      "slug",
      "display_name",
      "email",
      "email_normal_form",
      "default_locale",
    ]) {
      expect(typeOf(column), column).toBe("text");
    }
  });

  it("have a default for created_at alone, and none for expires_at: the writer decides how long a row lives", () => {
    const facts = foldedMigrationFacts().get(TABLE);

    expect(
      [...(facts ?? [])]
        .filter(([, { hasDefault }]) => hasDefault)
        .map(([name]) => name),
    ).toEqual(["created_at"]);
    expect(statements[0]).toContain(
      "created_at timestamptz not null default now()",
    );
  });

  it("hold no password, and no column that could hold the hash of one (Q15)", () => {
    expect(
      [...text.columnsOf(TABLE)].filter((name) => name.includes("pass")),
    ).toEqual([]);
    expect(statements.join("\n")).not.toMatch(/password/);
  });

  it("hold no version of the terms either: they are accepted at confirmation and bound by the provisioning call", () => {
    expect(
      [...text.columnsOf(TABLE)].filter((name) => /consent|privacy/.test(name)),
    ).toEqual([]);
    expect(statements.join("\n")).not.toMatch(/consent|privacy/);
  });

  it("is no tenant table: organization_id is nullable, so the batch seed derivation never lists it", () => {
    expect(text.isNotNull(TABLE, "organization_id")).toBe(false);
    expect(text.tablesOwnedByAnOrganization()).not.toContain(TABLE);
    // Read from this file alone: a later migration (M21's 0061 and 0062 create two tables) is another file's.
    expect(new MigrationText([migration]).createdTables()).toEqual([TABLE]);
    expect(text.tablesWithASeedInsert().has(TABLE)).toBe(false);
  });
});

describe("the keys", () => {
  const [create = ""] = statements;

  it("make id the primary key and give token_hash its own unique constraint", () => {
    expect(create).toContain("id text primary key");
    expect(create).toContain(
      "constraint organization_signups_token_hash_is_unique unique",
    );
  });

  it("reference organizations (id) with no on delete, as every other organization key does", () => {
    expect(create).toContain(
      "organization_id bigint references organizations (id),",
    );
    expect(create).not.toMatch(/\bon delete\b/);
    expect(create).not.toMatch(/\bon update\b/);
  });

  it("make no index on organization_id: the index census of the organization tables stays as it is", () => {
    expect(statements[1]).not.toContain("organization_id");
    expect(
      statements.filter((statement) => /\bindex\b/.test(statement)),
    ).toHaveLength(1);
  });
});

describe("each check, as written", () => {
  const isNotNullAfter =
    /\b(?:consumed_at|organization_id|email|email_normal_form)\b(?! is (?:not )?null)/;

  it.each([
    [
      "organization_signups_token_hash_is_sha256",
      `token_hash ~ '${TOKEN_HASH_PATTERN.source}'`,
    ],
    [
      "organization_signups_slug_is_a_dns_label",
      `slug ~ '${SLUG_PATTERN.source}'`,
    ],
    [
      "organization_signups_slug_length",
      between("slug", SUBDOMAIN_MIN_LENGTH, SUBDOMAIN_MAX_LENGTH),
    ],
    ["organization_signups_slug_has_no_label_marker", "slug !~ '^.{2}-{2}'"],
    [
      "organization_signups_display_name_length",
      between(
        "display_name",
        ORGANIZATION_DISPLAY_NAME_MIN_LENGTH,
        ORGANIZATION_DISPLAY_NAME_MAX_LENGTH,
      ),
    ],
    [
      "organization_signups_email_length",
      between("email", ADDRESS_LENGTH.least, ADDRESS_LENGTH.most),
    ],
    [
      "organization_signups_email_normal_form_length",
      between("email_normal_form", ADDRESS_LENGTH.least, ADDRESS_LENGTH.most),
    ],
    [
      "organization_signups_default_locale_shape",
      "default_locale ~ '^[a-z]{2}(-[a-z]{2})?$'",
    ],
    [
      "organization_signups_default_is_offered",
      "default_locale = any (locales)",
    ],
    [
      "organization_signups_expires_within_a_week",
      `expires_at <= created_at + interval '${String(WEEK_HOURS)} hours'`,
    ],
  ])("%s", (name, expected) => {
    expect(flat(text.checkExpression(name))).toBe(expected);
  });

  it("organization_signups_locales_shape: one to eight two-letter languages, none null, no repeat of the separator", () => {
    expect(
      flat(text.checkExpression("organization_signups_locales_shape")),
    ).toBe(
      [
        `cardinality(locales) between ${String(LOCALE_COUNT.least)} and ${String(LOCALE_COUNT.most)}`,
        "and array_ndims(locales) = 1",
        "and array_position(locales, null) is null",
        "and array_to_string(locales, ',') ~ '^[a-z]{2}(,[a-z]{2})*$'",
        "and char_length(array_to_string(locales, ',')) = 3 * cardinality(locales) - 1",
      ].join(" "),
    );
  });

  it("organization_signups_locales_are_distinct: each position against the later ones, the lower bound stated, and no pattern, backslash or run-time joined string", () => {
    const comparisons = Array.from(
      { length: LOCALE_COUNT.most - 1 },
      (_, index) => {
        const position = index + 1;
        return `not (locales[${String(position)}] = any (locales[${String(position + 1)}:${String(LOCALE_COUNT.most)}]))`;
      },
    );

    expect(
      flat(text.checkExpression("organization_signups_locales_are_distinct")),
    ).toBe(["array_lower(locales, 1) = 1", ...comparisons].join(" and "));
    expect(rawSql).not.toContain("\\");
    expect(statements.join("\n")).not.toContain("chr(");
  });

  it("organization_signups_locales_are_distinct reaches as far as organization_signups_locales_shape allows: its slices end at the shape check's greatest count", () => {
    const shape = flat(
      text.checkExpression("organization_signups_locales_shape"),
    );
    const distinct = flat(
      text.checkExpression("organization_signups_locales_are_distinct"),
    );
    const slices = [...distinct.matchAll(/locales\[(\d+):(\d+)\]/g)].map(
      (found) => Number(found[2]),
    );
    const compared = [...distinct.matchAll(/not \(locales\[(\d+)\]/g)].map(
      (found) => Number(found[1]),
    );
    const [, shapeMost] = (
      /cardinality\(locales\) between (\d+) and (\d+)/.exec(shape) ?? []
    )
      .slice(1)
      .map(Number);

    expect(shapeMost).toBe(LOCALE_COUNT.most);
    expect(new Set(slices)).toEqual(new Set([shapeMost]));
    expect(compared).toEqual(
      Array.from({ length: (shapeMost ?? 0) - 1 }, (_, index) => index + 1),
    );
    expect(slices.length).toBe(compared.length);
  });

  it("organization_signups_locales_shape is word for word organization_settings_locales_shape", () => {
    expect(
      flat(text.checkExpression("organization_signups_locales_shape")),
    ).toBe(flat(text.checkExpression("organization_settings_locales_shape")));
  });

  it("organization_signups_consumption_is_two_way: a consumed row has an organization and no address, an unconsumed row the reverse", () => {
    expect(
      flat(text.checkExpression("organization_signups_consumption_is_two_way")),
    ).toBe(
      "(consumed_at is null and organization_id is null and email is not null and email_normal_form is not null) " +
        "or (consumed_at is not null and organization_id is not null and email is null and email_normal_form is null)",
    );
  });

  it("the two-way check tests only for null: it is never unknown, so a null cannot pass a row through it", () => {
    const expression = flat(
      text.checkExpression("organization_signups_consumption_is_two_way"),
    );

    expect(expression.replace(/\b(?:is (?:not )?null|and|or)\b/g, "")).toMatch(
      /^[\s()a-z_]*$/,
    );
    expect(expression).not.toMatch(/[=<>~]|\bin\b|\bany\b|\bexists\b/);
    expect(expression).not.toMatch(isNotNullAfter);
  });

  it("names every check of the table once, and no other check", () => {
    const names = [
      ...statements.join("\n").matchAll(/constraint (\w+)\s+check\b/g),
    ].map((found) => found[1]);

    expect(names.sort()).toEqual(
      [
        "organization_signups_token_hash_is_sha256",
        "organization_signups_slug_is_a_dns_label",
        "organization_signups_slug_length",
        "organization_signups_slug_has_no_label_marker",
        "organization_signups_display_name_length",
        "organization_signups_email_length",
        "organization_signups_email_normal_form_length",
        "organization_signups_locales_shape",
        "organization_signups_locales_are_distinct",
        "organization_signups_default_locale_shape",
        "organization_signups_default_is_offered",
        "organization_signups_expires_within_a_week",
        "organization_signups_consumption_is_two_way",
      ].sort(),
    );
    expect(statements.join(" ").match(/\bcheck\s*\(/g)).toHaveLength(13);
  });
});

describe("the reserved names", () => {
  it("are not copied into SQL: the table names no word of the domain's list, which judgeSubdomain keeps", () => {
    const reserved = Object.values(RESERVED_SUBDOMAINS).flat();

    expect(reserved.length).toBeGreaterThan(10);
    expect(
      reserved.filter((word) => statements.join(" ").includes(`'${word}'`)),
    ).toEqual([]);
    expect(judgeSubdomain("admin")).toEqual({ ok: false, code: "reserved" });
  });

  it("are said to be left to the process in the header, with the reason", () => {
    expect(header).toContain("Reserved names are not refused here.");
    expect(header).toContain("RESERVED_SUBDOMAINS");
    expect(header).toContain("would drift");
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
      sql: rawSql.replaceAll(TABLE, "planted_unlisted_signups"),
    };

    expect(
      laterMigrationIsolationFindings([planted], 55).map((finding) => [
        finding.rule,
        finding.table,
      ]),
    ).toEqual([["table-without-isolation", "planted_unlisted_signups"]]);
  });
});

describe("the reader of the migrations, given this file", () => {
  it("reads it whole, with the keys and checks as it models them, and refuses nothing", () => {
    expect(() => new MigrationText(migrations)).not.toThrow();
  });
});

describe("the header", () => {
  it("says it is unattended, to be applied before the code and before any grant, and frozen once applied", () => {
    expect(header).toContain("Unattended");
    expect(header).toContain(
      "APPLY THIS BEFORE THE CODE THAT HOLDS A SIGN-UP RUNS, AND BEFORE ANY GRANT.",
    );
    expect(header).toContain("frozen, comments included");
  });

  it("says why there is no row security, why the column is nullable, and that the grants are the owner's and not in the file", () => {
    expect(header).toContain("platform table");
    expect(header).toContain("no row security and no policy");
    expect(header).toContain("nullable");
    expect(header).toContain("are not");
    expect(header).toContain(
      "docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md",
    );
  });

  it("says why a language named twice is refused here and not by organization_settings, and why its lower bound is stated", () => {
    expect(header).toContain(
      "A language named twice is refused here, which `organization_settings` does not.",
    );
    expect(header).toContain("A check cannot hold a subquery");
    expect(header).toContain("organization_signups_locales_are_distinct");
    expect(header).toContain("starts at 1");
    expect(header).not.toMatch(/back-?reference|chr\(|backslash/i);
  });

  it("says why the key has no on delete, and that the table holds no password", () => {
    expect(header).toContain("with no `on delete`");
    expect(header).toContain("`on delete set null` would be refused");
    expect(header).toContain("holds no password");
    expect(header).toContain("no version of the terms");
  });

  it("says why the expiry is bounded by a week and not by the day, and that the day stays the code's rule", () => {
    expect(header).toContain(
      "A sign-up cannot be held for longer than a week.",
    );
    expect(header).toContain("a leaked credential could hold a name");
    expect(header).toContain(
      "a change of the lifetime in code needs no migration",
    );
    expect(header).toContain("SIGN_UP_LIFETIME_HOURS");
  });

  it("limits what it promises to the target tables' own checks, and says a name an organization holds passes here", () => {
    expect(header).toContain(
      "a value that the target table's own check would refuse",
    );
    expect(header).toContain(
      "a name that already belongs to an organization passes here",
    );
    expect(header).toContain("organizations_slug_is_unique");
    expect(header).not.toContain("could never become an organization");
  });

  it("says of the prune that it is to delete consumed rows and that nothing calls it yet", () => {
    expect(header).toContain("the prune is to delete a consumed row");
    expect(header).toContain("nothing calls it yet");
  });

  it("names no plan section, wave or slice, only decisions and paths that last, and keeps every comment line within 120 characters", () => {
    expect(header).not.toMatch(
      /\b(?:W\d+b?|S\d+[ab]?|wave|slice|section \d+|plan)\b/i,
    );
    expect(headerLines.filter((line) => line.length > 120)).toEqual([]);
  });

  it("holds no comment inside the statements, where the screen would refuse one", () => {
    expect(statements.join("\n")).not.toMatch(/--|\/\*/);
  });
});
