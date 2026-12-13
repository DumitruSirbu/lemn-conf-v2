import "server-only";

import type { OrganizationId, StaffKitchenReader } from "@lemnaria/persistence";
import {
  NeonStaffKitchenReader,
  openScopedExecutor,
} from "@lemnaria/persistence";

/**
 * One reader per organization, each over its own scoped executor; the ids are the
 * directory's (M18 plan §5.3, Caches).
 */
const readersByOrganization = new Map<OrganizationId, StaffKitchenReader>();

/**
 * The staff kitchen reader of an organization, made on first use and never at import or build, so no connection is
 * opened where no kitchen is read. A module of its own, beside the account kitchen store's, so a test that fakes one
 * does not take the other along.
 */
export function getStaffKitchenReader(
  organization: OrganizationId,
): StaffKitchenReader {
  const existing = readersByOrganization.get(organization);
  if (existing !== undefined) return existing;
  const created = new NeonStaffKitchenReader(openScopedExecutor(organization));
  readersByOrganization.set(organization, created);
  return created;
}
