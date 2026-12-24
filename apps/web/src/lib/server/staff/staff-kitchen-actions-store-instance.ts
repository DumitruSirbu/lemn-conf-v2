import "server-only";

import type {
  OrganizationId,
  StaffKitchenActionsStore,
} from "@lemnaria/persistence";
import {
  NeonStaffKitchenActionsStore,
  openScopedExecutor,
} from "@lemnaria/persistence";

/**
 * One store per organization, each over its own scoped executor; the ids are the
 * directory's (M18 plan §5.3, Caches).
 */
const storesByOrganization = new Map<
  OrganizationId,
  StaffKitchenActionsStore
>();

/**
 * The staff kitchen actions store of an organization, made on first use and never at import or build, so no connection
 * is opened where no note, status or unhide is written. A module of its own, beside the reader's and the audit store's,
 * so a test that fakes one does not take the others along.
 */
export function getStaffKitchenActionsStore(
  organization: OrganizationId,
): StaffKitchenActionsStore {
  const existing = storesByOrganization.get(organization);
  if (existing !== undefined) return existing;
  const created = new NeonStaffKitchenActionsStore(
    openScopedExecutor(organization),
  );
  storesByOrganization.set(organization, created);
  return created;
}
