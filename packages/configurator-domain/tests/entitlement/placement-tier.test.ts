import { fc } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";

import {
  INSERTABLE_BODY_DEFINITIONS,
  buildKitchenLBodyCatalog,
  placementTierOf,
  type BodyCatalog,
  type BodyDefinition,
  type CabinetTier,
  type CabinetTiering,
} from "../../src/index.js";
import {
  liveTieringAt,
  tieringWithPremium,
} from "../support/injected-premium-tiering.js";

const DECLARED_DEPTHS_MM = [600, 700] as const;
const INSERTABLE_IDS = INSERTABLE_BODY_DEFINITIONS.map(([buildId]) => buildId);
const EXPECTED_CORNER_COUNT = 6;

/** What an entry is, read off its own declarations and nothing the rule under test computes. */
function expectedTypeId(buildId: string, definition: BodyDefinition): string {
  if (definition.insertable === true) return buildId;
  return definition.catalogEquivalentId ?? buildId;
}

function entriesAt(cabinetDepthMm: number) {
  return [...buildKitchenLBodyCatalog(cabinetDepthMm)];
}

function aDefinition(declared: Partial<BodyDefinition>): BodyDefinition {
  return declared as BodyDefinition;
}

function catalogOf(
  entries: Readonly<Record<string, Partial<BodyDefinition>>>,
): BodyCatalog {
  return new Map(
    Object.entries(entries).map(([id, declared]) => [
      id,
      aDefinition(declared),
    ]),
  );
}

function tieringOver(
  catalog: BodyCatalog,
  premiumTypeIds: readonly string[] = [],
): CabinetTiering {
  return {
    catalog,
    tierOf: (buildId) =>
      premiumTypeIds.includes(buildId) ? "premium" : "basic",
  };
}

describe.each(DECLARED_DEPTHS_MM)(
  "every entry of the shipped catalogue at %d mm",
  (cabinetDepthMm) => {
    const entries = entriesAt(cabinetDepthMm);
    const liveTiering = liveTieringAt(cabinetDepthMm);

    it("is tiered by the type it resolves to, never unresolved", () => {
      for (const [buildId, definition] of entries) {
        expect(placementTierOf(buildId, liveTiering)).toEqual({
          kind: "tiered",
          tier: "basic",
          typeId: expectedTypeId(buildId, definition),
        });
      }
    });

    it("holds exactly six structural corners, each basic under its own id", () => {
      const corners = entries.filter(
        ([, definition]) => definition.structuralReason === "corner",
      );

      expect(corners).toHaveLength(EXPECTED_CORNER_COUNT);
      for (const [buildId] of corners) {
        expect(placementTierOf(buildId, liveTiering)).toEqual({
          kind: "tiered",
          tier: "basic",
          typeId: buildId,
        });
      }
    });

    it.each(INSERTABLE_IDS)(
      "answers premium for exactly the entries that resolve to %s once it is premium",
      (premiumId) => {
        const tiering = tieringWithPremium(liveTiering.catalog, [premiumId]);

        for (const [buildId, definition] of entries) {
          const typeId = expectedTypeId(buildId, definition);
          const expectedTier: CabinetTier =
            typeId === premiumId ? "premium" : "basic";

          expect(placementTierOf(buildId, tiering)).toEqual({
            kind: "tiered",
            tier: expectedTier,
            typeId,
          });
        }
      },
    );
  },
);

describe("the shipped catalogue across both depths", () => {
  it("answers the same for every entry at 600 mm and at 700 mm", () => {
    const [shallowDepth, deepDepth] = DECLARED_DEPTHS_MM;
    const shallow = tieringWithPremium(buildKitchenLBodyCatalog(shallowDepth), [
      "base-sink",
    ]);
    const deep = tieringWithPremium(buildKitchenLBodyCatalog(deepDepth), [
      "base-sink",
    ]);
    const shallowIds = entriesAt(shallowDepth).map(([buildId]) => buildId);

    expect(shallowIds).toEqual(
      entriesAt(deepDepth).map(([buildId]) => buildId),
    );
    for (const buildId of shallowIds) {
      expect(placementTierOf(buildId, shallow)).toEqual(
        placementTierOf(buildId, deep),
      );
    }
  });

  it("tiers a seeded sink through the sink row it is an instance of", () => {
    const tiering = tieringWithPremium(buildKitchenLBodyCatalog(600), [
      "base-sink",
    ]);

    expect(placementTierOf("base-sink-800", tiering)).toEqual({
      kind: "tiered",
      tier: "premium",
      typeId: "base-sink",
    });
  });
});

describe("an id the catalogue cannot place", () => {
  const catalog = catalogOf({ "base-cabinet": { insertable: true } });

  it.each(["", "__proto__", "constructor", "toString", "no-such-body"])(
    "is unresolved for %j, not a throw",
    (buildId) => {
      expect(placementTierOf(buildId, tieringOver(catalog))).toEqual({
        kind: "unresolved",
        buildId,
      });
    },
  );

  it("is unresolved for any string the catalogue lacks", () => {
    fc.assert(
      fc.property(
        fc.string().filter((text) => text !== "base-cabinet"),
        (buildId) => {
          expect(placementTierOf(buildId, tieringOver(catalog))).toEqual({
            kind: "unresolved",
            buildId,
          });
        },
      ),
    );
  });

  it("is never asked to the tier lookup", () => {
    const tierOf = vi.fn((): CabinetTier => "basic");

    placementTierOf("no-such-body", { catalog, tierOf });

    expect(tierOf).not.toHaveBeenCalled();
  });
});

describe("a catalogue entry without a resolvable equivalent", () => {
  const unresolvedCases: Readonly<Record<string, BodyCatalog>> = {
    "an equivalent the catalogue does not hold": catalogOf({
      seeded: { catalogEquivalentId: "missing-row" },
    }),
    "an equivalent that is not insertable": catalogOf({
      seeded: { catalogEquivalentId: "other-seeded" },
      "other-seeded": {},
    }),
    "no equivalent and no structural reason": catalogOf({ seeded: {} }),
    "a structural reason but an equivalent the catalogue does not hold":
      catalogOf({
        seeded: {
          structuralReason: "corner",
          catalogEquivalentId: "missing-row",
        },
      }),
  };

  it.each(Object.entries(unresolvedCases))(
    "is unresolved with %s",
    (_, catalog) => {
      expect(placementTierOf("seeded", tieringOver(catalog))).toEqual({
        kind: "unresolved",
        buildId: "seeded",
      });
    },
  );

  it("is basic under its own id when it is structural and declares no equivalent", () => {
    const catalog = catalogOf({ corner: { structuralReason: "corner" } });

    expect(placementTierOf("corner", tieringOver(catalog))).toEqual({
      kind: "tiered",
      tier: "basic",
      typeId: "corner",
    });
  });

  it("takes the equivalent's tier when a structural entry declares a resolvable one", () => {
    const catalog = catalogOf({
      corner: {
        structuralReason: "corner",
        catalogEquivalentId: "premium-row",
      },
      "premium-row": { insertable: true },
    });

    expect(
      placementTierOf("corner", tieringOver(catalog, ["premium-row"])),
    ).toEqual({
      kind: "tiered",
      tier: "premium",
      typeId: "premium-row",
    });
  });
});
