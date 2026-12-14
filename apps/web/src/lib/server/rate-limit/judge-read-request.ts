import "server-only";

import type { OrganizationId } from "@lemnaria/persistence";
import type { NextResponse } from "next/server";

import { reportReadLimitOnce } from "@/lib/server/design-failure-log";
import {
  RATE_LIMIT_READ_DEADLINE_MS,
  type UnavailableCause,
} from "@/lib/server/rate-limit/enforce-rate-limit";
import {
  blockBucketRequestFor,
  judgeBlockBucket,
} from "@/lib/server/rate-limit/judge-block-bucket";
import {
  policyNameOf,
  type PolicyPurpose,
} from "@/lib/server/rate-limit/limit-policy";
import {
  selectNetworkSource,
  type HeaderReader,
} from "@/lib/server/rate-limit/network-source";
import { readLimitReachedResponse } from "@/lib/server/rate-limit/rate-limited-response";

export type ReadJudgement =
  | { readonly kind: "serve" }
  | { readonly kind: "refuse"; readonly retryAfterSeconds: number };

const SERVE: ReadJudgement = Object.freeze({ kind: "serve" });

/** The purposes a read is judged under: the pages and the design reads together, the presets' own, and the staff menu
 *  counter's poll. */
type ReadPurpose = Extract<
  PolicyPurpose,
  "read" | "preset-read" | "staff-changed-count"
>;

/**
 * Judges one read by the network's block. A read fails open: whatever cannot be judged, or is not judged in the read's
 * own 300 milliseconds, is served. Under no network source nothing is asked at all, no secret and no store, since the
 * one bucket the world shares would protect nothing and could stop every page. At most one line for a process and a
 * cause is written, never one for a request.
 */
export function judgeReadRequest(
  organization: OrganizationId,
  headers: HeaderReader,
): Promise<ReadJudgement> {
  return judgeReadOf({ organization, purpose: "read", headers });
}

/** The same judgement under the presets' own bucket, so the listing and the images cannot spend the pages' figure. */
export function judgePresetReadRequest(
  organization: OrganizationId,
  headers: HeaderReader,
): Promise<ReadJudgement> {
  return judgeReadOf({ organization, purpose: "preset-read", headers });
}

/** The same judgement under the poll's own bucket, so a timer cannot spend the pages' figure. */
export function judgeChangedCountRequest(
  organization: OrganizationId,
  headers: HeaderReader,
): Promise<ReadJudgement> {
  return judgeReadOf({
    organization,
    purpose: "staff-changed-count",
    headers,
  });
}

/** What one read is judged from: whose bucket it is counted in, which bucket, and the request's own headers. */
interface ReadAsk {
  readonly organization: OrganizationId;
  readonly purpose: ReadPurpose;
  readonly headers: HeaderReader;
}

async function judgeReadOf(ask: ReadAsk): Promise<ReadJudgement> {
  try {
    return await judgeUnlessNoSourceIsNamed(ask);
  } catch {
    return servedUnjudged(ask.organization, "judgement-failed");
  }
}

async function judgeUnlessNoSourceIsNamed({
  organization,
  purpose,
  headers,
}: ReadAsk): Promise<ReadJudgement> {
  const environment = process.env;
  if (selectNetworkSource(environment).kind === "none") return SERVE;
  const request = blockBucketRequestFor({
    organization,
    environment,
    headers,
    purpose,
    deadlineMs: RATE_LIMIT_READ_DEADLINE_MS,
    instant: new Date(),
  });
  const decision = await judgeBlockBucket(request);
  if (decision.kind === "allow") return SERVE;
  if (decision.kind === "unavailable") {
    return servedUnjudged(organization, decision.cause);
  }
  reportReadLimitOnce({
    kind: "refused",
    organizationId: organization,
    policy: policyNameOf(request.policy),
  });
  return { kind: "refuse", retryAfterSeconds: decision.retryAfterSeconds };
}

function servedUnjudged(
  organization: OrganizationId,
  cause: UnavailableCause,
): ReadJudgement {
  reportReadLimitOnce({
    kind: "served-unjudged",
    organizationId: organization,
    cause,
  });
  return SERVE;
}

/**
 * The `429` that stops a read, or nothing when it is served (a wait that cannot be told is served too). Asked
 * before any lookup and before any credential is read, so a refusal is the same for an owner and a stranger and says
 * nothing of whether a design or a link exists.
 */
export async function refusalOfReadLimit(
  organization: OrganizationId,
  headers: HeaderReader,
): Promise<NextResponse | undefined> {
  return refusalOf(await judgeReadRequest(organization, headers));
}

/** The same `429` for a preset read, from the presets' own bucket. The two windows are one length, so the wait is the one
 *  the read refusal already bounds. */
export async function refusalOfPresetReadLimit(
  organization: OrganizationId,
  headers: HeaderReader,
): Promise<NextResponse | undefined> {
  return refusalOf(await judgePresetReadRequest(organization, headers));
}

function refusalOf(judgement: ReadJudgement): NextResponse | undefined {
  if (judgement.kind === "serve") return undefined;
  try {
    return readLimitReachedResponse(judgement.retryAfterSeconds);
  } catch {
    return undefined;
  }
}
