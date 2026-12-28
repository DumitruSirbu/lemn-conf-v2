import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import {
  UNRESTRICTED_ENTITLEMENTS,
  canUse,
  freeConsumerEntitlements,
  type Entitlements,
  type EntitlementSubject,
} from "../../src/index.js";

const INVALID_COUNTS: readonly (readonly [string, number])[] = [
  ["negative", -1],
  ["fractional", 1.5],
  ["NaN", Number.NaN],
  ["positive infinity", Number.POSITIVE_INFINITY],
  ["negative infinity", Number.NEGATIVE_INFINITY],
  ["above the safe integers", Number.MAX_SAFE_INTEGER + 1],
];

const newKitchen = (usedToday: number): EntitlementSubject => ({
  kind: "new-kitchen",
  usedToday,
});

describe("canUse for a new kitchen against a daily figure", () => {
  const figure = 3;
  const free = freeConsumerEntitlements(figure);

  it("allows the last kitchen of the day, one below the figure", () => {
    expect(canUse(free, newKitchen(figure - 1))).toBe(true);
  });

  it("refuses at the figure", () => {
    expect(canUse(free, newKitchen(figure))).toBe(false);
  });

  it("refuses above the figure", () => {
    expect(canUse(free, newKitchen(figure + 1))).toBe(false);
  });

  it("refuses everything when the figure is zero, even before the first kitchen", () => {
    expect(canUse(freeConsumerEntitlements(0), newKitchen(0))).toBe(false);
  });

  it("answers usedToday < figure for every figure in 0 to 50 and every count in 0 to 60", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 50 }),
        fc.integer({ min: 0, max: 60 }),
        (perDay, usedToday) => {
          expect(
            canUse(freeConsumerEntitlements(perDay), newKitchen(usedToday)),
          ).toBe(usedToday < perDay);
        },
      ),
      { numRuns: 500 },
    );
  });
});

describe("canUse for a new kitchen with no daily limit", () => {
  it.each([0, 1, 1000, Number.MAX_SAFE_INTEGER])(
    "allows a count of %d",
    (usedToday) => {
      expect(canUse(UNRESTRICTED_ENTITLEMENTS, newKitchen(usedToday))).toBe(
        true,
      );
    },
  );
});

describe("a count that cannot be a count of kitchens", () => {
  const unlimitedAndFree: readonly (readonly [string, Entitlements])[] = [
    ["unrestricted", UNRESTRICTED_ENTITLEMENTS],
    ["free", freeConsumerEntitlements(2)],
  ];

  describe.each(unlimitedAndFree)("under %s entitlements", (_name, held) => {
    it.each(INVALID_COUNTS)(
      "throws RangeError for a %s usedToday",
      (_, bad) => {
        expect(() => canUse(held, newKitchen(bad))).toThrow(RangeError);
      },
    );
  });
});

describe("a caller-built figure that cannot be a daily limit", () => {
  const withFigure = (newKitchensPerDay: unknown): Entitlements =>
    ({
      unlockedTiers: ["basic"],
      newKitchensPerDay,
    }) as Entitlements;

  const invalidFigures: readonly (readonly [string, unknown])[] = [
    ...INVALID_COUNTS,
    ["an unknown word", "plenty"],
    ["missing", undefined],
  ];

  it.each(invalidFigures)(
    "throws RangeError when the figure is %s",
    (_, bad) => {
      expect(() => canUse(withFigure(bad), newKitchen(0))).toThrow(RangeError);
    },
  );

  it("accepts the unlimited marker a caller built by hand", () => {
    expect(canUse(withFigure("unlimited"), newKitchen(5))).toBe(true);
  });
});

describe("freeConsumerEntitlements", () => {
  it.each(INVALID_COUNTS)("throws RangeError for a %s figure", (_, bad) => {
    expect(() => freeConsumerEntitlements(bad)).toThrow(RangeError);
  });

  it("accepts zero and the largest safe integer", () => {
    expect(freeConsumerEntitlements(0).newKitchensPerDay).toBe(0);
    expect(
      freeConsumerEntitlements(Number.MAX_SAFE_INTEGER).newKitchensPerDay,
    ).toBe(Number.MAX_SAFE_INTEGER);
  });

  it("unlocks basic only and carries the figure it was given", () => {
    expect(freeConsumerEntitlements(4)).toEqual({
      unlockedTiers: ["basic"],
      newKitchensPerDay: 4,
    });
  });

  it("is frozen, and so is its tier list", () => {
    const held = freeConsumerEntitlements(1);

    expect(Object.isFrozen(held)).toBe(true);
    expect(Object.isFrozen(held.unlockedTiers)).toBe(true);
    expect(() => {
      (held as { newKitchensPerDay: number }).newKitchensPerDay = 99;
    }).toThrow(TypeError);
  });
});

describe("the unrestricted entitlements", () => {
  it("carry the unlimited marker, not a large number", () => {
    expect(UNRESTRICTED_ENTITLEMENTS.newKitchensPerDay).toBe("unlimited");
  });
});
