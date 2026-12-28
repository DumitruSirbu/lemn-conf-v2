import type {
  Organization,
  OrganizationDirectory,
  OrganizationFilter,
  OrganizationId,
} from "@lemnaria/persistence";

import { directoryFailureFieldsOf } from "@/lib/server/organization/directory-failure-fields";
import type { DirectoryFailureFields } from "@/lib/server/organization/directory-failure-fields";

/** Why a night could not name the organizations to run for: it listed none, or the listing failed. */
export interface OrganizationsUnavailable extends DirectoryFailureFields {
  readonly cause: "none-listed" | "list-failed";
}

/** An outcome counts as a failure by this word, or by `runFor` having rejected whatever word its outcome carries. */
const FAILED_STATUS = "failed";

export interface ListedOrganizationsRun<
  Outcome extends { readonly status: string },
> {
  readonly directory: Pick<OrganizationDirectory, "listOrganizations">;
  readonly filter: OrganizationFilter;
  /** One organization's run. A rejection is that organization's failure and is answered as `outcomeWhenRunThrows`. */
  readonly runFor: (organization: OrganizationId) => Promise<Outcome>;
  readonly outcomeWhenRunThrows: Outcome;
  /** Called once when no organization can be run for, before the run answers failed. */
  readonly reportUnavailable: (unavailable: OrganizationsUnavailable) => void;
}

export type OrganizationRun<Outcome> = Outcome & {
  readonly organizationId: OrganizationId;
};

export interface ListedOrganizationsOutcome<Outcome> {
  readonly hasFailed: boolean;
  readonly organizations: readonly OrganizationRun<Outcome>[];
}

/**
 * Runs `runFor` once for each organization the directory lists under `filter`, in the directory's order. One
 * organization's failure does not skip the rest; it makes the night failed. A night that lists no organization, or
 * cannot list them, has run for nobody and so is failed, never done.
 *
 * `pruneEveryOrganization` and the staff digest hold their own copies of this rule: change all three together.
 */
export async function runForListedOrganizations<
  Outcome extends { readonly status: string },
>(
  run: ListedOrganizationsRun<Outcome>,
): Promise<ListedOrganizationsOutcome<Outcome>> {
  const listed = await listedOrganizations(run);
  const attempts: OrganizationAttempt<Outcome>[] = [];
  for (const { id } of listed) {
    attempts.push(await attemptOne(run, id));
  }
  const hasFailed =
    attempts.length === 0 ||
    attempts.some(
      ({ hasRejected, run: { status } }) =>
        hasRejected || status === FAILED_STATUS,
    );
  return { hasFailed, organizations: attempts.map((attempt) => attempt.run) };
}

/** What one organization's run came to: its outcome, and whether `runFor` rejected, whatever word the outcome uses. */
interface OrganizationAttempt<Outcome> {
  readonly run: OrganizationRun<Outcome>;
  readonly hasRejected: boolean;
}

async function listedOrganizations<
  Outcome extends { readonly status: string },
>({
  directory,
  filter,
  reportUnavailable,
}: ListedOrganizationsRun<Outcome>): Promise<
  readonly { id: OrganizationId }[]
> {
  const listing = await listingOf(directory, filter);
  if ("cause" in listing) {
    reportUnavailable(listing);
    return [];
  }
  if (listing.length === 0) reportUnavailable({ cause: "none-listed" });
  return listing;
}

async function listingOf(
  directory: ListedOrganizationsRun<{ status: string }>["directory"],
  filter: OrganizationFilter,
): Promise<readonly Organization[] | OrganizationsUnavailable> {
  try {
    return await directory.listOrganizations(filter);
  } catch (failure) {
    return { cause: "list-failed", ...directoryFailureFieldsOf(failure) };
  }
}

async function attemptOne<Outcome extends { readonly status: string }>(
  { runFor, outcomeWhenRunThrows }: ListedOrganizationsRun<Outcome>,
  organizationId: OrganizationId,
): Promise<OrganizationAttempt<Outcome>> {
  try {
    const outcome = await runFor(organizationId);
    return { run: { ...outcome, organizationId }, hasRejected: false };
  } catch {
    return {
      run: { ...outcomeWhenRunThrows, organizationId },
      hasRejected: true,
    };
  }
}
