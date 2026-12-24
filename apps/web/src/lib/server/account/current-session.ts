import "server-only";

import type { Capability, Role } from "@lemnaria/configurator-domain";
import {
  SESSION_TOUCH_INTERVAL_SECONDS,
  type OrganizationId,
  type SessionAccount,
} from "@lemnaria/persistence";

import { reportAccountEvent } from "@/lib/server/account/account-log";
import { capabilitiesHeldBy } from "@/lib/server/account/require-capability";
import { IDLE_LIFETIME_SECONDS_BY_ROLE } from "@/lib/server/account/session-lifetimes";
import { getSessionStore } from "@/lib/server/account/session-store-instance";
import {
  readSessionCookie,
  type SessionCookieReader,
} from "@/lib/server/account/session-cookie";
import { sha256Hex } from "@/lib/server/sha256-hex";

// Who is asking (ADR 0172 decision 3). The inputs are the session cookie and the organization the request's host
// resolved: a session is read under that organization alone, so a cookie issued by another organization reads as
// anonymous here. The role, the address and the verification are the account's current ones, read on every request, so a
// demotion takes effect on the next one.

export interface SignedInSession {
  readonly kind: "signed-in";
  readonly accountId: string;
  readonly role: Role;
  readonly capabilities: readonly Capability[];
  readonly isEmailVerified: boolean;
  readonly email: string;
}

export type CurrentSession = { readonly kind: "anonymous" } | SignedInSession;

const ANONYMOUS_SESSION: CurrentSession = { kind: "anonymous" };

const MILLISECONDS_PER_SECOND = 1000;

/** The session a request names and when the store last saw it; `lastSeenAt` is absent for an anonymous reading. */
export interface SeenSession {
  readonly session: CurrentSession;
  readonly lastSeenAt: Date | undefined;
}

/**
 * Reads the session the request's cookie names. **It never writes**: a page render may call it, and a render can
 * neither set a cookie nor be allowed to move `last_seen_at`. A cookie that is absent, malformed, unknown, revoked or
 * expired reads as anonymous, and so does a read that fails: less access is the safe way to fail. A caller for which
 * anonymous is the *more* dangerous reading of a failure uses `readCurrentSessionOrThrow`.
 */
export async function readCurrentSession(
  organization: OrganizationId,
  cookies: SessionCookieReader,
): Promise<CurrentSession> {
  try {
    return await readCurrentSessionOrThrow(organization, cookies);
  } catch {
    reportAccountEvent({
      organizationId: organization,
      event: "session-read",
      outcome: "unavailable",
    });
    return ANONYMOUS_SESSION;
  }
}

/**
 * The same read, but a store that fails is thrown, not read as anonymous. For a caller that must not proceed on a
 * guess: ending every session of an account needs to know whose it is, and a signed-in page must not tell a person
 * their session expired because the store was down. The caller answers the throw.
 */
export async function readCurrentSessionOrThrow(
  organization: OrganizationId,
  cookies: SessionCookieReader,
): Promise<CurrentSession> {
  return (await readSeenSessionOrThrow(organization, cookies)).session;
}

/** `readCurrentSessionOrThrow` with the lookup's own last-seen time, which a caller that touches the session uses. */
export async function readSeenSessionOrThrow(
  organization: OrganizationId,
  cookies: SessionCookieReader,
): Promise<SeenSession> {
  const sessionValue = readSessionCookie(cookies);
  if (sessionValue === undefined) {
    return { session: ANONYMOUS_SESSION, lastSeenAt: undefined };
  }
  const lookup = await getSessionStore(organization).findLive({
    tokenHash: sha256Hex(sessionValue),
    idleLifetimeSeconds: IDLE_LIFETIME_SECONDS_BY_ROLE,
  });
  if (lookup.kind !== "live") {
    return { session: ANONYMOUS_SESSION, lastSeenAt: undefined };
  }
  return {
    session: signedInSessionOf(lookup.account),
    lastSeenAt: lookup.lastSeenAt,
  };
}

/**
 * Marks the session seen. **Route handlers only**: a Server Component calling this would make a render write. The store
 * applies `findLive`'s whole test (idle lifetime included) inside the write, so an idle-expired session is not revived
 * by being touched and no read precedes it. A failed touch is bookkeeping that failed, so it is logged and never fails
 * the request.
 *
 * A caller that has just read the session passes its `lastSeenAt`: the store writes only a session last seen more than
 * `SESSION_TOUCH_INTERVAL_SECONDS` ago, so one seen within it is not sent.
 */
export async function touchCurrentSession(
  organization: OrganizationId,
  cookies: SessionCookieReader,
  lastSeenAt?: Date,
): Promise<void> {
  const sessionValue = readSessionCookie(cookies);
  if (sessionValue === undefined) return;
  if (lastSeenAt !== undefined && isSeenWithinTouchInterval(lastSeenAt)) return;
  try {
    await getSessionStore(organization).touch({
      tokenHash: sha256Hex(sessionValue),
      idleLifetimeSeconds: IDLE_LIFETIME_SECONDS_BY_ROLE,
    });
  } catch {
    reportAccountEvent({
      organizationId: organization,
      event: "session-read",
      outcome: "unavailable",
    });
  }
}

/** False for an instant that is not a number, so that the store, which decides, is asked. */
function isSeenWithinTouchInterval(lastSeenAt: Date): boolean {
  const cutoffMs =
    Date.now() - SESSION_TOUCH_INTERVAL_SECONDS * MILLISECONDS_PER_SECOND;
  return lastSeenAt.getTime() >= cutoffMs;
}

function signedInSessionOf(account: SessionAccount): SignedInSession {
  return {
    kind: "signed-in",
    accountId: account.id,
    role: account.role,
    capabilities: capabilitiesHeldBy(account),
    isEmailVerified: account.isEmailVerified,
    email: account.email,
  };
}
