// Which remainder a preset's free end hands to its last refill tile (ADR 0167 Amendment C, B item 2). The shipped
// catalogue lets a 600 mm tile take any remainder under the fill floor, so the cases where the tile cannot take it
// are asked of the tiling directly, against a catalogue edited to say so: the column's real carried members are what
// decide, not the base alone.
import { describe, expect, it } from "vitest";

import {
  buildKitchenLBodyCatalog,
  type BodyCatalog,
  type BodyDefinition,
  type DesignRoom,
} from "../../src/index.js";
import { DOOR_BASE_BUILD_ID } from "../../src/generation/body-choice.js";
import { isBackWallBaseOnly } from "../../src/generation/run-layout.js";
import { WALL_CABINET_BUILD_ID } from "../../src/generation/upper-policy.js";
import {
  tilesOfFreeEnd,
  type FreeEndTiling,
} from "../../src/preset/free-end-refill.js";
import type { FreeEnd } from "../../src/preset/free-end-spans.js";

const SHIPPED = buildKitchenLBodyCatalog(600);
const LINEAR_ROOM: DesignRoom = {
  shape: "linear",
  widthMm: 4200,
  depthMm: 3400,
  heightMm: 2600,
};
const LARGE_U_ROOM: DesignRoom = {
  shape: "U",
  widthMm: 4900,
  depthMm: 3200,
  wallCMm: 3200,
  heightMm: 2600,
};

function catalogWith(
  buildId: string,
  change: Partial<BodyDefinition>,
): BodyCatalog {
  const definition = SHIPPED.get(buildId);
  if (definition === undefined)
    throw new Error(`no ${buildId} in the catalogue`);
  return new Map([...SHIPPED, [buildId, { ...definition, ...change }]]);
}

function tilingOf(room: DesignRoom, catalog: BodyCatalog): FreeEndTiling {
  return { room, catalog, topRowWalls: new Set() };
}

/** A free end of `spanMm` on `wall`, past an owner's last column that ends at 1000 mm. */
function freeEndOf(wall: "A", spanMm: number): FreeEnd {
  return { wall, runStartMm: 0, startMm: 1000, endMm: 1000 + spanMm };
}

function plannedWidthsOf(
  freeEnd: FreeEnd,
  tiling: FreeEndTiling,
): readonly (readonly [number, boolean])[] {
  return tilesOfFreeEnd(freeEnd, tiling).map(
    ({ widthMm, isFilled }) => [widthMm, isFilled] as const,
  );
}

describe("a remainder under the fill floor goes into the last storage tile", () => {
  const tiling = tilingOf(LINEAR_ROOM, SHIPPED);

  it.each([
    [650, [[650, true]]],
    [798, [[798, true]]],
    [
      1250,
      [
        [600, true],
        [650, true],
      ],
    ],
  ] as const)("a free end of %i mm is planned as %j", (spanMm, planned) => {
    expect(plannedWidthsOf(freeEndOf("A", spanMm), tiling)).toStrictEqual(
      planned,
    );
  });

  it("an odd remainder is taken at its even width", () => {
    expect(plannedWidthsOf(freeEndOf("A", 699), tiling)).toStrictEqual([
      [698, true],
    ]);
  });

  it("a remainder of the floor or more is a tile of its own", () => {
    expect(plannedWidthsOf(freeEndOf("A", 800), tiling)).toStrictEqual([
      [600, true],
      [200, true],
    ]);
  });

  it("a 1 mm remainder plans no tile", () => {
    expect(plannedWidthsOf(freeEndOf("A", 601), tiling)).toStrictEqual([
      [600, true],
    ]);
  });
});

describe("the owner's own column is never the one asked", () => {
  const tiling = tilingOf(LINEAR_ROOM, SHIPPED);

  it.each([2, 100, 198])(
    "a free end of %i mm, with no storage tile in it, stays one bare tile",
    (spanMm) => {
      expect(plannedWidthsOf(freeEndOf("A", spanMm), tiling)).toStrictEqual([
        [spanMm, false],
      ]);
    },
  );
});

describe("the tile is asked with every body its column will carry", () => {
  const WALL_CABINET_CAP_MM = 700;
  const cappedWallCabinet = catalogWith(WALL_CABINET_BUILD_ID, {
    widthRangesMm: [{ minMm: 200, maxMm: WALL_CABINET_CAP_MM }],
  });

  it("a wall cabinet that cannot reach the width leaves the remainder bare", () => {
    const tiling = tilingOf(LINEAR_ROOM, cappedWallCabinet);

    expect(plannedWidthsOf(freeEndOf("A", 750), tiling)).toStrictEqual([
      [600, true],
      [150, false],
    ]);
  });

  it("the same cap takes a remainder the wall cabinet reaches", () => {
    const tiling = tilingOf(LINEAR_ROOM, cappedWallCabinet);

    expect(plannedWidthsOf(freeEndOf("A", 690), tiling)).toStrictEqual([
      [690, true],
    ]);
  });

  it("with no wall cabinet owed, the same cap holds nothing back", () => {
    expect(isBackWallBaseOnly(LARGE_U_ROOM)).toBe(true);
    const tiling = tilingOf(LARGE_U_ROOM, cappedWallCabinet);

    expect(plannedWidthsOf(freeEndOf("A", 750), tiling)).toStrictEqual([
      [750, true],
    ]);
  });

  it("a fixed-width base is never widened", () => {
    const tiling = tilingOf(
      LINEAR_ROOM,
      catalogWith(DOOR_BASE_BUILD_ID, { fixedWidth: true }),
    );

    expect(plannedWidthsOf(freeEndOf("A", 750), tiling)).toStrictEqual([
      [600, true],
      [150, false],
    ]);
  });
});
