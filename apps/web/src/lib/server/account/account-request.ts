import "server-only";

import type { OrganizationId } from "@lemnaria/persistence";
import { unstable_rethrow } from "next/navigation";
import type { NextRequest, NextResponse } from "next/server";

import {
  reportAccountEvent,
  type AccountEvent,
} from "@/lib/server/account/account-log";
import {
  bodyTooLargeResponse,
  challengeFailedResponse,
  crossSiteResponse,
  invalidRequestResponse,
  notJsonResponse,
  unavailableResponse,
} from "@/lib/server/account/account-responses";
import { verifyTurnstile } from "@/lib/server/account/turnstile-verification";
import { isCrossSiteRequest } from "@/lib/server/cross-site-request";
import type { LoggedOrganization } from "@/lib/server/organization/log-organization";
import { readVisitorHost } from "@/lib/server/organization/organization-mail-identity";
import { organizationOfFailedRequest } from "@/lib/server/organization/organization-of-failed-request";
import { readUtf8BodyWithLimit } from "@/lib/server/read-body-with-limit";

// What every account `POST` does the same way (M8B plan section 5, common order). Steps 1 to 3 are `readGuardedBody`;
// the pieces after the route's block stage are the body's parse, the challenge and the failure answer.

/** The body's bound in bytes, counted as they are read: an account form is a few hundred. */
const ACCOUNT_BODY_MAX_BYTES = 8 * 1024;

const JSON_MEDIA_TYPE = "application/json";

export type AccountRequestBody = Readonly<Record<string, unknown>>;

/** The body's text, or the answer for a request that is refused before anything is judged or read further. */
export type GuardedBody =
  | { readonly kind: "body"; readonly text: string }
  | { readonly kind: "refused"; readonly response: NextResponse };

/**
 * Steps 1 to 3: the cross-site check first, so nothing is read for a request from another site; then the media type;
 * then the body, to its bound. Nothing is counted and nothing is set.
 */
export async function readGuardedBody(
  request: NextRequest,
  maxBytes: number = ACCOUNT_BODY_MAX_BYTES,
): Promise<GuardedBody> {
  if (isCrossSiteRequest(request)) return refused(crossSiteResponse());
  if (!isJsonRequest(request)) return refused(notJsonResponse());
  const body = await readUtf8BodyWithLimit(request.body, maxBytes);
  if (body.ok) return { kind: "body", text: body.value };
  return refused(
    body.failure === "too-large"
      ? bodyTooLargeResponse()
      : invalidRequestResponse(),
  );
}

/** The body as a plain object, or `undefined` for text that is not JSON or not an object. */
export function parseJsonObject(text: string): AccountRequestBody | undefined {
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === "object" &&
      parsed !== null &&
      !Array.isArray(parsed)
      ? (parsed as AccountRequestBody)
      : undefined;
  } catch {
    return undefined;
  }
}

/** The body's own member of that name when it is text, otherwise `undefined`: an inherited name is not a member. */
export function textMemberOf(
  body: AccountRequestBody,
  name: string,
): string | undefined {
  if (!Object.hasOwn(body, name)) return undefined;
  const value = body[name];
  return typeof value === "string" ? value : undefined;
}

/**
 * Step 5: the answer that stops a request whose challenge was not passed, or nothing when it may go on. A token that
 * is absent, empty or not text is a failed challenge (`403`) and is never excused, so leaving the token out cannot
 * skip the check. A challenge that cannot be judged (`not-configured`: a gap in the deployment, or an organization whose
 * own host is unusable or could not be read) is `503`. A Cloudflare that cannot be
 * reached while a token was presented (`unreachable`) lets the request go on, as if the challenge had passed (the
 * owner's ruling of 2026-10-18, ADR 0172 Amendment E, item 5): `verifyTurnstile` has logged the outage, and the caller's block
 * and subject limiters still run in full as the compensating control. The host siteverify must report is the
 * organization's own (`readVisitorHost`, from its rows, never from the request). An organization that uses the
 * deployment's origin, as Lemnaria does, or whose settings cannot be read, is judged by the public origin's host.
 */
export async function refusalOfChallenge({
  organization,
  body,
  expectedAction,
}: {
  organization: OrganizationId;
  body: AccountRequestBody;
  expectedAction: string;
}): Promise<NextResponse | undefined> {
  const outcome = await verifyTurnstile({
    scope: organization,
    expectedHost: () => readVisitorHost(organization),
    token: textMemberOf(body, "turnstileToken") ?? "",
    expectedAction,
  });
  switch (outcome) {
    case "passed":
    case "unreachable":
      return undefined;
    case "failed":
      return challengeFailedResponse();
    case "not-configured":
      return unavailableResponse();
  }
}

/**
 * Runs the request's work, and answers `503` if it throws. The thrown value is dropped: a driver error can quote an
 * address, and the line written down names the event and the outcome alone. Nothing is rethrown, so the framework's
 * own log never holds it either.
 */
export async function answerUnavailableOnFailure(
  {
    organization,
    event,
  }: { organization: OrganizationId; event: AccountEvent },
  work: () => Promise<NextResponse>,
): Promise<NextResponse> {
  return answerFailureOf(event, () => Promise.resolve(organization), work);
}

/**
 * `answerUnavailableOnFailure` for a route that holds no organization: its handler resolves one inside its own
 * admission, so none is in scope where the failure lands. The organization is read from the request **only when the
 * `503` line is about to be written**, never before the work, so the order of the route's own steps is unchanged. It
 * names the organization the request's host names at that moment, which is usually the one the handler ran under but
 * can differ if the host directory changed in between (it is cached, and a remap or a suspension takes effect on
 * expiry). A resolution that itself fails writes `UNRESOLVED_ORGANIZATION`: the line is then written because the
 * organization could not be told. A framework control-flow throw from the work (`notFound`, a redirect)
 * passes through exactly as it does for `answerUnavailableOnFailure`.
 */
export async function answerUnavailableOnFailureOfRequest(
  event: AccountEvent,
  work: () => Promise<NextResponse>,
): Promise<NextResponse> {
  return answerFailureOf(event, organizationOfFailedRequest, work);
}

async function answerFailureOf(
  event: AccountEvent,
  organizationOf: () => Promise<LoggedOrganization>,
  work: () => Promise<NextResponse>,
): Promise<NextResponse> {
  try {
    return await work();
  } catch (failure) {
    unstable_rethrow(failure);
    reportAccountEvent({
      organizationId: await organizationOf(),
      event,
      outcome: "unavailable",
    });
    return unavailableResponse();
  }
}

function refused(response: NextResponse): GuardedBody {
  return { kind: "refused", response };
}

/** The media type alone decides, whatever parameters follow it and in whatever case it is written. */
function isJsonRequest(request: NextRequest): boolean {
  const [mediaType = ""] = (request.headers.get("content-type") ?? "").split(
    ";",
  );
  return mediaType.trim().toLowerCase() === JSON_MEDIA_TYPE;
}
