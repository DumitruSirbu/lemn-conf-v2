// The three test organizations W9-1's property draws from (M18 W9, D9): made once as the owner, each holding a row in
// every tenant table, and removed by their marker. Ordinals 10 to 12 are theirs alone (`planted-organization-pair.ts`
// lists who keeps rows under which ordinal), ids are 3 or more and never organization 2 (ADR 0151).
import { randomBytes } from "node:crypto";

import { openDatabase } from "../../src/open-database.js";
import { LEMNARIA_ORGANIZATION } from "./lemnaria-organization.js";
import { SINGLETON_TABLES } from "./m18-contract-catalogue.js";
import { clonedFromOrganizationTwo } from "./m18-singleton-clone.js";
import { plantStatementsFor } from "./m18-rehearsal-plants.js";
import type {
  PlantedOrganization,
  PlantedOrganizations,
} from "./m18-rehearsal-plants.js";
import { assertEveryTableIsPlanted } from "./planted-organization-pair.js";
import {
  FIRST_TEST_ORGANIZATION_ID,
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./test-organizations.js";
import { TENANT_TABLES } from "./tenant-tables.js";

export const PROPERTY_SLUG_MARKER = "w9-property-";
export const PROPERTY_ORDINALS: readonly number[] = [10, 11, 12];
const SLUG_RANDOM_BYTES = 5;

export type PropertyPool = readonly PlantedOrganization[];

/**
 * Removes what an interrupted run of the same marker left, makes three organizations (the pair `createTestOrganizations`
 * makes, and a third of the same marker), plants each with the rehearsal's rows and the five singleton tables copied
 * from organization 2's seeded row in one owner transaction, and reads every table back: each organization must hold a
 * row in each of the 27, or every "sees none of B's rows" proof would be vacuous.
 */
export async function plantPropertyPool(
  ownerUrl: string,
): Promise<PropertyPool> {
  const pair = await createTestOrganizations(ownerUrl, PROPERTY_SLUG_MARKER);
  const third = await insertThirdOrganization(ownerUrl);
  const ids: number[] = [pair.a, pair.b, third];
  assertPoolIds(ids);
  const pool = ids.map((id, index) => ({
    id,
    ordinal: PROPERTY_ORDINALS[index] ?? 0,
  }));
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
    ...SINGLETON_TABLES.map(({ table }) =>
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

async function insertThirdOrganization(ownerUrl: string): Promise<number> {
  const slug = `${PROPERTY_SLUG_MARKER}${randomBytes(SLUG_RANDOM_BYTES).toString("hex")}-c`;
  const [row] = (await openDatabase(ownerUrl).query(
    `insert into organizations (slug, kind, display_name)
     values ($1, 'manufacturer', 'M18 live test') returning id::text as id`,
    [slug],
  )) as { id: string }[];
  return Number(row?.id);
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
