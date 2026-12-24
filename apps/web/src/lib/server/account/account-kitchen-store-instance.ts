import "server-only";

import type {
  AccountKitchenStore,
  OrganizationId,
} from "@lemnaria/persistence";
import {
  NeonAccountKitchenStore,
  openScopedExecutor,
} from "@lemnaria/persistence";

/** One store per organization, each over its own scoped executor. The ids are the directory's, so the map holds no
 *  more entries than there are organizations (I4). */
const storesByOrganization = new Map<OrganizationId, AccountKitchenStore>();

/**
 * The kitchen store of an organization, made on first use and never at import or build, so no connection is opened where
 * no kitchen is read. The organization is required and has no default. A module of its own, beside the account store's,
 * so a test that fakes `repository.ts` whole does not take it along.
 */
export function getAccountKitchenStore(
  organization: OrganizationId,
): AccountKitchenStore {
  const existing = storesByOrganization.get(organization);
  if (existing !== undefined) return existing;
  const created = new NeonAccountKitchenStore(openScopedExecutor(organization));
  storesByOrganization.set(organization, created);
  return created;
}
