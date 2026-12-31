import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import {
  InvalidCreditKeyError,
  SPEND_PURPOSES,
  grantKeyOf,
  isReversalKeyFor,
  isSpendKey,
  reversalKeyOf,
  spendKeyOf,
  type SpendPurpose,
} from "../../src/billing/credit-keys.js";
import { isValidIdempotencyKey } from "../../src/billing/credit-rules.js";

const LONGEST_PROVIDER = `p${"-".repeat(39)}`;
const LONGEST_PAYMENT_ID = "I".repeat(150);

const providerNames = fc.stringMatching(/^[a-z][a-z0-9-]{0,39}$/);
const paymentIds = fc.stringMatching(/^[A-Za-z0-9:_-]{1,150}$/);
/** Weighted toward the alphabet and the length limit, so both arms of the composer are reached. */
const clientSuffixes = fc.oneof(
  fc.string({ unit: "binary", maxLength: 12 }),
  fc.stringMatching(/^[A-Za-z0-9:_-]{1,200}$/),
  fc.constantFrom("", "grant:mock:1", "reversal:mock:1", "a b"),
);

function composedOrRefused(compose: () => string): string {
  try {
    return compose();
  } catch (error) {
    expect(error).toBeInstanceOf(InvalidCreditKeyError);
    return "refused";
  }
}

describe("the keys a grant, a reversal and a spend take", () => {
  it("names the source first, then the provider or purpose", () => {
    expect(grantKeyOf("mock", "pay_1")).toBe("grant:mock:pay_1");
    expect(reversalKeyOf("mock", "pay_1")).toBe("reversal:mock:pay_1");
    expect(spendKeyOf("mint", "attempt-1")).toBe("spend:mint:attempt-1");
    expect(SPEND_PURPOSES).toEqual(["mint", "copy", "pass"]);
  });

  test.prop([clientSuffixes], { numRuns: 500 })(
    "composes, for any client suffix, a valid key under its own purpose or refuses it, never a rewritten one",
    (suffix) => {
      const keys = SPEND_PURPOSES.map((purpose) =>
        composedOrRefused(() => spendKeyOf(purpose, suffix)),
      );

      const isStorable = isValidIdempotencyKey(`spend:mint:${suffix}`);
      const expected = SPEND_PURPOSES.map((purpose) =>
        isValidIdempotencyKey(suffix) &&
        isValidIdempotencyKey(`spend:${purpose}:${suffix}`)
          ? `spend:${purpose}:${suffix}`
          : "refused",
      );
      expect(keys).toEqual(expected);
      expect(keys[0] === "refused").toBe(!isStorable || suffix === "");
    },
  );

  test.prop([providerNames, paymentIds], {
    numRuns: 500,
    examples: [[LONGEST_PROVIDER, LONGEST_PAYMENT_ID]],
  })(
    "composes a storable grant and reversal key for every provider and payment id the columns accept",
    (provider, paymentId) => {
      const keys = [
        grantKeyOf(provider, paymentId),
        reversalKeyOf(provider, paymentId),
      ];

      expect(keys.every(isValidIdempotencyKey)).toBe(true);
      expect(keys).toEqual([
        `grant:${provider}:${paymentId}`,
        `reversal:${provider}:${paymentId}`,
      ]);
    },
  );

  it("knows every composed spend key as a spend's", () => {
    const composed = SPEND_PURPOSES.map((purpose) =>
      spendKeyOf(purpose, "grant:mock:pay_1"),
    );

    expect(composed.map(isSpendKey)).toEqual([true, true, true]);
    expect(isSpendKey("spend:pass::")).toBe(true);
  });

  it.each([
    grantKeyOf("mock", "pay_1"),
    reversalKeyOf("mock", "pay_1"),
    "attempt-1",
    "spend:",
    "spend:mint",
    "spend:mint:",
    "spend:gift:attempt-1",
    "Spend:mint:attempt-1",
    "xspend:mint:attempt-1",
  ])("does not take %s for a spend's key", (key) => {
    expect(isSpendKey(key)).toBe(false);
  });

  it("knows a composed reversal key as that of the grant composed from the same parts", () => {
    const grant = grantKeyOf("mock", "pay:1");

    expect(isReversalKeyFor(grant, reversalKeyOf("mock", "pay:1"))).toBe(true);
  });

  it.each([
    ["another payment's", "grant:mock:pay_1", "reversal:mock:pay_2"],
    ["the grant's own", "grant:mock:pay_1", "grant:mock:pay_1"],
    ["one with more after it", "grant:mock:pay_1", "reversal:mock:pay_1:2"],
    ["a spend's", "grant:mock:pay_1", "spend:mint:pay_1"],
    ["one for a spend", "spend:mint:pay_1", "reversal:mint:pay_1"],
    ["one for a reversal", "reversal:mock:pay_1", "reversal:mock:pay_1"],
  ])("does not take %s key for a grant's reversal", (_label, grant, key) => {
    expect(isReversalKeyFor(grant, key)).toBe(false);
  });

  it("takes a suffix that fills the key to 200 characters and refuses one more", () => {
    const room = 200 - "spend:mint:".length;

    expect(spendKeyOf("mint", "a".repeat(room))).toHaveLength(200);
    expect(() => spendKeyOf("mint", "a".repeat(room + 1))).toThrow(
      InvalidCreditKeyError,
    );
  });

  it.each([
    ["an empty payment id", "mock", ""],
    ["no payment id", "mock", undefined as unknown as string],
    ["a payment id with a space", "mock", "pay 1"],
    ["an empty provider", "", "pay_1"],
    ["no provider", undefined as unknown as string, "pay_1"],
    ["a null provider", null as unknown as string, "pay_1"],
    ["a provider with a colon, which would split two ways", "mock:a", "pay_1"],
    ["a provider in capitals", "Mock", "pay_1"],
    ["a provider of 41 characters", `${LONGEST_PROVIDER}x`, "pay_1"],
  ])("refuses %s for a grant and a reversal", (_label, provider, paymentId) => {
    expect(() => grantKeyOf(provider, paymentId)).toThrow(
      InvalidCreditKeyError,
    );
    expect(() => reversalKeyOf(provider, paymentId)).toThrow(
      InvalidCreditKeyError,
    );
  });

  it.each([
    ["empty", ""],
    ["missing", undefined],
    ["not text", 7],
    ["an object without a prototype", Object.create(null) as unknown],
  ])(
    "refuses a spend suffix that is %s instead of sharing one key",
    (_l, sent) => {
      expect(() => spendKeyOf("pass", sent as string)).toThrow(
        InvalidCreditKeyError,
      );
    },
  );

  it("refuses a spend purpose it does not know", () => {
    expect(() => spendKeyOf("gift" as SpendPurpose, "attempt-1")).toThrow(
      InvalidCreditKeyError,
    );
  });

  it("leaves the client's text out of a refusal", () => {
    expect(() => spendKeyOf("copy", "s3cret value")).toThrow(
      expect.objectContaining({
        name: "InvalidCreditKeyError",
        message: expect.not.stringContaining("s3cret") as unknown,
      }) as Error,
    );
  });
});
