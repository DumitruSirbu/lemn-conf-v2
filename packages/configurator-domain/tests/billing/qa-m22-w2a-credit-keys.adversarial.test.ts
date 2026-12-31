// Adversarial pass over M22 W2-A's composers. `credit-keys.test.ts` sweeps the provider names they accept and names
// a few they refuse; this sweeps the refusing side, against D16's column shape written out here.
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import {
  InvalidCreditKeyError,
  grantKeyOf,
  reversalKeyOf,
} from "../../src/billing/credit-keys.js";

const PROVIDER_COLUMN_SHAPE = /^[a-z][a-z0-9-]{0,39}$/;
const EVERY_CODE_UNIT = Array.from({ length: 0x10000 }, (_unused, code) =>
  String.fromCharCode(code),
);

function isComposed(compose: () => string): boolean {
  try {
    compose();
    return true;
  } catch (error) {
    if (error instanceof InvalidCreditKeyError) return false;
    throw error;
  }
}

describe("the provider name a key is composed from", () => {
  it.each([
    ["first", (unit: string) => `${unit}ock`, /^[a-z]$/],
    ["last", (unit: string) => `moc${unit}`, /^[a-z0-9-]$/],
  ])(
    "takes exactly the column's code units in the %s place",
    (_place, providerWith, allowed) => {
      const disagreements = EVERY_CODE_UNIT.filter(
        (unit) =>
          isComposed(() => grantKeyOf(providerWith(unit), "pay_1")) !==
          allowed.test(unit),
      );

      expect(disagreements).toEqual([]);
    },
  );

  test.prop(
    [
      fc.oneof(
        fc.string({ unit: "binary", maxLength: 45 }),
        fc.stringMatching(/^[a-z0-9:\n-]{0,45}$/),
      ),
    ],
    { numRuns: 1000 },
  )(
    "is refused by both composers exactly when the column would refuse it",
    (provider) => {
      const isStorable = PROVIDER_COLUMN_SHAPE.test(provider);

      expect(isComposed(() => grantKeyOf(provider, "pay_1"))).toBe(isStorable);
      expect(isComposed(() => reversalKeyOf(provider, "pay_1"))).toBe(
        isStorable,
      );
    },
  );
});
