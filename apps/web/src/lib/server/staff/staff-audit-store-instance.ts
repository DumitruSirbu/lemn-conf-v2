import "server-only";

import type { OrganizationId, StaffAuditStore } from "@lemnaria/persistence";
import { NeonStaffAuditStore, openScopedExecutor } from "@lemnaria/persistence";

/**
 * One store per organization, each over its own scoped executor; the ids are the
 * directory's (M18 plan §5.3, Caches).
 */
const storesByOrganization = new Map<OrganizationId, StaffAuditStore>();

/**
 * The staff audit store of an organization, made on first use and never at import or build, so no connection is opened
 * where no staff action is recorded.
 */
export function getStaffAuditStore(
  organization: OrganizationId,
): StaffAuditStore {
  const existing = storesByOrganization.get(organization);
  if (existing !== undefined) return existing;
  const created = new NeonStaffAuditStore(openScopedExecutor(organization));
  storesByOrganization.set(organization, created);
  return created;
}
