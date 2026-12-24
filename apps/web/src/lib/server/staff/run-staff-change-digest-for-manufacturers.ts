import "server-only";

import { EVERY } from "@lemnaria/persistence";
import type {
  OrganizationDirectory,
  OrganizationFilter,
  OrganizationId,
} from "@lemnaria/persistence";

import { directoryFailureFieldsOf } from "@/lib/server/organization/directory-failure-fields";
import type { DirectoryFailureFields } from "@/lib/server/organization/directory-failure-fields";
import {
  runStaffChangeDigest,
  type StaffChangeDigestOutcome,
  type StaffChangeDigestPorts,
} from "@/lib/server/staff/run-staff-change-digest";

/**
 * The digest's predicate, named: every manufacturer, whatever its status, since a suspended manufacturer still gets its
 * digest (M18 W5 plan, open question Q7, ruled by the coordinator). Not an omitted filter and not an empty list.
 */
const EVERY_MANUFACTURER: OrganizationFilter = {
  kinds: ["manufacturer"],
  statuses: EVERY,
};

/** Why the day had no manufacturer to run for. Stable, so a monitor and a log search find the same failure. */
export type DigestOrganizationsFailureCode =
  | "DIGEST_NO_MANUFACTURER_LISTED"
  | "DIGEST_ORGANIZATIONS_UNAVAILABLE";

/** One organization's run, with the id that names it and nothing of a cause: the run's own outcome carries a code. */
export type OrganizationDigestOutcome = StaffChangeDigestOutcome & {
  readonly organizationId: OrganizationId;
};

/** `failed` when the list was empty or could not be read, or when any organization's run failed. */
export interface EveryManufacturerDigestOutcome extends DirectoryFailureFields {
  readonly status: "done" | "failed";
  /** Present only when no manufacturer could be run for. */
  readonly errorCode?: DigestOrganizationsFailureCode;
  readonly organizations: readonly OrganizationDigestOutcome[];
}

/** What a day's digest is handed: who to run for, the ports of each, and nothing a request carried. */
export interface EveryManufacturerDigestRequest {
  readonly directory: Pick<OrganizationDirectory, "listOrganizations">;
  readonly portsOf: (organization: OrganizationId) => StaffChangeDigestPorts;
}

/**
 * Runs `runStaffChangeDigest` once for each manufacturer, in the directory's order, each over the ports of its own
 * organization. One organization's failure, a store that cannot be made included, does not skip the rest; it makes the
 * run `failed`. A day that lists no manufacturer, or cannot list them, has sent nothing and so answers `failed`, never
 * `done`. `already-claimed` is the outcome of a second fire of the day, not a failure: a claim that is rejected is the
 * run's `DIGEST_CLAIM_FAILED`, whatever the rejection says.
 *
 * That failure rule (an empty or failing organization list answers failure; one organization's failure does not skip
 * the rest) is shared with `pruneEveryOrganization` in `rate-limit/prune-rate-limits.ts`: change it in both.
 */
export async function runStaffChangeDigestForEveryManufacturer(
  request: EveryManufacturerDigestRequest,
): Promise<EveryManufacturerDigestOutcome> {
  const listed = await listedManufacturers(request.directory);
  if (listed.kind === "unlisted") {
    return {
      status: "failed",
      errorCode: listed.errorCode,
      ...listed.directoryFailure,
      organizations: [],
    };
  }
  const organizations: OrganizationDigestOutcome[] = [];
  for (const { id } of listed.manufacturers) {
    organizations.push(await digestOf(request.portsOf, id));
  }
  const hasFailed = organizations.some(({ status }) => status === "failed");
  return { status: hasFailed ? "failed" : "done", organizations };
}

type ListedManufacturers =
  | {
      readonly kind: "listed";
      readonly manufacturers: readonly { id: OrganizationId }[];
    }
  | {
      readonly kind: "unlisted";
      readonly errorCode: DigestOrganizationsFailureCode;
      readonly directoryFailure: DirectoryFailureFields;
    };

async function listedManufacturers(
  directory: EveryManufacturerDigestRequest["directory"],
): Promise<ListedManufacturers> {
  try {
    const manufacturers = await directory.listOrganizations(EVERY_MANUFACTURER);
    if (manufacturers.length === 0) {
      return {
        kind: "unlisted",
        errorCode: "DIGEST_NO_MANUFACTURER_LISTED",
        directoryFailure: {},
      };
    }
    return { kind: "listed", manufacturers };
  } catch (failure) {
    return {
      kind: "unlisted",
      errorCode: "DIGEST_ORGANIZATIONS_UNAVAILABLE",
      directoryFailure: directoryFailureFieldsOf(failure),
    };
  }
}

/** The run answers with a code and does not throw, but its ports are made here, so a throw is this organization's. */
async function digestOf(
  portsOf: EveryManufacturerDigestRequest["portsOf"],
  organizationId: OrganizationId,
): Promise<OrganizationDigestOutcome> {
  try {
    const outcome = await runStaffChangeDigest(portsOf(organizationId));
    return { ...outcome, organizationId };
  } catch {
    return {
      status: "failed",
      errorCode: "DIGEST_STORE_UNAVAILABLE",
      organizationId,
    };
  }
}
