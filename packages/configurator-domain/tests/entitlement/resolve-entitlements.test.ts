import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import {
  ORGANIZATION_KINDS,
  UNRESTRICTED_ENTITLEMENTS,
  canUseTier,
  freeConsumerEntitlements,
  resolveEntitlements,
  type EntitlementFacts,
  type OrganizationKind,
} from "../../src/index.js";
import { consumerFacts as consumerFactsWith } from "../support/entitlement-fixtures.js";

const MAX_EPOCH_MS = 8.64e15;
const EXPIRY_MS = Date.UTC(2027, 0, 24, 12);
const FREE_FIGURE = 3;

const consumerFacts = (
  overrides: Partial<EntitlementFacts>,
): EntitlementFacts =>
  consumerFactsWith({ freeNewKitchensPerDay: FREE_FIGURE, ...overrides });

const instantArbitrary = fc.integer({
  min: -MAX_EPOCH_MS,
  max: MAX_EPOCH_MS,
});
const passArbitrary = fc.option(instantArbitrary, { nil: undefined });

describe("the organization kinds", () => {
  it("name consumer and manufacturer, and nothing else", () => {
    expect([...ORGANIZATION_KINDS].sort()).toEqual([
      "consumer",
      "manufacturer",
    ]);
  });

  it("are frozen", () => {
    expect(Object.isFrozen(ORGANIZATION_KINDS)).toBe(true);
  });
});

describe("a manufacturer organization", () => {
  it("is handed the very unrestricted object whatever the pass, the clock or the figure", () => {
    const wildFigure = fc.oneof(
      fc.integer({ min: -5, max: 5 }),
      fc.double({ noDefaultInfinity: false, noNaN: false }),
    );

    fc.assert(
      fc.property(
        fc.oneof(instantArbitrary, fc.constant(Number.NaN)),
        fc.oneof(passArbitrary, fc.constant(Number.NaN)),
        wildFigure,
        (nowMs, premiumPassExpiresAtMs, freeNewKitchensPerDay) => {
          const resolved = resolveEntitlements({
            organizationKind: "manufacturer",
            nowMs,
            premiumPassExpiresAtMs,
            freeNewKitchensPerDay,
          });

          expect(resolved).toBe(UNRESTRICTED_ENTITLEMENTS);
        },
      ),
      { numRuns: 300 },
    );
  });

  it.each([-1, 1.5, Number.NaN])(
    "validates nothing, so a figure of %s is not refused",
    (freeNewKitchensPerDay) => {
      expect(
        resolveEntitlements({
          organizationKind: "manufacturer",
          nowMs: Number.NaN,
          freeNewKitchensPerDay,
        }),
      ).toBe(UNRESTRICTED_ENTITLEMENTS);
    },
  );
});

describe("a kind outside the union", () => {
  it.each(["admin", "", "__proto__", "Consumer"])(
    "throws an Error naming %j, never answering unrestricted or free",
    (kind) => {
      const facts = consumerFacts({
        organizationKind: kind as OrganizationKind,
      });

      expect(() => resolveEntitlements(facts)).toThrow(Error);
      expect(() => resolveEntitlements(facts)).toThrow(JSON.stringify(kind));
    },
  );
});

describe("a consumer organization without a pass", () => {
  it("is handed the free entitlements carrying the configured figure", () => {
    expect(resolveEntitlements(consumerFacts({}))).toEqual(
      freeConsumerEntitlements(FREE_FIGURE),
    );
  });

  it("treats an explicitly absent pass as no pass", () => {
    expect(
      resolveEntitlements(consumerFacts({ premiumPassExpiresAtMs: undefined })),
    ).toEqual(freeConsumerEntitlements(FREE_FIGURE));
  });

  it("accepts a figure of zero", () => {
    expect(
      resolveEntitlements(consumerFacts({ freeNewKitchensPerDay: 0 })),
    ).toEqual(freeConsumerEntitlements(0));
  });
});

describe("a consumer organization with a premium pass", () => {
  it("unlocks premium one millisecond before the expiry and keeps the figure", () => {
    const resolved = resolveEntitlements(
      consumerFacts({
        nowMs: EXPIRY_MS - 1,
        premiumPassExpiresAtMs: EXPIRY_MS,
      }),
    );

    expect(canUseTier(resolved, "premium")).toBe(true);
    expect(canUseTier(resolved, "basic")).toBe(true);
    expect(resolved.unlockedTiers).toEqual(["basic", "premium"]);
    expect(resolved.newKitchensPerDay).toBe(FREE_FIGURE);
  });

  it("locks premium at the expiry itself", () => {
    const resolved = resolveEntitlements(
      consumerFacts({ nowMs: EXPIRY_MS, premiumPassExpiresAtMs: EXPIRY_MS }),
    );

    expect(resolved).toEqual(freeConsumerEntitlements(FREE_FIGURE));
  });

  it("locks premium after the expiry", () => {
    const resolved = resolveEntitlements(
      consumerFacts({
        nowMs: EXPIRY_MS + 1,
        premiumPassExpiresAtMs: EXPIRY_MS,
      }),
    );

    expect(canUseTier(resolved, "premium")).toBe(false);
  });

  it("unlocks premium exactly while now is before the expiry, for any two instants", () => {
    fc.assert(
      fc.property(instantArbitrary, instantArbitrary, (nowMs, expiryMs) => {
        const resolved = resolveEntitlements(
          consumerFacts({ nowMs, premiumPassExpiresAtMs: expiryMs }),
        );

        expect(canUseTier(resolved, "premium")).toBe(nowMs < expiryMs);
        expect(resolved.newKitchensPerDay).toBe(FREE_FIGURE);
      }),
      { numRuns: 300 },
    );
  });

  it("hands out a frozen value", () => {
    const resolved = resolveEntitlements(
      consumerFacts({ nowMs: 0, premiumPassExpiresAtMs: 1 }),
    );

    expect(Object.isFrozen(resolved)).toBe(true);
    expect(Object.isFrozen(resolved.unlockedTiers)).toBe(true);
  });
});

describe("a consumer organization given inputs that are not valid", () => {
  const BAD_FIGURES: readonly (readonly [string, number])[] = [
    ["negative", -1],
    ["fractional", 0.5],
    ["NaN", Number.NaN],
    ["infinite", Number.POSITIVE_INFINITY],
    ["above the safe integers", Number.MAX_SAFE_INTEGER + 1],
  ];
  const BAD_INSTANTS: readonly (readonly [string, number])[] = [
    ["NaN", Number.NaN],
    ["positive infinity", Number.POSITIVE_INFINITY],
    ["negative infinity", Number.NEGATIVE_INFINITY],
    ["beyond the latest instant", MAX_EPOCH_MS + 1],
    ["before the earliest instant", -MAX_EPOCH_MS - 1],
  ];

  it.each(BAD_FIGURES)("throws RangeError for a %s figure", (_, figure) => {
    expect(() =>
      resolveEntitlements(consumerFacts({ freeNewKitchensPerDay: figure })),
    ).toThrow(RangeError);
  });

  it.each(BAD_FIGURES)(
    "throws RangeError for a %s figure even when a pass is live",
    (_, figure) => {
      expect(() =>
        resolveEntitlements(
          consumerFacts({
            freeNewKitchensPerDay: figure,
            nowMs: 0,
            premiumPassExpiresAtMs: 1,
          }),
        ),
      ).toThrow(RangeError);
    },
  );

  it.each(BAD_INSTANTS)("throws RangeError for a %s nowMs", (_, instant) => {
    expect(() =>
      resolveEntitlements(consumerFacts({ nowMs: instant })),
    ).toThrow(RangeError);
  });

  it.each(BAD_INSTANTS)(
    "throws RangeError for a %s pass expiry, never a silent unlock",
    (_, instant) => {
      expect(() =>
        resolveEntitlements(consumerFacts({ premiumPassExpiresAtMs: instant })),
      ).toThrow(RangeError);
    },
  );

  it("accepts the two extreme instants", () => {
    expect(() =>
      resolveEntitlements(
        consumerFacts({
          nowMs: -MAX_EPOCH_MS,
          premiumPassExpiresAtMs: MAX_EPOCH_MS,
        }),
      ),
    ).not.toThrow();
  });
});

describe("a consumer organization given the unlimited marker as its free figure", () => {
  const unlimitedFigure = "unlimited" as unknown as number;

  it("is refused without a pass", () => {
    expect(() =>
      resolveEntitlements(
        consumerFacts({ freeNewKitchensPerDay: unlimitedFigure }),
      ),
    ).toThrow(RangeError);
  });

  it("is refused with a live pass, which builds its value another way", () => {
    expect(() =>
      resolveEntitlements(
        consumerFacts({
          freeNewKitchensPerDay: unlimitedFigure,
          nowMs: 0,
          premiumPassExpiresAtMs: 1,
        }),
      ),
    ).toThrow(RangeError);
  });

  it("is refused by freeConsumerEntitlements", () => {
    expect(() => freeConsumerEntitlements(unlimitedFigure)).toThrow(RangeError);
  });
});

describe("a kind no JSON text can describe", () => {
  it("still names it in the error", () => {
    const facts = consumerFacts({
      organizationKind: 10n as unknown as OrganizationKind,
    });

    expect(() => resolveEntitlements(facts)).toThrow(
      /Unhandled organization kind: 10/,
    );
  });
});
