import { type NextRequest, type NextResponse } from "next/server";

import { answerUnavailableOnFailureOfRequest } from "@/lib/server/account/account-request";
import { crossSiteResponse } from "@/lib/server/account/account-responses";
import { isCrossSiteRequest } from "@/lib/server/cross-site-request";
import { staffHeadRefusedResponse } from "@/lib/server/staff/staff-responses";
import {
  TRANSLATION_EVENTS,
  readTranslationsAsStaff,
} from "@/lib/server/translations/translation-handlers";

// Pinned, not defaulted: the Postgres driver cannot run on Edge. Dynamic, since the answer is the cookie's.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The translations panel's data for an administrator (ADR 0188): one page of rows with their texts, badges and
 * review blocks, the counts of the status filter, and „Publică (N)"; or, with `view=pending`, the publish dialog's list.
 * Viewing writes no audit row, and every read counts in the account's read bucket. The route's part is the origin check;
 * `readTranslationsAsStaff` owns the rest.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  if (isCrossSiteRequest(request)) return crossSiteResponse();
  return answerUnavailableOnFailureOfRequest(TRANSLATION_EVENTS.read, () =>
    readTranslationsAsStaff({ request }),
  );
}

/** Declared so the framework does not run `GET` for it: that would count the request and read the store for no body. */
export function HEAD(): NextResponse {
  return staffHeadRefusedResponse();
}
