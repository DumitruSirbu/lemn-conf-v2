import { type NextRequest, type NextResponse } from "next/server";

import { answerUnavailableOnFailure } from "@/lib/server/account/account-request";
import { crossSiteResponse } from "@/lib/server/account/account-responses";
import { readRouteOrganization } from "@/lib/server/account/route-organization";
import { isCrossSiteRequest } from "@/lib/server/cross-site-request";
import { loadPresetImageForStaff } from "@/lib/server/staff/staff-presets";
import { staffHeadRefusedResponse } from "@/lib/server/staff/staff-responses";

// Pinned, not defaulted: the Postgres driver cannot run on Edge. Dynamic, since the answer is the cookie's.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

/**
 * One live preset's stored image for an administrator, a hidden preset's included (M13 P-18). It has the public image
 * route's headers except `Cache-Control`, which is `private, no-store`, and the same closed type check. It reads and
 * writes no audit row. The account's image bucket fails closed.
 */
export async function GET(
  request: NextRequest,
  { params }: RouteParams,
): Promise<NextResponse> {
  if (isCrossSiteRequest(request)) return crossSiteResponse();
  const requested = await readRouteOrganization("staff-preset-image");
  if (requested.kind === "refused") return requested.response;
  const { organization } = requested;
  const { id } = await params;
  return answerUnavailableOnFailure(
    { organization, event: "staff-preset-image" },
    () =>
      loadPresetImageForStaff({
        organization,
        cookies: request.cookies,
        headers: request.headers,
        presetId: id,
      }),
  );
}

/** Declared so the framework does not run `GET` for it: that would spend a bucket and read an image for a request that
 *  wants no body. */
export function HEAD(): NextResponse {
  return staffHeadRefusedResponse();
}
