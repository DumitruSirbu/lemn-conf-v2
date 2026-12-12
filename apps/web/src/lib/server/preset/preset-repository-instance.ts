import "server-only";

import type { OrganizationId, PresetRepository } from "@lemnaria/persistence";
import {
  NeonPresetRepository,
  openScopedExecutor,
} from "@lemnaria/persistence";

/** One repository per organization, each over its own scoped executor. The ids are the directory's, so the map holds no
 *  more entries than there are organizations (I4). */
const repositoriesByOrganization = new Map<OrganizationId, PresetRepository>();

/**
 * The owner's saved kitchens of one organization, in a port of its own: `INSERT` and `SELECT` on `presets` are all its
 * role holds. Made on first use and never at import or build, so no connection is opened where no preset is read. It is
 * a module of its own, so a test that mocks `repository.ts` whole does not take it along.
 */
export function getPresetRepository(
  organization: OrganizationId,
): PresetRepository {
  const existing = repositoriesByOrganization.get(organization);
  if (existing !== undefined) return existing;
  const created = new NeonPresetRepository(openScopedExecutor(organization));
  repositoriesByOrganization.set(organization, created);
  return created;
}
