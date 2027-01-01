import "server-only";

import type { OrganizationId, PaymentIntentStore } from "@lemnaria/persistence";
import { NeonPaymentIntentStore } from "@lemnaria/persistence";

import { getOrCreateStoreFor } from "@/lib/server/store-per-organization";

/** One store per organization, each over its own scoped executor; the ids are the directory's (I4). */
const storesByOrganization = new Map<OrganizationId, PaymentIntentStore>();

/** The payment-intent store of an organization, made on first use and never at import or build. Only a consumer
 *  organization is ever asked: a manufacturer sells no credits. */
export function getPaymentIntentStore(
  organization: OrganizationId,
): PaymentIntentStore {
  return getOrCreateStoreFor(
    storesByOrganization,
    organization,
    (executor) => new NeonPaymentIntentStore(executor),
  );
}
