import "server-only";

import type { OrganizationId, SaveCredential } from "@lemnaria/persistence";
import type { NextRequest, NextResponse } from "next/server";

import {
  answerOfJudgement,
  answerOfReadJudgement,
} from "@/lib/server/account/account-responses";
import { isCrossSiteRequest } from "@/lib/server/cross-site-request";
import type { ShareWriteOperation } from "@/lib/server/design-failure-log";
import { judgeAccountSubject } from "@/lib/server/rate-limit/judge-account-request";
import {
  judgeChangedCountRequest,
  judgeReadRequest,
  refusalOfReadLimit,
} from "@/lib/server/rate-limit/judge-read-request";
import { refusalOfSaveLimit } from "@/lib/server/rate-limit/judge-save-request";
import { refusalOfShareWriteLimit } from "@/lib/server/rate-limit/judge-share-write";
import { limitExemptionOf } from "@/lib/server/rate-limit/limit-exemption";

/*
 * The customer limits the design routes, the preset save route, the staff reads and the account's own profile and export
 * reach, skipped for an exempt session (ADR 0187 decisions 2 to 4): an exempt request is neither judged nor counted.
 * They call these rather than the judges, so none reaches a limiter without the exemption asked. The preset-creation
 * cap and the public preset reads are not here: staff stay under them.
 *
 * Two answers are in use. The design routes' read, save and share-write helpers answer in the design routes' own coded
 * body. The account-style helpers below answer in the account answers' `429` of `rate-limited`: two judge the network
 * blocks (the pages' read block and the staff menu poll's own), and one judges the account's own profile or export
 * bucket. Whatever a staff route counts after admission (the kitchens list, a kitchen opened, an audit page, an
 * item-usage question) is a per-account bucket the exemption does not lift.
 */

/** The read limiter's refusal, or `undefined` when the request is exempt or the limiter serves it. */
export async function refusalOfReadLimitUnlessExempt(
  organization: OrganizationId,
  request: NextRequest,
): Promise<NextResponse | undefined> {
  if (await isExemptFromTheCustomerLimits(organization, request))
    return undefined;
  return refusalOfReadLimit(organization, request.headers);
}

/** The save limiter's refusal, or `undefined` when the request is exempt or the limiter allows it. */
export async function refusalOfSaveLimitUnlessExempt(
  organization: OrganizationId,
  request: NextRequest,
  credential: SaveCredential,
): Promise<NextResponse | undefined> {
  if (await isExemptFromTheCustomerLimits(organization, request))
    return undefined;
  return refusalOfSaveLimit(organization, request.headers, credential);
}

/** The share-write limiter's refusal, or `undefined` when the request is exempt or the limiter allows it. */
export async function refusalOfShareWriteLimitUnlessExempt(
  organization: OrganizationId,
  request: NextRequest,
  operation: ShareWriteOperation,
): Promise<NextResponse | undefined> {
  if (await isExemptFromTheCustomerLimits(organization, request))
    return undefined;
  return refusalOfShareWriteLimit(organization, request.headers, operation);
}

/**
 * The network read block's refusal (keyed on the caller's network, not on an account) in the account answers' `429`, or
 * `undefined` when the request is exempt or the block serves it. This is what a staff or account read asks before it admits anyone, and it takes the whole
 * `NextRequest`, not its cookies and headers: the exemption refuses a cross-site request, which is judged from the
 * request's `Sec-Fetch-Site` and `Origin` against its own address.
 */
export async function refusalOfNetworkReadBlockUnlessExempt(
  organization: OrganizationId,
  request: NextRequest,
): Promise<NextResponse | undefined> {
  if (await isExemptFromTheCustomerLimits(organization, request))
    return undefined;
  return answerOfReadJudgement(
    await judgeReadRequest(organization, request.headers),
  );
}

/** The menu counter's poll refusal in the account answers' `429`, under the poll's own bucket, or `undefined`. */
export async function refusalOfChangedCountLimitUnlessExempt(
  organization: OrganizationId,
  request: NextRequest,
): Promise<NextResponse | undefined> {
  if (await isExemptFromTheCustomerLimits(organization, request))
    return undefined;
  return answerOfReadJudgement(
    await judgeChangedCountRequest(organization, request.headers),
  );
}

/** The account's own limits that staff are exempt from: the profile's saves and the data export's daily bucket. */
export interface OwnAccountLimit {
  readonly organization: OrganizationId;
  readonly purpose: "profile" | "export";
  readonly accountId: string;
}

/**
 * The per-account bucket's refusal (not a network block's) in the account answers' `429`, or `undefined` when the
 * request is exempt or the bucket allows it. The caller has read the session, so `accountId` is the session's; every
 * other account is counted.
 */
export async function refusalOfAccountBucketUnlessExempt(
  request: NextRequest,
  { organization, purpose, accountId }: OwnAccountLimit,
): Promise<NextResponse | undefined> {
  if (await isExemptFromTheCustomerLimits(organization, request))
    return undefined;
  return answerOfJudgement(
    await judgeAccountSubject({
      organization,
      purpose,
      headers: request.headers,
      accountId,
    }),
  );
}

/**
 * Whether the request is from a session exempt from the customer limits. The one check every helper here asks, and the
 * one a caller outside them (an interceptor, a page) asks instead of `limitExemptionOf`: a cross-site request is never
 * exempt, and its session cookie is never read, because the guard comes first. The session is read under the
 * organization of the request's host: a staff session of another organization is counted (ADR 0187, amendment
 * 2026-12-12). The design mint asks `limitExemptionOf` itself, after its own cross-site refusal.
 */
export async function isExemptFromTheCustomerLimits(
  organization: OrganizationId,
  request: NextRequest,
): Promise<boolean> {
  return (
    !isCrossSiteRequest(request) &&
    (await limitExemptionOf(organization, request.cookies))
  );
}
