import "server-only";

import type { AccountStore, OrganizationId } from "@lemnaria/persistence";
import { NeonAccountStore, openScopedExecutor } from "@lemnaria/persistence";

/** One store per organization, each over its own scoped executor. The ids are the directory's, so the map holds no
 *  more entries than there are organizations (I4). */
const storesByOrganization = new Map<OrganizationId, AccountStore>();

/**
 * The account store of an organization, made on first use and never at import or build, so no connection is opened where
 * no account is read. The organization is required and has no default: it is the one the request's host resolved, and
 * every statement the store sends is bound to it. A module of its own, beside the session store's, for the same reason:
 * what a test fakes is the database, and the files that mock `repository.ts` whole must not take this store with it.
 */
export function getAccountStore(organization: OrganizationId): AccountStore {
  const existing = storesByOrganization.get(organization);
  if (existing !== undefined) return existing;
  const created = new NeonAccountStore(openScopedExecutor(organization));
  storesByOrganization.set(organization, created);
  return created;
}
