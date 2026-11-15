import "server-only";

import type { SaveCredential } from "@lemnaria/persistence";
import type { NextRequest, NextResponse } from "next/server";

import { isCrossSiteRequest } from "@/lib/server/cross-site-request";
import type { ShareWriteOperation } from "@/lib/server/design-failure-log";
import { refusalOfReadLimit } from "@/lib/server/rate-limit/judge-read-request";
import { refusalOfSaveLimit } from "@/lib/server/rate-limit/judge-save-request";
import { refusalOfShareWriteLimit } from "@/lib/server/rate-limit/judge-share-write";
import { limitExemptionOf } from "@/lib/server/rate-limit/limit-exemption";

/*
 * The customer limits the design routes and the preset save route reach, skipped for an exempt session (ADR 0187
 * decisions 2 to 4): an exempt request is neither judged nor counted. They call these rather than the three refusals,
 * so none reaches a limiter without the exemption asked. The preset-creation cap and the public preset reads are not
 * here: staff stay under them.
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

/** A cross-site request is never exempt, and its session cookie is never read: the check comes first. */
async function isExemptFromTheCustomerLimits(
  request: NextRequest,
): Promise<boolean> {
  return (
    !isCrossSiteRequest(request) && (await limitExemptionOf(request.cookies))
  );
}
