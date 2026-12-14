import { type NextRequest, type NextResponse } from "next/server";

import { answerUnavailableOnFailureOfRequest } from "@/lib/server/account/account-request";
import { crossSiteResponse } from "@/lib/server/account/account-responses";
import { isCrossSiteRequest } from "@/lib/server/cross-site-request";
import { staffHeadRefusedResponse } from "@/lib/server/staff/staff-responses";
import {
  TRANSLATION_EVENTS,
  readTranslationVersionsAsStaff,
} from "@/lib/server/translations/translation-handlers";

// Pinned, not defaulted: the Postgres driver cannot run on Edge. Dynamic, since the answer is the cookie's.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The versions dialog's list: number, who, when and how many changes, newest first, with the draft revision and
 * the newest number a restore must name. It counts in the read bucket and writes no audit row.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  if (isCrossSiteRequest(request)) return crossSiteResponse();
  return answerUnavailableOnFailureOfRequest(TRANSLATION_EVENTS.read, () =>
    readTranslationVersionsAsStaff({ request }),
  );
}

/** Declared so the framework does not run `GET` for it: that would count the request and read the store for no body. */
export function HEAD(): NextResponse {
  return staffHeadRefusedResponse();
}
