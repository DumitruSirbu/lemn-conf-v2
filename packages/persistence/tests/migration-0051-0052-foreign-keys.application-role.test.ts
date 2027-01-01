// Against the application database, as the application role, after migrations 0048 to 0054: the 23 organization keys the role can reach refuse a row of an organization that does not exist, and the six composite keys refuse a row of a real organization that names a parent which does not exist. Every statement here is refused, and each is sent in a transaction that is forced to fail, so nothing is written even if a key regressed. Since 0054 each transaction first sets the context of the organization the row names (W8b D17), so the row-security policy passes and only the key can refuse: a 42501 can no longer stand in for the 23503.
import { neon } from "@neondatabase/serverless";
import { describe, expect, it } from "vitest";

import { openDatabase } from "../src/open-database.js";
import { readDatabaseUrl } from "../src/read-database-url.js";
import { refusalUnderContext } from "./support/application-role-transactions.js";
import { LEMNARIA_ORGANIZATION } from "./support/lemnaria-organization.js";
import { EXPECTED_COMPOSITE_FOREIGN_KEYS } from "./support/m18-contract-catalogue.js";
import { FOREIGN_KEY_VIOLATION } from "./support/refused-plant.js";
import {
  INSERT_STATEMENTS,
  PARENT_KEY_PREDICATES,
  TABLES_THE_ROLE_CANNOT_INSERT_INTO,
  parentKeyPredicateOf,
  statementFor,
} from "./support/tenant-insert-probes.js";
import { TENANT_TABLES } from "./support/tenant-tables.js";

const hasLiveDatabase = Boolean(process.env["DATABASE_URL"]);

const ORGANIZATION_ID_GAP = 1_000_000;

async function organizationIdNoOrganizationHas(): Promise<number> {
  const [row] = (await neon(readDatabaseUrl())`
    select coalesce(max(id), 0)::bigint + ${ORGANIZATION_ID_GAP}::bigint as id from organizations
  `) as { id: string }[];
  return Number(row?.id);
}

/**
 * Asked as the role and under the organization's own context: a read with no context sees no row since 0054, so a
 * probe parent would read as absent whatever the table holds, and the check could not fail.
 */
async function isHeldUnder(
  organizationId: string,
  query: string,
): Promise<boolean> {
  const replies = await openDatabase(
    readDatabaseUrl(),
    "DATABASE_URL",
  ).transaction((transaction) => [
    transaction.query("select set_config('app.org_id', $1, true)", [
      organizationId,
    ]),
    transaction.query(query),
  ]);
  const [row] = (replies[1] ?? []) as { is_held: boolean }[];
  return row?.is_held === true;
}

/** The refusal of `statement` sent under the context of the organization the row names, in a forced-failure transaction. */
function refusalOf(organizationId: string, statement: string) {
  return refusalUnderContext(readDatabaseUrl(), organizationId, statement);
}

describe("W8a-8, as the application role: the inserts are written for exactly the tables the role can reach", () => {
  it("has one insert per tenant table the role can insert into, in the order of TENANT_TABLES, and none for the seven it cannot", () => {
    const reachable = TENANT_TABLES.filter(
      (table) => !TABLES_THE_ROLE_CANNOT_INSERT_INTO.includes(table),
    );

    expect(INSERT_STATEMENTS.map(({ table }) => table)).toEqual(reachable);
    expect(reachable).toHaveLength(25);
    expect(
      TABLES_THE_ROLE_CANNOT_INSERT_INTO.filter(
        (table) => !TENANT_TABLES.includes(table),
      ),
    ).toEqual([]);
  });

  it("writes every insert into its own table and names the organization it is given, once", () => {
    for (const { table, statement } of INSERT_STATEMENTS) {
      const text = statement("ORGANIZATION_MARK");

      expect(text.startsWith(`insert into ${table} (`), table).toBe(true);
      expect(text.split("ORGANIZATION_MARK"), table).toHaveLength(2);
      expect(text, table).not.toMatch(/on conflict|returning/);
    }
  });

  it("has an insert and a parent probe for each composite child", () => {
    const insertedTables = INSERT_STATEMENTS.map(({ table }) => table);

    for (const { table, parent } of EXPECTED_COMPOSITE_FOREIGN_KEYS) {
      expect(insertedTables, table).toContain(table);
      expect(Object.keys(PARENT_KEY_PREDICATES), table).toContain(parent);
    }
  });
});

describe.skipIf(!hasLiveDatabase)(
  "W8a-8, as the application role: the foreign keys refuse what they guard (application database)",
  () => {
    it("holds INSERT on each of the 25 tables a case is written for, and on none of the seven it is not", async () => {
      const sql = neon(readDatabaseUrl());
      const insertable: string[] = [];
      for (const table of TENANT_TABLES) {
        const [row] = (await sql.query(
          `select has_any_column_privilege('public.${table}', 'INSERT') as is_held`,
        )) as { is_held: boolean }[];
        if (row?.is_held === true) insertable.push(table);
      }

      expect(insertable).toEqual(INSERT_STATEMENTS.map(({ table }) => table));
    });

    it.each(INSERT_STATEMENTS)(
      "refuses a $table row naming an organization that does not exist, 23503 on the table's own organization key",
      async ({ table, statement }) => {
        const missingOrganizationId = await organizationIdNoOrganizationHas();

        const refusal = await refusalOf(
          String(missingOrganizationId),
          statement(String(missingOrganizationId)),
        );

        // A child of a composite names a parent that cannot exist under an organization that does not, so both its keys
        // refuse it. The organization key reports first, as measured on the owner side (the live arm of
        // migration-0051-0052-foreign-keys.live.test.ts, one insert into each listed tenant table); the composite is pinned
        // by the arm below. That order relies on the referential-integrity triggers, which fire by name; it was measured
        // and is not a documented guarantee.
        expect(refusal).toMatchObject({
          code: FOREIGN_KEY_VIOLATION,
          constraint: `${table}_organization_id_fkey`,
        });
      },
    );

    it.each(EXPECTED_COMPOSITE_FOREIGN_KEYS)(
      "refuses a $table row of Lemnaria naming a $parent row that does not exist, 23503 on $name",
      async ({ table, parent, name }) => {
        const lemnariaId = String(LEMNARIA_ORGANIZATION);
        expect(
          await isHeldUnder(
            lemnariaId,
            `select exists (select 1 from organizations where id = ${lemnariaId}) as is_held`,
          ),
          "organization 2 exists, so its own key cannot be what refuses",
        ).toBe(true);
        expect(
          await isHeldUnder(
            lemnariaId,
            `select exists (select 1 from ${parent} where ${parentKeyPredicateOf(parent)}) as is_held`,
          ),
          `the probe's ${parent} row is absent, so the insert below can only be refused`,
        ).toBe(false);

        const refusal = await refusalOf(
          lemnariaId,
          statementFor(table, lemnariaId),
        );

        expect(refusal).toMatchObject({
          code: FOREIGN_KEY_VIOLATION,
          constraint: name,
        });
      },
    );
  },
);
