// W2-2, W2-3, W2-7 against values the types forbid but a runtime can still hand over: null, numeric strings, BigInt,
// boxed numbers, -0, Infinity, arrays. The property that matters is that none of them silently unlocks anything: a
// value is either refused with a RangeError (or an Error naming the kind) or answered exactly as its number would be.
import { describe, expect, it } from "vitest";

import * as domain from "../../src/index.js";
import {
  INSERTABLE_BODY_DEFINITIONS,
  UNRESTRICTED_ENTITLEMENTS,
  canUse,
  canUseTier,
  freeConsumerEntitlements,
  resolveEntitlements,
  type Entitlements,
  type EntitlementSubject,
  type OrganizationKind,
} from "../../src/index.js";
import { consumerFacts } from "../support/entitlement-fixtures.js";

const NOT_NUMBERS: readonly (readonly [string, unknown])[] = [
  ["null", null],
  ["undefined", undefined],
  ["a numeric string", "1"],
  ["a numeric string of zero", "0"],
  ["a boolean", true],
  ["a BigInt", 1n],
  ["a boxed number", new Number(1)],
  ["an array holding a number", [1]],
  ["an object", {}],
];

const asNumber = (value: unknown): number => value as number;

const newKitchen = (usedToday: unknown): EntitlementSubject =>
  ({ kind: "new-kitchen", usedToday }) as EntitlementSubject;

describe("a usedToday that is not a number of kitchens", () => {
  describe.each([
    ["unrestricted", UNRESTRICTED_ENTITLEMENTS],
    ["a figure of 3", freeConsumerEntitlements(3)],
  ])("under %s", (_, held) => {
    it.each(NOT_NUMBERS)("refuses %s with a RangeError", (_, value) => {
      expect(() => canUse(held, newKitchen(value))).toThrow(RangeError);
    });
  });

  it("reads negative zero as zero kitchens, never as a refusal or an unlock", () => {
    expect(canUse(freeConsumerEntitlements(1), newKitchen(-0))).toBe(true);
    expect(canUse(freeConsumerEntitlements(0), newKitchen(-0))).toBe(false);
    expect(canUse(UNRESTRICTED_ENTITLEMENTS, newKitchen(-0))).toBe(true);
  });
});

describe("a caller-built daily figure that is not a number of kitchens", () => {
  const withFigure = (figure: unknown): Entitlements =>
    ({ unlockedTiers: ["basic"], newKitchensPerDay: figure }) as Entitlements;

  const hostileFigures: readonly (readonly [string, unknown])[] = [
    ...NOT_NUMBERS,
    ["an upper-case unlimited marker", "UNLIMITED"],
    ["an unlimited marker with a space", "unlimited "],
    ["a BigInt zero", 0n],
  ];

  it.each(hostileFigures)(
    "is refused as the figure, %s, even for a count of zero",
    (_, figure) => {
      expect(() => canUse(withFigure(figure), newKitchen(0))).toThrow(
        RangeError,
      );
    },
  );

  it("never unlocks a free account's allowance by reading a negative zero figure as more than zero", () => {
    expect(canUse(withFigure(-0), newKitchen(0))).toBe(false);
  });
});

describe("freeConsumerEntitlements given a figure that is not a number", () => {
  it.each(NOT_NUMBERS)("refuses %s", (_, figure) => {
    expect(() => freeConsumerEntitlements(asNumber(figure))).toThrow(
      RangeError,
    );
  });

  it("refuses the word that means no limit: a free account is never unlimited by a configuration string", () => {
    expect(() => freeConsumerEntitlements(asNumber("unlimited"))).toThrow(
      RangeError,
    );
  });

  it("answers a negative zero figure as a limit of nothing", () => {
    const held = freeConsumerEntitlements(-0);

    expect(canUse(held, newKitchen(0))).toBe(false);
  });
});

describe("resolveEntitlements for a consumer given a value that is not a number", () => {
  it.each(NOT_NUMBERS)("refuses %s as the figure", (_, value) => {
    expect(() =>
      resolveEntitlements(
        consumerFacts({ freeNewKitchensPerDay: asNumber(value) }),
      ),
    ).toThrow(RangeError);
  });

  it("refuses the word that means no limit as the figure, never answering a free account with no daily limit", () => {
    expect(() =>
      resolveEntitlements(
        consumerFacts({ freeNewKitchensPerDay: asNumber("unlimited") }),
      ),
    ).toThrow(RangeError);
  });

  it.each(NOT_NUMBERS.filter(([, value]) => value !== undefined))(
    "refuses %s as the clock",
    (_, value) => {
      expect(() =>
        resolveEntitlements(consumerFacts({ nowMs: asNumber(value) })),
      ).toThrow(RangeError);
    },
  );

  it("refuses an absent clock", () => {
    expect(() =>
      resolveEntitlements(consumerFacts({ nowMs: asNumber(undefined) })),
    ).toThrow(RangeError);
  });

  it.each(NOT_NUMBERS.filter(([, value]) => value !== undefined))(
    "refuses %s as a pass expiry rather than reading it as no pass or as a pass that never ends",
    (_, value) => {
      expect(() =>
        resolveEntitlements(
          consumerFacts({ premiumPassExpiresAtMs: asNumber(value) }),
        ),
      ).toThrow(RangeError);
    },
  );

  it("refuses an infinite expiry: a pass has no way to be written as never ending", () => {
    expect(() =>
      resolveEntitlements(
        consumerFacts({ premiumPassExpiresAtMs: Number.POSITIVE_INFINITY }),
      ),
    ).toThrow(RangeError);
  });

  it("treats a negative-zero clock and expiry as the same instant, so premium stays locked", () => {
    const resolved = resolveEntitlements(
      consumerFacts({ nowMs: -0, premiumPassExpiresAtMs: 0 }),
    );

    expect(canUseTier(resolved, "premium")).toBe(false);
  });

  it("answers the same on the instant an expiry is written as 0 and as -0", () => {
    const written = (expiry: number) =>
      canUseTier(
        resolveEntitlements(
          consumerFacts({ nowMs: -1, premiumPassExpiresAtMs: expiry }),
        ),
        "premium",
      );

    expect(written(-0)).toBe(written(0));
    expect(written(0)).toBe(true);
  });
});

describe("a manufacturer organization given hostile facts", () => {
  it.each([null, undefined, "1", 1n, {}, Number.NaN, -0])(
    "is still handed the unrestricted object when every number is %s",
    (hostile) => {
      expect(
        resolveEntitlements({
          organizationKind: "manufacturer",
          nowMs: asNumber(hostile),
          premiumPassExpiresAtMs: asNumber(hostile),
          freeNewKitchensPerDay: asNumber(hostile),
        }),
      ).toBe(UNRESTRICTED_ENTITLEMENTS);
    },
  );
});

describe("an organization kind that is not a member of the union", () => {
  const notMembers: readonly (readonly [string, unknown])[] = [
    ["null", null],
    ["undefined", undefined],
    ["a number", 1],
    ["a symbol", Symbol("manufacturer")],
    ["an array holding a member", ["manufacturer"]],
    ["a boxed member", new String("manufacturer")],
    ["a member with a trailing space", "manufacturer "],
    ["a member in capitals", "MANUFACTURER"],
    ["a prototype key", "toString"],
  ];

  it.each(notMembers)("throws an Error for %s and never answers", (_, kind) => {
    expect(() =>
      resolveEntitlements(
        consumerFacts({ organizationKind: kind as OrganizationKind }),
      ),
    ).toThrow(Error);
  });

  it("names a BigInt kind in the error, as it names a string one", () => {
    const facts = consumerFacts({ organizationKind: 7n as never });

    expect(() => resolveEntitlements(facts)).toThrow(
      /Unhandled organization kind/,
    );
  });
});

describe("a subject that is not one the union names", () => {
  it.each([
    ["a symbol kind", { kind: Symbol("render") }],
    ["a BigInt kind", { kind: 5n }],
    ["a null kind", { kind: null }],
    ["no kind", {}],
    ["an upper-case kind", { kind: "NEW-KITCHEN", usedToday: 0 }],
  ])("throws instead of answering true for %s", (_, subject) => {
    expect(() =>
      canUse(
        UNRESTRICTED_ENTITLEMENTS,
        subject as unknown as EntitlementSubject,
      ),
    ).toThrow(Error);
  });
});

describe("the surface the package index exposes", () => {
  it("keeps the resolver's and the day rule's internal helpers off the index", () => {
    expect(Object.keys(domain)).not.toContain("createEntitlements");
    expect(Object.keys(domain)).not.toContain("assertEpochMilliseconds");
    expect(Object.keys(domain)).not.toContain("FREE_CONSUMER_ENTITLEMENTS");
  });

  it("hands every consumer resolution a value no caller can rewrite", () => {
    const resolved = resolveEntitlements(
      consumerFacts({ nowMs: 0, premiumPassExpiresAtMs: 1 }),
    );

    expect(() => {
      (resolved.unlockedTiers as string[]).push("gold");
    }).toThrow(TypeError);
    expect(() => {
      (resolved as { newKitchensPerDay: unknown }).newKitchensPerDay =
        "unlimited";
    }).toThrow(TypeError);
    expect(
      canUseTier(
        resolveEntitlements(
          consumerFacts({ nowMs: 0, premiumPassExpiresAtMs: 1 }),
        ),
        "premium",
      ),
    ).toBe(true);
  });

  it("does not share one consumer value between two resolutions, so one caller cannot colour another", () => {
    const first = resolveEntitlements(consumerFacts({}));
    const second = resolveEntitlements(consumerFacts({}));

    expect(first).not.toBe(second);
    expect(first.unlockedTiers).not.toBe(second.unlockedTiers);
  });
});

describe("the two subjects do not answer for each other", () => {
  const withPass = resolveEntitlements(
    consumerFacts({ nowMs: 0, premiumPassExpiresAtMs: 1 }),
  );

  it("keeps a daily figure of zero from locking any cabinet type", () => {
    for (const [buildId] of INSERTABLE_BODY_DEFINITIONS) {
      expect(
        canUse(freeConsumerEntitlements(0), { kind: "cabinet-type", buildId }),
      ).toBe(true);
    }
  });

  it("keeps a live premium pass from lifting the daily allowance", () => {
    expect(withPass.newKitchensPerDay).toBe(1);
    expect(canUse(withPass, newKitchen(0))).toBe(true);
    expect(canUse(withPass, newKitchen(1))).toBe(false);
  });

  it("keeps an unlimited allowance from unlocking premium for a caller-built value", () => {
    const unlimitedButBasic = {
      unlockedTiers: ["basic"],
      newKitchensPerDay: "unlimited",
    } as Entitlements;

    expect(canUse(unlimitedButBasic, newKitchen(1_000_000))).toBe(true);
    expect(canUseTier(unlimitedButBasic, "premium")).toBe(false);
  });
});
