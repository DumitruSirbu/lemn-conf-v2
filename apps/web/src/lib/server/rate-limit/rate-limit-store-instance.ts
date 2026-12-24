import "server-only";

import type { OrganizationId, RateLimitStore } from "@lemnaria/persistence";
import { NeonRateLimitStore, openScopedExecutor } from "@lemnaria/persistence";

/** One store per organization, each over its own scoped executor. The ids are the directory's, so the map holds no
 *  more entries than there are organizations (I4). */
const storesByOrganization = new Map<OrganizationId, RateLimitStore>();

/**
 * The rate-limit store of an organization, made on first use and never at import or build, so no connection is opened
 * where no limit is asked. A request that reaches it with no `DATABASE_URL` is unavailable, which the limiter answers.
 * It is a module of its own: what a test fakes is the database, and the files that mock `repository.ts` whole must
 * not take the limiter's store with it.
 */
export function getRateLimitStore(
  organization: OrganizationId,
): RateLimitStore {
  const existing = storesByOrganization.get(organization);
  if (existing !== undefined) return existing;
  const created = new NeonRateLimitStore(openScopedExecutor(organization));
  storesByOrganization.set(organization, created);
  return created;
}
