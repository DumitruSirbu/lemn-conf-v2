import {
  jobFailureCauseOf,
  NeonRateLimitStore,
  openJobScopedExecutor,
} from "@lemnaria/persistence";
import type { JobFailureCause, OrganizationId } from "@lemnaria/persistence";
import { NextResponse, type NextRequest } from "next/server";

import { isAuthorizedCronRequest } from "@/lib/server/cron-auth";
import { getOrganizationDirectory } from "@/lib/server/organization/organization-directory-instance";
import { getPlatformRateLimitStore } from "@/lib/server/rate-limit/platform-rate-limit-store-instance";
import {
  pruneEveryOrganization,
  type EveryOrganizationPruneOutcome,
  type OrganizationPruneLine,
  type PlatformPruneLine,
  type PruneOutcome,
  type PruneRequest,
} from "@/lib/server/rate-limit/prune-rate-limits";

// Talks to Postgres through the persistence package's driver; must not run on the Edge runtime.
export const runtime = "nodejs";
// Reads `request.headers` on every call and must never serve a cached/stale response.
export const dynamic = "force-dynamic";

/** Stable, so a status-only monitor and a log search find the same failure; never an exception's message. */
const PRUNE_FAILED_CODE = "RATE_LIMIT_PRUNE_FAILED";
const PRUNE_FAILED_STATUS = 503;

/** Grepped for in a platform log view, so it is one literal and not assembled. */
const PRUNE_LOG_LABEL = "[rate-limit]";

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
 * code and one line, and its result is answered beside theirs.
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
      report: writeLine,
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
  const { removedAtLeast } = outcome;
  const platform = platformAnswerOf(outcome);
  const organizations = outcome.organizations.map((result) =>
    refused.includes(result.organizationId)
      ? { ...result, failureCause: "context-mismatch" }
      : result,
  );
  if (outcome.status === "pruned") {
    return NextResponse.json({
      status: "ok",
      removedAtLeast,
      organizations,
      ...platform,
    });
  }
  return NextResponse.json(
    {
      status: "failed",
      errorCode: PRUNE_FAILED_CODE,
      removedAtLeast,
      organizations,
      ...platform,
    },
    { status: PRUNE_FAILED_STATUS },
  );
}

/**
 * The platform step's result, beside the organizations', only when it has news: it removed something or it failed. A
 * night whose platform step ran clean and removed nothing answers as it did before the step existed, so a monitor that
 * reads the body sees no new member on an ordinary night.
 */
function platformAnswerOf(
  outcome: EveryOrganizationPruneOutcome,
): { readonly platform: PruneOutcome } | Record<string, never> {
  const { platform } = outcome;
  const hasNews =
    platform !== undefined &&
    (platform.status === "failed" || platform.removedAtLeast > 0);
  return hasNews ? { platform } : {};
}

/** A diagnostic that can fail must not replace what it reports, so a transport that throws is silent. */
function writeLine(
  line: OrganizationPruneLine | ContextMismatchLine | PlatformPruneLine,
): void {
  const write =
    line.event === "rate-limit-day-totals" ? console.info : console.error;
  try {
    write(PRUNE_LOG_LABEL, line);
  } catch {
    // Nothing is left to report a failed report with.
  }
}
