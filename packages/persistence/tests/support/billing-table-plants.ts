import { assertPlantableOrganization } from "./plantable-organization.js";

/** A 21-character id of the shape the billing tables check (`[A-Za-z0-9_-]{21}`). */
export const BILLING_PLANT_ACCOUNT_ID = "bill-plant-account-01";

export const BILLING_PLANT_GRANT_KEY = "grant:mock:bill-plant-payment";

export const BILLING_PLANT_CREDITS = 5;

/**
 * One row in each billing table for one test organization, as the owner plants it: a grant and the balance it adds up
 * to. Each insert names the organization, last, as the other plants do. The tables are in no frozen M18 plant list and
 * in no copy of organization 2, which holds no row of either. A string and nothing more: it reaches no database by
 * itself. Organizations 1 and 2 are refused, so a plant cannot reach Lemnaria's rows (ADR 0151).
 */
export function billingPlantStatements(organizationId: number): string[] {
  assertPlantableOrganization(organizationId);
  const org = String(organizationId);
  return [
    `insert into credit_ledger_entries (account_id, idempotency_key, kind, credits, organization_id)
       values ('${BILLING_PLANT_ACCOUNT_ID}', '${BILLING_PLANT_GRANT_KEY}', 'grant', ${String(BILLING_PLANT_CREDITS)}, ${org})`,
    `insert into credit_balances (account_id, balance, organization_id)
       values ('${BILLING_PLANT_ACCOUNT_ID}', ${String(BILLING_PLANT_CREDITS)}, ${org})`,
  ];
}
