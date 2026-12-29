import "server-only";

import { cookies } from "next/headers";
import { hasLocale } from "next-intl";
import { notFound, redirect, unstable_rethrow } from "next/navigation";

import type { Capability } from "@lemnaria/configurator-domain";
import type { OrganizationId, OrganizationKind } from "@lemnaria/persistence";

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
      readonly organizationKind: OrganizationKind;
    }
  /** A live session whose account may not open this page. The page draws the 403 screen, never "session expired". */
  | { readonly kind: "forbidden" }
  /** The session store could not be read, so nobody can say whether the session is live. The page draws a notice
   *  and sends no one to sign in. */
  | { readonly kind: "unavailable" };

/** Whether an organization of this kind has the page at all. */
type PageOfKind = (kind: OrganizationKind) => boolean;

interface SessionRead {
  readonly session: CurrentSession;
  readonly organization: OrganizationId;
  readonly organizationKind: OrganizationKind;
}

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
 * another organization issued reads as no live session. A page the organization's kind does not have (`hasPage`) is a
 * `404` for every caller, decided before the session is read. The redirect throws the framework's own signal, so it is
 * never called inside a `try`.
 */
export async function readSignedInPage({
  locale,
  capability,
  hasPage,
}: {
  locale: string;
  capability: Capability;
  hasPage?: PageOfKind | undefined;
}): Promise<SignedInPageRead> {
  if (!hasLocale(routing.locales, locale)) notFound();
  const cookieStore = await cookies();
  const read = await sessionOrUndefined(cookieStore, hasPage);
  if (read === undefined) return { kind: "unavailable" };
  const { session, organization, organizationKind } = read;
  if (session.kind === "anonymous") {
    return redirectToLogin(locale, carriesSessionCookie(cookieStore));
  }
  return requireCapability(session, capability).kind === "allowed"
    ? { kind: "signed-in", session, organization, organizationKind }
    : { kind: "forbidden" };
}

/**
 * The session the cookie names under the request's organization, or nothing when either could not be read. The
 * framework's own answers (a `404` for a host that maps to nothing) and a suspended organization are let through, not
 * read as an outage.
 */
async function sessionOrUndefined(
  cookieStore: SessionCookieReader,
  hasPage: PageOfKind | undefined,
): Promise<SessionRead | undefined> {
  let organizationId: LoggedOrganization = UNRESOLVED_ORGANIZATION;
  try {
    const { id: organization, kind } = await resolveRequestOrganization();
    organizationId = organization;
    if (hasPage?.(kind) === false) notFound();
    const session = await readCurrentSessionOrThrow(organization, cookieStore);
    return { session, organization, organizationKind: kind };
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
