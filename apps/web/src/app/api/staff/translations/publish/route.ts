import { type NextRequest, type NextResponse } from "next/server";

import {
  answerUnavailableOnFailureOfRequest,
  readGuardedBody,
} from "@/lib/server/account/account-request";
import { staffHeadRefusedResponse } from "@/lib/server/staff/staff-responses";
import {
  TRANSLATION_EVENTS,
  publishTranslationsAsStaff,
} from "@/lib/server/translations/translation-handlers";
import { TRANSLATION_BODY_MAX_BYTES } from "@/lib/server/translations/translation-requests";

// Pinned, not defaulted: the Postgres driver cannot run on Edge. Dynamic, since the answer is the cookie's.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * „Publică" (ADR 0188 R5): the draft becomes the next version and goes live on the next request. A `POST`: each
 * request creates a version. The body names the draft revision the dialog showed and nothing else; the server computes the
 * version from the stored draft. An empty draft, and a draft that moved since the dialog, are refused.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const body = await readGuardedBody(request, TRANSLATION_BODY_MAX_BYTES);
  if (body.kind === "refused") return body.response;
  return answerUnavailableOnFailureOfRequest(TRANSLATION_EVENTS.publish, () =>
    publishTranslationsAsStaff({
      cookies: request.cookies,
      headers: request.headers,
      bodyText: body.text,
    }),
  );
}

/** Declared so a `HEAD` is answered here, with the methods the route supports, and never reaches the handler. */
export function HEAD(): NextResponse {
  return staffHeadRefusedResponse("POST");
}
