import { type NextRequest, type NextResponse } from "next/server";

import {
  answerUnavailableOnFailure,
  readGuardedBody,
} from "@/lib/server/account/account-request";
import { crossSiteResponse } from "@/lib/server/account/account-responses";
import { sessionThatMayManageOwnAccount } from "@/lib/server/account/own-account-session";
import { readRouteOrganization } from "@/lib/server/account/route-organization";
import {
  readOwnProfile,
  saveOwnProfile,
} from "@/lib/server/account/update-profile";
import { isCrossSiteRequest } from "@/lib/server/cross-site-request";
import { refusalOfNetworkReadBlockUnlessExempt } from "@/lib/server/rate-limit/limits-unless-exempt";

// Pinned, not defaulted: the Postgres driver cannot run on Edge. Dynamic, since the answer is the cookies'.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The signed-in account's own optional details (M8B Lot 2, E6). It changes nothing. The cross-site check comes first,
 * then the read limit (a refusal is the same for everyone, and an exempt staff session is neither judged nor counted,
 * ADR 0187), then the session and `account.manage.own`. Only the person's own name, address and phone leave,
 * `no-store`.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  if (isCrossSiteRequest(request)) return crossSiteResponse();
  const requested = await readRouteOrganization("profile");
  if (requested.kind === "refused") return requested.response;
  const { organization } = requested;
  const limited = await refusalOfNetworkReadBlockUnlessExempt(
    organization,
    request,
  );
  if (limited !== undefined) return limited;
  return answerUnavailableOnFailure(
    { organization, event: "profile" },
    async () => {
      const own = await sessionThatMayManageOwnAccount({
        organization,
        cookies: request.cookies,
        event: "profile",
      });
      return own.kind === "refused"
        ? own.response
        : readOwnProfile({ organization, session: own.session });
    },
  );
}

/**
 * Saving the optional details (M8B Lot 2, E6). Steps 1 to 4 of the common order are the route's: origin, media type,
 * bounded body, then the session and its capability. No challenge: a live session is the proof. `saveOwnProfile`
 * owns the rest.
 */
export async function PATCH(request: NextRequest): Promise<NextResponse> {
  const body = await readGuardedBody(request);
  if (body.kind === "refused") return body.response;
  const requested = await readRouteOrganization("profile");
  if (requested.kind === "refused") return requested.response;
  const { organization } = requested;
  return answerUnavailableOnFailure(
    { organization, event: "profile" },
    async () => {
      const own = await sessionThatMayManageOwnAccount({
        organization,
        cookies: request.cookies,
        event: "profile",
      });
      if (own.kind === "refused") return own.response;
      return saveOwnProfile({
        organization,
        session: own.session,
        bodyText: body.text,
        request,
      });
    },
  );
}
