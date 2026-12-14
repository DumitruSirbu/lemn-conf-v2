import { EVERY } from "@lemnaria/persistence";
import type {
  OrganizationDirectory,
  OrganizationFilter,
  OrganizationId,
  RateLimitStore,
  RateLimitWindow,
  WindowTotals,
} from "@lemnaria/persistence";

import { directoryFailureFieldsOf } from "@/lib/server/organization/directory-failure-fields";
import type { DirectoryFailureFields } from "@/lib/server/organization/directory-failure-fields";
import { UNRESOLVED_ORGANIZATION } from "@/lib/server/organization/log-organization";
import type { LineOrganization } from "@/lib/server/organization/log-organization";
import {
  chisinauDateOf,
  chisinauDayOf,
  LONGEST_DAY_SECONDS,
} from "@/lib/server/rate-limit/chisinau-day";
import {
  effectiveFigureOf,
  MINT_POLICY,
} from "@/lib/server/rate-limit/limit-policy";

const MS_PER_HOUR = 3_600_000;
const SECONDS_PER_HOUR = 3600;

/** The oldest cutoff: the longest a Chișinău day lasts, so the first step removes whatever has been expired for a
 *  whole day and the days that ended last are read before they reach it. */
const OLDEST_CUTOFF_HOURS_BEFORE_NOW = LONGEST_DAY_SECONDS / SECONDS_PER_HOUR;

/** The newest cutoff. A window that ended less than this long ago is never removed, whatever the clock says. */
const NEWEST_CUTOFF_HOURS_BEFORE_NOW = 1;

/** What the prune is handed: whose buckets it prunes, their store, the server's own clock as an instant, and where its
 *  lines go. It reads no clock and no environment, and no value a request carried can reach it. */
export interface PruneRequest {
  readonly organization: OrganizationId;
  readonly store: Pick<RateLimitStore, "pruneExpired" | "totalsOfWindow">;
  readonly instant: Date;
  readonly report: (line: PruneLine) => void;
}

/** The only two lines it writes: a day's totals as a date and three counts, and a failed step as its place. No key,
 *  subject, block, secret or error text. */
export type PruneLine =
  | {
      readonly event: "rate-limit-day-totals";
      readonly date: string;
      readonly buckets: number;
      readonly aboveFigure: number;
      readonly largestCount: number;
    }
  | {
      readonly event: "rate-limit-prune-failed";
      readonly step: number;
      readonly stepCount: number;
      readonly removedAtLeast: number;
    };

/** `removedAtLeast` is a lower bound: a statement repeated after a lost reply may have removed rows the repeat did
 *  not count. A failure leaves the earlier steps' removals standing. */
export type PruneOutcome =
  | { readonly status: "pruned"; readonly removedAtLeast: number }
  | { readonly status: "failed"; readonly removedAtLeast: number };

/** One step of a night. A read's failure is written down and the night goes on; a prune's ends it. */
interface PruneStep {
  readonly run: () => Promise<number>;
  readonly endsTheRunWhenItFails: boolean;
}

const NONE_REMOVED = 0;

/** The prune's predicate, named: every organization, whatever its kind or status, since a suspended organization's
 *  counters still expire (ADR 0197 decision 6). Not an omitted filter and not an empty list. */
const EVERY_ORGANIZATION: OrganizationFilter = {
  kinds: EVERY,
  statuses: EVERY,
};

/** What a night is handed: who to prune, the store of each, the server's clock and where the lines go. The
 *  organizations are listed here and never taken from a request: a cron's host is the deployment's. */
export interface PruneEveryOrganizationRequest {
  readonly directory: Pick<OrganizationDirectory, "listOrganizations">;
  readonly storeOf: (organization: OrganizationId) => PruneRequest["store"];
  readonly instant: Date;
  readonly report: (line: OrganizationPruneLine) => void;
}

/** A line of one organization's prune carries its id; the one that says the night could not name its organizations
 *  belongs to no organization, so it carries `UNRESOLVED_ORGANIZATION`. */
export type OrganizationPruneLine =
  | (PruneLine & { readonly organizationId: OrganizationId })
  | (LineOrganization & {
      readonly event: "rate-limit-prune-organizations-unavailable";
      readonly cause: "none-listed" | "list-failed";
    } & DirectoryFailureFields);

export interface OrganizationPruneOutcome {
  readonly organizationId: OrganizationId;
  readonly status: PruneOutcome["status"];
  readonly removedAtLeast: number;
}

/** The night's answer: `pruned` only when at least one organization was listed and every one was pruned. */
export interface EveryOrganizationPruneOutcome {
  readonly status: PruneOutcome["status"];
  readonly removedAtLeast: number;
  readonly organizations: readonly OrganizationPruneOutcome[];
}

// The failure rule below (an empty or failing organization list answers failure; one organization's failure does not
// skip the rest) is shared with `runStaffChangeDigestForEveryManufacturer`, in the staff digest's every-manufacturer
// run: change it in both.
/**
 * Runs `pruneRateLimits` once for each organization, whatever its kind or status, each under its own store. One
 * organization's failure, a store that cannot be made included, does not skip the rest; it makes the night `failed`. A
 * night that lists no organization, or cannot list them, has pruned nothing and so answers `failed`, never `pruned`.
 */
export async function pruneEveryOrganization(
  request: PruneEveryOrganizationRequest,
): Promise<EveryOrganizationPruneOutcome> {
  const listed = await listedOrganizations(request);
  const organizations: OrganizationPruneOutcome[] = [];
  for (const { id } of listed) {
    organizations.push(await pruneOrganization(request, id));
  }
  const hasFailed =
    organizations.length === 0 ||
    organizations.some(({ status }) => status === "failed");
  return {
    status: hasFailed ? "failed" : "pruned",
    removedAtLeast: organizations.reduce(
      (total, { removedAtLeast }) => total + removedAtLeast,
      NONE_REMOVED,
    ),
    organizations,
  };
}

async function listedOrganizations({
  directory,
  report,
}: PruneEveryOrganizationRequest): Promise<readonly { id: OrganizationId }[]> {
  try {
    const listed = await directory.listOrganizations(EVERY_ORGANIZATION);
    if (listed.length === 0) {
      report({
        event: "rate-limit-prune-organizations-unavailable",
        organizationId: UNRESOLVED_ORGANIZATION,
        cause: "none-listed",
      });
    }
    return listed;
  } catch (failure) {
    report({
      event: "rate-limit-prune-organizations-unavailable",
      organizationId: UNRESOLVED_ORGANIZATION,
      cause: "list-failed",
      ...directoryFailureFieldsOf(failure),
    });
    return [];
  }
}

async function pruneOrganization(
  { storeOf, instant, report }: PruneEveryOrganizationRequest,
  organizationId: OrganizationId,
): Promise<OrganizationPruneOutcome> {
  try {
    const outcome = await pruneRateLimits({
      organization: organizationId,
      store: lazyStoreOf(storeOf, organizationId),
      instant,
      report: (line) => {
        report({ ...line, organizationId });
      },
    });
    return { organizationId, ...outcome };
  } catch {
    return { organizationId, status: "failed", removedAtLeast: NONE_REMOVED };
  }
}

/** The store is asked for inside each step, so a store that cannot be made fails that step and nothing else. */
function lazyStoreOf(
  storeOf: PruneEveryOrganizationRequest["storeOf"],
  organizationId: OrganizationId,
): PruneRequest["store"] {
  return {
    pruneExpired: (cutoff) => storeOf(organizationId).pruneExpired(cutoff),
    totalsOfWindow: (window, figure) =>
      storeOf(organizationId).totalsOfWindow(window, figure),
  };
}

/**
 * Reads the totals of the two Chișinău days that ended last, oldest first, and removes expired windows with the
 * store's own statement, its cutoff stepped forward an hour at a time from twenty-five hours before the clock to one
 * hour before it, oldest first: so a day's totals are written before its rows go, unless its read failed, and nothing
 * that ended less than an hour ago ever does. A day with no bucket left writes no line: no line means no rows were
 * left. A read that fails, the naming of its day included, is written down and the prune still runs, since a table
 * that only grows is what the steps are for; a prune step that fails ends the run. Either way the night is `failed`,
 * so it is seen, and what the earlier steps removed stands.
 */
export async function pruneRateLimits(
  request: PruneRequest,
): Promise<PruneOutcome> {
  const steps = stepsOf(request);
  let removedAtLeast = 0;
  let hasFailed = false;
  for (const [index, step] of steps.entries()) {
    try {
      removedAtLeast += await step.run();
    } catch {
      hasFailed = true;
      reportFailedStep(request, { step: index + 1, steps, removedAtLeast });
      if (step.endsTheRunWhenItFails) break;
    }
  }
  return { status: hasFailed ? "failed" : "pruned", removedAtLeast };
}

function reportFailedStep(
  { report }: PruneRequest,
  {
    step,
    steps,
    removedAtLeast,
  }: { step: number; steps: readonly PruneStep[]; removedAtLeast: number },
): void {
  report({
    event: "rate-limit-prune-failed",
    step,
    stepCount: steps.length,
    removedAtLeast,
  });
}

function stepsOf(request: PruneRequest): PruneStep[] {
  const reads = ENDED_DAYS_AGO.map(
    (daysAgo): PruneStep => ({
      run: () => readTotalsOf(daysAgo, request),
      endsTheRunWhenItFails: false,
    }),
  );
  const prunes = cutoffsOf(request.instant).map(
    (cutoff): PruneStep => ({
      run: () => request.store.pruneExpired(cutoff),
      endsTheRunWhenItFails: true,
    }),
  );
  return [...reads, ...prunes];
}

/** The ended days read, oldest first: the day before the one that holds the instant, and the one before that. */
const ENDED_DAYS_AGO: readonly number[] = [2, 1];

/** The day that ended `daysAgo` days before the one holding the instant. Naming a day throws where the runtime cannot
 *  name the zone, so it is done inside the step that needs it. */
function endedDayOf(instant: Date, daysAgo: number): RateLimitWindow {
  let day = chisinauDayOf(instant);
  for (let ended = 0; ended < daysAgo; ended += 1) {
    day = chisinauDayOf(new Date(day.startsAt.getTime() - 1));
  }
  return day;
}

/** One instant for each hour from the oldest cutoff to the newest, oldest first. */
function cutoffsOf(instant: Date): Date[] {
  const cutoffs: Date[] = [];
  for (
    let hours = OLDEST_CUTOFF_HOURS_BEFORE_NOW;
    hours >= NEWEST_CUTOFF_HOURS_BEFORE_NOW;
    hours -= 1
  ) {
    cutoffs.push(new Date(instant.getTime() - hours * MS_PER_HOUR));
  }
  return cutoffs;
}

async function readTotalsOf(
  daysAgo: number,
  { organization, store, instant, report }: PruneRequest,
): Promise<number> {
  const day = endedDayOf(instant, daysAgo);
  const totals: WindowTotals = await store.totalsOfWindow(
    day,
    effectiveFigureOf(MINT_POLICY, organization),
  );
  if (totals.buckets === 0) return NONE_REMOVED;
  report({
    event: "rate-limit-day-totals",
    date: chisinauDateOf(day.startsAt),
    buckets: totals.buckets,
    aboveFigure: totals.aboveFigure,
    largestCount: totals.largestCount,
  });
  return NONE_REMOVED;
}
