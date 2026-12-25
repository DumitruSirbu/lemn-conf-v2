import {
  jobFailureCauseOf,
  NeonDailyAllowanceStore,
  openJobScopedExecutor,
} from "@lemnaria/persistence";
import type { JobFailureCause, OrganizationId } from "@lemnaria/persistence";
import { NextResponse, type NextRequest } from "next/server";

import { isAuthorizedCronRequest } from "@/lib/server/cron-auth";
import { pruneDailyAllowance } from "@/lib/server/entitlement/prune-daily-allowance";
import type {
  DailyAllowancePruneLine,
  DailyAllowancePruneOutcome,
  PruneDailyAllowanceRequest,
} from "@/lib/server/entitlement/prune-daily-allowance";
import { getOrganizationDirectory } from "@/lib/server/organization/organization-directory-instance";

// Talks to Postgres through the persistence package's driver; must not run on the Edge runtime.
export const runtime = "nodejs";
// Reads `request.headers` on every call and must never serve a cached/stale response.
export const dynamic = "force-dynamic";

/** Stable, so a status-only monitor and a log search find the same failure; never an exception's message. */
const PRUNE_FAILED_CODE = "DAILY_ALLOWANCE_PRUNE_FAILED";
const PRUNE_FAILED_STATUS = 503;

/** Grepped for in a platform log view, so it is one literal and not assembled. */
const PRUNE_LOG_LABEL = "[daily-allowance]";

type PruneStore = ReturnType<PruneDailyAllowanceRequest["storeOf"]>;

/** Written once for an organization whose job transaction did not read back its id. */
interface ContextMismatchLine {
  readonly event: "daily-allowance-prune-context-mismatch";
  readonly organizationId: OrganizationId;
  readonly failureCause: JobFailureCause;
}

/**
 * Nightly removal of usage rows older than the retention, called by the platform's cron, for every
 * consumer organization the directory lists, each under its own store and with its own result. The instant is the clock
 * read here and never a value the request carries, and the organizations are never resolved from the request's host. A
 * failed organization is `503` with a code and one line, the others are still pruned; a night that lists no consumer
 * organization is `503` too; the number answered is a lower bound.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  if (!isAuthorizedCronRequest(request.headers)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const jobStores = jobStoresOfOneRun();
  const outcome = await pruneDailyAllowance({
    directory: {
      listOrganizations: (filter) =>
        getOrganizationDirectory().listOrganizations(filter),
    },
    storeOf: jobStores.storeOf,
    instant: new Date(),
    report: writeLine,
  });
  const refused = jobStores.organizationsRefused();
  for (const organizationId of refused) {
    writeLine({
      event: "daily-allowance-prune-context-mismatch",
      organizationId,
      failureCause: "context-mismatch",
    });
  }
  return answerOf(outcome, refused);
}

/**
 * One store per organization, each over its own job executor, so the executor that refuses a context is the one that
 * organization's prune used. Kept in this call and never in the module.
 */
function jobStoresOfOneRun(): {
  readonly storeOf: (organization: OrganizationId) => PruneStore;
  readonly organizationsRefused: () => readonly OrganizationId[];
} {
  const refused = new Set<OrganizationId>();
  return {
    storeOf: (organization) =>
      watchedForRefusal(
        new NeonDailyAllowanceStore(openJobScopedExecutor(organization)),
        () => refused.add(organization),
      ),
    organizationsRefused: () => [...refused],
  };
}

function watchedForRefusal(
  store: PruneStore,
  noteRefused: () => void,
): PruneStore {
  return {
    pruneDaysBefore: async (firstKeptDay) => {
      try {
        return await store.pruneDaysBefore(firstKeptDay);
      } catch (failure) {
        if (jobFailureCauseOf(failure) !== undefined) noteRefused();
        throw failure;
      }
    },
  };
}

function answerOf(
  outcome: DailyAllowancePruneOutcome,
  refused: readonly OrganizationId[],
): NextResponse {
  const { removedAtLeast } = outcome;
  const organizations = outcome.organizations.map((result) =>
    refused.includes(result.organizationId)
      ? { ...result, failureCause: "context-mismatch" }
      : result,
  );
  if (outcome.status === "pruned") {
    return NextResponse.json({ status: "ok", removedAtLeast, organizations });
  }
  return NextResponse.json(
    {
      status: "failed",
      errorCode: PRUNE_FAILED_CODE,
      removedAtLeast,
      organizations,
    },
    { status: PRUNE_FAILED_STATUS },
  );
}

/** A diagnostic that can fail must not replace what it reports, so a transport that throws is silent. */
function writeLine(line: DailyAllowancePruneLine | ContextMismatchLine): void {
  try {
    console.error(PRUNE_LOG_LABEL, line);
  } catch {
    // Nothing is left to report a failed report with.
  }
}
