import "server-only";

import { readDigester } from "@/lib/server/digest/digest-secret";
import { subjectOfNetworkBlock } from "@/lib/server/rate-limit/bucket-subject";
import { enforcePlatformCeiling } from "@/lib/server/rate-limit/enforce-platform-ceiling";
import {
  RATE_LIMIT_DEADLINE_MS,
  type RateLimitDecision,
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

/**
 * Counts one hit in the platform's bucket of `purpose` for the request's network block and judges it (plan section 5).
 * The wait for the count is a write's, `RATE_LIMIT_DEADLINE_MS`. What cannot be judged is `unavailable` and never
 * `allow`: a ceiling that is not chosen, a network source that is misconfigured, a missing digest key, a counter that is
 * down or late, and anything that throws, a synchronous throw included. Each such outcome is written down once for the
 * process and for each purpose and cause (`reportCeilingUnavailable`); a refusal past the ceiling writes nothing. Never
 * rejects. Here and not in a route, because the digest key may be imported from `lib/server` alone.
 */
export async function judgeBlockCeiling(
  purpose: PlatformCeilingPurpose,
  headers: HeaderReader,
): Promise<RateLimitDecision> {
  const decision = await decisionOf(purpose, headers);
  if (decision.kind === "unavailable") {
    reportCeilingUnavailable(purpose, decision.cause);
  }
  return decision;
}

async function decisionOf(
  purpose: PlatformCeilingPurpose,
  headers: HeaderReader,
): Promise<RateLimitDecision> {
  try {
    return await countedDecisionOf(purpose, headers);
  } catch {
    return UNJUDGED_BY_A_FAULT;
  }
}

function countedDecisionOf(
  purpose: PlatformCeilingPurpose,
  headers: HeaderReader,
): Promise<RateLimitDecision> {
  const choice = choosePlatformCeiling(process.env, purpose);
  if (choice.status !== "chosen") {
    return Promise.resolve({
      kind: "unavailable",
      cause: "policy-misconfigured",
    });
  }
  const network = identifyClientNetwork(
    selectNetworkSource(process.env),
    headers,
  );
  if (network.status !== "known") {
    return Promise.resolve({
      kind: "unavailable",
      cause: "source-misconfigured",
    });
  }
  return enforcePlatformCeiling({
    subject: subjectOfNetworkBlock(network.block),
    digester: readDigester(process.env),
    ceiling: choice.ceiling,
    store: getPlatformRateLimitStore(),
    instant: new Date(),
    deadlineMs: RATE_LIMIT_DEADLINE_MS,
  });
}
