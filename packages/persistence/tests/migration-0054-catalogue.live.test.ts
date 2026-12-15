// Live, as the database owner, after migration 0054 (M18 W8b-3, W8b-4, W8b-5): the catalogue judged against lists written out by hand, and 0054's text re-run, drifted and sabotaged. The owner holds BYPASSRLS, so nothing here shows the policy working: that is the application-role isolation file's. Every write is in a transaction that is always rolled back, and the last test reads the catalogue again to show the database is as this file found it.
import { createHash } from "node:crypto";

import type { Client } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { openDatabaseSession } from "../src/open-database.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import {
  migration0054Sql,
  tablesForcedBy0054,
} from "./support/migration-0054-tables.js";
import { refuseUnlessMigration0054IsApplied } from "./support/migration-0054-ledger-guard.js";
import {
  MEASURED_POLICY_TEXT,
  POLICY_NAME,
  readOrganizationColumnRows,
  readPolicyIdentities,
  readRowSecurityCatalogue,
  rowSecurityDisagreements,
} from "./support/row-security-catalogue.js";
import type {
  PolicyIdentity,
  RowSecurityCatalogue,
} from "./support/row-security-catalogue.js";
import { EXPECTED_CASCADE_KEYS } from "./support/cascade-keys.js";
import { rowsOf } from "./support/rows-of.js";
import { tenantTableDisagreements } from "./support/tenant-table-agreement.js";
import { TENANT_TABLES } from "./support/tenant-tables.js";
import { holdExclusiveTestSchemaLock } from "./support/test-schema-lock.js";

// Exclusive: running 0054's text takes an exclusive lock on each of the 27 tables until the transaction ends, even when
// it is rolled back, so no other file may be reading them. The file calls no runner and writes nothing that is kept.
holdExclusiveTestSchemaLock();

const SUITE_NAME =
  "migration 0054: the catalogue, its re-run and its drift guard (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

const SETUP_TIMEOUT_MS = 60_000;
const APPLY_TIMEOUT_MS = 120_000;
/** A lock another run holds fails this file with 55P03 and a name, and does not hang until vitest's timeout. */
const LOCK_WAIT = "20s";
const DRIFTED_TABLE = "designs";
const STRAY_POLICY_TABLE = "presets";

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let catalogue: Client;
  let found: RowSecurityCatalogue;
  let foundPolicies: PolicyIdentity[];

  beforeAll(async () => {
    catalogue = openDatabaseSession(liveTestDatabaseUrl, "TEST_DATABASE_URL");
    catalogue.on("error", () => undefined);
    await catalogue.connect();
    const [whereTheRunIs] = await rowsOf(
      catalogue,
      "select current_database() as database_name, current_user::text as role_name",
    );
    console.info(
      `[migration-0054-catalogue] reached database "${String(whereTheRunIs?.["database_name"])}" as role "${String(whereTheRunIs?.["role_name"])}"`,
    );
    await refuseUnlessMigration0054IsApplied(
      (statement) => rowsOf(catalogue, statement),
      "migration-0054-catalogue",
    );
    found = await readRowSecurityCatalogue(catalogue);
    foundPolicies = await readPolicyIdentities(catalogue);
    // Printed so a run before and after the migration runner's re-apply shows, by one value, that no policy was re-created.
    console.info(
      `[migration-0054-catalogue] ${String(foundPolicies.length)} policies, object-id digest ${createHash(
        "sha256",
      )
        .update(foundPolicies.map(({ oid }) => oid).join(","))
        .digest("hex")
        .slice(0, 16)}`,
    );
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await catalogue.end().catch(() => undefined);
  });

  it("has exactly the on-delete-cascade foreign keys the offline test names, read from pg_constraint", async () => {
    const rows = await rowsOf(
      catalogue,
      `select distinct c.conrelid::regclass::text || ' -> ' || c.confrelid::regclass::text as cascade_key
       from pg_constraint c join pg_namespace n on n.oid = c.connamespace
       where n.nspname = 'public' and c.contype = 'f' and c.confdeltype = 'c'
       order by 1`,
    );

    expect(rows.map((row) => String(row["cascade_key"]))).toEqual([
      ...EXPECTED_CASCADE_KEYS,
    ]);
  });

  describe("W8b-3: the table lists and the catalogue agree", () => {
    it("every public table with an organization_id column is a listed tenant table or organization_domains, and every listed table has organization_id bigint not null", async () => {
      const rows = await readOrganizationColumnRows(catalogue);

      expect(rows.length).toBeGreaterThanOrEqual(TENANT_TABLES.length);
      expect(tenantTableDisagreements(rows)).toEqual([]);
    });

    it("the 27 tables 0054 forces, parsed from its text, are the 27 hand-written tenant tables and the 27 tables the catalogue forces", () => {
      const forcedByFile = tablesForcedBy0054();
      const forcedByCatalogue = found.tables
        .filter((table) => table.isForced)
        .map((table) => table.tableName);

      expect(forcedByFile).toHaveLength(27);
      expect([...forcedByFile].sort()).toEqual([...TENANT_TABLES].sort());
      expect([...forcedByCatalogue].sort()).toEqual([...TENANT_TABLES].sort());
    });
  });

  describe("W8b-5: row security and exactly one policy on each tenant table, and on no other", () => {
    it("every listed table is enabled and forced with the one measured policy, and no other table has row security or a policy", () => {
      expect(rowSecurityDisagreements(found, TENANT_TABLES)).toEqual([]);
    });

    it("agrees with the list parsed from 0054's own text, so the migration protects what the hand-written list names", () => {
      expect(rowSecurityDisagreements(found, tablesForcedBy0054())).toEqual([]);
    });

    it("holds 27 policies, all of one name, in the whole of public", () => {
      expect(found.policies).toHaveLength(27);
      expect(
        new Set(found.policies.map((policy) => policy.policyName)),
      ).toEqual(new Set([POLICY_NAME]));
    });
  });

  describe("W8b-4: 0054's text is re-runnable and repairs drift, in transactions that are always rolled back", () => {
    it(
      "re-running it leaves every policy's object id, text and both flags as they were, so the guard skipped",
      async () => {
        const outcome = await inRolledBackTransaction(async (client) => {
          const before = await readPolicyIdentities(client);
          const flagsBefore = await readRowSecurityCatalogue(client);
          await client.query(migration0054Sql());
          return {
            before,
            after: await readPolicyIdentities(client),
            flagsBefore,
            flagsAfter: await readRowSecurityCatalogue(client),
          };
        });

        expect(outcome.before).toHaveLength(27);
        expect(outcome.after).toEqual(outcome.before);
        expect(outcome.flagsAfter.tables).toEqual(outcome.flagsBefore.tables);
      },
      APPLY_TIMEOUT_MS,
    );

    it(
      "repairs a policy altered to using (true), by dropping and re-creating that one policy and no other",
      async () => {
        const outcome = await inRolledBackTransaction(async (client) => {
          const before = await readPolicyIdentities(client);
          await client.query(
            `alter policy ${POLICY_NAME} on ${DRIFTED_TABLE} using (true) with check (true)`,
          );
          const drifted = await readPolicyIdentities(client);
          await client.query(migration0054Sql());
          return {
            before,
            drifted,
            repaired: await readPolicyIdentities(client),
          };
        });

        const driftedRow = outcome.drifted.find(
          ({ tableName }) => tableName === DRIFTED_TABLE,
        );
        expect(driftedRow?.qual, "the drift was planted").toBe("true");
        const repairedRow = outcome.repaired.find(
          ({ tableName }) => tableName === DRIFTED_TABLE,
        );
        expect(repairedRow?.qual).toBe(MEASURED_POLICY_TEXT);
        expect(repairedRow?.withCheck).toBe(MEASURED_POLICY_TEXT);
        expect(repairedRow?.oid, "the policy was re-created").not.toBe(
          driftedRow?.oid,
        );
        expect(
          outcome.repaired.filter(
            ({ tableName }) => tableName !== DRIFTED_TABLE,
          ),
        ).toEqual(
          outcome.before.filter(({ tableName }) => tableName !== DRIFTED_TABLE),
        );
      },
      APPLY_TIMEOUT_MS,
    );

    it(
      "aborts on a policy of another name, naming the table",
      async () => {
        const outcome = await inRolledBackTransaction(async (client) => {
          await client.query(
            `create policy stray on ${STRAY_POLICY_TABLE} using (true)`,
          );
          return client.query(migration0054Sql()).then(
            () => undefined,
            (failure: unknown) => failure as { message: string },
          );
        });

        expect(outcome, "the file was refused").toBeDefined();
        expect(outcome?.message).toBe(
          `0054: ${STRAY_POLICY_TABLE} holds a policy other than ${POLICY_NAME}`,
        );
      },
      APPLY_TIMEOUT_MS,
    );

    it("left the catalogue as this file found it: the same policies with the same object ids, and the same flags", async () => {
      expect(await readPolicyIdentities(catalogue)).toEqual(foundPolicies);
      expect(await readRowSecurityCatalogue(catalogue)).toEqual(found);
    });
  });
});

/**
 * Runs `work` on its own session inside a transaction that is always rolled back, whether it returned or threw, after
 * showing the search path is `public` alone and bounding the wait for the table locks 0054's text takes.
 */
async function inRolledBackTransaction<Result>(
  work: (client: Client) => Promise<Result>,
): Promise<Result> {
  const client = openDatabaseSession(liveTestDatabaseUrl, "TEST_DATABASE_URL");
  client.on("error", () => undefined);
  await client.connect();
  try {
    await client.query("begin");
    await client.query(`set local lock_timeout = '${LOCK_WAIT}'`);
    await assertSearchPathIsPublicAlone(client);
    return await work(client);
  } finally {
    await client.query("rollback").catch(() => undefined);
    await client.end().catch(() => undefined);
  }
}

async function assertSearchPathIsPublicAlone(client: Client): Promise<void> {
  const [row] = await rowsOf(
    client,
    "select array_to_string(current_schemas(false), ',') as path",
  );
  if (row?.["path"] !== "public") {
    throw new Error(
      `current_schemas(false) is "${String(row?.["path"])}", not "public" alone: refusing to run 0054's text`,
    );
  }
}
