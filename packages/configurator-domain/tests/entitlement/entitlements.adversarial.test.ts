import { describe, expect, it } from "vitest";

import {
  CABINET_TIERS,
  FREE_CONSUMER_ENTITLEMENTS,
  INSERTABLE_BODY_DEFINITIONS,
  UNRESTRICTED_ENTITLEMENTS,
  UnknownCabinetTypeError,
  canUse,
  canUseTier,
  cabinetTierOf,
  tieredBuildIds,
  type CabinetTier,
  type Entitlements,
  type EntitlementSubject,
} from "../../src/index.js";

const INSERTABLE_BUILD_IDS = INSERTABLE_BODY_DEFINITIONS.map(
  ([buildId]) => buildId,
);
const EXPORTED_ENTITLEMENTS: readonly [string, Entitlements][] = [
  ["UNRESTRICTED_ENTITLEMENTS", UNRESTRICTED_ENTITLEMENTS],
  ["FREE_CONSUMER_ENTITLEMENTS", FREE_CONSUMER_ENTITLEMENTS],
];

const cabinetSubject = (buildId: string): EntitlementSubject => ({
  kind: "cabinet-type",
  buildId,
});

function entitlementsUnlocking(tiers: readonly CabinetTier[]): Entitlements {
  return { unlockedTiers: Object.freeze([...tiers]) };
}

describe("basic is usable by every entitlement value, however the tier set is shaped", () => {
  it.each(EXPORTED_ENTITLEMENTS)(
    "%s opens every insertable catalogue row",
    (_name, entitlements) => {
      const refused = INSERTABLE_BUILD_IDS.filter(
        (buildId) => !canUse(entitlements, cabinetSubject(buildId)),
      );

      expect(refused).toEqual([]);
    },
  );

  it("an entitlement with an empty tier set still opens basic", () => {
    expect(canUseTier(entitlementsUnlocking([]), "basic")).toBe(true);
  });

  it("an entitlement unlocking only premium still opens basic", () => {
    expect(canUseTier(entitlementsUnlocking(["premium"]), "basic")).toBe(true);
  });
});

describe("canUseTier with injected tiers", () => {
  it("an empty tier set refuses premium", () => {
    expect(canUseTier(entitlementsUnlocking([]), "premium")).toBe(false);
  });

  it("a set unlocking premium opens premium", () => {
    expect(canUseTier(entitlementsUnlocking(["premium"]), "premium")).toBe(
      true,
    );
  });

  it("a tier name outside CABINET_TIERS is never granted by accident", () => {
    const outsider = "gold" as CabinetTier;

    expect(canUseTier(FREE_CONSUMER_ENTITLEMENTS, outsider)).toBe(false);
    expect(canUseTier(UNRESTRICTED_ENTITLEMENTS, outsider)).toBe(false);
  });

  it("agrees with the unlocked set for every tier and every subset", () => {
    const subsets: CabinetTier[][] = [
      [],
      ["basic"],
      ["premium"],
      [...CABINET_TIERS],
    ];

    for (const subset of subsets) {
      for (const tier of CABINET_TIERS) {
        const expected = tier === "basic" || subset.includes(tier);
        expect(canUseTier(entitlementsUnlocking(subset), tier)).toBe(expected);
      }
    }
  });
});

describe("canUse refuses ids that are not insertable catalogue rows", () => {
  it.each([
    "corner_base_x",
    "corner_base_return",
    "extractor_hood",
    "base_cabinet",
    "constructor",
    "__proto__",
    "hasOwnProperty",
    "toString",
    "",
    " ",
    "Base-Sink",
    "base-sink ",
    " base-sink",
    "base-sink\n",
    "base-sink\0",
    "BASE-SINK",
  ])("throws UnknownCabinetTypeError for %j", (buildId) => {
    expect(() =>
      canUse(UNRESTRICTED_ENTITLEMENTS, cabinetSubject(buildId)),
    ).toThrow(UnknownCabinetTypeError);
    expect(() => cabinetTierOf(buildId)).toThrow(UnknownCabinetTypeError);
  });

  it("throws for an unknown id even when the entitlements unlock everything", () => {
    expect(() =>
      canUse(UNRESTRICTED_ENTITLEMENTS, cabinetSubject("no-such-row")),
    ).toThrow(UnknownCabinetTypeError);
  });

  it("throws a plain Error, not a silent false, for a subject kind the union does not know", () => {
    const unknownKind = {
      kind: "daily-generation",
    } as unknown as EntitlementSubject;

    expect(() => canUse(FREE_CONSUMER_ENTITLEMENTS, unknownKind)).toThrow(
      /daily-generation/,
    );
  });

  it("a subject without a buildId cannot read as a known type", () => {
    const noBuildId = { kind: "cabinet-type" } as unknown as EntitlementSubject;

    expect(() => canUse(UNRESTRICTED_ENTITLEMENTS, noBuildId)).toThrow(
      UnknownCabinetTypeError,
    );
  });
});

describe("the exported entitlements are read-only at runtime", () => {
  const writableTiers = (entitlements: Entitlements): CabinetTier[] =>
    entitlements.unlockedTiers as CabinetTier[];

  it.each(EXPORTED_ENTITLEMENTS)(
    "%s is frozen, and so is its tier array",
    (_name, entitlements) => {
      expect(Object.isFrozen(entitlements)).toBe(true);
      expect(Object.isFrozen(entitlements.unlockedTiers)).toBe(true);
      expect(Array.isArray(entitlements.unlockedTiers)).toBe(true);
    },
  );

  it.each(EXPORTED_ENTITLEMENTS)(
    "%s cannot be reassigned or extended",
    (_name, entitlements) => {
      expect(() => {
        Object.assign(entitlements, { unlockedTiers: [...CABINET_TIERS] });
      }).toThrow(TypeError);
      expect(() => {
        Object.assign(entitlements, { extra: true });
      }).toThrow(TypeError);
    },
  );

  it.each(EXPORTED_ENTITLEMENTS)(
    "%s resists every array mutator, including the prototype's own",
    (_name, entitlements) => {
      const tiers = writableTiers(entitlements);
      const mutations: (() => unknown)[] = [
        () => tiers.push("premium"),
        () => tiers.unshift("premium"),
        () => tiers.pop(),
        () => tiers.shift(),
        () => tiers.splice(0, tiers.length, "premium"),
        () => tiers.fill("premium"),
        () => {
          Array.prototype.push.call(tiers, "premium");
        },
        () => {
          Array.prototype.splice.call(tiers, 0, 1);
        },
        () => {
          tiers[0] = "premium";
        },
        () => {
          tiers.length = 0;
        },
        () => {
          Object.defineProperty(tiers, "includes", { value: () => true });
        },
        () => {
          Object.setPrototypeOf(tiers, null);
        },
      ];

      for (const mutate of mutations) {
        expect(mutate).toThrow(TypeError);
      }
    },
  );

  // Reordering or self-copying a one-tier array writes nothing, so those calls may legitimately not throw: what must
  // hold is that the contents are the same afterwards.
  it.each(EXPORTED_ENTITLEMENTS)(
    "%s keeps its tiers when reordered in place",
    (_name, entitlements) => {
      const tiers = writableTiers(entitlements);
      const before = [...tiers];

      for (const reorder of [
        () => tiers.reverse(),
        () => tiers.sort(),
        () => tiers.copyWithin(0, 1),
      ]) {
        try {
          reorder();
        } catch (error) {
          expect(error).toBeInstanceOf(TypeError);
        }
      }

      expect([...tiers]).toEqual(before);
    },
  );

  it("answers are unchanged after every mutation attempt", () => {
    for (const [, entitlements] of EXPORTED_ENTITLEMENTS) {
      const tiers = writableTiers(entitlements);
      for (const mutate of [
        () => tiers.push("premium"),
        () => tiers.splice(0),
        () => Array.prototype.push.call(tiers, "premium"),
      ]) {
        expect(mutate).toThrow(TypeError);
      }
    }

    expect([...UNRESTRICTED_ENTITLEMENTS.unlockedTiers].sort()).toEqual(
      [...CABINET_TIERS].sort(),
    );
    expect([...FREE_CONSUMER_ENTITLEMENTS.unlockedTiers]).toEqual(["basic"]);
    expect(canUseTier(FREE_CONSUMER_ENTITLEMENTS, "premium")).toBe(false);
    expect(canUseTier(UNRESTRICTED_ENTITLEMENTS, "premium")).toBe(true);
  });

  it("UNRESTRICTED holds exactly the declared tiers and FREE exactly basic, in copies not aliases", () => {
    expect([...UNRESTRICTED_ENTITLEMENTS.unlockedTiers].sort()).toEqual(
      [...CABINET_TIERS].sort(),
    );
    expect([...FREE_CONSUMER_ENTITLEMENTS.unlockedTiers]).toEqual(["basic"]);
    expect(UNRESTRICTED_ENTITLEMENTS.unlockedTiers).not.toBe(CABINET_TIERS);
  });

  it("the free account and the unrestricted account do not share a tier array", () => {
    expect(FREE_CONSUMER_ENTITLEMENTS.unlockedTiers).not.toBe(
      UNRESTRICTED_ENTITLEMENTS.unlockedTiers,
    );
  });
});

describe("the tier map", () => {
  const sortedCopy = (ids: readonly string[]): string[] => [...ids].sort();

  it("declares exactly the insertable catalogue rows, in both directions", () => {
    expect(sortedCopy(tieredBuildIds())).toEqual(
      sortedCopy(INSERTABLE_BUILD_IDS),
    );
  });

  it("hands out a fresh array on every call", () => {
    expect(tieredBuildIds()).not.toBe(tieredBuildIds());
    expect(tieredBuildIds()).toEqual(tieredBuildIds());
  });

  it("is unchanged when a caller mutates, or casts and mutates, the array it was given", () => {
    const before = [...tieredBuildIds()];
    const handedOut = tieredBuildIds() as string[];

    handedOut.push("injected-premium-row");
    handedOut.splice(0, 3);
    handedOut.reverse();
    handedOut.length = 0;

    expect(tieredBuildIds()).toEqual(before);
    expect(() => cabinetTierOf("injected-premium-row")).toThrow(
      UnknownCabinetTypeError,
    );
    for (const buildId of before) {
      expect(cabinetTierOf(buildId)).toBe("basic");
    }
  });

  it("looks ids up as own keys, so a polluted Object.prototype cannot declare a tier", () => {
    const injectedId = "injected-via-prototype";
    Object.defineProperty(Object.prototype, injectedId, {
      value: "premium",
      configurable: true,
    });

    try {
      expect(() => cabinetTierOf(injectedId)).toThrow(UnknownCabinetTypeError);
      expect(() =>
        canUse(UNRESTRICTED_ENTITLEMENTS, cabinetSubject(injectedId)),
      ).toThrow(UnknownCabinetTypeError);
    } finally {
      Reflect.deleteProperty(Object.prototype, injectedId);
    }
  });
});

describe("cabinetTierOf is deterministic over the whole catalogue", () => {
  it("answers the same tier on repeated calls for every insertable row", () => {
    for (const buildId of INSERTABLE_BUILD_IDS) {
      expect(cabinetTierOf(buildId)).toBe(cabinetTierOf(buildId));
      expect(CABINET_TIERS).toContain(cabinetTierOf(buildId));
    }
  });
});
