import { Client } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { EXPECTED_COMPOSITE_FOREIGN_KEYS } from "./support/m18-contract-catalogue.js";
import { plantOneOrganization } from "./support/m18-rehearsal-plants.js";
import type {
  PlantedOrganization,
  PlantedOrganizations,
} from "./support/m18-rehearsal-plants.js";
import { rowsOf } from "./support/m18-rehearsal-session.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { TENANT_TABLES } from "./support/tenant-tables.js";
import {
  ORGANIZATION_CLEANUP_TABLES,
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import { holdExclusiveTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: the functional arm writes only to two organizations of its own markers and asserts on their rows and on
// organization 2's counts, never on a whole-table count. This file calls no runner: it reads the schema the database
// is at, so it cannot apply a migration by being run early.
holdExclusiveTestSchemaLock();

const SUITE_NAME =
  "test-organization cleanup covers every tenant table (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

const LEMNARIA_ORGANIZATION_ID = 2;

/** The tables that hold a row of an organization, written out by hand and read from neither the cleanup nor a migration. */
const EXPECTED_TABLES_WITH_ORGANIZATION_ID: readonly string[] = [
  ...TENANT_TABLES,
  "organization_domains",
];

/** What `removeMarkedOrganizations` must clear: findings in both directions, and `[]` when the two lists agree. */
function listDisagreements(
  label: string,
  found: readonly string[],
  expected: readonly string[],
): string[] {
  return [
    ...found
      .filter((table) => !expected.includes(table))
      .map((table) => `${label}: ${table} is not in the expected list`),
    ...expected
      .filter((table) => !found.includes(table))
      .map((table) => `${label}: ${table} is missing`),
  ];
}

/** Each foreign key's child must be cleared before its parent, or the parent's delete fails (23503). */
function orderFindings(
  list: readonly string[],
  foreignKeys: readonly { readonly table: string; readonly parent: string }[],
): string[] {
  return foreignKeys
    .filter(
      ({ table, parent }) =>
        list.includes(table) &&
        list.includes(parent) &&
        list.indexOf(table) > list.indexOf(parent),
    )
    .map(
      ({ table, parent }) => `${table} is cleared after its parent ${parent}`,
    );
}

function duplicatesOf(list: readonly string[]): string[] {
  return list.filter((table, index) => list.indexOf(table) !== index);
}

describe("the cleanup list's own checks can fail (sabotage)", () => {
  it("reports a tenant table the list leaves out, and a table that is not tenant", () => {
    const withoutCspReports = ORGANIZATION_CLEANUP_TABLES.filter(
      (table) => table !== "csp_reports",
    );
    const withGhost = [...ORGANIZATION_CLEANUP_TABLES, "ghost_table"];

    expect(
      listDisagreements(
        "cleanup",
        withoutCspReports,
        EXPECTED_TABLES_WITH_ORGANIZATION_ID,
      ),
    ).toEqual(["cleanup: csp_reports is missing"]);
    expect(
      listDisagreements(
        "cleanup",
        withGhost,
        EXPECTED_TABLES_WITH_ORGANIZATION_ID,
      ),
    ).toEqual(["cleanup: ghost_table is not in the expected list"]);
  });

  it("reports a child cleared after its parent", () => {
    const parentFirst = [
      ...ORGANIZATION_CLEANUP_TABLES.filter(
        (table) => table !== "staff_change_digest_entries",
      ),
      "staff_change_digest_entries",
    ];

    expect(orderFindings(parentFirst, EXPECTED_COMPOSITE_FOREIGN_KEYS)).toEqual(
      [
        "staff_change_digest_entries is cleared after its parent staff_change_digest_rounds",
      ],
    );
  });
});

describe("the cleanup list, against hand-written lists", () => {
  it("names each table once", () => {
    expect(duplicatesOf(ORGANIZATION_CLEANUP_TABLES)).toEqual([]);
  });

  it("is the 27 tenant tables and the platform host map, in both directions", () => {
    expect(
      listDisagreements(
        "cleanup",
        ORGANIZATION_CLEANUP_TABLES,
        EXPECTED_TABLES_WITH_ORGANIZATION_ID,
      ),
    ).toEqual([]);
  });

  it("clears each of the six composite foreign keys' child before its parent", () => {
    expect(
      orderFindings(
        ORGANIZATION_CLEANUP_TABLES,
        EXPECTED_COMPOSITE_FOREIGN_KEYS,
      ),
    ).toEqual([]);
  });
});

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  const DELETED_MARKER = "w8a-clean-del-";
  const KEPT_MARKER = "w8a-clean-keep-";
  /** Clear of ordinals 1 to 3, which the rehearsal and the live apply's own plants use for their global keys at 0047. */
  const DELETED_ORDINAL = 7;
  const KEPT_ORDINAL = 8;

  let client: Client;
  let deleted: PlantedOrganization;
  let kept: PlantedOrganization;

  const catalogueTables = async (): Promise<string[]> =>
    (
      await rowsOf(
        client,
        `select c.relname as table_name
         from pg_attribute a join pg_class c on c.oid = a.attrelid
         where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.attname = 'organization_id'
           and not a.attisdropped
         order by c.relname`,
      )
    ).map((row) => String(row["table_name"]));

  const foreignKeysOfPublic = async (): Promise<
    { table: string; parent: string }[]
  > =>
    (
      await rowsOf(
        client,
        `select child.relname as table_name, parent.relname as parent_name
         from pg_constraint con
         join pg_class child on child.oid = con.conrelid
         join pg_class parent on parent.oid = con.confrelid
         where con.contype = 'f' and con.connamespace = 'public'::regnamespace`,
      )
    ).map((row) => ({
      table: String(row["table_name"]),
      parent: String(row["parent_name"]),
    }));

  const organizationsHolding = async (
    table: string,
  ): Promise<Map<number, number>> =>
    new Map(
      (
        await rowsOf(
          client,
          `select organization_id::int as organization_id, count(*)::int as count from ${table}
           group by 1`,
        )
      ).map((row) => [Number(row["organization_id"]), Number(row["count"])]),
    );

  beforeAll(async () => {
    client = new Client(liveTestDatabaseUrl);
    client.on("error", () => undefined);
    await client.connect();
    const [deletedPair, keptPair] = [
      await createTestOrganizations(liveTestDatabaseUrl, DELETED_MARKER),
      await createTestOrganizations(liveTestDatabaseUrl, KEPT_MARKER),
    ];
    deleted = { id: Number(deletedPair.a), ordinal: DELETED_ORDINAL };
    kept = { id: Number(keptPair.a), ordinal: KEPT_ORDINAL };
  });

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    await removeMarkedOrganizations(liveTestDatabaseUrl, DELETED_MARKER);
    await removeMarkedOrganizations(liveTestDatabaseUrl, KEPT_MARKER);
    await client.end().catch(() => undefined);
  });

  it("is the set of tables that carry organization_id in the catalogue, in both directions", async () => {
    const found = await catalogueTables();

    expect(
      listDisagreements(
        "catalogue against the hand-written list",
        found,
        EXPECTED_TABLES_WITH_ORGANIZATION_ID,
      ),
    ).toEqual([]);
    expect(
      listDisagreements(
        "catalogue against the cleanup list",
        found,
        ORGANIZATION_CLEANUP_TABLES,
      ),
    ).toEqual([]);
  });

  it("clears every foreign key between listed tables child first, whatever the catalogue holds", async () => {
    expect(
      orderFindings(ORGANIZATION_CLEANUP_TABLES, await foreignKeysOfPublic()),
    ).toEqual([]);
  });

  it("leaves no row of a removed organization in any table, and every row of the organization it was not asked about", async () => {
    const all: PlantedOrganizations = {
      lemnaria: { id: LEMNARIA_ORGANIZATION_ID, ordinal: 1 },
      a: deleted,
      b: kept,
    };
    await plantOneOrganization(client, deleted, all);
    await plantOneOrganization(client, kept, all);
    const before = await countsOf(organizationsHolding);
    expect(before.deletedRows).toBeGreaterThan(0);
    expect(before.keptRows).toBeGreaterThan(0);

    await removeMarkedOrganizations(liveTestDatabaseUrl, DELETED_MARKER);
    const after = await countsOf(organizationsHolding);

    expect(after.deletedRows).toBe(0);
    expect(after.keptRows).toBe(before.keptRows);
    expect(after.lemnariaRows).toBe(before.lemnariaRows);
    expect(await organizationRowExists(deleted.id)).toBe(false);
    expect(await organizationRowExists(kept.id)).toBe(true);
  });

  async function countsOf(
    read: (table: string) => Promise<Map<number, number>>,
  ): Promise<{
    deletedRows: number;
    keptRows: number;
    lemnariaRows: number;
  }> {
    const totals = { deletedRows: 0, keptRows: 0, lemnariaRows: 0 };
    for (const table of ORGANIZATION_CLEANUP_TABLES) {
      const byOrganization = await read(table);
      totals.deletedRows += byOrganization.get(deleted.id) ?? 0;
      totals.keptRows += byOrganization.get(kept.id) ?? 0;
      totals.lemnariaRows += byOrganization.get(LEMNARIA_ORGANIZATION_ID) ?? 0;
    }
    return totals;
  }

  async function organizationRowExists(id: number): Promise<boolean> {
    const rows = await rowsOf(
      client,
      "select 1 from organizations where id = $1",
      [id],
    );
    return rows.length === 1;
  }
});
