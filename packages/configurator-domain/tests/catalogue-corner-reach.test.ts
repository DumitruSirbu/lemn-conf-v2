// The ground ADR 0195 decision 9 keeps the cross-wall occupancy scan retired on: two frames on the two walls of a
// corner can meet only in the square where the walls meet, and they stay apart if either wall's corner assembly
// reaches farther along it than any body on the other wall reaches off that wall. That is a fact about the catalogue
// and the corner pieces, so it is read from them here, at every declared cabinet depth, and a future deeper body
// fails this test instead of slipping through it. It is asserted for the corners of the approved room minima
// (ADR 0125), not at the engine floor (ADR 0135), where only a direct call to the domain reaches.
import { describe, expect, it } from "vitest";

import { cabinetDepthRuleOf } from "../src/cabinet-depth-rule.js";
import type { DesignRoom } from "../src/design.js";
import { buildKitchenLBodyCatalog } from "../src/fixtures/kitchen-l-design.js";
import { derivePlacementRecords } from "../src/void-engine.js";
import { declaredCabinetDepthsMm } from "../src/worktop-depth.js";
import {
  assemblyOn,
  columnsOn,
  type OracleCorner,
} from "./support/corner-jump-oracle.js";
import { SAMPLE_KITCHENS } from "./support/move-sequences.js";
import { generatedWorld, type MoveWorld } from "./support/move-world.js";

const MILLIMETRES = 1000;

/** The rooms at the approved minima that compose (ADR 0125: wall A 900 and wall B 1000 for an L, 2700 and 1000 for
 *  a U; the minimum rooms themselves are refused `MINIMUM_NOT_MET`, so the narrowest composing ones stand in). */
const NARROWEST_ROOMS: readonly DesignRoom[] = [
  { shape: "L", widthMm: 900, depthMm: 2200, heightMm: 2600 },
  { shape: "U", widthMm: 2700, depthMm: 1600, wallCMm: 1600, heightMm: 2600 },
];

/** How far the frame of `buildId`, seated flush on wall A at `depthMm`, stands off the wall. */
function reachOfCatalogueEntriesMm(
  depthMm: number,
): ReadonlyMap<string, number> {
  const base = generatedWorld(
    NARROWEST_ROOMS[0] ?? fail("no room"),
    depthMm === 700 ? 700 : 600,
  );
  const catalog = buildKitchenLBodyCatalog(depthMm);
  return new Map(
    [...catalog].map(([buildId], index) => {
      const placement = {
        id: `reach-${String(index)}`,
        wall: "A" as const,
        alongMm: 3000,
        y0Mm: 0,
        body: { buildId, widthMm: 600, heightMm: 720 },
      };
      const [record] = derivePlacementRecords(
        { ...base.design, placements: [placement] },
        catalog,
      );
      if (!record) throw new Error(`${buildId} has no record`);
      return [
        buildId,
        Math.round((record.frame.z + record.frame.d / 2) * MILLIMETRES * 10) /
          10,
      ];
    }),
  );
}

function fail(message: string): never {
  throw new Error(message);
}

/** The widest a non-structural body stands off its wall, at the seat its placement carries: the catalogue's own
 *  and, in the sampled generated rooms, the one the probe measured (a wall body over a freestanding fridge). */
function widestReachOfCabinetryMm(depthMm: number): number {
  const catalogue = buildKitchenLBodyCatalog(depthMm);
  const declared = [...reachOfCatalogueEntriesMm(depthMm)]
    .filter(
      ([buildId]) => catalogue.get(buildId)?.structuralReason !== "corner",
    )
    .map(([, reachMm]) => reachMm);
  const seated = SAMPLE_KITCHENS.filter(
    ({ world }) => world.design.settings?.cabinetDepthMm === depthMm,
  ).flatMap(({ world }) =>
    world.records
      .filter((record) => !record.corner)
      .map((record) => reachFromWallMm(world, record)),
  );
  return Math.max(...declared, ...seated);
}

function reachFromWallMm(
  world: MoveWorld,
  record: MoveWorld["records"][number],
): number {
  const { frame } = record;
  const offWallM =
    record.wall === "A"
      ? frame.z
      : record.wall === "B"
        ? frame.x
        : world.design.room.widthMm / MILLIMETRES - frame.x;
  return Math.round((offWallM + frame.d / 2) * MILLIMETRES * 10) / 10;
}

interface FarEdges {
  /** How far the assembly reaches along its wall from the corner, per wall. */
  readonly A: number;
  readonly other: number;
}

function farEdgesAtTheCornersOf(
  world: MoveWorld,
  corner: OracleCorner,
): FarEdges {
  const room = world.design.room;
  const otherWall = corner === "left" ? "B" : "C";
  const onA = assemblyOn(columnsOn(world, "A"), corner);
  const onOther = assemblyOn(columnsOn(world, otherWall), corner);
  return {
    A:
      corner === "left"
        ? Math.max(...onA.map((column) => column.rightMm))
        : room.widthMm - Math.min(...onA.map((column) => column.leftMm)),
    other: Math.max(...onOther.map((column) => column.rightMm)),
  };
}

const CORNERS: readonly {
  readonly label: string;
  readonly room: DesignRoom;
  readonly corner: OracleCorner;
}[] = [
  {
    label: "an L",
    room: NARROWEST_ROOMS[0] ?? fail("no room"),
    corner: "left",
  },
  {
    label: "a U's left corner",
    room: NARROWEST_ROOMS[1] ?? fail("no room"),
    corner: "left",
  },
  {
    label: "a U's right corner",
    room: NARROWEST_ROOMS[1] ?? fail("no room"),
    corner: "right",
  },
];

describe("the reach of a body and the reach of a corner assembly, at every declared cabinet depth", () => {
  const depths = declaredCabinetDepthsMm();

  it("covers the depths the product declares, and only 600 and 700 have been measured", () => {
    expect([...depths].sort()).toEqual([600, 700]);
  });

  for (const depthMm of depths) {
    for (const { label, room, corner } of CORNERS) {
      // Fails if: a body is added that stands farther off its wall than either corner assembly reaches along its.
      it(`keeps frames on the two walls of ${label} apart at depth ${String(depthMm)}: one branch of the disjunction holds`, () => {
        const world = generatedWorld(room, depthMm === 700 ? 700 : 600);
        const reachMm = widestReachOfCabinetryMm(depthMm);
        const far = farEdgesAtTheCornersOf(world, corner);

        const holdsOnTheOtherWallsSide = reachMm <= far.other;
        const holdsOnWallAsSide = reachMm <= far.A;

        expect(
          holdsOnTheOtherWallsSide || holdsOnWallAsSide,
          `reach ${String(reachMm)} against far edges ${JSON.stringify(far)}`,
        ).toBe(true);
      });
    }
  }

  it("keeps wall A's bodies clear of the other wall's assembly with margin: 700 against 900 at depth 600, 900 against 1000 at depth 700", () => {
    for (const { room, corner } of CORNERS) {
      const margins = depths.map((depthMm) => {
        const far = farEdgesAtTheCornersOf(
          generatedWorld(room, depthMm === 700 ? 700 : 600),
          corner,
        );
        return far.other - widestReachOfCabinetryMm(depthMm);
      });
      expect(
        margins.every((marginMm) => marginMm > 0),
        JSON.stringify(margins),
      ).toBe(true);
    }
  });

  it("holds on wall A's side by touching only at depth 700: the hood's 900 meets wall A's 900", () => {
    const [left] = CORNERS;
    const world = generatedWorld(left?.room ?? fail("no room"), 700);
    const far = farEdgesAtTheCornersOf(world, "left");

    expect(widestReachOfCabinetryMm(700)).toBe(far.A);
  });

  it("holds on wall A's side at depth 600 with 200 mm to spare: 700 against 900", () => {
    const [left] = CORNERS;
    const world = generatedWorld(left?.room ?? fail("no room"), 600);
    const far = farEdgesAtTheCornersOf(world, "left");

    expect(far.A - widestReachOfCabinetryMm(600)).toBe(200);
  });

  it("finds a corner assembly at each room and corner, so the margins above are not over an empty set", () => {
    for (const { room, corner } of CORNERS) {
      const far = farEdgesAtTheCornersOf(generatedWorld(room, 600), corner);
      expect(far.A).toBeGreaterThan(0);
      expect(far.other).toBeGreaterThan(0);
    }
  });
});

describe("the catalogue's declared chains", () => {
  // Fails if: a body that is not a corner piece declares the `wall-map` chain, so an arriving cabinet would slide by a
  // corner piece's chain when the depth changes (ADR 0195 decision 10).
  it("declares the wall-map chain only for structural corner entries", () => {
    const declaring: string[] = [];
    for (const depthMm of declaredCabinetDepthsMm()) {
      for (const [buildId, definition] of buildKitchenLBodyCatalog(depthMm)) {
        const chain = cabinetDepthRuleOf({
          buildId,
          rule: definition.depthRule,
        }).alongWallPositionFollows;
        if (chain !== "wall-map") continue;
        declaring.push(buildId);
        expect(definition.structuralReason, buildId).toBe("corner");
      }
    }
    expect(
      declaring.length,
      "at least one entry declares it, or this guards nothing",
    ).toBeGreaterThan(0);
  });
});
