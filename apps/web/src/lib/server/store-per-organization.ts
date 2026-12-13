import "server-only";

import type {
  NeonStatement,
  OrganizationId,
  ScopedExecutor,
} from "@lemnaria/persistence";
import { openScopedExecutor } from "@lemnaria/persistence";

/**
 * The store of one organization, made over its own scoped executor on first use and kept in `storesByOrganization`.
 * Nothing is made at import: `openScopedExecutor` reads `DATABASE_URL`, and a build without it must not crash. The ids
 * are the directory's, so no map holds more entries than there are organizations (I4).
 */
export function getOrCreateStoreFor<Store>(
  storesByOrganization: Map<OrganizationId, Store>,
  organization: OrganizationId,
  create: (executor: ScopedExecutor<NeonStatement>) => Store,
): Store {
  const existing = storesByOrganization.get(organization);
  if (existing !== undefined) return existing;
  const created = create(openScopedExecutor(organization));
  storesByOrganization.set(organization, created);
  return created;
}
