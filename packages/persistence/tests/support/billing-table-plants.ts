import { assertPlantableOrganization } from "./plantable-organization.js";

/** A 21-character id of the shape the billing tables check (`[A-Za-z0-9_-]{21}`). */
export const BILLING_PLANT_ACCOUNT_ID = "bill-plant-account-01";

export const BILLING_PLANT_GRANT_KEY = "grant:mock:bill-plant-payment";

export const BILLING_PLANT_CREDITS = 5;

const BILLING_PLANT_ORDER_REF = "bill-plant-order-0001";

/**
 * One row in each of the four billing tables for one test organization, as the owner plants it: a grant, the balance it
 * adds up to, an intent and a provider event. The intent's payment id and the event's key are global, so each carries
 * the organization's id. Each insert names the organization, last, as the other plants do. The tables are in no frozen
 * M18 plant list and in no copy of organization 2, which holds no row of any of the four. A string and nothing more: it
 * reaches no database by itself. Organizations 1 and 2 are refused, so a plant cannot reach Lemnaria's rows (ADR 0151).
 */
export function billingPlantStatements(organizationId: number): string[] {
  assertPlantableOrganization(organizationId);
  const org = String(organizationId);
  return [
    `insert into credit_ledger_entries (account_id, idempotency_key, kind, credits, organization_id)
       values ('${BILLING_PLANT_ACCOUNT_ID}', '${BILLING_PLANT_GRANT_KEY}', 'grant', ${String(BILLING_PLANT_CREDITS)}, ${org})`,
    `insert into credit_balances (account_id, balance, organization_id)
       values ('${BILLING_PLANT_ACCOUNT_ID}', ${String(BILLING_PLANT_CREDITS)}, ${org})`,
    `insert into payment_intents
       (account_id, order_ref, provider, pack_id, credits, amount_minor, currency, status, provider_payment_id, organization_id)
       values ('${BILLING_PLANT_ACCOUNT_ID}', '${BILLING_PLANT_ORDER_REF}', 'mock', 'bill-plant-pack', ${String(BILLING_PLANT_CREDITS)}, 100, 'MDL', 'pending', 'bill-plant-payment-${org}', ${org})`,
    `insert into provider_events (provider, dedupe_key, event_status, organization_id)
       values ('mock', 'bill-plant-event-${org}', 'pending', ${org})`,
  ];
}
