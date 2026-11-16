import "server-only";

import type { SaveCredential } from "@lemnaria/persistence";
import type { NextRequest, NextResponse } from "next/server";

import { answerOfReadJudgement } from "@/lib/server/account/account-responses";
import { isCrossSiteRequest } from "@/lib/server/cross-site-request";
import type { ShareWriteOperation } from "@/lib/server/design-failure-log";
import {
  judgeChangedCountRequest,
  judgeReadRequest,
  refusalOfReadLimit,
} from "@/lib/server/rate-limit/judge-read-request";
import { refusalOfSaveLimit } from "@/lib/server/rate-limit/judge-save-request";
import { refusalOfShareWriteLimit } from "@/lib/server/rate-limit/judge-share-write";
import { limitExemptionOf } from "@/lib/server/rate-limit/limit-exemption";

/*
 * The customer limits the design routes, the preset save route and the staff reads reach, skipped for an exempt session
 * (ADR 0187 decisions 2 to 4): an exempt request is neither judged nor counted. They call these rather than the judges,
 * so none reaches a limiter without the exemption asked. The preset-creation cap and the public preset reads are not
 * here: staff stay under them.
 *
 * Two answers are in use. The design routes' read, save and share-write helpers answer in the design routes' own coded
 * body. The two account-style helpers below judge the same network blocks (the pages' read block and the staff menu
 * poll's own) and differ only in the response they map a refusal to: the account answers' `429` of `rate-limited`.
 * Whatever a staff route counts after admission (the kitchens list, a kitchen opened, an audit page, an item-usage
 * question) is a per-account bucket the exemption does not lift.
 */

/** The read limiter's refusal, or `undefined` when the request is exempt or the limiter serves it. */
export async function refusalOfReadLimitUnlessExempt(
  request: NextRequest,
): Promise<NextResponse | undefined> {
  if (await isExemptFromTheCustomerLimits(request)) return undefined;
  return refusalOfReadLimit(request.headers);
}

/** The save limiter's refusal, or `undefined` when the request is exempt or the limiter allows it. */
export async function refusalOfSaveLimitUnlessExempt(
  request: NextRequest,
  credential: SaveCredential,
): Promise<NextResponse | undefined> {
  if (await isExemptFromTheCustomerLimits(request)) return undefined;
  return refusalOfSaveLimit(request.headers, credential);
}

/** The share-write limiter's refusal, or `undefined` when the request is exempt or the limiter allows it. */
export async function refusalOfShareWriteLimitUnlessExempt(
  request: NextRequest,
  operation: ShareWriteOperation,
): Promise<NextResponse | undefined> {
  if (await isExemptFromTheCustomerLimits(request)) return undefined;
  return refusalOfShareWriteLimit(request.headers, operation);
}

/**
 * The network read block's refusal in the account answers' `429`, or `undefined` when the request is exempt or the
 * block serves it. This is what a staff or account read asks before it admits anyone, and it takes the whole
 * `NextRequest`, not its cookies and headers: the exemption refuses a cross-site request, which is judged from the
 * request's `Sec-Fetch-Site` and `Origin` against its own address.
 */
export async function refusalOfAccountReadLimitUnlessExempt(
  request: NextRequest,
): Promise<NextResponse | undefined> {
  if (await isExemptFromTheCustomerLimits(request)) return undefined;
  return answerOfReadJudgement(await judgeReadRequest(request.headers));
}

/** The menu counter's poll refusal in the account answers' `429`, under the poll's own bucket, or `undefined`. */
export async function refusalOfChangedCountLimitUnlessExempt(
  request: NextRequest,
): Promise<NextResponse | undefined> {
  if (await isExemptFromTheCustomerLimits(request)) return undefined;
  return answerOfReadJudgement(await judgeChangedCountRequest(request.headers));
}

/**
 * Whether the request is from a session exempt from the customer limits. The one check every helper here asks, and the
 * one a caller outside them (an interceptor, a page) asks instead of `limitExemptionOf`: a cross-site request is never
 * exempt, and its session cookie is never read, because the guard comes first. The design mint asks `limitExemptionOf`
 * itself, after its own cross-site refusal.
 */
export async function isExemptFromTheCustomerLimits(
  request: NextRequest,
): Promise<boolean> {
  return (
    !isCrossSiteRequest(request) && (await limitExemptionOf(request.cookies))
  );
}
