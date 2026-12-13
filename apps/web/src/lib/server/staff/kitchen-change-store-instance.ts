import "server-only";

import type { KitchenChangeStore, OrganizationId } from "@lemnaria/persistence";
import {
  NeonKitchenChangeStore,
  openScopedExecutor,
} from "@lemnaria/persistence";

/**
 * One store per organization, each over its own scoped executor; the ids are the
 * directory's (M18 plan §5.3, Caches).
 */
const storesByOrganization = new Map<OrganizationId, KitchenChangeStore>();

/**
 * The kitchen change store of an organization, made on first use and never at import or build, so no connection is
 * opened where no kitchen is marked seen. A module of its own, as the staff kitchen reader's is, so a test that fakes
 * one does not take the other along.
 */
export function getKitchenChangeStore(
  organization: OrganizationId,
): KitchenChangeStore {
  const existing = storesByOrganization.get(organization);
  if (existing !== undefined) return existing;
  const created = new NeonKitchenChangeStore(openScopedExecutor(organization));
  storesByOrganization.set(organization, created);
  return created;
}
