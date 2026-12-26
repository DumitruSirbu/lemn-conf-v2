import "server-only";

import { NeonOrganizationDirectory } from "@lemnaria/persistence";

import type { HostLookupDirectory } from "@/lib/server/organization/host-miss-allowance";
import {
  SnapshotOrganizationDirectory,
  type OrganizationEntries,
} from "@/lib/server/organization/snapshot-organization-directory";

let organizationDirectory: SnapshotOrganizationDirectory | undefined;

/**
 * The organization directory's one instance, made on first use and never at import or build, so no connection is
 * opened where no host is resolved. A request that reaches it with a missing or malformed `DATABASE_URL` throws the
 * directory's `misconfigured` failure, which names the variable and never its value, and which the resolver's callers
 * answer as they answer any failure of the directory. The Neon directory is wrapped in the snapshot, so a host a
 * client invents costs no query, unless it is one label under the tenant apex: that one goes through the miss path the
 * resolver hands its gate to, and may cost a count and a read. A module of its own so a test fakes the directory without faking anything else.
 */
export function getOrganizationDirectory(): HostLookupDirectory {
  return theSnapshot();
}

/** The same instance, asked by organization id for the mail paths, which hold no host: no second snapshot, no query. */
export function getOrganizationEntries(): OrganizationEntries {
  return theSnapshot();
}

function theSnapshot(): SnapshotOrganizationDirectory {
  organizationDirectory ??= new SnapshotOrganizationDirectory(
    new NeonOrganizationDirectory(),
  );
  return organizationDirectory;
}
