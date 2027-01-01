// Against the application database, as the application role, after migration 0054 (M18 W8b-6): on each of the 34 tenant tables (0054's 27, organization_settings, which 0057 forces, daily_allowance_usage and account_premium_passes, which 0061 and 0062 force, and credit_ledger_entries, credit_balances, payment_intents and provider_events, which 0064 to 0067 force), with two test organizations' rows planted by the owner, a transaction with no context sees no row and writes none, one with A's context sees exactly A's rows and can neither read, change, delete nor insert B's, and B's is the mirror. Only runs as the application role prove this: the owner holds BYPASSRLS, and the owner control arm shows it. A probe is sent only where the catalogue says the role holds the grant, and every refusal asserts both SQLSTATE 42501 and a message naming row-level security, because a missing grant answers 42501 too. Every probe write is rolled back; the planted organizations and their rows are removed by the owner at the end.
import type { Client } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { openDatabase, openDatabaseSession } from "../src/open-database.js";
import {
  INSUFFICIENT_PRIVILEGE,
  ROW_SECURITY_MESSAGE,
  refusalUnderContext,
  rowsUnderContext,
} from "./support/application-role-transactions.js";
import type { OrganizationContext } from "./support/application-role-transactions.js";
import { tablesForcedBy0054 } from "./support/migration-0054-tables.js";
import {
  ownerCountOf,
  plantPair,
  removePair,
} from "./support/planted-organization-pair.js";
import type { PlantedPair } from "./support/planted-organization-pair.js";
import {
  TABLES_THE_ROLE_CANNOT_INSERT_INTO,
  statementFor,
} from "./support/tenant-insert-probes.js";
import { tableGrantsOf } from "./support/tenant-table-grants.js";
import type { TableGrants } from "./support/tenant-table-grants.js";
import {
  TENANT_TABLES,
  TENANT_TABLES_ADDED_AFTER_M18,
} from "./support/tenant-tables.js";
import { requireTwoRoleConnections } from "./support/two-role-connections.js";
import type { TwoRoleConnections } from "./support/two-role-connections.js";

const hasLiveDatabase = Boolean(process.env["DATABASE_URL"]);
if (!hasLiveDatabase) {
  console.warn(
    "[live-suite skipped] row-level security as the application role (M18 W8b-6): DATABASE_URL, which this file " +
      "needs to be the application role's connection, is not set. Nothing here was asserted.",
  );
}

const LABEL = "rls-organization-isolation";
const SLUG_MARKER = "w8b-rls-isolation-";
const SETUP_TIMEOUT_MS = 120_000;
const PER_TABLE_TIMEOUT_MS = 120_000;
const NO_CONTEXT: OrganizationContext = undefined;
const EMPTY_CONTEXT: OrganizationContext = "";

/** What a table's proofs reached, so the run can say which operations it could not test for want of a grant. */
interface Coverage {
  readonly tested: string[];
  readonly notGranted: string[];
}

const coverage = new Map<string, Coverage>();

describe.skipIf(!hasLiveDatabase)(
  "row-level security as the application role: two organizations, every listed tenant table (application database)",
  () => {
    let connections: TwoRoleConnections;
    let pair: PlantedPair;
    let grants: TableGrants[];
    let session: Client | undefined;
    let ownerUrlToClean: string | undefined;

    beforeAll(async () => {
      connections = await requireTwoRoleConnections(LABEL);
      ownerUrlToClean = connections.ownerUrl;
      pair = await plantPair(connections.ownerUrl, SLUG_MARKER, { a: 4, b: 5 });
      grants = await tableGrantsOf(connections.applicationUrl, TENANT_TABLES);
      session = openDatabaseSession(connections.applicationUrl);
      session.on("error", () => undefined);
      await session.connect();
    }, SETUP_TIMEOUT_MS);

    afterAll(async () => {
      await session?.end().catch(() => undefined);
      if (ownerUrlToClean !== undefined) {
        await removePair(ownerUrlToClean, SLUG_MARKER);
      }
    }, SETUP_TIMEOUT_MS);

    describe("which tables are covered", () => {
      it("the catalogue's tables with forced row security are the hand-written list, and the tables 0054 forces and the later tenant tables, in both directions", async () => {
        const rows = (await openDatabase(connections.applicationUrl).query(`
          select c.relname::text as table_name
          from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relrowsecurity and c.relforcerowsecurity
          order by 1`)) as { table_name: string }[];
        const forcedInCatalogue = rows.map((row) => row.table_name).sort();

        expect(forcedInCatalogue).toHaveLength(TENANT_TABLES.length);
        expect(forcedInCatalogue).toEqual([...TENANT_TABLES].sort());
        expect(
          [...tablesForcedBy0054(), ...TENANT_TABLES_ADDED_AFTER_M18].sort(),
        ).toEqual(forcedInCatalogue);
      });

      it("has planted a row of A and a row of B in every listed tenant table, and ids that are not organization 2", () => {
        expect(pair.a.id).toBeGreaterThanOrEqual(3);
        expect(pair.b.id).toBeGreaterThanOrEqual(3);
        expect(pair.a.id).not.toBe(pair.b.id);
        expect(grants.map(({ table }) => table)).toEqual([...TENANT_TABLES]);
      });
    });

    describe("the owner control arm: the owner bypasses row security, so no owner run proves anything about the policy", () => {
      it.each(TENANT_TABLES)(
        "%s: the owner with no context counts both organizations' planted rows, and the application role with no context counts none of them",
        async (table) => {
          const ownerRows = (await openDatabase(connections.ownerUrl).query(
            `select count(*)::int as n from ${table} where organization_id in (${String(pair.a.id)}, ${String(pair.b.id)})`,
          )) as { n: number }[];
          const plantedByA = await ownerCountOf(
            connections.ownerUrl,
            table,
            pair.a.id,
          );
          const plantedByB = await ownerCountOf(
            connections.ownerUrl,
            table,
            pair.b.id,
          );

          expect(plantedByA, table).toBeGreaterThan(0);
          expect(plantedByB, table).toBeGreaterThan(0);
          expect(ownerRows[0]?.n, table).toBe(plantedByA + plantedByB);
          if (grantsOf(table).canSelect) {
            expect(await countUnder(table, NO_CONTEXT), table).toBe(0);
          }
        },
        PER_TABLE_TIMEOUT_MS,
      );
    });

    describe("no context: an insert is refused by row-level security in every table the role may insert into", () => {
      it.each(TENANT_TABLES)(
        "%s: with no app.org_id, and with an empty one, an insert naming an existing organization is refused 42501 by row-level security, or the role holds no INSERT",
        async (table) => {
          const grant = grantsOf(table);
          if (!grant.canInsert) {
            expect(
              TABLES_THE_ROLE_CANNOT_INSERT_INTO,
              `${table}: no INSERT is granted, and it is not one of the seven that are read-only to the role`,
            ).toContain(table);
            coverageOf(table).notGranted.push("insert");
            return;
          }
          const statement = statementFor(table, String(pair.a.id));

          for (const context of [NO_CONTEXT, EMPTY_CONTEXT]) {
            const refusal = await refusalUnderContext(
              connections.applicationUrl,
              context,
              statement,
            );

            expect(
              refusal.code,
              `${table}, context ${describeContext(context)}`,
            ).toBe(INSUFFICIENT_PRIVILEGE);
            expect(
              refusal.message,
              `${table}, context ${describeContext(context)}`,
            ).toMatch(ROW_SECURITY_MESSAGE);
          }
          coverageOf(table).tested.push("insert with no context");
        },
        PER_TABLE_TIMEOUT_MS,
      );

      it("the tables tested and the tables the catalogue says are not insertable are, together, the tables 0054 forces and the later tenant tables, and the hand-written list", () => {
        const notInsertable = grants
          .filter(({ canInsert }) => !canInsert)
          .map(({ table }) => table);
        const insertable = grants
          .filter(({ canInsert }) => canInsert)
          .map(({ table }) => table);

        expect([...insertable, ...notInsertable].sort()).toEqual(
          [...tablesForcedBy0054(), ...TENANT_TABLES_ADDED_AFTER_M18].sort(),
        );
        expect([...insertable, ...notInsertable].sort()).toEqual(
          [...TENANT_TABLES].sort(),
        );
        expect(insertable).toHaveLength(27);
        expect(notInsertable).toEqual([...TABLES_THE_ROLE_CANNOT_INSERT_INTO]);
      });
    });

    describe("each table: A sees and changes only A's rows, B only B's, and a missing or empty context neither sees nor changes any", () => {
      it.each(TENANT_TABLES)(
        "%s",
        async (table) => {
          const grant = grantsOf(table);
          const planted = {
            a: await ownerCountOf(connections.ownerUrl, table, pair.a.id),
            b: await ownerCountOf(connections.ownerUrl, table, pair.b.id),
          };
          expect(planted.a, `${table}: A's rows were planted`).toBeGreaterThan(
            0,
          );
          expect(planted.b, `${table}: B's rows were planted`).toBeGreaterThan(
            0,
          );

          await proveReads(table, grant, planted);
          await proveUpdates(table, grant, planted);
          await proveDeletes(table, grant, planted);
          await proveInserts(table, grant);
          await proveMoves(table, grant);
        },
        PER_TABLE_TIMEOUT_MS,
      );
    });

    describe("the run's coverage", () => {
      it("reached every listed tenant table, and says which operations it did not test for want of a grant", () => {
        const lines = TENANT_TABLES.map((table) => {
          const reached = coverage.get(table);
          return `${table}: tested [${(reached?.tested ?? []).join(", ")}]; not granted [${(reached?.notGranted ?? []).join(", ")}]`;
        });
        console.info(
          `[${LABEL}] ${String(coverage.size)} tables\n${lines.join("\n")}`,
        );

        expect([...coverage.keys()].sort()).toEqual([...TENANT_TABLES].sort());
        expect(coverage.size).toBe(TENANT_TABLES.length);
      });

      it("removes the planted organizations and every row of theirs, as the owner, and nothing of organization 2", async () => {
        await removePair(connections.ownerUrl, SLUG_MARKER);

        const [left] = (await openDatabase(connections.ownerUrl).query(
          `select count(*)::int as n from organizations where slug like $1`,
          [`${SLUG_MARKER}%`],
        )) as { n: number }[];
        const [lemnaria] = (await openDatabase(connections.ownerUrl).query(
          `select count(*)::int as n from organizations where id = 2`,
        )) as { n: number }[];
        expect(left?.n).toBe(0);
        expect(lemnaria?.n).toBe(1);
      });
    });

    function grantsOf(table: string): TableGrants {
      const found = grants.find((candidate) => candidate.table === table);
      if (found === undefined)
        throw new Error(`no grants were read for ${table}`);
      return found;
    }

    function contextOf(organization: PlantedPair["a"]): string {
      return String(organization.id);
    }

    function countUnder(
      table: string,
      context: OrganizationContext,
    ): Promise<number> {
      return rowsUnderContext(
        connections.applicationUrl,
        context,
        `select count(*)::int as n from ${table}`,
      ).then(([row]) => Number(row?.["n"]));
    }

    /** Statements sent on the session in a transaction that is always rolled back; the answer is the rows affected. */
    async function affectedRows(
      context: OrganizationContext,
      statement: string,
    ): Promise<number> {
      if (session === undefined) throw new Error("the session was not opened");
      await session.query("begin");
      try {
        if (context !== undefined) {
          await session.query("select set_config('app.org_id', $1, true)", [
            context,
          ]);
        }
        return (await session.query(statement)).rowCount ?? 0;
      } finally {
        await session.query("rollback");
      }
    }

    async function proveReads(
      table: string,
      grant: TableGrants,
      planted: { a: number; b: number },
    ): Promise<void> {
      if (!grant.canSelect) {
        coverageOf(table).notGranted.push("select");
        return;
      }
      expect(await countUnder(table, NO_CONTEXT), `${table}, no context`).toBe(
        0,
      );
      expect(
        await countUnder(table, EMPTY_CONTEXT),
        `${table}, empty context`,
      ).toBe(0);
      expect(
        await countUnder(table, contextOf(pair.a)),
        `${table}, A's context`,
      ).toBe(planted.a);
      expect(
        await countUnder(table, contextOf(pair.b)),
        `${table}, B's context`,
      ).toBe(planted.b);
      if (grant.canSelectOrganization) {
        for (const own of [pair.a, pair.b]) {
          const rows = await rowsUnderContext(
            connections.applicationUrl,
            contextOf(own),
            `select distinct organization_id::text as id from ${table}`,
          );
          expect(
            rows.map((row) => row["id"]),
            `${table}, ${String(own.id)}'s context`,
          ).toEqual([String(own.id)]);
        }
      }
      coverageOf(table).tested.push("select");
    }

    async function proveUpdates(
      table: string,
      grant: TableGrants,
      planted: { a: number; b: number },
    ): Promise<void> {
      const column = grant.updatableColumn;
      if (column === undefined) {
        coverageOf(table).notGranted.push("update");
        return;
      }
      if (!grant.canSelectOrganization) {
        coverageOf(table).notGranted.push(
          "select on organization_id (bounds the update probe)",
        );
        return;
      }
      const touch = `update ${table} set ${column} = ${column} where organization_id in (${String(pair.a.id)}, ${String(pair.b.id)})`;
      const touchB = `update ${table} set ${column} = ${column} where organization_id = ${String(pair.b.id)}`;
      const touchA = `update ${table} set ${column} = ${column} where organization_id = ${String(pair.a.id)}`;

      expect(
        await affectedRows(NO_CONTEXT, touch),
        `${table}, no context`,
      ).toBe(0);
      expect(
        await affectedRows(EMPTY_CONTEXT, touch),
        `${table}, empty context`,
      ).toBe(0);
      expect(
        await affectedRows(contextOf(pair.a), touch),
        `${table}, A's context reaches A's rows and no more`,
      ).toBe(planted.a);
      expect(
        await affectedRows(contextOf(pair.a), touchB),
        `${table}, A's context against B's rows`,
      ).toBe(0);
      expect(
        await affectedRows(contextOf(pair.b), touchB),
        `${table}, B's context reaches B's rows (the control)`,
      ).toBe(planted.b);
      expect(
        await affectedRows(contextOf(pair.b), touchA),
        `${table}, B's context against A's rows`,
      ).toBe(0);
      coverageOf(table).tested.push("update");
    }

    async function proveDeletes(
      table: string,
      grant: TableGrants,
      planted: { a: number; b: number },
    ): Promise<void> {
      if (!grant.canDelete) {
        coverageOf(table).notGranted.push("delete");
        return;
      }
      if (!grant.canSelectOrganization) {
        coverageOf(table).notGranted.push(
          "select on organization_id (bounds the delete probe)",
        );
        return;
      }
      const both = `delete from ${table} where organization_id in (${String(pair.a.id)}, ${String(pair.b.id)})`;
      const ofB = `delete from ${table} where organization_id = ${String(pair.b.id)}`;
      const ofA = `delete from ${table} where organization_id = ${String(pair.a.id)}`;

      expect(await affectedRows(NO_CONTEXT, both), `${table}, no context`).toBe(
        0,
      );
      expect(
        await affectedRows(EMPTY_CONTEXT, both),
        `${table}, empty context`,
      ).toBe(0);
      expect(
        await affectedRows(contextOf(pair.a), both),
        `${table}, A's context reaches A's rows and no more`,
      ).toBe(planted.a);
      expect(
        await affectedRows(contextOf(pair.a), ofB),
        `${table}, A's context against B's rows`,
      ).toBe(0);
      expect(
        await affectedRows(contextOf(pair.b), ofB),
        `${table}, B's context reaches B's rows (the control)`,
      ).toBe(planted.b);
      expect(
        await affectedRows(contextOf(pair.b), ofA),
        `${table}, B's context against A's rows`,
      ).toBe(0);
      coverageOf(table).tested.push("delete");
    }

    async function proveInserts(
      table: string,
      grant: TableGrants,
    ): Promise<void> {
      if (!grant.canInsert) {
        coverageOf(table).notGranted.push("insert under a context");
        return;
      }
      for (const [own, other] of [
        [pair.a, pair.b],
        [pair.b, pair.a],
      ] as const) {
        const naming = (organization: PlantedPair["a"]): string =>
          statementFor(table, String(organization.id));

        const refused = await refusalUnderContext(
          connections.applicationUrl,
          contextOf(own),
          naming(other),
        );
        // The control: the same insert naming the context's own organization passes the policy. It then meets
        // whatever else refuses a probe (a parent that does not exist, 23503) or is rolled back (22012).
        const controlRefusal = await refusalUnderContext(
          connections.applicationUrl,
          contextOf(own),
          naming(own),
        );

        expect(
          refused.code,
          `${table}, ${String(own.id)}'s context naming ${String(other.id)}`,
        ).toBe(INSUFFICIENT_PRIVILEGE);
        expect(
          refused.message,
          `${table}, ${String(own.id)}'s context naming ${String(other.id)}`,
        ).toMatch(ROW_SECURITY_MESSAGE);
        expect(
          controlRefusal.message,
          `${table}, ${String(own.id)}'s context naming itself is not a row-security refusal`,
        ).not.toMatch(ROW_SECURITY_MESSAGE);
      }
      coverageOf(table).tested.push("insert naming the other organization");
    }

    async function proveMoves(
      table: string,
      grant: TableGrants,
    ): Promise<void> {
      if (!grant.canMoveBetweenOrganizations) {
        coverageOf(table).notGranted.push("update of organization_id");
        return;
      }
      if (!grant.canSelectOrganization) {
        coverageOf(table).notGranted.push(
          "select on organization_id (bounds the move probe)",
        );
        return;
      }
      for (const [own, other] of [
        [pair.a, pair.b],
        [pair.b, pair.a],
      ] as const) {
        const refusal = await refusalUnderContext(
          connections.applicationUrl,
          contextOf(own),
          `update ${table} set organization_id = ${String(other.id)} where organization_id = ${String(own.id)}`,
        );

        expect(
          refusal.code,
          `${table}, moving ${String(own.id)}'s row to ${String(other.id)}`,
        ).toBe(INSUFFICIENT_PRIVILEGE);
        expect(
          refusal.message,
          `${table}, moving ${String(own.id)}'s row to ${String(other.id)}`,
        ).toMatch(ROW_SECURITY_MESSAGE);
      }
      coverageOf(table).tested.push("move to the other organization");
    }
  },
);

function coverageOf(table: string): Coverage {
  const existing = coverage.get(table);
  if (existing !== undefined) return existing;
  const created: Coverage = { tested: [], notGranted: [] };
  coverage.set(table, created);
  return created;
}

function describeContext(context: OrganizationContext): string {
  return context === undefined ? "none" : `"${context}"`;
}
