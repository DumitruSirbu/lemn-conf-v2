import "server-only";

import type { OrganizationId } from "@lemnaria/persistence";

import { reportAccountEvent } from "@/lib/server/account/account-log";
import { isCapabilityHeld } from "@/lib/server/account/require-capability";
import {
  readSessionCookie,
  type SessionCookieReader,
} from "@/lib/server/account/session-cookie";
import { IDLE_LIFETIME_SECONDS_BY_ROLE } from "@/lib/server/account/session-lifetimes";
import { getSessionStore } from "@/lib/server/account/session-store-instance";
import { claimFirstLine } from "@/lib/server/organization/log-organization";
import { sha256Hex } from "@/lib/server/sha256-hex";

/** Below the guarded limiter's own bounds (300 ms for a read, 3,000 ms for a write). The ask can still add up to this
 *  much wait to a request, before the limiter's own wait: the wait is bounded here, not removed (ADR 0187 decision 3). */
export const LIMIT_EXEMPTION_DEADLINE_MS = 250;

/** What a lapsed deadline rejects with, so the signal's reason and the race's rejection are one error. */
class LimitExemptionDeadlineError extends Error {
  constructor() {
    super("The limit exemption lookup did not finish within its deadline.");
    this.name = "LimitExemptionDeadlineError";
  }
}

/**
 * Whether this request is exempt from the customer limits (ADR 0187): a live session, a confirmed address and a role
 * holding `rate-limit.exempt`. The inputs are the session cookie and the organization of the host that received the
 * request; nothing in a header, a query, a body or a design document is read. The session is looked up under that
 * organization alone, so a staff session of another organization is anonymous here and is counted (ADR 0187,
 * amendment 2026-12-12).
 *
 * **It fails toward limiting and never throws.** No cookie, a malformed one, no live session, an unconfirmed address, a
 * role without the capability, a store that throws and a lookup that outlives its deadline all answer `false`, and the
 * request is then judged by the limiter. It reads the session itself, through the store's no-retry lookup, so it may
 * run **before** the limiter. A route's own session read is separate: a lapsed deadline here never changes who owns
 * what, or what the request may see.
 *
 * A request that carries no well-formed session cookie performs no lookup. A failure is logged once per process for
 * each cause, never once per request: one flood must not buy a log write for each request.
 */
export async function limitExemptionOf(
  organization: OrganizationId,
  cookies: SessionCookieReader,
): Promise<boolean> {
  try {
    const sessionValue = readSessionCookie(cookies);
    if (sessionValue === undefined) return false;
    return await isExemptWithinDeadline(organization, sessionValue);
  } catch (failure) {
    reportUnavailableOnce(organization, failure);
    return false;
  }
}

type UnavailableCause = "deadline-passed" | "lookup-failed";

const causesReported = new Set<string>();

function reportUnavailableOnce(
  organization: OrganizationId,
  failure: unknown,
): void {
  const cause: UnavailableCause =
    failure instanceof LimitExemptionDeadlineError
      ? "deadline-passed"
      : "lookup-failed";
  if (!claimFirstLine(causesReported, organization, cause)) return;
  reportAccountEvent({
    organizationId: organization,
    event: "session-read",
    outcome: "unavailable",
  });
}

/** Forgets which causes were reported, as a fresh process would. For tests only; the application never calls it. */
export function resetLimitExemptionReportsForTests(): void {
  causesReported.clear();
}

async function isExemptWithinDeadline(
  organization: OrganizationId,
  sessionValue: string,
): Promise<boolean> {
  const lookup = await withinDeadline((signal) =>
    getSessionStore(organization).findLiveWithoutRetry(
      {
        tokenHash: sha256Hex(sessionValue),
        idleLifetimeSeconds: IDLE_LIFETIME_SECONDS_BY_ROLE,
      },
      signal,
    ),
  );
  return (
    lookup.kind === "live" &&
    isCapabilityHeld(lookup.account, "rate-limit.exempt")
  );
}

/** Runs `start` with a signal that aborts at the deadline; past it this rejects, whatever `start` is waiting on. */
async function withinDeadline<Result>(
  start: (signal: AbortSignal) => Promise<Result>,
): Promise<Result> {
  const cancelled = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const lapsed = new LimitExemptionDeadlineError();
      cancelled.abort(lapsed);
      reject(lapsed);
    }, LIMIT_EXEMPTION_DEADLINE_MS);
  });
  try {
    return await Promise.race([start(cancelled.signal), deadline]);
  } finally {
    clearTimeout(timer);
  }
}
