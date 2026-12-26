import {
  jobFailureCauseOf,
  NeonRateLimitStore,
  openJobScopedExecutor,
} from "@lemnaria/persistence";
import type { JobFailureCause, OrganizationId } from "@lemnaria/persistence";
import { NextResponse, type NextRequest } from "next/server";

import { isAuthorizedCronRequest } from "@/lib/server/cron-auth";
import { getOrganizationDirectory } from "@/lib/server/organization/organization-directory-instance";
import {
  PRUNE_LOG_LABEL,
  writePlatformPruneLine,
} from "@/lib/server/rate-limit/platform-prune-log";
import { getPlatformRateLimitStore } from "@/lib/server/rate-limit/platform-rate-limit-store-instance";
import {
  pruneEveryOrganization,
  type EveryOrganizationPruneOutcome,
  type OrganizationPruneLine,
  type PruneRequest,
} from "@/lib/server/rate-limit/prune-rate-limits";
import { writeSignUpLine } from "@/lib/server/signup/signup-log";
import { getSignUpServices } from "@/lib/server/signup/signup-services";

// Talks to Postgres through the persistence package's driver; must not run on the Edge runtime.
export const runtime = "nodejs";
// Reads `request.headers` on every call and must never serve a cached/stale response.
export const dynamic = "force-dynamic";

/** Stable, so a status-only monitor and a log search find the same failure; never an exception's message. */
const PRUNE_FAILED_CODE = "RATE_LIMIT_PRUNE_FAILED";
const SIGNUP_PRUNE_FAILED_CODE = "SIGNUP_PRUNE_FAILED";
const PRUNE_FAILED_STATUS = 503;

type PruneStore = PruneRequest["store"];

/** Written once for an organization whose job transaction did not read back its id: the prune's own lines name a step
 *  and a count, never why the step failed. */
interface ContextMismatchLine {
  readonly event: "rate-limit-prune-context-mismatch";
  readonly organizationId: OrganizationId;
  readonly failureCause: JobFailureCause;
}

/**
 * Nightly removal of counter rows whose window ended more than an hour before the server's own clock, triggered by
 * the cron declared in `vercel.json`, for every organization the directory lists, each under its own store and with its
 * own result. The instant is the clock read here and never a value the request carries, and the organizations are
 * never resolved from the request's host. A failed step in any organization is `503` with a code and one line, the
 * other organizations are still pruned, and what the steps before it removed stands; a night that lists no
 * organization is `503` too; the number answered is a lower bound. After the organizations the platform's own counter
 * is pruned with the same cutoffs, whatever they did and whatever it does to them: its failure is `503` with the same
 * code and one line, and its result is answered beside theirs. Last, the sign-up table's expired rows are pruned, whatever
 * the counters did: its failure is `503` with `SIGNUP_PRUNE_FAILED` and one line, and its result, with that code when it
 * failed, is answered in `signUps`. When the counters failed too, the top-level code stays the counters' own, as it was
 * before the sign-up step, so a monitor that matches on it keeps matching, and `signUps.errorCode` still names the
 * second failure.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  if (!isAuthorizedCronRequest(request.headers)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const jobStores = jobStoresOfOneRun();
  const outcome = await pruneEveryOrganization({
    directory: {
      listOrganizations: (filter) =>
        getOrganizationDirectory().listOrganizations(filter),
    },
    storeOf: jobStores.storeOf,
    instant: new Date(),
    report: writeLine,
    platform: {
      // Asked for inside each step, so a store that cannot be made fails the platform step and nothing else.
      store: {
        pruneExpired: (cutoff) =>
          getPlatformRateLimitStore().pruneExpired(cutoff),
      },
      report: writePlatformPruneLine,
    },
    signUps: {
      // Asked for inside the step, so a store that cannot be made fails the sign-up step and nothing else.
      store: { pruneExpired: () => getSignUpServices().signUps.pruneExpired() },
      report: writeSignUpLine,
    },
  });
  const refused = jobStores.organizationsRefused();
  for (const organizationId of refused) {
    writeLine({
      event: "rate-limit-prune-context-mismatch",
      organizationId,
      failureCause: "context-mismatch",
    });
  }
  return answerOf(outcome, refused);
}

/**
 * One store per organization for this run, each over its own job executor, so the executor that refuses a context stays
 * the one the rest of that organization's steps use. Kept in this call and never in the module: the next night's
 * organizations are listed afresh.
 */
function jobStoresOfOneRun(): {
  readonly storeOf: (organization: OrganizationId) => PruneStore;
  readonly organizationsRefused: () => readonly OrganizationId[];
} {
  const stores = new Map<OrganizationId, PruneStore>();
  const refused = new Set<OrganizationId>();
  const watched = (
    organization: OrganizationId,
    store: PruneStore,
  ): PruneStore => ({
    pruneExpired: (cutoff) =>
      noteRefusal(store.pruneExpired(cutoff), () => refused.add(organization)),
    totalsOfWindow: (window, figure) =>
      noteRefusal(store.totalsOfWindow(window, figure), () =>
        refused.add(organization),
      ),
  });
  return {
    storeOf(organization) {
      const existing = stores.get(organization);
      if (existing !== undefined) return existing;
      const created = watched(
        organization,
        new NeonRateLimitStore(openJobScopedExecutor(organization)),
      );
      stores.set(organization, created);
      return created;
    },
    organizationsRefused: () => [...refused],
  };
}

async function noteRefusal<Answer>(
  call: Promise<Answer>,
  noteRefused: () => void,
): Promise<Answer> {
  try {
    return await call;
  } catch (failure) {
    if (jobFailureCauseOf(failure) !== undefined) noteRefused();
    throw failure;
  }
}

function answerOf(
  outcome: EveryOrganizationPruneOutcome,
  refused: readonly OrganizationId[],
): NextResponse {
  const { removedAtLeast, platform } = outcome;
  const organizations = outcome.organizations.map((result) =>
    refused.includes(result.organizationId)
      ? { ...result, failureCause: "context-mismatch" }
      : result,
  );
  const signUps = signUpsAnswerOf(outcome.signUps);
  const errorCode = errorCodeOf(outcome);
  if (errorCode === undefined) {
    return NextResponse.json({
      status: "ok",
      removedAtLeast,
      organizations,
      platform,
      signUps,
    });
  }
  return NextResponse.json(
    {
      status: "failed",
      errorCode,
      removedAtLeast,
      organizations,
      platform,
      signUps,
    },
    { status: PRUNE_FAILED_STATUS },
  );
}

/** The counters' code when they failed, whether or not the sign-up step did, so the answer a monitor already matches on
 *  is unchanged; the sign-up code only when it alone failed; none when nothing failed. */
function errorCodeOf(
  outcome: EveryOrganizationPruneOutcome,
): string | undefined {
  if (outcome.status === "failed") return PRUNE_FAILED_CODE;
  if (outcome.signUps.status === "failed") return SIGNUP_PRUNE_FAILED_CODE;
  return undefined;
}

/** The sign-up result, with its own code when it failed, so both failures are in the body whichever code leads. */
function signUpsAnswerOf(
  signUps: EveryOrganizationPruneOutcome["signUps"],
): EveryOrganizationPruneOutcome["signUps"] & { errorCode?: string } {
  return signUps.status === "failed"
    ? { ...signUps, errorCode: SIGNUP_PRUNE_FAILED_CODE }
    : signUps;
}

/** A diagnostic that can fail must not replace what it reports, so a transport that throws is silent. */
function writeLine(line: OrganizationPruneLine | ContextMismatchLine): void {
  const write =
    line.event === "rate-limit-day-totals" ? console.info : console.error;
  try {
    write(PRUNE_LOG_LABEL, line);
  } catch {
    // Nothing is left to report a failed report with.
  }
}
