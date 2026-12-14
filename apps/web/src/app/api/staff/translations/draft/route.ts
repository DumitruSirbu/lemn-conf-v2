import { type NextRequest, type NextResponse } from "next/server";

import {
  answerUnavailableOnFailureOfRequest,
  readGuardedBody,
} from "@/lib/server/account/account-request";
import { staffHeadRefusedResponse } from "@/lib/server/staff/staff-responses";
import {
  TRANSLATION_EVENTS,
  saveTranslationDraftAsStaff,
} from "@/lib/server/translations/translation-handlers";
import { TRANSLATION_BODY_MAX_BYTES } from "@/lib/server/translations/translation-requests";

// Pinned, not defaulted: the Postgres driver cannot run on Edge. Dynamic, since the answer is the cookie's.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Saves one change to one language of one text into the translations draft (ADR 0188): a `set`, a `reset`, a
 * `keep` or a `confirm`, with the state of the key the person expected. A `PUT`: the draft is one document and a repeat
 * of the same change leaves it as it is. The route's part is the origin, the JSON media type and the bounded body;
 * `saveTranslationDraftAsStaff` owns the rest, and a saved change is committed with its audit row or not at all.
 */
export async function PUT(request: NextRequest): Promise<NextResponse> {
  const body = await readGuardedBody(request, TRANSLATION_BODY_MAX_BYTES);
  if (body.kind === "refused") return body.response;
  return answerUnavailableOnFailureOfRequest(TRANSLATION_EVENTS.draft, () =>
    saveTranslationDraftAsStaff({
      cookies: request.cookies,
      headers: request.headers,
      bodyText: body.text,
    }),
  );
}

/** Declared so a `HEAD` is answered here, with the methods the route supports, and never reaches the handler. */
export function HEAD(): NextResponse {
  return staffHeadRefusedResponse("PUT");
}
