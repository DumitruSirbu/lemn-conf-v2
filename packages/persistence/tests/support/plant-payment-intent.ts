// The owner's write of an intent's status, for the cases that need one no store can reach.
import { neon } from "@neondatabase/serverless";

import type { IntentStatus } from "@lemnaria/configurator-domain";

import { organizationContextStatement } from "./entitlement-test-rows.js";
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
