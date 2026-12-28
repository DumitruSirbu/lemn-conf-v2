import { neon } from "@neondatabase/serverless";

import { organizationContextStatement } from "./entitlement-test-rows.js";
import { assertPlantableOrganization } from "./plantable-organization.js";

/** One pass, for a test organization: `expiresAt` replaces the account's. */
export interface PlantedPremiumPass {
  readonly organizationId: number;
  readonly accountId: string;
  readonly expiresAt: Date;
}

/**
 * The test-only writer of `account_premium_passes`: no store writes one until M22's purchase. It is handed the owner's
 * connection string and does not import `live-test-database.ts`, which refuses to resolve in the application-role run
 * shape (`TEST_DATABASE_URL=""`): an owner file passes `liveTestDatabaseUrl`, an application-role file passes
 * `requireTwoRoleConnections(…).ownerUrl`.
 *
 * Replaces the account's pass. The organization's context is set in the same transaction, so the insert passes the
 * policy whether or not the owner bypasses row security. Organizations 1 and 2 are refused before any statement.
 */
export async function plantPremiumPass(
  ownerUrl: string,
  { organizationId, accountId, expiresAt }: PlantedPremiumPass,
): Promise<void> {
  assertPlantableOrganization(organizationId);
  const sql = neon(ownerUrl);
  await sql.transaction((transaction) => [
    organizationContextStatement(transaction, organizationId),
    transaction.query(
      `insert into account_premium_passes (account_id, expires_at, organization_id)
       values ($1, $2::timestamptz, $3::bigint)
       on conflict (organization_id, account_id)
       do update set expires_at = excluded.expires_at, updated_at = now()`,
      [accountId, expiresAt.toISOString(), organizationId],
    ),
  ]);
}
