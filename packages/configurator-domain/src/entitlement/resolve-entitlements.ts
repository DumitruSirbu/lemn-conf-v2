// Turns what the caller knows about an account (its organization's kind, a premium pass, the clock) into the
// entitlements the rest of the domain asks about. Pure: nothing here reads a clock, a row or the environment.

import type { CabinetTier } from "./cabinet-tier.js";
import { assertEpochMilliseconds } from "../epoch-day-key.js";
import {
  UNRESTRICTED_ENTITLEMENTS,
  createConsumerEntitlements,
  freeConsumerEntitlements,
  type Entitlements,
} from "./entitlements.js";

/** Declared here because persistence depends on the domain; a persistence test holds the two lists equal. */
export const ORGANIZATION_KINDS = Object.freeze([
  "consumer",
  "manufacturer",
] as const);
export type OrganizationKind = (typeof ORGANIZATION_KINDS)[number];

export interface EntitlementFacts {
  readonly organizationKind: OrganizationKind;
  readonly nowMs: number;
  /** Absent: the account has no premium pass. */
  readonly premiumPassExpiresAtMs?: number | undefined;
  readonly freeNewKitchensPerDay: number;
}

const TIERS_WITH_A_PASS: readonly CabinetTier[] = ["basic", "premium"];

/** A manufacturer is never asked about a pass or a quota; a consumer holds premium exactly while the pass lasts. */
export function resolveEntitlements(facts: EntitlementFacts): Entitlements {
  switch (facts.organizationKind) {
    case "manufacturer":
      return UNRESTRICTED_ENTITLEMENTS;
    case "consumer":
      return resolveConsumerEntitlements(facts);
    default:
      return assertNever(facts.organizationKind);
  }
}

function resolveConsumerEntitlements(facts: EntitlementFacts): Entitlements {
  assertEpochMilliseconds(facts.nowMs, "nowMs");
  const { premiumPassExpiresAtMs, freeNewKitchensPerDay } = facts;
  if (premiumPassExpiresAtMs === undefined) {
    return freeConsumerEntitlements(freeNewKitchensPerDay);
  }
  assertEpochMilliseconds(premiumPassExpiresAtMs, "premiumPassExpiresAtMs");
  return facts.nowMs < premiumPassExpiresAtMs
    ? createConsumerEntitlements(TIERS_WITH_A_PASS, freeNewKitchensPerDay)
    : freeConsumerEntitlements(freeNewKitchensPerDay);
}

function assertNever(kind: never): never {
  throw new Error(`Unhandled organization kind: ${describeValue(kind)}`);
}

// `JSON.stringify` throws on a BigInt and `String` on a null-prototype object or a symbol key's wrapper.
function describeValue(value: unknown): string {
  try {
    return typeof value === "string" ? JSON.stringify(value) : String(value);
  } catch {
    return `a ${typeof value} value`;
  }
}
