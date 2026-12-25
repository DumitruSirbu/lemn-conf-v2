// Against the application database, as the application role, after migration 0054 (M18 W9-1, D9): row security isolates
// random organizations on its own. Three test organizations are planted once by the owner, each with a row in every one
// of the listed tenant tables. Each run draws a distinct ordered pair (A, B) and the bystander C, a table subset (or all of them)
// and a sequence of raw unscoped statements sent as the application role in ONE session transaction that is always
// rolled back: selects, an `update … set c = c` and a `delete from` with no `where organization_id`, inserts naming
// another organization, a move of A's rows to another organization (`set organization_id`, only on the tables whose
// grants allow it), and the empty context; a run may open under no context before anything is set. A model, held by
// the pure checker of `support/rls-property-model.ts`, expects what each answer must be; B's and C's rows are read
// under their own context inside the same transaction (count and an md5 of the rows), never by an owner count, which
// cannot see uncommitted changes. Only an operation the role is granted is sent, and every table's coverage, granted or
// not, is printed. The seed is printed before the first assertion; `W9_PROPERTY_SEED=<seed>` replays a run. A live
// sabotage (a policy loosened to `using (true)`) would commit DDL on a shared table, so falsifiability is shown by
// `rls-property-model.test.ts` and `rls-property-execution.test.ts`, offline.
import { fc } from "@fast-check/vitest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { openDatabase } from "../src/open-database.js";
import {
  cascadeEdgesAmong,
  tableAccessOf,
  tablesWithForcedRowSecurity,
} from "./support/rls-property-catalogue.js";
import {
  COMMAND_KINDS,
  COMMANDS_PER_RUN_MAXIMUM,
  capabilitiesOf,
  kindsAvailableOn,
  operationsNotGranted,
  runArbitrary,
  sweepRunOf,
} from "./support/rls-property-commands.js";
import type {
  PoolPick,
  PropertyRun,
  TableCapabilities,
} from "./support/rls-property-commands.js";
import {
  CoverageLedger,
  FOREIGN_KEY_REFUSAL_LABEL,
  NO_CONTEXT_LABEL,
  executeRun,
} from "./support/rls-property-execution.js";
import { initialModel } from "./support/rls-property-model.js";
import type {
  CascadeEdges,
  ModelState,
  PlantedTable,
  RowsSeen,
} from "./support/rls-property-model.js";
import { chooseSeed, SEED_VARIABLE } from "./support/rls-property-seed.js";
import { ApplicationRoleSession } from "./support/rls-property-session.js";
import type { TableAccess } from "./support/rls-property-statements.js";
import { tablesForcedBy0054 } from "./support/migration-0054-tables.js";
import {
  PROPERTY_ORDINALS,
  PROPERTY_SLUG_MARKER,
  plantedCountsOf,
  plantPropertyPool,
  removePropertyPool,
} from "./support/property-organization-pool.js";
import type { PropertyPool } from "./support/property-organization-pool.js";
import { ORGANIZATION_CLEANUP_TABLES } from "./support/test-organizations.js";
import { tableGrantsOf } from "./support/tenant-table-grants.js";
import {
  TENANT_TABLES,
  TENANT_TABLES_ADDED_AFTER_M18,
} from "./support/tenant-tables.js";
import { requireTwoRoleConnections } from "./support/two-role-connections.js";
import type { TwoRoleConnections } from "./support/two-role-connections.js";

const hasLiveDatabase = Boolean(process.env["DATABASE_URL"]);
if (!hasLiveDatabase) {
  console.warn(
    "[live-suite skipped] row-level security as a property over random organizations (M18 W9-1): DATABASE_URL, which " +
      "this file needs to be the application role's connection, is not set. Nothing here was asserted.",
  );
}

const LABEL = "rls-isolation-property";
/** Fixed, with `COMMANDS_PER_RUN_MAXIMUM` (backlog 331): each run is one connection and a few hundred statements at most. */
const NUM_RUNS = 20;
const SETUP_TIMEOUT_MS = 180_000;
const SWEEP_TIMEOUT_MS = 300_000;
const PROPERTY_TIMEOUT_MS = 300_000;
const MILLISECONDS_PER_SECOND = 1000;
const NOT_PLANTED = "the pool was not planted";

describe.skipIf(!hasLiveDatabase)(
  "row-level security as the application role: a property over random organizations, every listed tenant table (application database)",
  () => {
    const { seed, source } = chooseSeed(process.env);
    const sweepCoverage = new CoverageLedger();
    const propertyCoverage = new CoverageLedger();
    let connections: TwoRoleConnections;
    let pool: PropertyPool = [];
    let capabilities: TableCapabilities[] = [];
    let capabilitiesByTable = new Map<string, TableCapabilities>();
    let access = new Map<string, TableAccess>();
    let cascade: CascadeEdges = new Map();
    let plantedCounts: ReadonlyMap<
      string,
      ReadonlyMap<number, number>
    > = new Map();
    let digests = new Map<number, Map<string, RowsSeen>>();
    let ownerUrlToClean: string | undefined;
    let statementsSent = 0;

    beforeAll(async () => {
      console.info(
        `[${LABEL}] seed ${String(seed)} (${source}); ${String(NUM_RUNS)} runs of 1 to ` +
          `${String(COMMANDS_PER_RUN_MAXIMUM)} commands; replay with ${SEED_VARIABLE}=${String(seed)}`,
      );
      connections = await requireTwoRoleConnections(LABEL);
      ownerUrlToClean = connections.ownerUrl;
      pool = await plantPropertyPool(connections.ownerUrl);
      const grants = await tableGrantsOf(
        connections.applicationUrl,
        TENANT_TABLES,
      );
      capabilities = grants.map(capabilitiesOf);
      capabilitiesByTable = new Map(
        capabilities.map((entry) => [entry.table, entry]),
      );
      access = await tableAccessOf(connections.applicationUrl, grants);
      cascade = await cascadeEdgesAmong(
        connections.applicationUrl,
        TENANT_TABLES,
      );
      plantedCounts = await plantedCountsOf(connections.ownerUrl, pool);
      digests = await readPlantedDigests();
    }, SETUP_TIMEOUT_MS);

    afterAll(async () => {
      if (ownerUrlToClean !== undefined) {
        await removePropertyPool(ownerUrlToClean);
      }
    }, SETUP_TIMEOUT_MS);

    describe("which tables are covered", () => {
      it("the catalogue's tables with forced row security are the hand-written list, and the tables 0054 forces and the later tenant tables, in both directions", async () => {
        const forcedInCatalogue = await tablesWithForcedRowSecurity(
          connections.applicationUrl,
        );

        expect(forcedInCatalogue).toHaveLength(TENANT_TABLES.length);
        expect(forcedInCatalogue).toEqual([...TENANT_TABLES].sort());
        expect(
          [...tablesForcedBy0054(), ...TENANT_TABLES_ADDED_AFTER_M18].sort(),
        ).toEqual(forcedInCatalogue);
        expect(capabilities.map(({ table }) => table)).toEqual([
          ...TENANT_TABLES,
        ]);
      });

      it("the pool is three test organizations of ordinals 10 to 12, none of them organization 2", () => {
        expect(pool.map(({ ordinal }) => ordinal)).toEqual([
          ...PROPERTY_ORDINALS,
        ]);
        expect(new Set(pool.map(({ id }) => id)).size).toBe(3);
        for (const { id } of pool) expect(id).toBeGreaterThanOrEqual(3);
      });

      it("the owner planted every pool organization's rows in every listed tenant table, and the application role reads as many under that organization's own context", () => {
        const disagreements: string[] = [];
        for (const table of TENANT_TABLES) {
          for (const { id } of pool) {
            const planted = plantedCounts.get(table)?.get(id) ?? 0;
            const seen = digests.get(id)?.get(table);
            if (planted === 0)
              disagreements.push(
                `${table}: organization ${String(id)} holds no planted row`,
              );
            if (seen !== undefined && seen.count !== planted) {
              disagreements.push(
                `${table}: the owner counts ${String(planted)} rows of ${String(id)}, its own context ${String(seen.count)}`,
              );
            }
          }
        }

        expect(disagreements).toEqual([]);
      });
    });

    describe("the sweep: every table meets every command it is granted, whatever the seed", () => {
      it(
        "passes with every table's select, update, insert naming another organization, empty context and delete, and a probe under no context",
        async () => {
          await runInRolledBackTransaction(
            sweepRunOf(capabilities, ORGANIZATION_CLEANUP_TABLES),
            sweepCoverage,
          );
        },
        SWEEP_TIMEOUT_MS,
      );
    });

    describe("the property: random pairs, tables and command sequences over the three organizations", () => {
      it(
        `holds over ${String(NUM_RUNS)} runs of seed ${String(seed)}`,
        async () => {
          const startedAt = performance.now();
          await fc.assert(
            fc.asyncProperty(runArbitrary(capabilities), (run) =>
              runInRolledBackTransaction(run, propertyCoverage),
            ),
            { seed, numRuns: NUM_RUNS, endOnFailure: true },
          );
          console.info(
            `[${LABEL}] seed ${String(seed)}: ${String(NUM_RUNS)} runs in ` +
              `${String(Math.round((performance.now() - startedAt) / MILLISECONDS_PER_SECOND))} s, ` +
              `${String(statementsSent)} statements sent in all`,
          );
        },
        PROPERTY_TIMEOUT_MS,
      );
    });

    describe("the run's coverage", () => {
      it("reached every listed tenant table, prints what each table was and was not sent, and every granted command ran at least once", () => {
        const lines = capabilities.map((entry) => coverageLine(entry));
        console.info(
          `[${LABEL}] seed ${String(seed)}; ${String(capabilities.length)} tables\n${lines.join("\n")}`,
        );

        for (const entry of capabilities) {
          for (const kind of kindsAvailableOn(entry)) {
            expect(
              sweepCoverage.countOf(entry.table, kind),
              `${entry.table}: ${kind} in the sweep`,
            ).toBeGreaterThanOrEqual(1);
          }
          expect(
            sweepCoverage.countOf(entry.table, NO_CONTEXT_LABEL),
            entry.table,
          ).toBe(1);
        }
      });

      it("the random runs sent every kind of command that some table is granted", () => {
        const sent = (kind: (typeof COMMAND_KINDS)[number]): number =>
          capabilities.reduce(
            (total, entry) =>
              total + propertyCoverage.countOf(entry.table, kind),
            0,
          );
        const sentByKind = COMMAND_KINDS.map(
          (kind) => `${kind} ${String(sent(kind))}`,
        );
        console.info(
          `[${LABEL}] commands sent by the random runs: ${sentByKind.join(", ")}`,
        );

        for (const kind of COMMAND_KINDS) {
          if (
            capabilities.some((entry) => kindsAvailableOn(entry).includes(kind))
          ) {
            expect(sent(kind), kind).toBeGreaterThanOrEqual(1);
          }
        }
      });

      it("removes the pool's organizations and every row of theirs, as the owner, and nothing of organization 2", async () => {
        await removePropertyPool(connections.ownerUrl);

        const [left] = (await openDatabase(connections.ownerUrl).query(
          `select count(*)::int as n from organizations where slug like $1`,
          [`${PROPERTY_SLUG_MARKER}%`],
        )) as { n: number }[];
        const [lemnaria] = (await openDatabase(connections.ownerUrl).query(
          `select count(*)::int as n from organizations where id = 2`,
        )) as { n: number }[];
        expect(left?.n).toBe(0);
        expect(lemnaria?.n).toBe(1);
      });
    });

    /** One session, one transaction, always rolled back; A, B and C are the pool members the run's pick names. */
    async function runInRolledBackTransaction(
      run: PropertyRun,
      coverage: CoverageLedger,
    ): Promise<void> {
      const session = await ApplicationRoleSession.open(
        connections.applicationUrl,
        organizationsOf(run.pick),
        access,
      );
      try {
        await executeRun(
          run,
          modelFor(run.pick),
          capabilitiesByTable,
          session,
          coverage,
        );
      } finally {
        statementsSent += session.statementsSent;
        await session.close();
      }
    }

    function organizationsOf(pick: PoolPick): {
      A: number;
      B: number;
      C: number;
    } {
      return {
        A: memberOf(pick.a),
        B: memberOf(pick.b),
        C: memberOf(pick.c),
      };
    }

    function memberOf(index: number): number {
      const member = pool[index];
      if (member === undefined) throw new Error(NOT_PLANTED);
      return member.id;
    }

    /** The model of a run, from the owner's planted counts and the digests read under each organization's own context. */
    function modelFor(pick: PoolPick): ModelState {
      const organizations = organizationsOf(pick);
      const planted: PlantedTable[] = TENANT_TABLES.map((table) => ({
        table,
        a: plantedCounts.get(table)?.get(organizations.A) ?? 0,
        b: digestOf(organizations.B, table),
        c: digestOf(organizations.C, table),
      }));
      return initialModel(organizations.A, planted, cascade);
    }

    /** A table the role cannot read has no digest: nothing is ever compared with this placeholder. */
    function digestOf(organization: number, table: string): RowsSeen {
      return digests.get(organization)?.get(table) ?? { count: 0, digest: "" };
    }

    /**
     * Each pool organization's rows in each table, read as the application role under that organization's own context
     * in one rolled-back transaction: what every later "B's rows are unchanged" is compared with.
     */
    async function readPlantedDigests(): Promise<
      Map<number, Map<string, RowsSeen>>
    > {
      const [first, second, third] = pool;
      if (first === undefined || second === undefined || third === undefined) {
        throw new Error(NOT_PLANTED);
      }
      const members = { A: first, B: second, C: third };
      const session = await ApplicationRoleSession.open(
        connections.applicationUrl,
        { A: first.id, B: second.id, C: third.id },
        access,
      );
      try {
        const found = new Map<number, Map<string, RowsSeen>>(
          pool.map(({ id }) => [id, new Map<string, RowsSeen>()]),
        );
        for (const slot of ["A", "B", "C"] as const) {
          for (const entry of capabilities.filter(
            ({ canSelect }) => canSelect,
          )) {
            const { seen } = await session.readRows(entry.table, slot);
            found.get(members[slot].id)?.set(entry.table, seen);
          }
        }
        return found;
      } finally {
        await session.close();
      }
    }

    function coverageLine(entry: TableCapabilities): string {
      const sent = (coverage: CoverageLedger): string =>
        coverage
          .labelsOf(entry.table)
          .map(
            (label) =>
              `${label} x${String(coverage.countOf(entry.table, label))}`,
          )
          .join(", ");
      const columns = access.get(entry.table)?.readableColumns.length ?? 0;
      return (
        `${entry.table}: granted [${kindsAvailableOn(entry).join(", ")}]; ` +
        `not granted [${operationsNotGranted(entry).join("; ")}]; ` +
        `digest over ${String(columns)} readable columns; ` +
        `sweep [${sent(sweepCoverage)}]; random [${sent(propertyCoverage)}]; ` +
        `deletes refused by a foreign key: sweep ${String(sweepCoverage.countOf(entry.table, FOREIGN_KEY_REFUSAL_LABEL))}, ` +
        `random ${String(propertyCoverage.countOf(entry.table, FOREIGN_KEY_REFUSAL_LABEL))}`
      );
    }
  },
);
