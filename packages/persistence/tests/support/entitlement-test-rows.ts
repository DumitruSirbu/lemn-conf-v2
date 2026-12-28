import { randomBytes } from "node:crypto";

import { neon } from "@neondatabase/serverless";
import type { NeonQueryFunction } from "@neondatabase/serverless";

import { LEMNARIA_ORGANIZATION } from "./lemnaria-organization.js";
import {
  FIRST_TEST_ORGANIZATION_ID,
  assertPlantableOrganization,
} from "./plantable-organization.js";
import { removeMarkedOrganizations } from "./test-organizations.js";

const PLATFORM_ORGANIZATION_ID = 1;

const ACCOUNT_ID_LENGTH = 21;
const ACCOUNT_ID_RANDOM_BYTES = 11;
const ENTITLEMENT_TABLES = [
  "daily_allowance_usage",
  "account_premium_passes",
] as const;

/** One day of one account's use, as the owner plants it. */
export interface PlantedAllowanceDay {
  readonly organizationId: number;
  readonly accountId: string;
  readonly day: string;
  readonly used: number;
}

export interface EntitlementRowCounts {
  readonly usage: number;
  readonly passes: number;
}

/**
 * The statement that sets an organization's context for one transaction, as the application sets it: first in the
 * transaction, so the statements after it pass the policy whether or not the connection bypasses row security.
 */
export function organizationContextStatement<Query>(
  transaction: { query: (text: string, values?: unknown[]) => Query },
  organizationId: number,
): Query {
  return transaction.query("select set_config('app.org_id', $1, true)", [
    String(organizationId),
  ]);
}

/** An account id of the checked shape that no other call returned: 21 hexadecimal characters. */
export function newTestAccountId(): string {
  return randomBytes(ACCOUNT_ID_RANDOM_BYTES)
    .toString("hex")
    .slice(0, ACCOUNT_ID_LENGTH);
}

/** Puts one usage row in for a test organization, with that organization's context set in the same transaction. */
export async function plantAllowanceUsage(
  ownerUrl: string,
  { organizationId, accountId, day, used }: PlantedAllowanceDay,
): Promise<void> {
  assertPlantableOrganization(organizationId);
  await neon(ownerUrl).transaction((transaction) => [
    organizationContextStatement(transaction, organizationId),
    transaction.query(
      `insert into daily_allowance_usage (account_id, day, used, organization_id)
       values ($1, $2::date, $3::int, $4::bigint)`,
      [accountId, day, used, organizationId],
    ),
  ]);
}

/** The rows the organizations hold in the two tables, each read in that organization's own context. */
export async function entitlementRowCountsOf(
  ownerUrl: string,
  organizationIds: readonly number[],
): Promise<EntitlementRowCounts> {
  const sql = neon(ownerUrl);
  const perOrganization = await Promise.all(
    organizationIds.map((organizationId) => countsOfOne(sql, organizationId)),
  );
  return {
    usage: perOrganization.reduce((sum, counts) => sum + counts.usage, 0),
    passes: perOrganization.reduce((sum, counts) => sum + counts.passes, 0),
  };
}

/**
 * Lemnaria's and the platform's rows in the two tables, which W3 never writes (W3-11): a file reads them before and
 * after, and a reading that is not zero fails here, so "unchanged" cannot hide rows that were already there.
 */
export async function lemnariaEntitlementRowCounts(
  ownerUrl: string,
): Promise<EntitlementRowCounts> {
  const counts = await entitlementRowCountsOf(ownerUrl, [
    PLATFORM_ORGANIZATION_ID,
    LEMNARIA_ORGANIZATION,
  ]);
  if (counts.usage !== 0 || counts.passes !== 0) {
    throw new Error(
      `organizations 1 and 2 hold ${String(counts.usage)} usage rows and ${String(counts.passes)} pass rows; ` +
        "nothing in M21 W3 writes either table for them",
    );
  }
  return counts;
}

/**
 * Removes the marked test organizations with their rows, in the one transaction `removeMarkedOrganizations` sends, then
 * reads the organizations back and fails unless none of the marker is left. A tenant row of an organization blocks the
 * organization's deletion by its foreign key, so an organization that is gone had no row left in either table.
 */
export async function removeEntitlementTestOrganizations(
  ownerUrl: string,
  slugMarker: string,
): Promise<void> {
  await removeMarkedOrganizations(ownerUrl, slugMarker, ENTITLEMENT_TABLES);
  const left = (await neon(ownerUrl).query(
    "select id::int as id from organizations where slug like $1 and id >= $2::int",
    [`${slugMarker}%`, FIRST_TEST_ORGANIZATION_ID],
  )) as { id: number }[];
  if (left.length > 0) {
    throw new Error(
      `the test organizations ${left.map(({ id }) => String(id)).join(", ")} of the marker ${slugMarker} are still there`,
    );
  }
}

/** A count the database was asked for: anything else is a reading that did not happen, and fails the file. */
export function requireCount(value: unknown, what: string): number {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) {
    return value;
  }
  throw new Error(`the owner's count of ${what} was not a count`);
}

async function countsOfOne(
  sql: NeonQueryFunction<false, false>,
  organizationId: number,
): Promise<EntitlementRowCounts> {
  const replies = await sql.transaction((transaction) => [
    organizationContextStatement(transaction, organizationId),
    transaction.query(
      `select
         (select count(*)::int from daily_allowance_usage where organization_id = $1::bigint) as usage,
         (select count(*)::int from account_premium_passes where organization_id = $1::bigint) as passes`,
      [organizationId],
    ),
  ]);
  const [row] = replies[1] as { usage?: unknown; passes?: unknown }[];
  const what = `organization ${String(organizationId)}'s entitlement rows`;
  return {
    usage: requireCount(row?.usage, what),
    passes: requireCount(row?.passes, what),
  };
}
