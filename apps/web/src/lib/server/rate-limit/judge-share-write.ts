import "server-only";

import type { OrganizationId } from "@lemnaria/persistence";
import type { NextResponse } from "next/server";

import {
  reportShareWriteLimit,
  type ShareWriteOperation,
} from "@/lib/server/design-failure-log";
import {
  RATE_LIMIT_DEADLINE_MS,
  type WriteJudgement,
} from "@/lib/server/rate-limit/enforce-rate-limit";
import {
  blockBucketRequestFor,
  judgeBlockBucket,
} from "@/lib/server/rate-limit/judge-block-bucket";
import type { HeaderReader } from "@/lib/server/rate-limit/network-source";
import { refusalOfWriteLimit } from "@/lib/server/rate-limit/refusal-of-write-limit";
import {
  shareLimitReachedResponse,
  shareUnavailableResponse,
} from "@/lib/server/rate-limit/rate-limited-response";

/**
 * Judges one creation or revocation of a share link, by the network's block. The process environment is asked here,
 * inside the request. A write fails closed: whatever cannot be judged is unavailable, and so nothing is changed.
 */
export async function judgeShareWrite(
  organization: OrganizationId,
  headers: HeaderReader,
): Promise<WriteJudgement> {
  const environment = process.env;
  const request = blockBucketRequestFor({
    organization,
    environment,
    headers,
    purpose: "share-write",
    deadlineMs: RATE_LIMIT_DEADLINE_MS,
    instant: new Date(),
  });
  return { decision: await judgeBlockBucket(request), policy: request.policy };
}

/**
 * The answer that stops a share write, or nothing when it may go on. Asked after the credentials are known to be
 * present and before the repository is: a refusal reads no body, changes no link and sets no cookie. Nothing thrown
 * here is kept: it answers as unavailable.
 */
export function refusalOfShareWriteLimit(
  organization: OrganizationId,
  headers: HeaderReader,
  operation: ShareWriteOperation,
): Promise<NextResponse | undefined> {
  return refusalOfWriteLimit(() => judgeShareWrite(organization, headers), {
    refused: shareLimitReachedResponse,
    unavailable: shareUnavailableResponse,
    reportRefused: (policy) => {
      reportShareWriteLimit({
        kind: "refused",
        organizationId: organization,
        operation,
        policy,
      });
    },
    reportUnavailable: (cause) => {
      reportShareWriteLimit({
        kind: "unavailable",
        organizationId: organization,
        operation,
        cause,
      });
    },
  });
}
