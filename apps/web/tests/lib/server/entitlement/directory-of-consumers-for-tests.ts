import type {
  Organization,
  OrganizationDirectory,
  OrganizationFilter,
  OrganizationId,
} from "@lemnaria/persistence";
import { vi } from "vitest";

import { LEMNARIA } from "../organization/directory-for-tests";

export { LEMNARIA };

function organizationOf(
  id: number,
  slug: string,
  status = "active",
): Organization {
  return {
    id: id as OrganizationId,
    slug,
    kind: "consumer",
    displayName: slug,
    status,
  };
}

export const PLATFORM = organizationOf(1, "platform");
export const SECOND_CONSUMER = organizationOf(7, "second-consumer");
export const SUSPENDED_CONSUMER = organizationOf(
  9,
  "suspended-consumer",
  "suspended",
);

function isAdmitted(
  { kinds, statuses }: OrganizationFilter,
  { kind, status }: Organization,
): boolean {
  return (
    (kinds === "every" || kinds.includes(kind)) &&
    (statuses === "every" || statuses.includes(status))
  );
}

/**
 * A directory that holds these organizations and honours a filter as the real one does, so a job that asks for the wrong
 * kinds is handed the wrong organizations. The fake of the persistence package refuses a second consumer, which a night
 * written for N organizations needs. Its listing is a spy, and its host resolution fails the test that asks for it.
 */
export function directoryHolding(held: readonly Organization[]) {
  const listOrganizations = vi.fn((filter: OrganizationFilter) =>
    Promise.resolve(
      held.filter((organization) => isAdmitted(filter, organization)),
    ),
  );
  const directory: OrganizationDirectory = {
    resolveHost: () =>
      Promise.reject(new Error("a cron never resolves a host")),
    listOrganizations,
  };
  return { directory, listOrganizations };
}
