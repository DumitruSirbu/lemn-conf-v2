import { describe, expect, it } from "vitest";

import {
  INTENT_STATUSES,
  isAllowedIntentTransition,
  type IntentStatus,
} from "../../src/billing/index.js";

const STATUSES: readonly IntentStatus[] = [
  "pending",
  "succeeded",
  "declined",
  "unknown",
  "refunded",
];

/** M22 plan D12, written out here and not read from the module. */
const ALLOWED: readonly string[] = [
  "pending to succeeded",
  "pending to declined",
  "pending to unknown",
  "pending to refunded",
  "succeeded to refunded",
];

const ALL_PAIRS = STATUSES.flatMap((from) =>
  STATUSES.map((to) => ({
    from,
    to,
    isAllowed: ALLOWED.includes(`${from} to ${to}`),
  })),
);

describe("a payment intent's status", () => {
  it("is one of the five of D12", () => {
    expect(INTENT_STATUSES).toEqual(STATUSES);
    expect(Object.isFrozen(INTENT_STATUSES)).toBe(true);
  });

  it("is judged over all 25 pairs, five of them allowed", () => {
    expect(ALL_PAIRS).toHaveLength(25);
    expect(ALL_PAIRS.filter((pair) => pair.isAllowed)).toHaveLength(5);
  });

  it.each(ALL_PAIRS)(
    "allows the move from $from to $to: $isAllowed",
    ({ from, to, isAllowed }) => {
      expect(isAllowedIntentTransition(from, to)).toBe(isAllowed);
    },
  );
});
