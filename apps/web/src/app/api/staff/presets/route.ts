import { type NextRequest, type NextResponse } from "next/server";

import { answerUnavailableOnFailure } from "@/lib/server/account/account-request";
import { crossSiteResponse } from "@/lib/server/account/account-responses";
import { readRouteOrganization } from "@/lib/server/account/route-organization";
import { isCrossSiteRequest } from "@/lib/server/cross-site-request";
import { listPresetsForStaff } from "@/lib/server/staff/staff-presets";
import { staffHeadRefusedResponse } from "@/lib/server/staff/staff-responses";

// Pinned, not defaulted: the Postgres driver cannot run on Edge. Dynamic, since the answer is the cookie's.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Every live preset, published or hidden, in Step 1's order, for an administrator (M13 P-5, P-10). It reads and writes
 * no audit row. The account's list bucket fails closed. A library past the list's ceiling, or a store that cannot be
 * read, is `503`, never `401`.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  if (isCrossSiteRequest(request)) return crossSiteResponse();
  const requested = await readRouteOrganization("staff-presets");
  if (requested.kind === "refused") return requested.response;
  const { organization } = requested;
  return answerUnavailableOnFailure(
    { organization, event: "staff-presets" },
    () =>
      listPresetsForStaff({
        organization,
        cookies: request.cookies,
        headers: request.headers,
      }),
  );
}

/** Declared so the framework does not run `GET` for it: that would spend a bucket and read the library for a request
 *  that wants no body. */
export function HEAD(): NextResponse {
  return staffHeadRefusedResponse();
}
