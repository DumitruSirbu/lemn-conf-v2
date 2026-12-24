import { fc, test as propertyTest } from "@fast-check/vitest";
import { expect } from "vitest";

import {
  balanceOf,
  judgeCreditEntry,
  type CreditEntry,
} from "../../src/index.js";

// Few keys and few amounts, so a sequence hits replays, conflicts, double reversals and debt as often as appends.
const KEYS = ["k1", "k2", "k3", "k4", "k5"];

const creditsArbitrary = fc.oneof(
  { arbitrary: fc.integer({ min: 1, max: 40 }), weight: 8 },
  { arbitrary: fc.constantFrom(0, -3, 2.5, Number.NaN), weight: 1 },
);
const keyArbitrary = fc.constantFrom(...KEYS);

const candidateArbitrary: fc.Arbitrary<CreditEntry> = fc.oneof(
  fc.record({
    kind: fc.constant("grant" as const),
    idempotencyKey: keyArbitrary,
    credits: creditsArbitrary,
  }),
  fc.record({
    kind: fc.constant("spend" as const),
    idempotencyKey: keyArbitrary,
    credits: creditsArbitrary,
  }),
  fc.record({
    kind: fc.constant("reversal" as const),
    idempotencyKey: keyArbitrary,
    credits: creditsArbitrary,
    reversesKey: keyArbitrary,
  }),
);

propertyTest.prop([fc.array(candidateArbitrary, { maxLength: 40 })])(
  "balanceOf equals the running balanceAfter and no accepted spend leaves a negative balance",
  (candidates) => {
    const ledger: CreditEntry[] = [];
    let runningBalance = 0;

    for (const candidate of candidates) {
      const judgement = judgeCreditEntry(ledger, candidate);
      if (!judgement.ok) continue;

      if (judgement.outcome === "append") ledger.push(candidate);
      runningBalance = judgement.balanceAfter;

      expect(balanceOf(ledger)).toBe(runningBalance);
      if (candidate.kind === "spend")
        expect(runningBalance).toBeGreaterThanOrEqual(0);
    }
  },
);

propertyTest.prop([fc.array(candidateArbitrary, { maxLength: 40 })])(
  "a ledger built from accepted appends never holds one idempotency key twice",
  (candidates) => {
    const ledger: CreditEntry[] = [];
    for (const candidate of candidates) {
      const judgement = judgeCreditEntry(ledger, candidate);
      if (judgement.ok && judgement.outcome === "append")
        ledger.push(candidate);
    }
    const keys = ledger.map((entry) => entry.idempotencyKey);
    expect(new Set(keys).size).toBe(keys.length);
  },
);
