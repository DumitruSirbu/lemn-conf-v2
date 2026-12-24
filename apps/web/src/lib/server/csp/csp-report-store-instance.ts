import "server-only";

import type { CspReportStore, OrganizationId } from "@lemnaria/persistence";
import { NeonCspReportStore, openScopedExecutor } from "@lemnaria/persistence";

/** One store per organization, each over its own scoped executor; the ids are the directory's (I4). */
const storesByOrganization = new Map<OrganizationId, CspReportStore>();

/**
 * The CSP report store of an organization, made on first use and never at import or build. The store opens its
 * connection when made, so a missing `DATABASE_URL` throws here, synchronously: the caller makes it inside its own
 * guard. A module of its own, so a test that mocks `repository.ts` whole does not take the store along.
 */
export function getCspReportStore(
  organization: OrganizationId,
): CspReportStore {
  const existing = storesByOrganization.get(organization);
  if (existing !== undefined) return existing;
  const created = new NeonCspReportStore(openScopedExecutor(organization));
  storesByOrganization.set(organization, created);
  return created;
}
