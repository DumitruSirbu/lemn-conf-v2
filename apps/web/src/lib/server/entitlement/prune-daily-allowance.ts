import { allowanceDayOf } from "@lemnaria/configurator-domain";
import type { AllowanceDayKey } from "@lemnaria/configurator-domain";
import { EVERY } from "@lemnaria/persistence";
import type {
  DailyAllowanceStore,
  OrganizationDirectory,
  OrganizationFilter,
  OrganizationId,
} from "@lemnaria/persistence";

import { UNRESOLVED_ORGANIZATION } from "@/lib/server/organization/log-organization";
import type { LineOrganization } from "@/lib/server/organization/log-organization";
import { runForListedOrganizations } from "@/lib/server/organization/run-for-listed-organizations";
import type { OrganizationsUnavailable } from "@/lib/server/organization/run-for-listed-organizations";

/** How many whole days of usage rows stay: enough to answer a support question about last month's refusals. The
 *  allowance itself reads only today's row. */
export const DAILY_ALLOWANCE_RETENTION_DAYS = 35;

const MS_PER_DAY = 86_400_000;
const NONE_REMOVED = 0;

/** Only consumer organizations hold usage rows, and a suspended one's rows still age (ADR 0197 decision 11). Both
 *  dimensions are named, and the kinds are not `EVERY`: a manufacturer is never given a transaction. */
const CONSUMER_ORGANIZATIONS_OF_ANY_STATUS: OrganizationFilter = {
  kinds: ["consumer"],
  statuses: EVERY,
};

/** What a night is handed: who to prune, the store of each, and the server's clock. The organizations are listed here
 *  and never taken from a request. */
export interface PruneDailyAllowanceRequest {
  readonly directory: Pick<OrganizationDirectory, "listOrganizations">;
  readonly storeOf: (
    organization: OrganizationId,
  ) => Pick<DailyAllowanceStore, "pruneDaysBefore">;
  readonly instant: Date;
  readonly report: (line: DailyAllowancePruneLine) => void;
}

/** A failed organization is named by its id and nothing else: no error text, day or account. The line that says the
 *  night could not name its organizations belongs to none, so it carries `UNRESOLVED_ORGANIZATION`. */
export type DailyAllowancePruneLine =
  | {
      readonly event: "daily-allowance-prune-failed";
      readonly organizationId: OrganizationId;
    }
  | (LineOrganization & {
      readonly event: "daily-allowance-prune-organizations-unavailable";
    } & OrganizationsUnavailable);

export interface OrganizationDailyAllowancePrune {
  readonly organizationId: OrganizationId;
  readonly status: "pruned" | "failed";
  readonly removedAtLeast: number;
}

type OrganizationResult = Omit<
  OrganizationDailyAllowancePrune,
  "organizationId"
>;

/** `pruned` only when at least one organization was listed and every one was pruned. `removedAtLeast` is a lower
 *  bound: a statement repeated after a lost reply may have removed rows the repeat did not count. */
export interface DailyAllowancePruneOutcome {
  readonly status: "pruned" | "failed";
  readonly removedAtLeast: number;
  readonly organizations: readonly OrganizationDailyAllowancePrune[];
}

/** The first day whose rows stay: the UTC day `DAILY_ALLOWANCE_RETENTION_DAYS` before the instant's own. */
export function firstKeptDayOf(instant: Date): AllowanceDayKey {
  return allowanceDayOf(
    instant.getTime() - DAILY_ALLOWANCE_RETENTION_DAYS * MS_PER_DAY,
  );
}

/**
 * Removes, for each consumer organization, its usage rows of days before `firstKeptDayOf(instant)`, each under its own
 * store. One organization's failure, a store that cannot be opened included, does not skip the rest; it writes one line
 * and makes the night `failed`. A night that lists no consumer organization, or cannot list them, has pruned nothing
 * and answers `failed`, never `pruned`.
 */
export async function pruneDailyAllowance(
  request: PruneDailyAllowanceRequest,
): Promise<DailyAllowancePruneOutcome> {
  const night = await runForListedOrganizations<OrganizationResult>({
    directory: request.directory,
    filter: CONSUMER_ORGANIZATIONS_OF_ANY_STATUS,
    runFor: (organization) => pruneOrganization(request, organization),
    outcomeWhenRunThrows: { status: "failed", removedAtLeast: NONE_REMOVED },
    reportUnavailable: (unavailable) => {
      request.report({
        event: "daily-allowance-prune-organizations-unavailable",
        organizationId: UNRESOLVED_ORGANIZATION,
        ...unavailable,
      });
    },
  });
  return {
    status: night.hasFailed ? "failed" : "pruned",
    removedAtLeast: night.organizations.reduce(
      (total, { removedAtLeast }) => total + removedAtLeast,
      NONE_REMOVED,
    ),
    organizations: night.organizations,
  };
}

async function pruneOrganization(
  { storeOf, instant, report }: PruneDailyAllowanceRequest,
  organizationId: OrganizationId,
): Promise<OrganizationResult> {
  try {
    const removedAtLeast = await storeOf(organizationId).pruneDaysBefore(
      firstKeptDayOf(instant),
    );
    return { status: "pruned", removedAtLeast };
  } catch (failure) {
    report({ event: "daily-allowance-prune-failed", organizationId });
    // The run answers a rejection as this organization's failure and goes on to the next.
    throw failure;
  }
}
