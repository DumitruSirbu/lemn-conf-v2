import { type NextRequest, type NextResponse } from "next/server";

import { answerUnavailableOnFailure } from "@/lib/server/account/account-request";
import { crossSiteResponse } from "@/lib/server/account/account-responses";
import { readRouteOrganization } from "@/lib/server/account/route-organization";
import { isCrossSiteRequest } from "@/lib/server/cross-site-request";
import {
  STAFF_PRESET_WORKING_COPY_EVENT,
  startWorkingCopyAsStaff,
} from "@/lib/server/staff/staff-preset-working-copy";
import { staffHeadRefusedResponse } from "@/lib/server/staff/staff-responses";

// Pinned, not defaulted: the Postgres driver cannot run on Edge. Dynamic, since the answer is the cookie's.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

/** Starts a private working copy of one live preset; the cross-site guard runs before anything is read. */
export async function POST(
  request: NextRequest,
  { params }: RouteParams,
): Promise<NextResponse> {
  if (isCrossSiteRequest(request)) return crossSiteResponse();
  const requested = await readRouteOrganization(
    STAFF_PRESET_WORKING_COPY_EVENT,
  );
  if (requested.kind === "refused") return requested.response;
  const { organization, organizationKind } = requested;
  const { id } = await params;
  return answerUnavailableOnFailure(
    { organization, event: STAFF_PRESET_WORKING_COPY_EVENT },
    () =>
      startWorkingCopyAsStaff({
        organization,
        organizationKind,
        request,
        presetId: id,
      }),
  );
}

/** Declared so a `HEAD` is answered here, with the methods the route supports, and never reaches the handler. */
export function HEAD(): NextResponse {
  return staffHeadRefusedResponse("POST");
}
