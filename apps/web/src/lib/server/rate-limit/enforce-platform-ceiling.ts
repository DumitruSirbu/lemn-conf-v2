import type { RateLimitStore } from "@lemnaria/persistence";

import type {
  Digester,
  DigesterOutcome,
} from "@/lib/server/digest/digest-secret";
import {
  isMadeSubject,
  WHOLE_PLATFORM_KIND,
  type BucketSubject,
  type BucketSubjectKind,
} from "@/lib/server/rate-limit/bucket-subject";
import {
  failed,
  decisionOfCount,
  isUsableDeadline,
  recordWithinDeadline,
  unavailable,
  windowOf,
  type RateLimitDecision,
  type Step,
} from "@/lib/server/rate-limit/enforce-rate-limit";
import {
  isOwnCeiling,
  platformCeilingFigureOf,
  type CeilingSubject,
  type PlatformCeiling,
} from "@/lib/server/rate-limit/limit-policy";

/** The kinds of subject each ceiling counts accept, so a ceiling over the whole platform can never be split into one
 *  bucket per network, nor a ceiling per network be counted under one subject. */
const KINDS_OF_CEILING_SUBJECT: Readonly<
  Record<CeilingSubject, readonly BucketSubjectKind[]>
> = {
  "network-block": ["ipv4-block", "ipv6-block", "shared"],
  address: ["address"],
  "whole-platform": [WHOLE_PLATFORM_KIND],
};

/** One ceiling's bucket: what is counted, for how long, and how long to wait for the count. It has no organization, so
 *  none can reach its key. A subject no constructor made, a subject of another kind than the ceiling counts, or a
 *  ceiling outside the closed set (a `LimitPolicy` included) is not judged: nothing is counted for it. */
export interface PlatformCeilingRequest {
  readonly subject: BucketSubject;
  readonly digester: DigesterOutcome;
  readonly ceiling: PlatformCeiling;
  readonly store: Pick<RateLimitStore, "recordHits">;
  readonly instant: Date;
  readonly deadlineMs: number;
}

interface Usable {
  readonly subject: BucketSubject;
  readonly digest: Digester;
  readonly ceiling: PlatformCeiling;
}

/**
 * Counts one hit in the platform's bucket of the request's ceiling and judges it, as `enforceRateLimit` does for an
 * organization's bucket and with the same guards. What is not usable is answered before the store is asked, and any
 * throw is unavailable. A hit counts before it is judged, so it is refused when the count is above the ceiling's figure.
 */
export async function enforcePlatformCeiling(
  request: PlatformCeilingRequest,
): Promise<RateLimitDecision> {
  const usable = usableOf(request);
  if (!usable.ok) return unavailable(usable.cause);
  const window = windowOf(usable.value.ceiling.window, request.instant);
  if (!window.ok) return unavailable(window.cause);
  const key = keyOf(usable.value);
  if (!key.ok) return unavailable(key.cause);
  const counts = await recordWithinDeadline({
    store: request.store,
    buckets: [{ key: key.value, window: window.value }],
    deadlineMs: request.deadlineMs,
  });
  if (!counts.ok) return unavailable(counts.cause);
  return decisionOfCount({
    counts: counts.value,
    limit: platformCeilingFigureOf(usable.value.ceiling),
    window: window.value,
    instant: request.instant,
  });
}

function usableOf(request: PlatformCeilingRequest): Step<Usable> {
  const { subject, digester, ceiling } = request;
  if (!isJudgeable(request)) return failed("judgement-failed");
  if (digester.status === "unavailable") return failed("digester-unusable");
  return { ok: true, value: { subject, digest: digester.digest, ceiling } };
}

/** Whether nothing the request names is outside what the limiter made: a ceiling of the closed set, a subject a
 *  constructor made and of the kind the ceiling counts, and a deadline a timer can keep. Any other is not judged, and
 *  nothing is counted. */
function isJudgeable({
  subject,
  ceiling,
  deadlineMs,
}: PlatformCeilingRequest): boolean {
  return (
    isOwnCeiling(ceiling) &&
    isMadeSubject(subject) &&
    isSubjectOfCeiling(ceiling, subject) &&
    isUsableDeadline(deadlineMs)
  );
}

function isSubjectOfCeiling(
  ceiling: PlatformCeiling,
  subject: BucketSubject,
): boolean {
  return KINDS_OF_CEILING_SUBJECT[ceiling.countedPer].includes(subject.kind);
}

function keyOf({ subject, digest, ceiling }: Usable): Step<string> {
  try {
    const key = digest({
      purpose: "platform-rate-limit-bucket",
      fields: {
        policyName: ceiling.name,
        subjectKind: subject.kind,
        subject: subject.subject,
      },
    });
    return { ok: true, value: key };
  } catch {
    return failed("digester-unusable");
  }
}
