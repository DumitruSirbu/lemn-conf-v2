import "server-only";

import type {
  DesignClaimRepository,
  OrganizationId,
} from "@lemnaria/persistence";
import {
  NeonConfigurationRepository,
  openScopedExecutor,
} from "@lemnaria/persistence";

/** One claim port per organization, each over its own scoped executor; the ids are the directory's (I4). */
const claimRepositoriesByOrganization = new Map<
  OrganizationId,
  DesignClaimRepository
>();

/**
 * The claim port of an organization, made on first use and never at import or build. A module of its own beside the
 * account store's, so a test that fakes `repository.ts` whole does not take the claim with it, and so
 * `SharedRepository` (which every design test double implements) does not grow a method none of them uses.
 */
export function getDesignClaimRepository(
  organization: OrganizationId,
): DesignClaimRepository {
  const existing = claimRepositoriesByOrganization.get(organization);
  if (existing !== undefined) return existing;
  const created = new NeonConfigurationRepository(
    openScopedExecutor(organization),
  );
  claimRepositoriesByOrganization.set(organization, created);
  return created;
}
