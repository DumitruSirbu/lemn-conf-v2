import "server-only";

import type { OrganizationDirectory } from "@lemnaria/persistence";
import { NeonOrganizationDirectory } from "@lemnaria/persistence";

let organizationDirectory: OrganizationDirectory | undefined;

/**
 * The organization directory's one instance, made on first use and never at import or build, so no connection is
 * opened where no host is resolved. A request that reaches it with no `DATABASE_URL` throws, which the resolver's
 * callers answer. A module of its own so a test fakes the directory without faking anything else.
 */
export function getOrganizationDirectory(): OrganizationDirectory {
  organizationDirectory ??= new NeonOrganizationDirectory();
  return organizationDirectory;
}
