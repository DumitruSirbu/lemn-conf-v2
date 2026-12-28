import "server-only";

import type {
  DailyAllowanceStore,
  OrganizationId,
} from "@lemnaria/persistence";
import { NeonDailyAllowanceStore } from "@lemnaria/persistence";

import { getOrCreateStoreFor } from "@/lib/server/store-per-organization";

/** One store per organization, each over its own scoped executor; the ids are the directory's (I4). */
const storesByOrganization = new Map<OrganizationId, DailyAllowanceStore>();

/**
 * The daily-allowance store of an organization, made on first use and never at import or build. Only a consumer
 * organization is ever asked: a manufacturer keeps no usage rows. The nightly prune builds its own job-scoped store and
 * does not come through here.
 */
export function getDailyAllowanceStore(
  organization: OrganizationId,
): DailyAllowanceStore {
  return getOrCreateStoreFor(
    storesByOrganization,
    organization,
    (executor) => new NeonDailyAllowanceStore(executor),
  );
}
