import "server-only";

import type { OrganizationId, PremiumPassStore } from "@lemnaria/persistence";
import { NeonPremiumPassStore } from "@lemnaria/persistence";

import { getOrCreateStoreFor } from "@/lib/server/store-per-organization";

/** One store per organization, each over its own scoped executor; the ids are the directory's (I4). */
const storesByOrganization = new Map<OrganizationId, PremiumPassStore>();

/** The premium-pass store of an organization, made on first use and never at import or build. Only a consumer
 *  organization is ever asked: a manufacturer is never asked about a pass. */
export function getPremiumPassStore(
  organization: OrganizationId,
): PremiumPassStore {
  return getOrCreateStoreFor(
    storesByOrganization,
    organization,
    (executor) => new NeonPremiumPassStore(executor),
  );
}
