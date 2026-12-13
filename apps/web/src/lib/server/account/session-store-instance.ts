import "server-only";

import type { OrganizationId, SessionStore } from "@lemnaria/persistence";
import { NeonSessionStore, openScopedExecutor } from "@lemnaria/persistence";

/** One store per organization, each over its own scoped executor. The ids are the directory's, so the map holds no
 *  more entries than there are organizations (I4). */
const storesByOrganization = new Map<OrganizationId, SessionStore>();

/**
 * The session store of an organization, made on first use and never at import or build, so no connection is opened where
 * no session is read. The organization is required and has no default: a session is live only under the organization
 * its cookie was issued for. A module of its own, as the contact store's is: what a test fakes is the database, and the
 * files that mock `repository.ts` whole must not take this store with it.
 */
export function getSessionStore(organization: OrganizationId): SessionStore {
  const existing = storesByOrganization.get(organization);
  if (existing !== undefined) return existing;
  const created = new NeonSessionStore(openScopedExecutor(organization));
  storesByOrganization.set(organization, created);
  return created;
}
