// Live, as the database owner, after migration 0054 (M18 W8b-3, W8b-4, W8b-5) and, for W9-3, after 0055: the catalogue judged against lists written out by hand, and 0054's text re-run, drifted and sabotaged. W9-3 is part of this file: no tenant `organization_id` has a default, and the catalogue readers are shown to read the schema they are given by planting three tables in this session's `pg_temp` (never in `public`). The owner holds BYPASSRLS, so nothing here shows the policy working: that is the application-role isolation file's. Every write to `public` is in a transaction that is always rolled back, the plants vanish with their session, and the last test reads the catalogue again to show the database is as this file found it.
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
  organizationIdColumnDisagreements,
  POLICY_NAME,
  PUBLIC_SCHEMA,
  readOrganizationColumnRows,
  readOrganizationIdColumns,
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
import {
  ORGANIZATION_COLUMN_EXCLUSION,
  ORGANIZATION_COLUMN_EXCLUSIONS,
  tenantTableDisagreements,
} from "./support/tenant-table-agreement.js";
import { M18_TENANT_TABLES } from "./support/m18-tables.js";
import {
  TENANT_TABLES,
  TENANT_TABLES_ADDED_AFTER_M18,
} from "./support/tenant-tables.js";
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

/** 0054's inline policy expression, written out here by hand; the catalogue reports it deparsed as MEASURED_POLICY_TEXT. */
const INLINE_POLICY_EXPRESSION =
  "(organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))";

/** The `pg_temp` plants (W9-3, D11): a table not forced, one with a default, and a control that is neither. */
const UNFORCED_PLANT = "w9_plant_unforced";
const DEFAULTED_PLANT = "w9_plant_defaulted";
const CONTROL_PLANT = "w9_plant_control";
const PLANTS = [UNFORCED_PLANT, DEFAULTED_PLANT, CONTROL_PLANT];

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
    found = await readRowSecurityCatalogue(catalogue, PUBLIC_SCHEMA);
    foundPolicies = await readPolicyIdentities(catalogue, PUBLIC_SCHEMA);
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
      const rows = await readOrganizationColumnRows(catalogue, PUBLIC_SCHEMA);

      expect(rows.length).toBeGreaterThanOrEqual(TENANT_TABLES.length);
      expect(tenantTableDisagreements(rows)).toEqual([]);
    });

    it("the 27 tables 0054 forces, parsed from its text, are the 27 hand-written M18 tenant tables, and the catalogue forces those and the later tenant tables", () => {
      const forcedByFile = tablesForcedBy0054();
      const forcedByCatalogue = found.tables
        .filter((table) => table.isForced)
        .map((table) => table.tableName);

      expect(forcedByFile).toHaveLength(27);
      expect([...forcedByFile].sort()).toEqual([...M18_TENANT_TABLES].sort());
      expect([...forcedByCatalogue].sort()).toEqual([...TENANT_TABLES].sort());
    });
  });

  describe("W8b-5: row security and exactly one policy on each tenant table, and on no other", () => {
    it("every listed table is enabled and forced with the one measured policy, and no other table has row security or a policy", () => {
      expect(rowSecurityDisagreements(found, TENANT_TABLES)).toEqual([]);
    });

    it("agrees with the list parsed from 0054's own text, so the migration protects what the hand-written list names", () => {
      expect(
        rowSecurityDisagreements(found, [
          ...tablesForcedBy0054(),
          ...TENANT_TABLES_ADDED_AFTER_M18,
        ]),
      ).toEqual([]);
    });

    it("holds one policy per listed tenant table, all of one name, in the whole of public", () => {
      expect(found.policies).toHaveLength(TENANT_TABLES.length);
      expect(
        new Set(found.policies.map((policy) => policy.policyName)),
      ).toEqual(new Set([POLICY_NAME]));
    });
  });

  describe("W9-3 (M-4, D11): no default on a tenant organization_id, and readers that read the schema they are given", () => {
    it("after 0055, the tenant organization_id columns of public have no default and are not null, both ways with the hand-written list and the list 0054 forces, and organization_domains has none", async () => {
      const columns = await readOrganizationIdColumns(catalogue, PUBLIC_SCHEMA);
      const tenantColumnNames = columns
        .filter(
          ({ tableName }) =>
            !ORGANIZATION_COLUMN_EXCLUSIONS.includes(tableName),
        )
        .map(({ tableName }) => tableName)
        .sort();

      expect(tenantColumnNames).toEqual([...TENANT_TABLES].sort());
      expect(tenantColumnNames).toEqual(
        [...tablesForcedBy0054(), ...TENANT_TABLES_ADDED_AFTER_M18].sort(),
      );
      expect(organizationIdColumnDisagreements(columns, TENANT_TABLES)).toEqual(
        [],
      );
      const domains = columns.find(
        ({ tableName }) => tableName === ORGANIZATION_COLUMN_EXCLUSION,
      );
      expect(
        domains,
        "organization_domains has an organization_id",
      ).toBeDefined();
      expect(domains?.defaultExpression).toBeNull();
    });

    it(
      "reads pg_temp when told to: the unforced plant is reported unforced, the defaulted plant has a default, the control is reported for nothing, and public holds none of them",
      async () => {
        const session = await openPlantSession();
        try {
          await plantTemporaryTables(session);
          const schema = await temporarySchemaOf(session);
          const reads = await readEverythingIn(session, schema);

          expect(
            reads.catalogue.tables.map(({ tableName }) => tableName).sort(),
            "the temporary schema holds the three plants and no tenant table",
          ).toEqual([...PLANTS].sort());
          expect(
            reads.identities.map(({ tableName }) => tableName).sort(),
          ).toEqual([...PLANTS].sort());
          expect(rowSecurityDisagreements(reads.catalogue, PLANTS)).toEqual([
            `${UNFORCED_PLANT} does not have row security forced`,
          ]);
          expect(
            organizationIdColumnDisagreements(reads.columns, PLANTS),
          ).toEqual([
            `${DEFAULTED_PLANT}.organization_id has a default (2), expected none`,
          ]);
          expect(
            reads.organizationRows.map(({ tableName, organizationId }) => [
              tableName,
              organizationId,
            ]),
          ).toEqual(
            [...PLANTS]
              .sort()
              .map((name) => [name, { dataType: "bigint", isNullable: false }]),
          );
          const inPublic = await readRowSecurityCatalogue(
            session,
            PUBLIC_SCHEMA,
          );
          expect(
            inPublic.tables.filter(({ tableName }) =>
              PLANTS.includes(tableName),
            ),
            "no plant is in public",
          ).toEqual([]);
        } finally {
          await dropPlantsAndEnd(session);
        }
      },
      SETUP_TIMEOUT_MS,
    );
  });

  describe("W8b-4: 0054's text is re-runnable and repairs drift, in transactions that are always rolled back", () => {
    it(
      "re-running it leaves every policy's object id, text and both flags as they were, so the guard skipped",
      async () => {
        const outcome = await inRolledBackTransaction(async (client) => {
          const before = await readPolicyIdentities(client, PUBLIC_SCHEMA);
          const flagsBefore = await readRowSecurityCatalogue(
            client,
            PUBLIC_SCHEMA,
          );
          await client.query(migration0054Sql());
          return {
            before,
            after: await readPolicyIdentities(client, PUBLIC_SCHEMA),
            flagsBefore,
            flagsAfter: await readRowSecurityCatalogue(client, PUBLIC_SCHEMA),
          };
        });

        expect(outcome.before).toHaveLength(TENANT_TABLES.length);
        expect(outcome.after).toEqual(outcome.before);
        expect(outcome.flagsAfter.tables).toEqual(outcome.flagsBefore.tables);
      },
      APPLY_TIMEOUT_MS,
    );

    it(
      "repairs a policy altered to using (true), by dropping and re-creating that one policy and no other",
      async () => {
        const outcome = await inRolledBackTransaction(async (client) => {
          const before = await readPolicyIdentities(client, PUBLIC_SCHEMA);
          await client.query(
            `alter policy ${POLICY_NAME} on ${DRIFTED_TABLE} using (true) with check (true)`,
          );
          const drifted = await readPolicyIdentities(client, PUBLIC_SCHEMA);
          await client.query(migration0054Sql());
          return {
            before,
            drifted,
            repaired: await readPolicyIdentities(client, PUBLIC_SCHEMA),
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
      expect(await readPolicyIdentities(catalogue, PUBLIC_SCHEMA)).toEqual(
        foundPolicies,
      );
      expect(await readRowSecurityCatalogue(catalogue, PUBLIC_SCHEMA)).toEqual(
        found,
      );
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

async function openPlantSession(): Promise<Client> {
  const session = openDatabaseSession(liveTestDatabaseUrl, "TEST_DATABASE_URL");
  session.on("error", () => undefined);
  await session.connect();
  return session;
}

/** One session throughout: a temporary table is invisible to any other connection, which is why this is no HTTP call. */
async function plantTemporaryTables(session: Client): Promise<void> {
  await plantTable(session, UNFORCED_PLANT, {
    isForced: false,
    hasDefault: false,
  });
  await plantTable(session, DEFAULTED_PLANT, {
    isForced: true,
    hasDefault: true,
  });
  await plantTable(session, CONTROL_PLANT, {
    isForced: true,
    hasDefault: false,
  });
}

async function plantTable(
  session: Client,
  name: string,
  { isForced, hasDefault }: { isForced: boolean; hasDefault: boolean },
): Promise<void> {
  const defaultClause = hasDefault ? " default 2" : "";
  await session.query(
    `create temp table pg_temp.${name} (organization_id bigint not null${defaultClause})`,
  );
  await session.query(`alter table pg_temp.${name} enable row level security`);
  if (isForced) {
    await session.query(`alter table pg_temp.${name} force row level security`);
  }
  await session.query(
    `create policy ${POLICY_NAME} on pg_temp.${name} as permissive for all to public
       using ${INLINE_POLICY_EXPRESSION} with check ${INLINE_POLICY_EXPRESSION}`,
  );
}

/** `pg_my_temp_schema()` is 0 before the session's first temporary object, so it is read after the plants exist. */
async function temporarySchemaOf(session: Client): Promise<string> {
  const [row] = await rowsOf(
    session,
    "select n.nspname as schema_name from pg_namespace n where n.oid = pg_my_temp_schema()",
  );
  const schema = row?.["schema_name"];
  if (typeof schema !== "string" || !/^pg_temp_\d+$/.test(schema)) {
    throw new Error(
      `pg_my_temp_schema() named ${JSON.stringify(schema)}, not a temporary schema`,
    );
  }
  return schema;
}

async function readEverythingIn(session: Client, schema: string) {
  return {
    catalogue: await readRowSecurityCatalogue(session, schema),
    identities: await readPolicyIdentities(session, schema),
    columns: await readOrganizationIdColumns(session, schema),
    organizationRows: await readOrganizationColumnRows(session, schema),
  };
}

async function dropPlantsAndEnd(session: Client): Promise<void> {
  for (const name of PLANTS) {
    await session
      .query(`drop table if exists pg_temp.${name}`)
      .catch(() => undefined);
  }
  await session.end().catch(() => undefined);
}
