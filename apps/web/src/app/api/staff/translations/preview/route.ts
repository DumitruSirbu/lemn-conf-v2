import { type NextRequest, type NextResponse } from "next/server";

import {
  answerUnavailableOnFailure,
  readGuardedBody,
} from "@/lib/server/account/account-request";
import { staffHeadRefusedResponse } from "@/lib/server/staff/staff-responses";
import {
  TRANSLATION_EVENTS,
  previewTranslationMailAsStaff,
} from "@/lib/server/translations/translation-handlers";
import { TRANSLATION_BODY_MAX_BYTES } from "@/lib/server/translations/translation-requests";

// Pinned, not defaulted: the Postgres driver cannot run on Edge. Dynamic, since the answer is the cookie's.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The preview of an account e-mail (M14 W4, security read N1): the real mail builder over the texts after the draft and the
 * values typed and not yet saved, with sample values and a dummy link token. It saves nothing, mints no token, and queues
 * and sends nothing. A `POST` because the request carries the unsaved texts.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const body = await readGuardedBody(request, TRANSLATION_BODY_MAX_BYTES);
  if (body.kind === "refused") return body.response;
  return answerUnavailableOnFailure(TRANSLATION_EVENTS.preview, () =>
    previewTranslationMailAsStaff({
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
