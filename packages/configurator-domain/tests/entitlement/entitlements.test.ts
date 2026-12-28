import { describe, expect, it } from "vitest";

import {
  CABINET_TIERS,
  INSERTABLE_BODY_DEFINITIONS,
  UNRESTRICTED_ENTITLEMENTS,
  UnknownCabinetTypeError,
  canUse,
  canUseTier,
  freeConsumerEntitlements,
  type CabinetTier,
  type Entitlements,
} from "../../src/index.js";

const FREE_CONSUMER = freeConsumerEntitlements(1);

const EXPORTED_ENTITLEMENTS: readonly (readonly [string, Entitlements])[] = [
  ["unrestricted", UNRESTRICTED_ENTITLEMENTS],
  ["free consumer", FREE_CONSUMER],
];

const NOTHING_UNLOCKED: Entitlements = {
  unlockedTiers: [],
  newKitchensPerDay: 0,
};

function cabinetType(buildId: string) {
  return { kind: "cabinet-type", buildId } as const;
}

describe("canUse with the live catalogue", () => {
  const insertableBuildIds = INSERTABLE_BODY_DEFINITIONS.map(
    ([buildId]) => buildId,
  );

  it.each(insertableBuildIds)(
    "lets the free consumer use the insertable row %s",
    (buildId) => {
      expect(canUse(FREE_CONSUMER, cabinetType(buildId))).toBe(true);
    },
  );

  it.each(insertableBuildIds)(
    "lets the unrestricted organization use the insertable row %s",
    (buildId) => {
      expect(canUse(UNRESTRICTED_ENTITLEMENTS, cabinetType(buildId))).toBe(
        true,
      );
    },
  );

  it.each([
    ["free consumer", FREE_CONSUMER],
    ["unrestricted", UNRESTRICTED_ENTITLEMENTS],
  ])(
    "throws for a cabinet type the catalogue does not tier (%s)",
    (_, held) => {
      expect(() => canUse(held, cabinetType("no-such-cabinet"))).toThrow(
        UnknownCabinetTypeError,
      );
      expect(() => canUse(held, cabinetType("__proto__"))).toThrow(
        UnknownCabinetTypeError,
      );
    },
  );
});

describe("canUseTier", () => {
  const premium: CabinetTier = "premium";

  it("refuses a premium tier to the free consumer", () => {
    expect(canUseTier(FREE_CONSUMER, premium)).toBe(false);
  });

  it("allows a premium tier to the unrestricted organization", () => {
    expect(canUseTier(UNRESTRICTED_ENTITLEMENTS, premium)).toBe(true);
  });

  it("allows a premium tier to entitlements that unlock it", () => {
    const subscriber: Entitlements = {
      unlockedTiers: [premium],
      newKitchensPerDay: 0,
    };

    expect(canUseTier(subscriber, premium)).toBe(true);
  });

  it.each(CABINET_TIERS)(
    "lets unrestricted entitlements use the %s tier",
    (tier) => {
      expect(canUseTier(UNRESTRICTED_ENTITLEMENTS, tier)).toBe(true);
    },
  );

  it.each([
    ...EXPORTED_ENTITLEMENTS,
    ["nothing unlocked", NOTHING_UNLOCKED] as const,
  ])("lets %s entitlements use the basic tier", (_, held) => {
    expect(canUseTier(held, "basic")).toBe(true);
  });
});

describe("the exported entitlements are read-only", () => {
  it.each(EXPORTED_ENTITLEMENTS)(
    "freezes the %s entitlements and their tier set",
    (_, held) => {
      expect(Object.isFrozen(held)).toBe(true);
      expect(Object.isFrozen(held.unlockedTiers)).toBe(true);
    },
  );

  it("keeps premium locked for the free consumer when a caller tries to unlock it", () => {
    const freeTiers = FREE_CONSUMER.unlockedTiers as CabinetTier[];
    const writableView = FREE_CONSUMER as {
      unlockedTiers: readonly CabinetTier[];
    };

    expect(() => {
      freeTiers.push("premium");
    }).toThrow(TypeError);
    expect(() => {
      writableView.unlockedTiers = UNRESTRICTED_ENTITLEMENTS.unlockedTiers;
    }).toThrow(TypeError);
    expect(canUseTier(FREE_CONSUMER, "premium")).toBe(false);
  });

  it("keeps every tier unlocked for the unrestricted organization when a caller tries to lock one", () => {
    const allTiers = UNRESTRICTED_ENTITLEMENTS.unlockedTiers as CabinetTier[];

    expect(() => {
      allTiers.pop();
    }).toThrow(TypeError);
    expect(() => {
      allTiers.length = 0;
    }).toThrow(TypeError);
    expect(canUseTier(UNRESTRICTED_ENTITLEMENTS, "premium")).toBe(true);
  });
});
