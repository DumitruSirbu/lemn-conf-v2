import { assertPlantableOrganization } from "./plantable-organization.js";

/** A 21-character id of the shape `daily_allowance_usage` and `account_premium_passes` check (`[A-Za-z0-9_-]{21}`). */
export const ENTITLEMENT_PLANT_ACCOUNT_ID = "entl-plant-account-01";

/** A real calendar date, bound as the text the usage table's `day` column casts. */
export const ENTITLEMENT_PLANT_DAY = "2026-12-30";

/** Inside the pass table's range check (`>= 2000-01-01` and `< 10000-01-01`). */
export const ENTITLEMENT_PLANT_EXPIRES_AT = "2030-01-01 00:00:00+00";

/**
 * One row in each entitlement table, for one test organization, as the owner plants it. Each insert names the
 * organization, last, as the other plants do. The two tables are in no frozen M18 plant list and in no copy of
 * organization 2: organization 2 holds no row of either. A string and nothing more: it reaches no database by itself.
 * Organizations 1 and 2 are refused, so a plant cannot reach Lemnaria's rows (ADR 0151).
 */
export function entitlementPlantStatements(organizationId: number): string[] {
  assertPlantableOrganization(organizationId);
  const org = String(organizationId);
  return [
    `insert into daily_allowance_usage (account_id, day, used, organization_id)
       values ('${ENTITLEMENT_PLANT_ACCOUNT_ID}', '${ENTITLEMENT_PLANT_DAY}', 1, ${org})`,
    `insert into account_premium_passes (account_id, expires_at, organization_id)
       values ('${ENTITLEMENT_PLANT_ACCOUNT_ID}', '${ENTITLEMENT_PLANT_EXPIRES_AT}', ${org})`,
  ];
}
