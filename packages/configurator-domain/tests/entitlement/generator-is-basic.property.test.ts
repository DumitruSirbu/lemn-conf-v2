// Seed 20261225, 200 runs per shape, composed: L 187 (96 at 600 mm, 91 at 700), straight run 200 (91, 109), U 179
// (98, 81), with `base-sink` in every one. The floors sit under those counts so a change that stops rooms composing
// fails here instead of leaving the sweep to certify nothing.
import { fc } from "@fast-check/vitest";
import { beforeAll, describe, expect, it } from "vitest";

import {
  cabinetTierOf,
  placementTierOf,
  type CabinetTiering,
} from "../../src/index.js";
import { ROOM_SHAPES_AT_DEPTH } from "../support/approved-room-arbitraries.js";
import { tieringWithPremium } from "../support/injected-premium-tiering.js";
import {
  catalogAt,
  generateAt,
  type RoomAtDepth,
} from "../support/run-end-absorb-kitchens.js";

const SEED = 20_261_225;
const RUNS_PER_SHAPE = 200;
const MIN_COMPOSED_PER_SHAPE = 150;
const MIN_COMPOSED_PER_DEPTH = 50;
const DECLARED_DEPTHS_MM = [600, 700];
const SHAPES_WITH_A_CORNER = ["an L", "a U"];
const INJECTED_PREMIUM_TYPE = "base-sink";

interface ComposedKitchen {
  readonly buildIds: readonly string[];
  readonly cabinetDepthMm: number;
}

function composedKitchensOf(
  rooms: fc.Arbitrary<RoomAtDepth>,
): readonly ComposedKitchen[] {
  const composed: ComposedKitchen[] = [];
  fc.assert(
    fc.property(rooms, (at) => {
      const result = generateAt(at);
      if (!result.ok) return;
      composed.push({
        buildIds: result.design.placements.map(({ body }) => body.buildId),
        cabinetDepthMm: at.cabinetDepthMm,
      });
    }),
    { seed: SEED, numRuns: RUNS_PER_SHAPE },
  );
  return composed;
}

function liveTieringOf(kitchen: ComposedKitchen): CabinetTiering {
  return {
    catalog: catalogAt(kitchen.cabinetDepthMm),
    tierOf: cabinetTierOf,
  };
}

function tiersOf(
  kitchen: ComposedKitchen,
  tiering: CabinetTiering,
): readonly string[] {
  return kitchen.buildIds.map((buildId) => {
    const answer = placementTierOf(buildId, tiering);
    return answer.kind === "tiered" ? answer.tier : answer.kind;
  });
}

function cornerPlacementsIn(kitchen: ComposedKitchen): number {
  const catalog = catalogAt(kitchen.cabinetDepthMm);
  return kitchen.buildIds.filter(
    (buildId) => catalog.get(buildId)?.structuralReason === "corner",
  ).length;
}

describe.each(ROOM_SHAPES_AT_DEPTH)(
  "the kitchens generated for %s",
  (shape, rooms) => {
    let composed: readonly ComposedKitchen[] = [];
    beforeAll(() => {
      composed = composedKitchensOf(rooms);
    });

    it("compose in at least the floor of rooms at each declared depth", () => {
      expect(composed.length).toBeGreaterThanOrEqual(MIN_COMPOSED_PER_SHAPE);
      for (const depthMm of DECLARED_DEPTHS_MM) {
        expect(
          composed.filter(({ cabinetDepthMm }) => cabinetDepthMm === depthMm)
            .length,
        ).toBeGreaterThanOrEqual(MIN_COMPOSED_PER_DEPTH);
      }
    });

    it("hold only basic, resolved placements", () => {
      for (const kitchen of composed) {
        const tiers = tiersOf(kitchen, liveTieringOf(kitchen));

        expect(new Set(tiers)).toEqual(new Set(["basic"]));
      }
    });

    it.runIf(SHAPES_WITH_A_CORNER.includes(shape))(
      "hold corner placements, so the corner arm is exercised",
      () => {
        const corners = composed.reduce(
          (total, kitchen) => total + cornerPlacementsIn(kitchen),
          0,
        );

        expect(corners).toBeGreaterThan(0);
      },
    );

    it("hold a premium placement in every composed kitchen once the sink is injected as premium", () => {
      for (const kitchen of composed) {
        const tiering = tieringWithPremium(catalogAt(kitchen.cabinetDepthMm), [
          INJECTED_PREMIUM_TYPE,
        ]);

        expect(tiersOf(kitchen, tiering)).toContain("premium");
      }
    });
  },
);
