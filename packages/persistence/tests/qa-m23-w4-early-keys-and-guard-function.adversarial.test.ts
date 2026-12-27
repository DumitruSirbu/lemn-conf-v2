import { describe, expect, it } from "vitest";

import { readMigrationFiles } from "../src/migration-files.js";
import { executableStatementsOf } from "../src/migration-safety.js";
import {
  flat,
  foldedMigrationFacts,
  grantsOfDecisionTwo,
  parseInsert,
  theBatchFor,
} from "./support/qa-m23-w4-early-support.js";

/**
 * M23 W4 early statements, adversarial: what the migrations say about the keys the batch's constants meet, the foreign
 * keys that stand between its inserts, and what no trigger or function yet exists to refuse; then the guard function
 * ADR 0201 decision 5 recommends, read as text against the grants of decision 2. Whether a foreign key's own check or a
 * trigger is allowed to read what it reads is a question for the database, and is written down in the report as a probe.
 */
const migrationStatements = executableStatementsOf(
  readMigrationFiles()
    .map(({ sql }) => sql)
    .join(";\n"),
);
const migrationText = migrationStatements.join("\n");
const grants = grantsOfDecisionTwo();

async function writtenTables(): Promise<string[]> {
  return (await theBatchFor()).flatMap((statement) => {
    const insert = parseInsert(flat(statement));
    return insert === undefined ? [] : [insert.table];
  });
}

describe("the keys that a constant in the batch meets", () => {
  it("makes the translation version's key per organization: the id 'translationVersion001' is the same text for every organization", () => {
    expect(migrationText).toMatch(
      /create unique index if not exists translation_versions_organization_id_unique on translation_versions \(organization_id, id\)/,
    );
    expect(migrationText).toMatch(
      /alter table translation_versions add primary key using index translation_versions_organization_id_unique/,
    );
    expect(migrationText).toMatch(
      /alter table translation_versions drop constraint if exists translation_versions_pkey/,
    );
  });

  it("makes the version's sequence number unique per organization, and drops the table-wide one, so every organization may have a version 1", () => {
    expect(migrationText).toMatch(
      /create unique index if not exists translation_versions_organization_sequence_number_unique on translation_versions \(organization_id, sequence_number\)/,
    );
    expect(migrationText).toMatch(
      /alter table translation_versions drop constraint if exists translation_versions_sequence_number_is_unique/,
    );
    expect(migrationText).toMatch(
      /create unique index if not exists price_book_versions_organization_sequence_number_unique on price_book_versions \(organization_id, sequence_number\)/,
    );
    expect(migrationText).toMatch(
      /alter table price_book_versions drop constraint if exists price_book_versions_sequence_number_is_unique/,
    );
  });

  it("keys each singleton table on the organization alone, so `singleton = true` is one row a table for every organization", () => {
    for (const table of [
      "csp_report_cursor",
      "catalogue_availability_head",
      "kitchen_defaults",
      "translation_draft",
      "price_book_draft",
    ]) {
      expect(migrationText, table).toMatch(
        new RegExp(
          `create unique index if not exists ${table}_organization_unique on ${table} \\(organization_id\\)`,
        ),
      );
      expect(migrationText, table).toMatch(
        new RegExp(
          `alter table ${table} drop constraint if exists ${table}_pkey`,
        ),
      );
    }
  });

  it("drops the table-wide unique on an account's normal form, so the same address may start an administrator in two organizations", () => {
    expect(migrationText).toMatch(
      /alter table accounts drop constraint if exists accounts_email_normal_form_is_unique/,
    );
    expect(migrationText).toMatch(
      /create unique index if not exists accounts_organization_email_normal_form_unique on accounts \(organization_id, email_normal_form\)/,
    );
  });

  it("leaves four keys table-wide, and the batch writes a bound or a copied value in each: the version id, the account id, the slug and the host", async () => {
    const statements = (await theBatchFor()).map(flat);
    const row = (table: string) =>
      statements.find((text) => text.includes(`insert into ${table} `)) ?? "";

    expect(migrationText).toMatch(
      /slug text not null constraint organizations_slug_is_unique unique/,
    );
    expect(migrationText).toMatch(/host text primary key/);
    expect(row("organizations")).toContain("select ?::bigint, s.slug,");
    expect(row("organization_domains")).toContain(
      "select s.slug || '.' || ?::text,",
    );
    expect(row("price_book_versions")).toMatch(
      /values \( \?::bigint, \?::text, 1,/,
    );
    expect(row("accounts")).toContain("select ?::bigint, ?::text, s.email");
  });

  it("makes one canonical host per organization, and writes one", async () => {
    expect(migrationText).toMatch(
      /create unique index if not exists organization_domains_one_canonical on organization_domains \(organization_id\) where is_canonical/,
    );
    expect(
      (await writtenTables()).filter(
        (table) => table === "organization_domains",
      ),
    ).toHaveLength(1);
  });
});

describe("the foreign keys the written tables carry, against the order of the batch", () => {
  const written = writtenTables();

  it("points every one of them at organizations and at nothing else, so the organization's own insert is the only one that must come first", async () => {
    const targets = new Set<string>();
    for (const table of await written) {
      const creation = migrationStatements.find((statement) =>
        new RegExp(`^create table (?:if not exists )?${table} \\(`).test(
          statement,
        ),
      );
      for (const found of (creation ?? "").matchAll(/references (\w+)/g)) {
        targets.add(`${table}->${found[1] ?? ""}`);
      }
      for (const statement of migrationStatements) {
        if (
          !new RegExp(`alter table (?:only )?${table} add constraint`).test(
            statement,
          )
        ) {
          // A guarded block holds the statement inside a `do`: look there as well.
          if (!new RegExp(`conrelid = '${table}'::regclass`).test(statement))
            continue;
        }
        for (const found of statement.matchAll(
          /foreign key \([^)]*\) references (\w+)/g,
        )) {
          targets.add(`${table}->${found[1] ?? ""}`);
        }
      }
    }

    expect(
      [...targets].filter((edge) => !edge.endsWith("->organizations")),
    ).toEqual([]);
    expect(targets.size).toBeGreaterThanOrEqual(10 - 1);
  });

  it("inserts the organization before every table that references it", async () => {
    const order = await written;

    expect(order[0]).toBe("organizations");
    expect(order.indexOf("organization_domains")).toBeGreaterThan(0);
    expect(order.indexOf("accounts")).toBeGreaterThan(0);
  });
});

describe("what no trigger or function exists to refuse, in the migrations up to 0058", () => {
  /** The shipped migrations as the early statements were written against them: the guard's own migration is later. */
  const upTo0058 = executableStatementsOf(
    readMigrationFiles()
      .filter(({ version }) => version <= 58)
      .map(({ sql }) => sql)
      .join(";\n"),
  ).join("\n");

  it("is nothing: no trigger, function, procedure or rule, so no statement of the batch meets a rule it was not read against", () => {
    expect(upTo0058).not.toMatch(
      /\bcreate (or replace )?(constraint )?trigger\b/,
    );
    expect(upTo0058).not.toMatch(/\bcreate (or replace )?function\b/);
    expect(upTo0058).not.toMatch(/\bcreate (or replace )?procedure\b/);
    expect(upTo0058).not.toMatch(/\bcreate rule\b/);
  });

  it("holds no generated or identity column on a written table but the organization's own id, which the batch gives explicitly", () => {
    const identity = [
      ...upTo0058.matchAll(
        /(\w+) bigint generated (always|by default) as identity/g,
      ),
    ].map((found) => `${found[1] ?? ""}:${found[2] ?? ""}`);
    const generatedAlways = upTo0058.match(/generated always as \(/g);

    expect(identity).toEqual(["id:by default"]);
    expect(generatedAlways).toBeNull();
  });
});

describe("the guard function of decision 5, against the schema it would be attached to", () => {
  it("reads, for the role that runs it, only columns of organizations that decision 2 grants SELECT on", () => {
    expect(grants.get("organizations")?.get("SELECT")).toEqual([
      "id",
      "created_at",
    ]);
  });

  it("can only be put on a table that has an organization_id column, and one table the role may insert into has none: organizations", async () => {
    const facts = foldedMigrationFacts();
    const insertable = [...grants]
      .filter(([, privileges]) => privileges.has("INSERT"))
      .map(([table]) => table);

    const withoutTheColumn = insertable.filter(
      (table) => !(facts.get(table)?.has("organization_id") ?? false),
    );
    expect(insertable).toHaveLength(11);
    expect(withoutTheColumn).toEqual(["organizations"]);
    expect((await writtenTables())[0]).toBe("organizations");
  });

  it("finds the organization's created_at equal to now() inside the batch: the column is a timestamptz that defaults to now(), and the batch never writes it", async () => {
    expect(migrationText).toMatch(
      /create table if not exists organizations \([^;]*created_at timestamptz not null default now\(\)/,
    );
    const [organizations] = await theBatchFor().then((batch) =>
      batch.filter(({ text }) => text.includes("insert into organizations")),
    );
    expect(
      flat(organizations ?? { text: "", numberedText: "", values: [] }),
    ).not.toContain("created_at");
  });
});
