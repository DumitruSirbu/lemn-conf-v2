import { type NextRequest, type NextResponse } from "next/server";

import {
  answerUnavailableOnFailure,
  readGuardedBody,
} from "@/lib/server/account/account-request";
import { readRouteOrganization } from "@/lib/server/account/route-organization";
import {
  STAFF_PRESET_WRITE_EVENTS,
  setPresetVisibilityAsStaff,
} from "@/lib/server/staff/staff-preset-writes";
import { staffHeadRefusedResponse } from "@/lib/server/staff/staff-responses";

// Pinned, not defaulted: the Postgres driver cannot run on Edge. Dynamic, since the answer is the cookie's.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

/**
 * Hides or shows one live preset, for an administrator (M13 P-3). The route's part is the origin, the JSON media type
 * and the bounded body; `setPresetVisibilityAsStaff` owns the rest, and a changed status is committed with its audit
 * row or not at all. A `POST` because the request names the status it wants and a repeat of it changes nothing.
 */
export async function POST(
  request: NextRequest,
  { params }: RouteParams,
): Promise<NextResponse> {
  const body = await readGuardedBody(request);
  if (body.kind === "refused") return body.response;
  const requested = await readRouteOrganization(
    STAFF_PRESET_WRITE_EVENTS.visibility,
  );
  if (requested.kind === "refused") return requested.response;
  const { organization } = requested;
  const { id } = await params;
  return answerUnavailableOnFailure(
    { organization, event: STAFF_PRESET_WRITE_EVENTS.visibility },
    () =>
      setPresetVisibilityAsStaff({
        organization,
        cookies: request.cookies,
        headers: request.headers,
        presetId: id,
        bodyText: body.text,
      }),
  );
}

/** Declared so a `HEAD` is answered here, with the methods the route supports, and never reaches the handler. */
export function HEAD(): NextResponse {
  return staffHeadRefusedResponse("POST");
}
