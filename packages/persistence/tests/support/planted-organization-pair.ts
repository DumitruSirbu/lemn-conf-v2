import { openDatabase } from "../../src/open-database.js";

import { billingPlantStatements } from "./billing-table-plants.js";
import { entitlementPlantStatements } from "./entitlement-table-plants.js";
import { LEMNARIA_ORGANIZATION } from "./lemnaria-organization.js";
import { plantStatementsFor } from "./m18-rehearsal-plants.js";
import type {
  PlantedOrganization,
  PlantedOrganizations,
} from "./m18-rehearsal-plants.js";
import {
  TABLES_CLONED_FROM_ORGANIZATION_TWO,
  clonedFromOrganizationTwo,
} from "./m18-singleton-clone.js";
import {
  FIRST_TEST_ORGANIZATION_ID,
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./test-organizations.js";
import { TENANT_TABLES } from "./tenant-tables.js";

/**
 * Who keeps rows under which ordinal (ids such as `designs.id` and `accounts.email` are global, so two files that
 * planted the same ordinal would collide on a primary key if one's cleanup failed): 1 is Lemnaria; 2 and 3 the rehearsal
 * and `qa-m18-w8b-on-conflict-do-nothing.application-role.test.ts`; 4 and 5 `rls-organization-isolation`; 6 and 9
 * `rls-on-conflict` (9 also the stranger of the foreign-key file); 7 and 8 the cleanup census; 10 to 12 the W9-1
 * property's pool. An ordinal runs from 1 to 28 (`MAX_PLANT_ORDINAL`) because the plants build day keys from it.
 */
export interface PlantOrdinals {
  readonly a: number;
  readonly b: number;
}

/** Two test organizations of one marker, each holding a row in every one of `TENANT_TABLES`. */
export interface PlantedPair {
  readonly a: PlantedOrganization;
  readonly b: PlantedOrganization;
}

/**
 * Makes two organizations (ids from 3, never organization 2: ADR 0151) after removing what an interrupted run of the
 * same marker left, then plants each with the rows of the rehearsal in one owner transaction, the five singleton tables
 * copied from organization 2's seeded row, and one row in each entitlement and billing table. Every table's count for each
 * organization is read back and must be non-zero: a plant that did not land would make every "sees none of B's rows"
 * proof vacuous.
 */
export async function plantPair(
  ownerUrl: string,
  slugMarker: string,
  ordinals: PlantOrdinals,
): Promise<PlantedPair> {
  const created = await createTestOrganizations(ownerUrl, slugMarker);
  const a = { id: Number(created.a), ordinal: ordinals.a };
  const b = { id: Number(created.b), ordinal: ordinals.b };
  for (const { id } of [a, b]) {
    if (id < FIRST_TEST_ORGANIZATION_ID) {
      throw new Error(`a test organization was made with the id ${String(id)}`);
    }
  }
  const all: PlantedOrganizations = {
    lemnaria: { id: LEMNARIA_ORGANIZATION, ordinal: 1 },
    a,
    b,
  };
  const statements = [a, b].flatMap((organization) => [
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
  await assertEveryTableIsPlanted(ownerUrl, [a, b]);
  return { a, b };
}

/** Deletes the marked organizations and every row they hold, as the owner, and nothing of organization 2 or below. */
export function removePair(
  ownerUrl: string,
  slugMarker: string,
): Promise<void> {
  return removeMarkedOrganizations(ownerUrl, slugMarker);
}

/** How many rows `organizationId` holds in `table`, read by the owner, which bypasses row security. */
export async function ownerCountOf(
  ownerUrl: string,
  table: string,
  organizationId: number,
): Promise<number> {
  const [row] = (await openDatabase(ownerUrl).query(
    `select count(*)::int as n from ${table} where organization_id = $1`,
    [organizationId],
  )) as { n: number }[];
  return Number(row?.n);
}

export async function assertEveryTableIsPlanted(
  ownerUrl: string,
  organizations: readonly PlantedOrganization[],
): Promise<void> {
  const empty: string[] = [];
  for (const table of TENANT_TABLES) {
    for (const { id } of organizations) {
      if ((await ownerCountOf(ownerUrl, table, id)) === 0) {
        empty.push(`${table} holds no row of organization ${String(id)}`);
      }
    }
  }
  if (empty.length > 0) {
    throw new Error(`the plants did not land: ${empty.join("; ")}`);
  }
}
