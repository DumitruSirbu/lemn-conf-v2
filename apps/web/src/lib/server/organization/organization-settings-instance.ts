import "server-only";

import type { OrganizationSettingsStore } from "@lemnaria/persistence";
import {
  NeonOrganizationSettingsStore,
  openScopedExecutor,
} from "@lemnaria/persistence";

import { perOrganization } from "@/lib/server/organization/per-organization";

/**
 * The settings of one organization, in a store of its own: a read of `organization_settings` through that organization's
 * scoped executor. One store per organization, made on first use and never at import or build, so no connection is
 * opened where no settings are read. A missing or malformed `DATABASE_URL` throws from the first call for an
 * organization and is not kept, so the next call tries again; the reader answers that as unreadable settings. A module
 * of its own, so a test fakes the store without faking the reader.
 */
export const getOrganizationSettingsStore =
  perOrganization<OrganizationSettingsStore>(
    (organization) =>
      new NeonOrganizationSettingsStore(openScopedExecutor(organization)),
  );
