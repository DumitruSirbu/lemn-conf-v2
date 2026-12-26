import "server-only";

import { cookies } from "next/headers";
import { hasLocale } from "next-intl";
import { notFound, redirect, unstable_rethrow } from "next/navigation";

import type { Capability } from "@lemnaria/configurator-domain";
import type { OrganizationId } from "@lemnaria/persistence";

import type { LoginArrival } from "@/account/login-arrival";
import { routing, type AppLocale } from "@/i18n/routing";
import { reportAccountEvent } from "@/lib/server/account/account-log";
import {
  readCurrentSessionOrThrow,
  type CurrentSession,
  type SignedInSession,
} from "@/lib/server/account/current-session";
import { requireCapability } from "@/lib/server/account/require-capability";
import {
  carriesSessionCookie,
  type SessionCookieReader,
} from "@/lib/server/account/session-cookie";
import {
  UNRESOLVED_ORGANIZATION,
  type LoggedOrganization,
} from "@/lib/server/organization/log-organization";
import {
  OrganizationSuspendedError,
  resolveRequestOrganization,
} from "@/lib/server/organization/request-organization";

// The gate of every signed-in account page (M8B Lot 2 plan, U1; ADR 0172 decisions 3 and 7). A page asks it for the
// session and the capability it needs and gets the session or the one state it must draw, `forbidden` or
// `unavailable`. Anything else leaves by a redirect, so a page never renders for a person who is not signed in. It
// reads and never writes: a render sets no cookie, clears none and does not mark the session seen.

const SESSION_EXPIRED_ARRIVAL: LoginArrival = "session-expired";

export type SignedInPageRead =
  | {
      readonly kind: "signed-in";
      readonly session: SignedInSession;
      /** The organization the gate read the session under, for the page's own reads to use (ADR 0197 decision 6). */
      readonly organization: OrganizationId;
    }
  /** A live session whose account may not open this page. The page draws the 403 screen, never "session expired". */
  | { readonly kind: "forbidden" }
  /** The session store could not be read, so nobody can say whether the session is live. The page draws a notice
   *  and sends no one to sign in. */
  | { readonly kind: "unavailable" };

/**
 * Four answers, told by whether the request carried a session cookie and what the session store says of it:
 *
 * - **No session cookie at all** (never signed in, signed out, or the browser dropped it): the plain login page, with
 *   no reason, because nothing expired.
 * - **A cookie that names no live session** (revoked, idle- or absolutely expired, or malformed): the login page with
 *   `reason=session-expired`.
 * - **A store that cannot be read:** `unavailable`, logged. The read that throws is used so that an outage is never
 *   mistaken for an expired session. So is a host whose organization cannot be told (a misconfigured host source): it
 *   is an outage, not a session that expired.
 * - **A live session without the capability** (a staff role on a client page, or an unconfirmed address): `forbidden`.
 *
 * The locale is checked here, not trusted: one that is not the site's is a `404`. So is a host that maps to no
 * organization, before the session is read. The session is read under the organization the host resolves, so a cookie
 * another organization issued reads as no live session. The redirect throws the framework's own signal, so it is
 * never called inside a `try`.
 */
export async function readSignedInPage({
  locale,
  capability,
}: {
  locale: string;
  capability: Capability;
}): Promise<SignedInPageRead> {
  if (!hasLocale(routing.locales, locale)) notFound();
  const cookieStore = await cookies();
  const read = await sessionOrUndefined(cookieStore);
  if (read === undefined) return { kind: "unavailable" };
  const { session, organization } = read;
  if (session.kind === "anonymous") {
    return redirectToLogin(locale, carriesSessionCookie(cookieStore));
  }
  return requireCapability(session, capability).kind === "allowed"
    ? { kind: "signed-in", session, organization }
    : { kind: "forbidden" };
}

/**
 * The session the cookie names under the request's organization, or nothing when either could not be read. The
 * framework's own answers (a `404` for a host that maps to nothing) and a suspended organization are let through, not
 * read as an outage.
 */
async function sessionOrUndefined(
  cookieStore: SessionCookieReader,
): Promise<
  { session: CurrentSession; organization: OrganizationId } | undefined
> {
  let organizationId: LoggedOrganization = UNRESOLVED_ORGANIZATION;
  try {
    const { id: organization } = await resolveRequestOrganization();
    organizationId = organization;
    const session = await readCurrentSessionOrThrow(organization, cookieStore);
    return { session, organization };
  } catch (failure) {
    unstable_rethrow(failure);
    if (failure instanceof OrganizationSuspendedError) throw failure;
    reportAccountEvent({
      organizationId,
      event: "session-read",
      outcome: "unavailable",
    });
    return undefined;
  }
}

/** To the login page: with `reason=session-expired` when the request carried a session cookie, plain when it did not. */
export function redirectToLogin(
  locale: AppLocale,
  hadSessionCookie: boolean,
): never {
  const loginPath = `/${locale}/account/login`;
  return redirect(
    hadSessionCookie
      ? `${loginPath}?reason=${SESSION_EXPIRED_ARRIVAL}`
      : loginPath,
  );
}
