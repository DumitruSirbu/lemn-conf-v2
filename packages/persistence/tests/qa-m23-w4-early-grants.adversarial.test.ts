import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { PROVISIONING_STEPS } from "../src/provisioning-batch.js";
import {
  columnsNeedingAValue,
  flat,
  foldedMigrationFacts,
  functionNamesIn,
  grantsOfDecisionTwo,
  parseInsert,
  splitAtTopLevelCommas,
  theBatchFor,
  withoutLiterals,
} from "./support/qa-m23-w4-early-support.js";
import type { ParsedInsert } from "./support/qa-m23-w4-early-support.js";

/**
 * M23 W4 early statements, adversarial: each statement held against ADR 0201 decision 2's grant table, read from the
 * decision's own text, in both directions. Whether a database grants anything is the privilege test and the probes,
 * which are owed; this holds the text to the table the role is to be given.
 */
const SIGN_UP_TABLE = "organization_signups";
const grants = grantsOfDecisionTwo();

async function insertsOfTheBatch(): Promise<ParsedInsert[]> {
  const parsed = (await theBatchFor()).map((statement) =>
    parseInsert(flat(statement)),
  );
  return parsed.filter(
    (insert): insert is ParsedInsert => insert !== undefined,
  );
}

function grantedColumns(
  table: string,
  privilege: "INSERT" | "SELECT" | "UPDATE",
) {
  return grants.get(table)?.get(privilege) ?? [];
}

describe("the grant table read from the decision", () => {
  it("holds the twelve rows of decision 2 and the exact column lists the statements are held to", () => {
    expect([...grants.keys()].sort()).toEqual(
      [
        "accounts",
        "catalogue_availability_head",
        "csp_report_cursor",
        "kitchen_defaults",
        "organization_domains",
        "organization_settings",
        "organization_signups",
        "organizations",
        "price_book_draft",
        "price_book_versions",
        "translation_draft",
        "translation_versions",
      ].sort(),
    );
    expect(grantedColumns("organizations", "INSERT")).toEqual([
      "id",
      "slug",
      "kind",
      "display_name",
    ]);
    expect(grantedColumns(SIGN_UP_TABLE, "UPDATE")).toContain("consumed_at");
  });
});

describe("the columns written, against the INSERT grants", () => {
  it("writes no column without an INSERT grant, in any of the eleven inserts", async () => {
    const inserts = await insertsOfTheBatch();

    expect(inserts).toHaveLength(11);
    for (const { table, columns } of inserts) {
      const granted = grantedColumns(table, "INSERT");
      expect(granted.length, `${table} has no INSERT grant`).toBeGreaterThan(0);
      expect(
        columns.filter((column) => !granted.includes(column)),
        `${table}: columns written without a grant`,
      ).toEqual([]);
    }
  });

  it("leaves no granted INSERT column unwritten: a grant the batch does not use is a column the role holds for nothing", async () => {
    const inserts = await insertsOfTheBatch();

    for (const { table, columns } of inserts) {
      expect(
        grantedColumns(table, "INSERT").filter(
          (column) => !columns.includes(column),
        ),
        `${table}: granted and never written`,
      ).toEqual([]);
    }
  });

  it("writes every table the grant table lets the role insert into, and no other", async () => {
    const written = (await insertsOfTheBatch()).map(({ table }) => table);
    const insertable = [...grants]
      .filter(([, privileges]) => privileges.has("INSERT"))
      .map(([table]) => table);

    expect(written.slice().sort()).toEqual(insertable.slice().sort());
  });

  it("writes each table once: a second row for one organization is a key violation the batch would die of", async () => {
    const tables = (await insertsOfTheBatch()).map(({ table }) => table);

    expect(new Set(tables).size).toBe(tables.length);
  });

  it("gives a value to every column the migrations leave not null and without a default, after every later migration", async () => {
    const facts = foldedMigrationFacts();

    for (const { table, columns } of await insertsOfTheBatch()) {
      expect(
        columnsNeedingAValue(table, facts).filter(
          (column) => !columns.includes(column),
        ),
        `${table}: not null, no default, and not written`,
      ).toEqual([]);
    }
  });

  it("keeps the folded reading honest: organization_id lost its default in 0055, so every tenant insert must name it", () => {
    const facts = foldedMigrationFacts();

    for (const table of [
      "accounts",
      "csp_report_cursor",
      "catalogue_availability_head",
      "kitchen_defaults",
      "translation_versions",
      "translation_draft",
      "price_book_versions",
      "price_book_draft",
    ]) {
      expect(columnsNeedingAValue(table, facts), table).toContain(
        "organization_id",
      );
    }
  });

  it("never writes a column whose default the role is deliberately kept from changing", async () => {
    const withheld: Record<string, readonly string[]> = {
      organizations: ["status", "is_fallback_for_unmapped_hosts", "created_at"],
      organization_settings: [
        "uses_deployment_notification_address",
        "uses_deployment_shop_phone",
        "uses_deployment_origin",
      ],
    };

    for (const { table, columns } of await insertsOfTheBatch()) {
      for (const column of withheld[table] ?? []) {
        expect(columns, `${table}.${column}`).not.toContain(column);
        expect(
          grantedColumns(table, "INSERT"),
          `${table}.${column}`,
        ).not.toContain(column);
      }
    }
  });
});

describe("what the statements read, against the SELECT grants", () => {
  it("reads from the sign-up table only the columns decision 2 grants SELECT on", async () => {
    const readable = grantedColumns(SIGN_UP_TABLE, "SELECT");
    const statements = (await theBatchFor()).map(flat);

    const read = new Set<string>();
    for (const text of statements) {
      for (const found of withoutLiterals(text).matchAll(/\bs\.([a-z_]+)\b/g)) {
        read.add(found[1] ?? "");
      }
    }
    const [guard] = statements;
    for (const found of (guard ?? "").matchAll(
      /\b(id|consumed_at|expires_at)\b/g,
    )) {
      read.add(found[1] ?? "");
    }

    expect(read.size).toBeGreaterThan(5);
    expect([...read].filter((column) => !readable.includes(column))).toEqual(
      [],
    );
  });

  it("holds an UPDATE grant on at least one column of the sign-up table, which `for update` needs", () => {
    expect(grantedColumns(SIGN_UP_TABLE, "UPDATE").length).toBeGreaterThan(0);
  });

  it("reads no table but the sign-up table: no subselect, join, exists or policy-style lookup of a tenant table", async () => {
    for (const statement of await theBatchFor()) {
      const text = withoutLiterals(flat(statement));
      const tables = [...text.matchAll(/\b(?:from|join|using)\s+(\w+)/g)].map(
        (found) => found[1] ?? "",
      );

      expect(
        tables.filter((table) => table !== SIGN_UP_TABLE && table !== "live"),
        text.slice(0, 60),
      ).toEqual([]);
      expect(text).not.toMatch(
        /\b(join|using|union|intersect|except|exists)\b/,
      );
    }
  });

  it("selects `from organization_signups s` in exactly the four statements that copy from it, and the guard; the consume, which ends the batch, names the table to update it", async () => {
    const statements = (await theBatchFor()).map(flat);
    const reading = statements.filter((text) => text.includes(SIGN_UP_TABLE));

    expect(reading).toHaveLength(6);
    expect(
      PROVISIONING_STEPS.filter((_, index) =>
        (statements[index] ?? "").includes(SIGN_UP_TABLE),
      ).map(({ name }) => name),
    ).toEqual([
      "guard",
      "organization",
      "canonical-domain",
      "administrator",
      "settings",
    ]);
    expect(
      statements.filter((text) => text.includes(`from ${SIGN_UP_TABLE} s`)),
    ).toHaveLength(4);
    expect(statements.at(-1)).toMatch(
      new RegExp(`^update ${SIGN_UP_TABLE} set `),
    );
  });
});

describe("what a statement may not do, with a role that holds INSERT and nothing else on a tenant table", () => {
  it("calls no function but now, power and count: no sequence, no setter, no lookup the role has no grant for", async () => {
    for (const statement of await theBatchFor()) {
      expect(
        functionNamesIn(flat(statement)).filter(
          (name) => !["now", "power", "count"].includes(name),
        ),
        flat(statement).slice(0, 50),
      ).toEqual([]);
    }
  });

  it("names no returning, conflict, update, delete, merge, lock or sequence in any statement but the guard's `for update` and the one `update` that ends the batch, which consumes the sign-up", async () => {
    const [guard, ...rest] = (await theBatchFor()).map((statement) =>
      withoutLiterals(flat(statement)),
    );
    const consume = rest.pop() ?? "";
    const FORBIDDEN =
      /\b(returning|on conflict|do update|do nothing|delete|merge|for update|for share|for no key|nextval|currval|setval|lastval|truncate|lock)\b/;

    expect(guard).toMatch(/\bfor update\b/);
    expect(guard).not.toMatch(
      /\b(returning|on conflict|update set|delete|merge|nextval|insert)\b/,
    );
    for (const text of rest) {
      expect(text).not.toMatch(FORBIDDEN);
      expect(text).not.toMatch(/\bupdate\b/);
    }
    expect(consume).toMatch(/^update organization_signups set /);
    expect(consume).not.toMatch(FORBIDDEN);
    expect(consume.match(/\bupdate\b/g)).toHaveLength(1);
  });
});

describe("the statements are text that nothing can send yet", () => {
  it("are exported from no entry of the package: the index names none of the four modules, so no other package can build them", () => {
    const index = readFileSync(
      join(import.meta.dirname, "..", "src", "index.ts"),
      "utf8",
    );

    for (const module of [
      "provisioning-batch",
      "provisioning-sign-up-statements",
      "provisioning-seed-statements",
      "provisioning-template-price-book",
    ]) {
      expect(index, module).not.toContain(module);
    }
  });
});

describe("each value is the type of the column it goes into", () => {
  /** What a written expression is, by its text, outside the migrations: a cast, a literal or a copy. */
  function typeOfExpression(expression: string): string {
    const cast = /^\?::([a-z]+(?:\[\])?)$/.exec(expression);
    if (cast?.[1] !== undefined) return cast[1];
    const castLiteral = /^'(?:[^']|'')*'::([a-z]+)$/.exec(expression);
    if (castLiteral?.[1] !== undefined) return castLiteral[1];
    if (/^(true|false)$/.test(expression)) return "boolean";
    if (/^-?\d+$/.test(expression)) return "integer-literal";
    if (/^'(?:[^']|'')*'$/.test(expression)) return "quoted-literal";
    if (expression === "now()") return "timestamptz";
    if (expression === "s.slug || '.' || ?::text") return "text";
    if (/^s\.[a-z_]+$/.test(expression)) return "copy";
    throw new Error(`an expression this reading does not know: ${expression}`);
  }

  function expressionsOf(insert: ParsedInsert): string[] {
    const body =
      insert.source === "values"
        ? insert.text.slice(
            insert.text.indexOf(" values (") + " values (".length,
            insert.text.lastIndexOf(")"),
          )
        : insert.text.slice(
            insert.text.indexOf(" select ") + " select ".length,
            insert.text.indexOf(" from organization_signups"),
          );
    return splitAtTopLevelCommas(body);
  }

  const COMPATIBLE: Record<string, readonly string[]> = {
    "integer-literal": ["bigint", "integer"],
    "quoted-literal": ["text", "jsonb"],
  };

  it("casts every bound value to the declared type of its column, and gives every literal a column that can hold it", async () => {
    const facts = foldedMigrationFacts();

    for (const insert of await insertsOfTheBatch()) {
      const expressions = expressionsOf(insert);
      expect(expressions, insert.table).toHaveLength(insert.columns.length);
      for (const [index, column] of insert.columns.entries()) {
        const declared = facts.get(insert.table)?.get(column)?.type ?? "";
        const kind = typeOfExpression(expressions[index] ?? "");

        expect(
          declared,
          `${insert.table}.${column} has no declared type`,
        ).not.toBe("");
        if (kind === "copy") continue;
        const accepted = COMPATIBLE[kind] ?? [kind];
        expect(
          accepted,
          `${insert.table}.${column}: ${expressions[index] ?? ""} into ${declared}`,
        ).toContain(declared);
      }
    }
  });

  it("copies from the sign-up row exactly the columns whose target is a text, a text array or a plain copy, and names them: these are the types 0059 must give the sign-up columns", async () => {
    const facts = foldedMigrationFacts();
    const copies: string[] = [];

    for (const insert of await insertsOfTheBatch()) {
      const expressions = expressionsOf(insert);
      for (const [index, column] of insert.columns.entries()) {
        if (typeOfExpression(expressions[index] ?? "") === "copy") {
          copies.push(
            `${expressions[index] ?? ""} -> ${insert.table}.${column}:${facts.get(insert.table)?.get(column)?.type ?? "?"}`,
          );
        }
      }
    }

    expect(copies).toEqual([
      "s.slug -> organizations.slug:text",
      "s.display_name -> organizations.display_name:text",
      "s.email -> accounts.email:text",
      "s.email_normal_form -> accounts.email_normal_form:text",
      "s.password_hash -> accounts.password_hash:text",
      "s.default_locale -> accounts.locale:text",
      "s.consent_version -> accounts.privacy_notice_version:text",
      "s.locales -> organization_settings.locales:text[]",
      "s.default_locale -> organization_settings.default_locale:text",
      "s.display_name -> organization_settings.display_name:text",
      "s.email -> organization_settings.notification_address:text",
    ]);
  });
});
