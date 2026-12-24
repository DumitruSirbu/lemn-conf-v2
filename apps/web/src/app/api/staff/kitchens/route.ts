import { type NextRequest, type NextResponse } from "next/server";

import { answerUnavailableOnFailure } from "@/lib/server/account/account-request";
import { crossSiteResponse } from "@/lib/server/account/account-responses";
import { readRouteOrganization } from "@/lib/server/account/route-organization";
import { isCrossSiteRequest } from "@/lib/server/cross-site-request";
import { listKitchensForStaff } from "@/lib/server/staff/staff-kitchens";
import { staffHeadRefusedResponse } from "@/lib/server/staff/staff-responses";

// Pinned, not defaulted: the Postgres driver cannot run on Edge. Dynamic, since the answer is the cookie's.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * One page of every client's kitchens, for staff (ADR 0173). It changes no kitchen. Each page is sent only after its
 * audit row has committed, and the account's page bucket fails closed. A store that cannot be read is `503`, never
 * `401`.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  if (isCrossSiteRequest(request)) return crossSiteResponse();
  const requested = await readRouteOrganization("staff-kitchens");
  if (requested.kind === "refused") return requested.response;
  const { organization } = requested;
  return answerUnavailableOnFailure(
    { organization, event: "staff-kitchens" },
    () =>
      listKitchensForStaff({
        organization,
        request,
        searchParams: request.nextUrl.searchParams,
      }),
  );
}

/** Declared so the framework does not run `GET` for it: that would read clients, write an audit row and spend a bucket
 *  for a request that wants no body. */
export function HEAD(): NextResponse {
  return staffHeadRefusedResponse();
}
