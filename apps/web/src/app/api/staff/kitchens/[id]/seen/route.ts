import { type NextRequest, type NextResponse } from "next/server";

import {
  answerUnavailableOnFailure,
  readGuardedBody,
} from "@/lib/server/account/account-request";
import { crossSiteResponse } from "@/lib/server/account/account-responses";
import { readRouteOrganization } from "@/lib/server/account/route-organization";
import { isCrossSiteRequest } from "@/lib/server/cross-site-request";
import {
  STAFF_SEEN_EVENT,
  markKitchenSeenAsStaff,
} from "@/lib/server/staff/staff-kitchen-seen";

// Pinned, not defaulted: the Postgres driver cannot run on Edge. Dynamic, since the answer is the cookie's.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

/**
 * Marks a kitchen seen at the revision the page displayed (ADR 0178 A-12). Steps 1 and 2 of the common order are the
 * route's: origin, media type and bounded body. `markKitchenSeenAsStaff` owns the rest, and a mark is committed with its
 * audit row or not at all. A `POST` because it records an observation that is not the whole state of the resource.
 *
 * The organization of the host is read right after the origin check and before the body, so a host that resolves to
 * nothing reads nothing: the framework's `404`, or the route's own `503` when the host cannot be resolved.
 */
export async function POST(
  request: NextRequest,
  { params }: RouteParams,
): Promise<NextResponse> {
  if (isCrossSiteRequest(request)) return crossSiteResponse();
  const requested = await readRouteOrganization(STAFF_SEEN_EVENT);
  if (requested.kind === "refused") return requested.response;
  const { organization } = requested;
  const body = await readGuardedBody(request);
  if (body.kind === "refused") return body.response;
  const { id } = await params;
  return answerUnavailableOnFailure(
    { organization, event: STAFF_SEEN_EVENT },
    () =>
      markKitchenSeenAsStaff({
        organization,
        cookies: request.cookies,
        designId: id,
        bodyText: body.text,
      }),
  );
}
