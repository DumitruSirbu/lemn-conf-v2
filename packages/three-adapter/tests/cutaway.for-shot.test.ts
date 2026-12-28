// M21 W7 S2b follow-up (ADR 0132 Amendment A2 stays as it is): the walls a still picture hides.
//
// The live cutaway never cuts an L. A fitted wall view of a narrow L can put its eye inside the other wall's bodies
// (wall A's view of an L 900 mm wide with a 6 m wall B), and a picture offers no orbit to step out of them, so
// `cutawayWallsForShot` additionally cuts that wall wherever along it the eye stands (the run bound ADR 0132 A8.1 withdrew
// for the U is withdrawn here too), while `cutawayWallsFor` keeps answering as it did.
import { fc, test as propertyTest } from "@fast-check/vitest";
import {
  buildKitchenLBodyCatalog,
  buildLShellDesign,
  derivePlacementRecords,
  type DesignRoom,
  type DesignWall,
} from "@lemnaria/configurator-domain";
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";

import {
  applyCutaway,
  cutawayWallsFor,
  cutawayWallsForShot,
  EYE_CLEARANCE_M,
} from "../src/cutaway.js";
import { makeKit } from "../src/kitchen-parts.js";
import { syncSolidBodies } from "../src/scene-sync.js";
import type { Vector3Tuple } from "../src/stage.js";
import { wallOf } from "../src/wall-tag.js";
import {
  createHeadlessCanvas,
  installHeadlessDocument,
} from "./support/headless-canvas.js";
import { OCCURRED_AT } from "./support/u-scene.js";

const CABINET_DEPTH_MM = 600;
/** The deepest floor-standing body at 700 mm is the hob-and-oven base's 748 mm (ADR 0108); the zone is that and the
 *  eye's clearance. */
const ZONE_AT_700_M = 0.748 + EYE_CLEARANCE_M;
const PROPERTY_SEED = 20_261_228;

const NARROW_L: DesignRoom = {
  shape: "L",
  widthMm: 1000,
  depthMm: 6000,
  heightMm: 2600,
};
const RIGHT_NARROW_L: DesignRoom = { ...NARROW_L, cornerDirection: "right" };
const STRAIGHT: DesignRoom = {
  shape: "linear",
  widthMm: 3000,
  depthMm: 3400,
  heightMm: 2600,
};

function shotCut(
  eye: Vector3Tuple,
  room: DesignRoom,
  ownWall?: DesignWall,
  cabinetDepthMm = CABINET_DEPTH_MM,
): readonly DesignWall[] {
  return cutawayWallsForShot({ eye, room, cabinetDepthMm, ownWall });
}

describe("a U is cut as the live rule cuts it", () => {
  const u: DesignRoom = {
    shape: "U",
    widthMm: 3000,
    depthMm: 3000,
    wallCMm: 4000,
    heightMm: 2600,
  };

  propertyTest.prop(
    [
      fc.double({ min: -2, max: 6, noNaN: true }),
      fc.double({ min: 0.1, max: 4, noNaN: true }),
      fc.double({ min: -1, max: 8, noNaN: true }),
    ],
    { seed: PROPERTY_SEED, numRuns: 300 },
  )("with no own wall, wherever the eye stands", (x, y, z) => {
    expect(shotCut([x, y, z], u)).toEqual(
      cutawayWallsFor([x, y, z], u, CABINET_DEPTH_MM),
    );
  });

  it("never cuts the wall the shot is of", () => {
    const behindWallC: Vector3Tuple = [3.4, 1.9, 1.5];

    expect(shotCut(behindWallC, u)).toEqual(["C"]);
    expect(shotCut(behindWallC, u, "C")).toEqual([]);
  });
});

describe("an L loses the other wall when the eye stands inside it", () => {
  const insideWallB: Vector3Tuple = [0.5, 1.8, 3.4];

  it("cuts wall B for wall A's shot, and the live rule still cuts nothing", () => {
    expect(shotCut(insideWallB, NARROW_L, "A")).toEqual(["B"]);
    expect(cutawayWallsFor(insideWallB, NARROW_L, CABINET_DEPTH_MM)).toEqual(
      [],
    );
  });

  it("cuts wall A for wall B's shot when the eye stands inside wall A", () => {
    expect(shotCut([0.5, 1.8, 0.4], NARROW_L, "B")).toEqual(["A"]);
  });

  it("never cuts the wall the shot is of", () => {
    expect(shotCut(insideWallB, NARROW_L, "B")).toEqual([]);
  });

  it("cuts nothing for an overview, which names no wall, when the eye is clear of both", () => {
    expect(shotCut([3.5, 3, 4], NARROW_L)).toEqual([]);
  });

  it("cuts wall B for wall A's shot when the eye stands past the end of B's run, inside its body zone (ADR 0132 A8.1)", () => {
    const runEndM = NARROW_L.depthMm / 1000;

    expect(shotCut([0.5, 1.8, runEndM + 0.3], NARROW_L, "A")).toEqual(["B"]);
    expect(shotCut([0.5, 1.8, runEndM + 3], NARROW_L, "A")).toEqual(["B"]);
    expect(shotCut([0.5, 1.8, -2], NARROW_L, "A")).toEqual(["B"]);
  });

  it("holds the zone's edge: 748 mm and the clearance at a cabinet depth of 700", () => {
    expect(
      shotCut([ZONE_AT_700_M - 0.001, 1.8, 3.4], NARROW_L, "A", 700),
    ).toEqual(["B"]);
    expect(
      shotCut([ZONE_AT_700_M + 0.001, 1.8, 3.4], NARROW_L, "A", 700),
    ).toEqual([]);
  });

  it("reads a right-hand L in its reflection: the eye at negative x is inside wall B", () => {
    expect(shotCut([-0.5, 1.8, 3.4], RIGHT_NARROW_L, "A")).toEqual(["B"]);
    expect(shotCut([0.5, 1.8, 3.4], RIGHT_NARROW_L, "A")).toEqual(["B"]);
    expect(shotCut([-3, 1.8, 3.4], RIGHT_NARROW_L, "A")).toEqual([]);
  });
});

describe("a straight room cuts nothing", () => {
  it("even with the eye inside the run", () => {
    expect(shotCut([1.5, 1.2, 0.3], STRAIGHT)).toEqual([]);
    expect(shotCut([1.5, 1.2, 0.3], STRAIGHT, "A")).toEqual([]);
  });
});

describe("applyCutaway on an L", () => {
  beforeAll(() => {
    installHeadlessDocument();
  });

  function mountL() {
    const design = buildLShellDesign({
      room: { shape: "L", widthMm: 3000, depthMm: 3000, heightMm: 2600 },
      occurredAt: OCCURRED_AT,
    });
    const kit = makeKit({ createCanvas: createHeadlessCanvas });
    const room = new THREE.Group();
    const solidsRoot = new THREE.Group();
    const voidsRoot = new THREE.Group();
    room.add(solidsRoot, voidsRoot);
    const records = derivePlacementRecords(
      design,
      buildKitchenLBodyCatalog(CABINET_DEPTH_MM),
    );
    const sync = (): void => {
      syncSolidBodies({ kit, solidsRoot, records, room: design.room });
    };
    sync();
    const bodiesOf = (wall: DesignWall) =>
      solidsRoot.children.filter((child) => wallOf(child) === wall);
    return { solidsRoot, voidsRoot, bodiesOf, sync };
  }

  it("hides the bodies of the wall it is handed, and applying none shows every one again", () => {
    const { solidsRoot, voidsRoot, bodiesOf } = mountL();
    expect(bodiesOf("B").length, "an L has bodies on B").toBeGreaterThan(0);

    applyCutaway(solidsRoot, voidsRoot, ["B"]);

    expect(bodiesOf("B").every((body) => !body.visible)).toBe(true);
    expect(bodiesOf("A").every((body) => body.visible)).toBe(true);

    applyCutaway(solidsRoot, voidsRoot, []);

    expect(
      solidsRoot.children.every((child) => child.visible),
      "every body is back",
    ).toBe(true);
  });

  it("is undone by a sync of the L in between (the record is discarded for an L), so a shot must render before any sync can run", () => {
    const { solidsRoot, voidsRoot, bodiesOf, sync } = mountL();
    applyCutaway(solidsRoot, voidsRoot, ["B"]);

    sync();

    expect(bodiesOf("B").every((body) => body.visible)).toBe(true);
  });
});
