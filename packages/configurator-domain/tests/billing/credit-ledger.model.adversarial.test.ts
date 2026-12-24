import { fc, test as propertyTest } from "@fast-check/vitest";
import { expect } from "vitest";

import {
  balanceOf,
  isInDebt,
  judgeCreditEntry,
  MAX_CREDITS_PER_ENTRY,
  type CreditEntry,
  type CreditEntryJudgement,
} from "../../src/index.js";

// An independent reference of the ledger rules, written from the contract (design-spec M22 W1 item 3) with none of
// the production helpers: it keeps its own key map, reversed-grant set and running balance.

interface ReferenceModel {
  readonly entryByKey: Map<string, CreditEntry>;
  readonly reversedGrantKeys: Set<string>;
  balance: number;
}

const KEY_CHARACTERS =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789:_-";

function isReferenceKey(key: string): boolean {
  if (key.length < 1 || key.length > 200) return false;
  for (let index = 0; index < key.length; index += 1) {
    if (!KEY_CHARACTERS.includes(key.charAt(index))) return false;
  }
  return true;
}

function isReferenceAmount(credits: number): boolean {
  return (
    Number.isInteger(credits) &&
    credits >= 1 &&
    credits <= MAX_CREDITS_PER_ENTRY
  );
}

function newModel(): ReferenceModel {
  return { entryByKey: new Map(), reversedGrantKeys: new Set(), balance: 0 };
}

function isSameEntry(left: CreditEntry, right: CreditEntry): boolean {
  if (left.kind !== right.kind || left.credits !== right.credits) return false;
  if (left.kind === "reversal" && right.kind === "reversal")
    return left.reversesKey === right.reversesKey;
  return true;
}

function signedAmount(entry: CreditEntry): number {
  return entry.kind === "grant" ? entry.credits : -entry.credits;
}

function referenceRefusal(
  model: ReferenceModel,
  candidate: CreditEntry,
): string | undefined {
  if (candidate.kind === "grant") return undefined;
  if (candidate.kind === "spend")
    return candidate.credits > model.balance
      ? "INSUFFICIENT_CREDIT"
      : undefined;
  const grant = model.entryByKey.get(candidate.reversesKey);
  if (grant?.kind !== "grant") return "UNKNOWN_GRANT";
  if (model.reversedGrantKeys.has(candidate.reversesKey))
    return "ALREADY_REVERSED";
  return candidate.credits > grant.credits
    ? "REVERSAL_EXCEEDS_GRANT"
    : undefined;
}

function referenceJudge(
  model: ReferenceModel,
  candidate: CreditEntry,
): CreditEntryJudgement {
  if (!isReferenceKey(candidate.idempotencyKey))
    return { ok: false, code: "INVALID_IDEMPOTENCY_KEY" };
  if (!isReferenceAmount(candidate.credits))
    return { ok: false, code: "INVALID_CREDITS" };
  const existing = model.entryByKey.get(candidate.idempotencyKey);
  if (existing) {
    return isSameEntry(existing, candidate)
      ? { ok: true, outcome: "replay", balanceAfter: model.balance }
      : { ok: false, code: "IDEMPOTENCY_CONFLICT" };
  }
  const refusal = referenceRefusal(model, candidate);
  if (refusal) return { ok: false, code: refusal as never };
  return {
    ok: true,
    outcome: "append",
    balanceAfter: model.balance + signedAmount(candidate),
  };
}

function applyToModel(model: ReferenceModel, candidate: CreditEntry): void {
  model.entryByKey.set(candidate.idempotencyKey, candidate);
  model.balance += signedAmount(candidate);
  if (candidate.kind === "reversal")
    model.reversedGrantKeys.add(candidate.reversesKey);
}

// Few keys and amounts so sequences hit replays, conflicts, double reversals and debt as often as plain appends.
// A candidate is never malformed in both key and amount at once: that precedence is the implementation's choice.
const POOL_KEYS = ["k1", "k2", "k3", "k4", "k5", "a:b_c-d"];
const INVALID_KEYS = ["", "bad key", "k\n", "k".repeat(201), "kéy"];
const VALID_AMOUNTS = [1, 2, 3, 5, 10, 999_999, MAX_CREDITS_PER_ENTRY];
const INVALID_AMOUNTS = [
  0,
  -1,
  1.5,
  Number.NaN,
  Number.POSITIVE_INFINITY,
  MAX_CREDITS_PER_ENTRY + 1,
  Number.MAX_SAFE_INTEGER,
];

const wellFormedAmount = fc.constantFrom(...VALID_AMOUNTS);
const poolKey = fc.constantFrom(...POOL_KEYS);

const wellFormedCandidate: fc.Arbitrary<CreditEntry> = fc.oneof(
  fc.record({
    kind: fc.constantFrom("grant" as const, "spend" as const),
    idempotencyKey: poolKey,
    credits: wellFormedAmount,
  }),
  fc.record({
    kind: fc.constant("reversal" as const),
    idempotencyKey: poolKey,
    credits: wellFormedAmount,
    reversesKey: fc.constantFrom(...POOL_KEYS, "never-granted"),
  }),
);

const badAmountCandidate: fc.Arbitrary<CreditEntry> = fc.record({
  kind: fc.constantFrom("grant" as const, "spend" as const),
  idempotencyKey: poolKey,
  credits: fc.constantFrom(...INVALID_AMOUNTS),
});

const badKeyCandidate: fc.Arbitrary<CreditEntry> = fc.record({
  kind: fc.constantFrom("grant" as const, "spend" as const),
  idempotencyKey: fc.constantFrom(...INVALID_KEYS),
  credits: wellFormedAmount,
});

const candidateArbitrary = fc.oneof(
  { arbitrary: wellFormedCandidate, weight: 12 },
  { arbitrary: badAmountCandidate, weight: 1 },
  { arbitrary: badKeyCandidate, weight: 1 },
);

propertyTest.prop([fc.array(candidateArbitrary, { maxLength: 60 })], {
  numRuns: 1000,
})(
  "judgeCreditEntry agrees with an independent reference on every answer of a command sequence",
  (candidates) => {
    const ledger: CreditEntry[] = [];
    const model = newModel();

    for (const candidate of candidates) {
      const judgement = judgeCreditEntry(ledger, candidate);

      expect(judgement).toEqual(referenceJudge(model, candidate));

      if (judgement.ok && judgement.outcome === "append") {
        ledger.push(candidate);
        applyToModel(model, candidate);
      }
      expect(balanceOf(ledger)).toBe(model.balance);
      expect(isInDebt(ledger)).toBe(model.balance < 0);
    }
  },
);

propertyTest.prop([fc.array(candidateArbitrary, { maxLength: 60 })], {
  numRuns: 500,
})(
  "debt exists only after a reversal, and every appended entry replays identically afterwards",
  (candidates) => {
    const ledger: CreditEntry[] = [];

    for (const candidate of candidates) {
      const judgement = judgeCreditEntry(ledger, candidate);
      if (judgement.ok && judgement.outcome === "append")
        ledger.push(candidate);
    }

    if (isInDebt(ledger)) {
      expect(ledger.some((entry) => entry.kind === "reversal")).toBe(true);
    }
    const balance = balanceOf(ledger);
    for (const entry of ledger) {
      expect(judgeCreditEntry(ledger, entry)).toEqual({
        ok: true,
        outcome: "replay",
        balanceAfter: balance,
      });
    }
  },
);

propertyTest.prop([fc.array(candidateArbitrary, { maxLength: 40 })], {
  numRuns: 500,
})(
  "a key held by the ledger is never accepted for a different entry, whichever kind it comes back as",
  (candidates) => {
    const ledger: CreditEntry[] = [];
    for (const candidate of candidates) {
      const judgement = judgeCreditEntry(ledger, candidate);
      if (judgement.ok && judgement.outcome === "append")
        ledger.push(candidate);
    }

    for (const held of ledger) {
      const differentKinds: CreditEntry[] = [
        { kind: "grant", idempotencyKey: held.idempotencyKey, credits: 7 },
        { kind: "spend", idempotencyKey: held.idempotencyKey, credits: 7 },
        {
          kind: "reversal",
          idempotencyKey: held.idempotencyKey,
          credits: 7,
          reversesKey: held.idempotencyKey,
        },
      ].filter(
        (candidate) => !isSameEntry(candidate as CreditEntry, held),
      ) as CreditEntry[];

      for (const candidate of differentKinds) {
        const judgement = judgeCreditEntry(ledger, candidate);
        expect(judgement).toEqual({ ok: false, code: "IDEMPOTENCY_CONFLICT" });
      }
    }
  },
);
