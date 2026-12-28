// M21 W4, QA. What the existing tiering and figure tests leave open.
//
// The route turns an id the catalogue cannot place into a 422 for every consumer, whatever their pass
// (`lockedAdditionsOf` never allows `unresolved`), and `cabinetTierOf` throws for an id its map does not declare. So the
// claim "no real design is ever gated by accident" is only as good as the sweep over every id the catalogue holds,
// the seeded ones as well as the insertable ones, at each declared depth. The existing sweep covers insertable ids only.
import {
  KITCHEN_L_DESIGN,
  addedGatedPlacements,
  buildKitchenLBodyCatalog,
  lockedAdditionsOf,
  placementTierOf,
  resolveEntitlements,
  type Design,
} from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import { cabinetTieringOf } from "@/lib/server/entitlement/cabinet-tiering";
import { freeNewKitchensPerDayOf } from "@/lib/server/entitlement/free-allowance-figure";

const DECLARED_DEPTHS_MM = [600, 700] as const;

function designAtDepth(cabinetDepthMm: number): Design {
  return {
    ...KITCHEN_L_DESIGN,
    settings: { ...KITCHEN_L_DESIGN.settings, cabinetDepthMm },
  };
}

describe("every body id the catalogue holds, at each declared depth, under the real tiering", () => {
  it.each(DECLARED_DEPTHS_MM)(
    "is placed (never unresolved) and never throws at %i mm",
    (depth) => {
      const design = designAtDepth(depth);
      const tiering = cabinetTieringOf(design);
      const ids = [...buildKitchenLBodyCatalog(depth).keys()];
      expect(ids.length).toBeGreaterThan(30);

      const unplaced = ids.filter(
        (buildId) => placementTierOf(buildId, tiering).kind === "unresolved",
      );

      expect(unplaced).toEqual([]);
    },
  );

  it("holds the same ids at both depths, so no stored id is unplaceable only because the candidate changed depth", () => {
    const [shallow, deep] = DECLARED_DEPTHS_MM.map((depth) =>
      [...buildKitchenLBodyCatalog(depth).keys()].sort(),
    );

    expect(deep).toEqual(shallow);
  });

  it("names the same type and tier for an id at both depths", () => {
    const [shallow, deep] = DECLARED_DEPTHS_MM.map((depth) => {
      const tiering = cabinetTieringOf(designAtDepth(depth));
      return [...buildKitchenLBodyCatalog(depth).keys()].map((buildId) => [
        buildId,
        JSON.stringify(placementTierOf(buildId, tiering)),
      ]);
    }) as [string[][], string[][]];

    expect(deep).toEqual(shallow);
  });

  it("lets the seeded kitchen be saved by a free account: nothing in it is an addition", () => {
    const tiering = cabinetTieringOf(KITCHEN_L_DESIGN);
    const additions = addedGatedPlacements(
      {
        stored: { ...KITCHEN_L_DESIGN, placements: [] },
        candidate: KITCHEN_L_DESIGN,
      },
      tiering,
    );

    expect(additions).toEqual({ premium: [], unresolved: [] });
    expect(
      lockedAdditionsOf(
        additions,
        resolveEntitlements({
          organizationKind: "consumer",
          nowMs: 0,
          freeNewKitchensPerDay: 1,
        }),
      ),
    ).toEqual([]);
  });
});

describe("the allowance figure's reader, over text the existing cases do not name", () => {
  const read = (value: string) =>
    freeNewKitchensPerDayOf({ CONSUMER_FREE_NEW_KITCHENS_PER_DAY: value });

  it.each([
    "\n1",
    "\t1",
    "1_000",
    "1,000",
    ".5",
    "\uFF11",
    "Infinity",
    "NaN",
    "null",
    "undefined",
    "1\u2028",
    "1\0",
    "\u00001",
  ])("reads %j as misconfigured", (value) => {
    expect(read(value).kind).toBe("misconfigured");
  });
});
