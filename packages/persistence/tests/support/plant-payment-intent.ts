// The owner's writes of an intent's status: for the cases that need one no store can reach, and for a settlement held
// open while another waits for the intent's row.
import { neon } from "@neondatabase/serverless";

import type { IntentStatus } from "@lemnaria/configurator-domain";

import { organizationContextStatement } from "./entitlement-test-rows.js";
import { sentWhileHolding } from "./plant-credit-grant.js";
import type { Write } from "./plant-credit-grant.js";
import { assertPlantableOrganization } from "./plantable-organization.js";

export async function plantIntentStatus(
  ownerUrl: string,
  {
    organizationId,
    orderRef,
    status,
  }: {
    readonly organizationId: number;
    readonly orderRef: string;
    readonly status: IntentStatus;
  },
): Promise<void> {
  assertPlantableOrganization(organizationId);
  await neon(ownerUrl).transaction((transaction) => [
    organizationContextStatement(transaction, organizationId),
    transaction.query(
      "update payment_intents set status = $1 where organization_id = $2::bigint and order_ref = $3",
      [status, organizationId, orderRef],
    ),
  ]);
}

/** What a settlement writes on the intent and, for a success, on the ledger. */
export interface HeldSettlement {
  readonly organizationId: number;
  readonly orderRef: string;
  readonly status: "succeeded" | "refunded";
  readonly providerPaymentId: string;
  readonly ledgerWrites: readonly Write[];
}

/**
 * Writes a settlement in an open transaction that holds the intent's row, starts `call`, and commits only once the
 * call is waiting. So the call meets a settlement that has not committed when its first write of the intent starts.
 */
export function sentBehindAnOpenSettlement<Outcome>(
  ownerUrl: string,
  {
    organizationId,
    orderRef,
    status,
    providerPaymentId,
    ledgerWrites,
  }: HeldSettlement,
  call: () => Promise<Outcome>,
): Promise<Outcome> {
  const intent = [organizationId, orderRef];
  const lock = {
    text: `select pg_backend_pid() as pid from payment_intents
           where organization_id = $1::bigint and order_ref = $2 for update`,
    values: intent,
  };
  const move = {
    text: `update payment_intents set status = $3, provider_payment_id = $4, updated_at = now()
           where organization_id = $1::bigint and order_ref = $2`,
    values: [...intent, status, providerPaymentId],
  };
  const before = [move, ...ledgerWrites];
  return sentWhileHolding(
    ownerUrl,
    { organizationId, lock, before, after: [] },
    call,
  );
}
