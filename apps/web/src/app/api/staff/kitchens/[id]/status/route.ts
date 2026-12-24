import { type NextRequest, type NextResponse } from "next/server";

import {
  answerUnavailableOnFailure,
  readGuardedBody,
} from "@/lib/server/account/account-request";
import { crossSiteResponse } from "@/lib/server/account/account-responses";
import { readRouteOrganization } from "@/lib/server/account/route-organization";
import { isCrossSiteRequest } from "@/lib/server/cross-site-request";
import {
  STAFF_WRITE_EVENTS,
  setStatusAsStaff,
} from "@/lib/server/staff/staff-kitchen-actions";

// Pinned, not defaulted: the Postgres driver cannot run on Edge. Dynamic, since the answer is the cookie's.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

/**
 * Sets the status of a sent kitchen's request, for staff (ADR 0173). Steps 1 and 2 of the common
 * order are the route's: origin, media type and bounded body. `setStatusAsStaff` owns the rest, and a changed status is
 * committed with its audit row or not at all. A `PUT` because the request carries the whole status and a repeat of it
 * changes nothing.
 *
 * The organization of the host is read right after the origin check and before the body, so a host that resolves to
 * nothing reads nothing: the framework's `404`, or the route's own `503` when the host cannot be resolved.
 */
export async function PUT(
  request: NextRequest,
  { params }: RouteParams,
): Promise<NextResponse> {
  if (isCrossSiteRequest(request)) return crossSiteResponse();
  const requested = await readRouteOrganization(STAFF_WRITE_EVENTS.status);
  if (requested.kind === "refused") return requested.response;
  const { organization } = requested;
  const body = await readGuardedBody(request);
  if (body.kind === "refused") return body.response;
  const { id } = await params;
  return answerUnavailableOnFailure(
    { organization, event: STAFF_WRITE_EVENTS.status },
    () =>
      setStatusAsStaff({
        organization,
        cookies: request.cookies,
        designId: id,
        bodyText: body.text,
      }),
  );
}
