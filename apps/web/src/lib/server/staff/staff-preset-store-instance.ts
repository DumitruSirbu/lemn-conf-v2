import "server-only";

import type { OrganizationId, StaffPresetStore } from "@lemnaria/persistence";
import {
  NeonStaffPresetStore,
  openScopedExecutor,
} from "@lemnaria/persistence";

/** One store per organization, each over its own scoped executor (I4). */
const storesByOrganization = new Map<OrganizationId, StaffPresetStore>();

/**
 * The staff preset store of an organization, made on first use and never at import or build, so no connection is opened
 * where no preset is read. A module of its own, beside the kitchen reader's and the audit store's, so a test that fakes
 * one does not take the others along.
 */
export function getStaffPresetStore(
  organization: OrganizationId,
): StaffPresetStore {
  const existing = storesByOrganization.get(organization);
  if (existing !== undefined) return existing;
  const created = new NeonStaffPresetStore(openScopedExecutor(organization));
  storesByOrganization.set(organization, created);
  return created;
}
