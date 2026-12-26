import "server-only";

import { readDigester } from "@/lib/server/digest/digest-secret";
import {
  subjectOfAddress,
  subjectOfNetworkBlock,
  subjectOfWholePlatform,
  type BucketSubject,
} from "@/lib/server/rate-limit/bucket-subject";
import { enforcePlatformCeiling } from "@/lib/server/rate-limit/enforce-platform-ceiling";
import {
  RATE_LIMIT_DEADLINE_MS,
  type RateLimitDecision,
  type UnavailableCause,
} from "@/lib/server/rate-limit/enforce-rate-limit";
import {
  choosePlatformCeiling,
  type PlatformCeilingPurpose,
} from "@/lib/server/rate-limit/limit-policy";
import {
  identifyClientNetwork,
  selectNetworkSource,
  type HeaderReader,
} from "@/lib/server/rate-limit/network-source";
import { getPlatformRateLimitStore } from "@/lib/server/rate-limit/platform-rate-limit-store-instance";
import { reportCeilingUnavailable } from "@/lib/server/signup/signup-log";

const UNJUDGED_BY_A_FAULT: RateLimitDecision = Object.freeze({
  kind: "unavailable",
  cause: "judgement-failed",
});

/** What a ceiling counts for a request, or why it cannot say: both are closed. */
type CountedSubject =
  | { readonly kind: "subject"; readonly subject: BucketSubject }
  | { readonly kind: "unavailable"; readonly cause: UnavailableCause };

/**
 * Counts one hit in the platform's bucket of `purpose` for the request's network block and judges it (plan section 5).
 * The wait for the count is a write's, `RATE_LIMIT_DEADLINE_MS`. What cannot be judged is `unavailable` and never
 * `allow`: a ceiling that is not chosen, a network source that is misconfigured, a missing digest key, a counter that is
 * down or late, and anything that throws, a synchronous throw included. Each such outcome is written down once for the
 * process and for each purpose and cause (`reportCeilingUnavailable`); a refusal past the ceiling writes nothing. Never
 * rejects. Here and not in a route, because the digest key may be imported from `lib/server` alone.
 */
export function judgeBlockCeiling(
  purpose: PlatformCeilingPurpose,
  headers: HeaderReader,
): Promise<RateLimitDecision> {
  return judgedWithReport(purpose, () => blockSubjectOf(headers));
}

/**
 * As `judgeBlockCeiling`, for the ceiling that counts an address: the subject is the address in its counted form (lower
 * case, nothing stripped, which `subjectOfAddress` accepts and no other text). The hit is the address's whoever asks, so
 * the judgement tells nothing of the address to its caller beyond the allowance.
 */
export function judgeAddressCeiling(
  purpose: PlatformCeilingPurpose,
  countedForm: string,
): Promise<RateLimitDecision> {
  return judgedWithReport(purpose, () => ({
    kind: "subject",
    subject: subjectOfAddress(countedForm),
  }));
}

/**
 * As `judgeBlockCeiling`, for the ceiling that counts the whole platform in one bucket: every hit is the platform's,
 * whoever asks. Judged only for a request that would send a mail, so what it counts is mails.
 */
export function judgePlatformCeiling(
  purpose: PlatformCeilingPurpose,
): Promise<RateLimitDecision> {
  return judgedWithReport(purpose, () => ({
    kind: "subject",
    subject: subjectOfWholePlatform(),
  }));
}

async function judgedWithReport(
  purpose: PlatformCeilingPurpose,
  subjectOf: () => CountedSubject,
): Promise<RateLimitDecision> {
  const decision = await decisionOf(purpose, subjectOf);
  if (decision.kind === "unavailable") {
    reportCeilingUnavailable(purpose, decision.cause);
  }
  return decision;
}

async function decisionOf(
  purpose: PlatformCeilingPurpose,
  subjectOf: () => CountedSubject,
): Promise<RateLimitDecision> {
  try {
    return await countedDecisionOf(purpose, subjectOf);
  } catch {
    return UNJUDGED_BY_A_FAULT;
  }
}

function countedDecisionOf(
  purpose: PlatformCeilingPurpose,
  subjectOf: () => CountedSubject,
): Promise<RateLimitDecision> {
  const choice = choosePlatformCeiling(process.env, purpose);
  if (choice.status !== "chosen") {
    return Promise.resolve({
      kind: "unavailable",
      cause: "policy-misconfigured",
    });
  }
  const counted = subjectOf();
  if (counted.kind === "unavailable") {
    return Promise.resolve({ kind: "unavailable", cause: counted.cause });
  }
  return enforcePlatformCeiling({
    subject: counted.subject,
    digester: readDigester(process.env),
    ceiling: choice.ceiling,
    store: getPlatformRateLimitStore(),
    instant: new Date(),
    deadlineMs: RATE_LIMIT_DEADLINE_MS,
  });
}

function blockSubjectOf(headers: HeaderReader): CountedSubject {
  const network = identifyClientNetwork(
    selectNetworkSource(process.env),
    headers,
  );
  if (network.status !== "known") {
    return { kind: "unavailable", cause: "source-misconfigured" };
  }
  return { kind: "subject", subject: subjectOfNetworkBlock(network.block) };
}
