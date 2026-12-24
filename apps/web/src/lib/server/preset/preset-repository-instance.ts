import "server-only";

import type { PresetRepository } from "@lemnaria/persistence";
import {
  NeonPresetRepository,
  openScopedExecutor,
} from "@lemnaria/persistence";

import { perOrganization } from "@/lib/server/organization/per-organization";

/**
 * The owner's saved kitchens of one organization, in a port of its own: `INSERT` and `SELECT` on `presets` are all its
 * role holds. One repository per organization, each over its own scoped executor, made on first use and never at import
 * or build, so no connection is opened where no preset is read. It is a module of its own, so a test that mocks
 * `repository.ts` whole does not take it along.
 */
export const getPresetRepository = perOrganization<PresetRepository>(
  (organization) => new NeonPresetRepository(openScopedExecutor(organization)),
);
