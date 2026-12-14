import { type NextRequest, type NextResponse } from "next/server";

import {
  answerUnavailableOnFailureOfRequest,
  readGuardedBody,
} from "@/lib/server/account/account-request";
import { staffHeadRefusedResponse } from "@/lib/server/staff/staff-responses";
import {
  TRANSLATION_EVENTS,
  restoreTranslationVersionAsStaff,
} from "@/lib/server/translations/translation-handlers";
import { TRANSLATION_BODY_MAX_BYTES } from "@/lib/server/translations/translation-requests";

// Pinned, not defaulted: the Postgres driver cannot run on Edge. Dynamic, since the answer is the cookie's.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

/**
 * „Restaurează în modificări" (ADR 0188 R5): the changes that turn the newest version into this one are put in
 * the draft. It never publishes. The body names the draft revision and the newest number the dialog showed, and, when the
 * draft holds pending changes, how many will be dropped.
 */
export async function POST(
  request: NextRequest,
  { params }: RouteParams,
): Promise<NextResponse> {
  const body = await readGuardedBody(request, TRANSLATION_BODY_MAX_BYTES);
  if (body.kind === "refused") return body.response;
  const { id } = await params;
  return answerUnavailableOnFailureOfRequest(TRANSLATION_EVENTS.restore, () =>
    restoreTranslationVersionAsStaff({
      cookies: request.cookies,
      headers: request.headers,
      versionId: id,
      bodyText: body.text,
    }),
  );
}

/** Declared so a `HEAD` is answered here, with the methods the route supports, and never reaches the handler. */
export function HEAD(): NextResponse {
  return staffHeadRefusedResponse("POST");
}
