import "server-only";

import type { StaffPresetStore } from "@lemnaria/persistence";
import {
  NeonStaffPresetStore,
  openScopedExecutor,
} from "@lemnaria/persistence";

import { perOrganization } from "@/lib/server/organization/per-organization";

/**
 * The staff preset store of an organization, over its own scoped executor (I4), made on first use and never at import
 * or build, so no connection is opened where no preset is read. A module of its own, beside the kitchen reader's and
 * the audit store's, so a test that fakes one does not take the others along.
 */
export const getStaffPresetStore = perOrganization<StaffPresetStore>(
  (organization) => new NeonStaffPresetStore(openScopedExecutor(organization)),
);
