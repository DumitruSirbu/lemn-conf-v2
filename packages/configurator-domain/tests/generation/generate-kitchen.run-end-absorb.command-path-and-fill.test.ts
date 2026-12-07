// ADR 0167 Amendment C and the two seams it must not cross. First, generation still writes only through `insertBody`
// and `setWidth` (ADR 0110 alternative D), and a widened body is a planned width the insert builds, never the
// target of a free-end resize, which refuses an off-grid width. Second, the absorb and the fill never act on
// one wall: the fill returns below the floor and zeroes the remainder after a fill, the absorb acts only below the
// floor and zeroes it, so running them in either order gives one plan.
import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  declaredColumnSizes,
  KITCHEN_L_DESIGN,
  lShellFloorRuns,
  planKitchenComposition,
  uShellFloorRuns,
  type DesignRoom,
  type KitchenCompositionPlan,
  type UKitchenCompositionPlan,
} from "../../src/index.js";
import {
  countedBodyIdsOf,
  withTheFreeEndsFilled,
} from "../../src/generation/free-end-fill.js";
import { withTheRunEndsAbsorbed } from "../../src/generation/run-end-absorb.js";
import {
  isAnUpperOwedOver,
  risesIntoWallRow,
  upperBuildIdOver,
  upperRoleOver,
} from "../../src/generation/upper-policy.js";
import {
  ROOM_SHAPES_AT_DEPTH,
  uRoomsAtDepth,
} from "../support/approved-room-arbitraries.js";
import {
  absorbTouchedPlacementIdsOf,
  endsOf,
  generateAt,
  resizedPlacementIdsOf,
  type Wall,
  WALLS,
} from "../support/run-end-absorb-kitchens.js";
import { FILL_FLOOR_MM, planFor } from "../support/u-plan-fixtures.js";

const CATALOG = buildKitchenLBodyCatalog(cabinetDepthMmOf(KITCHEN_L_DESIGN));
const FILL_ID_OF: Readonly<Record<Wall, string>> = {
  A: "wall-a-remainder:A",
  B: "wall-b-remainder:B",
  C: "wall-c-remainder:C",
};

describe("generation writes through insertBody and setWidth alone, and a widened body is a planned width", () => {
  it.each(ROOM_SHAPES_AT_DEPTH)(
    "%s: every logged command is one of the two, no resize targets a widened or moved body",
    (_shape, rooms) => {
      let absorbedKitchens = 0;

      fc.assert(
        fc.property(rooms, (at) => {
          const live = generateAt(at);
          if (!live.ok) return;
          const types = new Set(
            live.log.commands.map((command) => command.type),
          );
          expect(
            [...types].every((type) =>
              ["insert_body", "set_width"].includes(type),
            ),
          ).toBe(true);
          const touched = absorbTouchedPlacementIdsOf(live);
          const resized = resizedPlacementIdsOf(live);

          expect(resized.filter((id) => touched.includes(id))).toStrictEqual(
            [],
          );
          if (touched.length > 0) absorbedKitchens += 1;
        }),
        { seed: 20_261_209, numRuns: 300 },
      );

      expect(absorbedKitchens).toBeGreaterThan(10);
    },
  );

  it("generating the same room again gives a byte-identical design and log", () => {
    const at = {
      room: { shape: "L", widthMm: 1602, depthMm: 1700, heightMm: 2600 },
      cabinetDepthMm: 600,
    } as const;

    expect(JSON.stringify(generateAt(at))).toBe(JSON.stringify(generateAt(at)));
  });
});

describe("the absorb and the fill never act on one wall together", () => {
  it.each(ROOM_SHAPES_AT_DEPTH)(
    "%s: a wall with an absorb record has no fill, and a wall with a fill has no record",
    (_shape, rooms) => {
      let filledWalls = 0;
      let absorbedWalls = 0;

      fc.assert(
        fc.property(rooms, (at) => {
          const live = generateAt(at);
          if (!live.ok) return;
          const ids = new Set(live.log.plan.bases.map((base) => base.id));

          for (const wall of WALLS) {
            const hasFill = ids.has(FILL_ID_OF[wall]);
            const hasRecord = endsOf(live).some((end) => end.wall === wall);
            expect(
              hasFill && hasRecord,
              `${JSON.stringify(at)} wall ${wall}`,
            ).toBe(false);
            if (hasFill) filledWalls += 1;
            if (hasRecord) absorbedWalls += 1;
          }
        }),
        { seed: 20_261_210, numRuns: 300 },
      );

      expect(filledWalls).toBeGreaterThan(0);
      expect(absorbedWalls).toBeGreaterThan(0);
    },
  );
});

type FillablePlan = KitchenCompositionPlan | UKitchenCompositionPlan;

function absorbAndFill(
  composed: FillablePlan,
  room: DesignRoom,
  order: "absorb first" | "fill first",
) {
  const runs = room.shape === "U" ? uShellFloorRuns(room) : twoWallRuns(room);
  const countedIds = countedBodyIdsOf(composed);
  const absorbRule = {
    floorMm: FILL_FLOOR_MM,
    runs,
    countedIds,
    catalog: CATALOG,
    carriedAbove: (base: Parameters<typeof upperRoleOver>[0]) =>
      isAnUpperOwedOver(base, { room, catalog: CATALOG }) &&
      upperRoleOver(base) === "upper"
        ? [upperBuildIdOver(base)]
        : [],
  };
  const fillRule = {
    floorMm: FILL_FLOOR_MM,
    isFullHeight: (buildId: string) => risesIntoWallRow(CATALOG, buildId),
    runs,
    countedIds,
  };
  return order === "absorb first"
    ? withTheFreeEndsFilled(
        withTheRunEndsAbsorbed(composed, absorbRule).plan,
        fillRule,
      )
    : withTheRunEndsAbsorbed(
        withTheFreeEndsFilled(composed, fillRule),
        absorbRule,
      ).plan;
}

function twoWallRuns(room: DesignRoom) {
  return room.shape === "L"
    ? lShellFloorRuns(room)
    : {
        A: { wall: "A" as const, startMm: 0, endMm: room.widthMm },
        B: { wall: "B" as const, startMm: 0, endMm: 0 },
      };
}

describe("the order of the absorb and the fill does not change the plan", () => {
  it("over a U's plans, the absorb then the fill is the fill then the absorb", () => {
    let plansWithAnAbsorb = 0;
    fc.assert(
      fc.property(uRoomsAtDepth, ({ room }) => {
        const composed = planFor(room);
        if (!composed.minimumMet) return;
        const first = absorbAndFill(composed, room, "absorb first");
        const second = absorbAndFill(composed, room, "fill first");

        expect(second).toStrictEqual(first);
        if (first.remainderMm.A !== composed.remainderMm.A)
          plansWithAnAbsorb += 1;
      }),
      { seed: 20_261_211, numRuns: 300 },
    );

    expect(plansWithAnAbsorb).toBeGreaterThan(5);
  });

  it("over an L's plans, the absorb then the fill is the fill then the absorb", () => {
    let acted = 0;
    fc.assert(
      fc.property(
        fc.record({
          widthMm: fc.integer({ min: 900, max: 6000 }),
          depthMm: fc.integer({ min: 1000, max: 6000 }),
        }),
        ({ widthMm, depthMm }) => {
          const room: DesignRoom = {
            shape: "L",
            widthMm,
            depthMm,
            heightMm: 2600,
          };
          const composed = planKitchenComposition({
            room,
            runs: lShellFloorRuns(room),
            columns: declaredColumnSizes(CATALOG),
          });
          if (!composed.minimumMet) return;
          const first = absorbAndFill(composed, room, "absorb first");
          const second = absorbAndFill(composed, room, "fill first");

          expect(second).toStrictEqual(first);
          if (
            first.bases.length !== composed.bases.length ||
            first.remainderMm.A !== composed.remainderMm.A
          )
            acted += 1;
        },
      ),
      { seed: 20_261_212, numRuns: 300 },
    );

    expect(acted).toBeGreaterThan(20);
  });
});
