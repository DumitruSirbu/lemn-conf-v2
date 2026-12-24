import type { OrganizationId } from "@lemnaria/persistence";
import { type NextRequest, type NextResponse } from "next/server";

import { reportAccountEvent } from "@/lib/server/account/account-log";
import { answerUnavailableOnFailure } from "@/lib/server/account/account-request";
import {
  answerOfJudgement,
  claimableResponse,
  claimedResponse,
  crossSiteResponse,
  forbiddenResponse,
  unauthenticatedResponse,
} from "@/lib/server/account/account-responses";
import {
  claimableVisitorHashOf,
  countClaimableDesigns,
} from "@/lib/server/account/claimable-designs";
import {
  readCurrentSession,
  type SignedInSession,
} from "@/lib/server/account/current-session";
import { getDesignClaimRepository } from "@/lib/server/account/design-claim-instance";
import {
  requireCapability,
  type CapabilityRefusal,
} from "@/lib/server/account/require-capability";
import { readRouteOrganization } from "@/lib/server/account/route-organization";
import { isCrossSiteRequest } from "@/lib/server/cross-site-request";
import { judgeAccountSubject } from "@/lib/server/rate-limit/judge-account-request";

// Pinned, not defaulted: the Postgres driver cannot run on Edge. Dynamic, since the answer is the cookies'.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_DESIGNS = 0;

/** The session that may claim, or the answer for a request that may not. */
type ClaimingSession =
  | {
      readonly kind: "may-claim";
      readonly organization: OrganizationId;
      readonly session: SignedInSession;
    }
  | { readonly kind: "refused"; readonly response: NextResponse };

/**
 * How many designs the signed-in account could claim from this browser (M8B plan, flow 8). It changes nothing, so the
 * client can ask before it asks the person. The account is the server's own session; the designs are the visitor
 * cookie's. Without a well-formed visitor cookie the answer is none.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const claiming = await sessionThatMayClaim(request);
  if (claiming.kind === "refused") return claiming.response;
  const { organization, session } = claiming;
  return answerUnavailableOnFailure(
    { organization, event: "claim" },
    async () =>
      claimableResponse(
        await countClaimableDesigns({
          organization,
          holder: session,
          cookies: request.cookies,
        }),
      ),
  );
}

/**
 * The claim itself, made only on this `POST`: it is the client's confirmation, and nothing else claims. It has no body
 * to read, so the cross-site check stands in for the body checks. The account is the session's and no request member
 * can name another; the update gives the browser's unclaimed designs to it and leaves the browser's own access as it
 * was.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const claiming = await sessionThatMayClaim(request);
  if (claiming.kind === "refused") return claiming.response;
  const { organization, session } = claiming;
  return answerUnavailableOnFailure({ organization, event: "claim" }, () =>
    claimForSession({ organization, session, request }),
  );
}

/** Steps 1 and 3 of the common order: the cross-site check first, so nothing is read for a request from another site,
 *  then the organization of the request's host (a host that tells none is the `503`, before any session is read), then
 *  the session under it and its capability: only a client holds `design.edit.own`, so a staff account is answered `403`.
 *  A session that cannot be read is anonymous, which is the less-access reading. */
async function sessionThatMayClaim(
  request: NextRequest,
): Promise<ClaimingSession> {
  if (isCrossSiteRequest(request)) return refused(crossSiteResponse());
  const requested = await readRouteOrganization("claim");
  if (requested.kind === "refused") return refused(requested.response);
  const { organization } = requested;
  const session = await readCurrentSession(organization, request.cookies);
  const check = requireCapability(session, "design.edit.own");
  if (check.kind === "refused")
    return refusedForCapability(organization, check.refusal);
  if (session.kind !== "signed-in")
    return refusedForCapability(organization, "unauthenticated");
  return { kind: "may-claim", organization, session };
}

async function claimForSession({
  organization,
  session,
  request,
}: {
  organization: OrganizationId;
  session: SignedInSession;
  request: NextRequest;
}): Promise<NextResponse> {
  const visitorHash = claimableVisitorHashOf({
    holder: session,
    cookies: request.cookies,
  });
  if (visitorHash === undefined) return claimedResponse(NO_DESIGNS);
  const limited = answerOfJudgement(
    await judgeAccountSubject({
      organization,
      purpose: "claim",
      headers: request.headers,
      accountId: session.accountId,
    }),
  );
  if (limited !== undefined) return limited;
  const claimed = await getDesignClaimRepository(
    organization,
  ).claimVisitorDesigns({
    visitorHash,
    accountId: session.accountId,
  });
  reportAccountEvent({
    organizationId: organization,
    event: "claim",
    outcome: "succeeded",
  });
  return claimedResponse(claimed.length);
}

function refusedForCapability(
  organization: OrganizationId,
  refusal: CapabilityRefusal,
): ClaimingSession {
  reportAccountEvent({
    organizationId: organization,
    event: "claim",
    outcome: "refused",
  });
  return refused(
    refusal === "forbidden" ? forbiddenResponse() : unauthenticatedResponse(),
  );
}

function refused(response: NextResponse): ClaimingSession {
  return { kind: "refused", response };
}
