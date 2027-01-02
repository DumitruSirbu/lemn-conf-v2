// The three test organizations W9-1's property draws from (M18 W9, D9): made once as the owner, each holding a row in
// every tenant table, and removed by their marker. Ordinals 10 to 12 are theirs alone (`planted-organization-pair.ts`
// lists who keeps rows under which ordinal), ids are 3 or more and never organization 2 (ADR 0151).
import { openDatabase } from "../../src/open-database.js";
import { billingPlantStatements } from "./billing-table-plants.js";
import { entitlementPlantStatements } from "./entitlement-table-plants.js";
import { LEMNARIA_ORGANIZATION } from "./lemnaria-organization.js";
import {
  TABLES_CLONED_FROM_ORGANIZATION_TWO,
  clonedFromOrganizationTwo,
} from "./m18-singleton-clone.js";
import { plantStatementsFor } from "./m18-rehearsal-plants.js";
import type {
  PlantedOrganization,
  PlantedOrganizations,
} from "./m18-rehearsal-plants.js";
import { assertEveryTableIsPlanted } from "./planted-organization-pair.js";
import {
  FIRST_TEST_ORGANIZATION_ID,
  createTestOrganizations,
  insertOrganization,
  randomSlugSuffix,
  removeMarkedOrganizations,
} from "./test-organizations.js";
import { TENANT_TABLES } from "./tenant-tables.js";

export const PROPERTY_SLUG_MARKER = "w9-property-";
export const PROPERTY_ORDINALS: readonly number[] = [10, 11, 12];

export type PropertyPool = readonly PlantedOrganization[];

/**
 * Removes what an interrupted run of the same marker left, makes three organizations (the pair `createTestOrganizations`
 * makes, and a third of the same marker), plants each with the rehearsal's rows, one row in each entitlement and billing table and
 * the five singleton tables copied from organization 2's seeded row in one owner transaction, and reads every table
 * back: each organization must hold a row in each tenant table, or every "sees none of B's rows" proof would be vacuous.
 */
export async function plantPropertyPool(
  ownerUrl: string,
): Promise<PropertyPool> {
  const pair = await createTestOrganizations(ownerUrl, PROPERTY_SLUG_MARKER);
  const third = await insertOrganization(
    ownerUrl,
    `${PROPERTY_SLUG_MARKER}${randomSlugSuffix()}-c`,
  );
  const ids: number[] = [pair.a, pair.b, third];
  assertPoolIds(ids);
  const pool = poolOf(ids);
  const [first, second] = pool;
  if (first === undefined || second === undefined) {
    throw new Error("the pool holds fewer than two organizations");
  }
  const all: PlantedOrganizations = {
    lemnaria: { id: LEMNARIA_ORGANIZATION, ordinal: 1 },
    a: first,
    b: second,
  };
  const statements = pool.flatMap((organization) => [
    ...plantStatementsFor(organization, all),
    ...entitlementPlantStatements(organization.id),
    ...billingPlantStatements(organization.id),
    ...TABLES_CLONED_FROM_ORGANIZATION_TWO.map((table) =>
      clonedFromOrganizationTwo(table, organization.id),
    ),
  ]);
  await openDatabase(ownerUrl).transaction((transaction) =>
    statements.map((statement) => transaction.query(statement)),
  );
  await assertEveryTableIsPlanted(ownerUrl, pool);
  return pool;
}

/** Deletes the marked organizations and every row they hold, as the owner, and nothing of organization 2 or below. */
export function removePropertyPool(ownerUrl: string): Promise<void> {
  return removeMarkedOrganizations(ownerUrl, PROPERTY_SLUG_MARKER);
}

/** How many rows each pool member holds in each tenant table, read by the owner before any run starts. */
export async function plantedCountsOf(
  ownerUrl: string,
  pool: PropertyPool,
): Promise<ReadonlyMap<string, ReadonlyMap<number, number>>> {
  const ids = pool.map(({ id }) => id);
  const counts = new Map<string, ReadonlyMap<number, number>>();
  for (const table of TENANT_TABLES) {
    const rows = (await openDatabase(ownerUrl).query(
      `select organization_id::int as id, count(*)::int as n from ${table}
       where organization_id = any($1::int[]) group by 1`,
      [ids],
    )) as { id: number; n: number }[];
    counts.set(table, new Map(rows.map((row) => [row.id, row.n])));
  }
  return counts;
}

/** One ordinal per organization: a mismatch is a mistake in this file's constants, not something to default over. */
function poolOf(ids: readonly number[]): PropertyPool {
  if (ids.length !== PROPERTY_ORDINALS.length) {
    throw new Error(
      `the pool has ${String(ids.length)} organizations and ${String(PROPERTY_ORDINALS.length)} ordinals`,
    );
  }
  return ids.map((id, index) => {
    const ordinal = PROPERTY_ORDINALS[index];
    if (ordinal === undefined)
      throw new Error(`no ordinal for member ${String(index)}`);
    return { id, ordinal };
  });
}

function assertPoolIds(ids: readonly number[]): void {
  const unusable = ids.filter(
    (id) => !Number.isInteger(id) || id < FIRST_TEST_ORGANIZATION_ID,
  );
  if (unusable.length > 0 || new Set(ids).size !== ids.length) {
    throw new Error(
      `the property pool was made with the ids ${JSON.stringify(ids)}: each must be a distinct whole number from ${String(FIRST_TEST_ORGANIZATION_ID)}`,
    );
  }
}
