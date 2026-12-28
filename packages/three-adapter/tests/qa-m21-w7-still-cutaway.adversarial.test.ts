// M21 W7 adversarial QA, C-8's neighbour and ADR 0132 A2 / A8: the cutaway of a still picture, swept over the whole
// approved room policy (every shape, both hands, both cabinet depths the product offers, the seeded kitchen's own
// records and none), with the eye of every picture the document asks for: the fitted overview and each fitted wall.
//
// The claims, each from the dispatch: a picture never hides the wall it is of; an L's picture never hides both of its
// walls; a straight room's hides nothing; a U's is the live rule minus its own wall; and the live rule (`cutawayWallsFor`)
// is exactly what it was: nothing for an L or a straight room, and for a U every wall whose body zone the eye stands in.
import { fc, test as propertyTest } from "@fast-check/vitest";
import {
  APPROVED_ROOM_POLICY,
  buildKitchenLBodyCatalog,
  derivePlacementRecords,
  KITCHEN_L_DESIGN,
  toMetres,
  type DesignRoom,
  type DesignWall,
  type PlacementRecord,
} from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import {
  cutawayWallsFor,
  cutawayWallsForShot,
  EYE_CLEARANCE_M,
} from "../src/cutaway.js";
import {
  cameraPresetsForRoom,
  overviewFittedToFrame,
  wallViewFittedToFrame,
  type CameraPreset,
  type Vector3Tuple,
} from "../src/stage.js";
import { required } from "./support/required.js";

const SEED = 20_261_228;
const FOUR_BY_THREE = 4 / 3;
const HEIGHTS = APPROVED_ROOM_POLICY.heightBounds;
const L = required(APPROVED_ROOM_POLICY.buildableShapes.L, "L policy");
const U = required(APPROVED_ROOM_POLICY.buildableShapes.U, "U policy");
const LINEAR = required(
  APPROVED_ROOM_POLICY.buildableShapes.linear,
  "linear policy",
);
/** The zone restated from the catalogue's deepest floor-standing body, as the sweep of the wave's own suite restates it. */
const ZONE_M: Readonly<Record<number, number>> = {
  600: 0.742 + EYE_CLEARANCE_M,
  700: 0.748 + EYE_CLEARANCE_M,
};

const WALL_OF_VIEW: Readonly<Record<string, DesignWall>> = {
  wallA: "A",
  wallB: "B",
  wallC: "C",
};

function recordsAt(cabinetDepthMm: number): readonly PlacementRecord[] {
  return derivePlacementRecords(
    KITCHEN_L_DESIGN,
    buildKitchenLBodyCatalog(cabinetDepthMm),
  );
}

const RECORD_SETS: Readonly<
  Record<string, (depth: number) => readonly PlacementRecord[]>
> = {
  "no body at all": () => [],
  "the seeded kitchen's bodies": recordsAt,
};

const rooms: fc.Arbitrary<DesignRoom> = fc.oneof(
  fc.record({
    shape: fc.constant("L" as const),
    widthMm: fc.integer({ min: L.wallA.minMm, max: L.wallA.maxMm }),
    depthMm: fc.integer({ min: L.wallB.minMm, max: L.wallB.maxMm }),
    heightMm: fc.integer({ min: HEIGHTS.minMm, max: HEIGHTS.maxMm }),
    cornerDirection: fc.constantFrom("left" as const, "right" as const),
  }),
  fc.record({
    shape: fc.constant("U" as const),
    widthMm: fc.integer({ min: U.wallA.minMm, max: U.wallA.maxMm }),
    depthMm: fc.integer({ min: U.wallB.minMm, max: U.wallB.maxMm }),
    wallCMm: fc.integer({ min: U.wallC.minMm, max: U.wallC.maxMm }),
    heightMm: fc.integer({ min: HEIGHTS.minMm, max: HEIGHTS.maxMm }),
  }),
  fc.record({
    shape: fc.constant("linear" as const),
    widthMm: fc.integer({ min: LINEAR.wallA.minMm, max: LINEAR.wallA.maxMm }),
    depthMm: fc.constant(LINEAR.depthMm),
    heightMm: fc.integer({ min: HEIGHTS.minMm, max: HEIGHTS.maxMm }),
  }),
);

interface Picture {
  readonly view: string;
  readonly preset: CameraPreset;
  readonly ownWall: DesignWall | undefined;
}

function picturesOf(
  room: DesignRoom,
  records: readonly PlacementRecord[],
): readonly Picture[] {
  return cameraPresetsForRoom(room).map(({ id }) => ({
    view: id,
    ownWall: WALL_OF_VIEW[id],
    preset:
      id === "overview"
        ? overviewFittedToFrame(room, FOUR_BY_THREE)
        : wallViewFittedToFrame({ id, room, records, aspect: FOUR_BY_THREE }),
  }));
}

/** The live rule written out from the plane distances and the zone: a U's walls whose zone the eye stands in. */
function liveRuleOracle(
  eye: Vector3Tuple,
  room: DesignRoom,
  cabinetDepthMm: number,
): DesignWall[] {
  if (room.shape !== "U") return [];
  const zone = required(ZONE_M[cabinetDepthMm], "zone");
  const distance: Record<DesignWall, number> = {
    A: eye[2],
    B: eye[0],
    C: toMetres(room.widthMm) - eye[0],
  };
  return (["A", "B", "C"] as const).filter((wall) => distance[wall] < zone);
}

describe("the pictures of the document: what each hides (items 9 and 1)", () => {
  propertyTest.prop(
    [
      rooms,
      fc.constantFrom(600, 700),
      fc.constantFrom(...Object.keys(RECORD_SETS)),
    ],
    { seed: SEED, numRuns: 500 },
  )(
    "never hides its own wall, never both walls of an L, nothing of a straight room, and a U's is the live rule less its own wall",
    (room, cabinetDepthMm, recordSet) => {
      const records = required(
        RECORD_SETS[recordSet],
        "records",
      )(cabinetDepthMm);

      for (const { view, preset, ownWall } of picturesOf(room, records)) {
        const cut = cutawayWallsForShot({
          eye: preset.position,
          room,
          cabinetDepthMm,
          ownWall,
        });
        const shown = `${room.shape} ${view} at ${String(cabinetDepthMm)}`;

        if (ownWall !== undefined) expect(cut, shown).not.toContain(ownWall);
        if (room.shape === "L")
          expect(cut.length, shown).toBeLessThanOrEqual(1);
        if (room.shape === "L" && ownWall === "A")
          expect(cut, shown).not.toContain("A");
        if (room.shape === "linear") expect(cut, shown).toEqual([]);
        if (room.shape === "U") {
          expect(cut, shown).toEqual(
            liveRuleOracle(preset.position, room, cabinetDepthMm).filter(
              (wall) => wall !== ownWall,
            ),
          );
        }
        expect(new Set(cut).size, shown).toBe(cut.length);
      }
    },
  );

  it("is swept over rooms where a wall IS cut, so 'never both' is not met by cutting nothing", () => {
    const narrow: DesignRoom = {
      shape: "L",
      widthMm: L.wallA.minMm,
      depthMm: 6000,
      heightMm: 2600,
    };
    const cutOfTheWallAPicture = cutawayWallsForShot({
      eye: wallViewFittedToFrame({
        id: "wallA",
        room: narrow,
        records: [],
        aspect: FOUR_BY_THREE,
      }).position,
      room: narrow,
      cabinetDepthMm: 600,
      ownWall: "A",
    });
    let roomsWithACut = 0;
    for (const widthMm of [L.wallA.minMm, 1000, 1200, 1500, 2000]) {
      for (const depthMm of [1000, 3000, 6000]) {
        const room: DesignRoom = {
          shape: "L",
          widthMm,
          depthMm,
          heightMm: 2600,
        };
        for (const { preset, ownWall } of picturesOf(room, [])) {
          const cut = cutawayWallsForShot({
            eye: preset.position,
            room,
            cabinetDepthMm: 600,
            ownWall,
          });
          if (cut.length > 0) roomsWithACut += 1;
        }
      }
    }

    expect(cutOfTheWallAPicture.length).toBeLessThanOrEqual(1);
    expect(roomsWithACut).toBeGreaterThan(0);
  });
});

describe("the live view's rule is the one it was (ADR 0132 A2)", () => {
  const eyes = fc.tuple(
    fc.double({ min: -20, max: 20, noNaN: true }),
    fc.double({ min: 0, max: 8, noNaN: true }),
    fc.double({ min: -20, max: 20, noNaN: true }),
  );

  propertyTest.prop(
    [
      rooms,
      eyes,
      fc.constantFrom(600, 700),
      fc.constantFrom("A" as const, "B" as const, "C" as const),
    ],
    { seed: SEED, numRuns: 600 },
  )(
    "never hides the wall a picture is of, whatever the eye, even one standing inside that wall's own zone",
    (room, eye, cabinetDepthMm, ownWall) => {
      const nearTheWalls: Vector3Tuple = [eye[0] / 20, eye[1], eye[2] / 20];

      for (const at of [eye, nearTheWalls]) {
        expect(
          cutawayWallsForShot({ eye: at, room, cabinetDepthMm, ownWall }),
        ).not.toContain(ownWall);
      }
    },
  );

  propertyTest.prop([rooms, eyes, fc.constantFrom(600, 700)], {
    seed: SEED,
    numRuns: 600,
  })(
    "cuts nothing for an L or a straight room, whatever the eye, and for a U exactly the walls whose zone the eye is in",
    (room, eye, cabinetDepthMm) => {
      const live = cutawayWallsFor(eye, room, cabinetDepthMm);

      expect(live).toEqual(liveRuleOracle(eye, room, cabinetDepthMm));
      if (room.shape !== "U") expect(live).toEqual([]);
    },
  );

  it("is not the still's rule: an L's eye beside a wall is cut for a still and never for the live view", () => {
    const room: DesignRoom = {
      shape: "L",
      widthMm: 3000,
      depthMm: 3000,
      heightMm: 2600,
    };
    const besideWallB: Vector3Tuple = [0.3, 1.5, 6];

    expect(cutawayWallsFor(besideWallB, room, 600)).toEqual([]);
    expect(
      cutawayWallsForShot({
        eye: besideWallB,
        room,
        cabinetDepthMm: 600,
        ownWall: "A",
      }),
    ).toEqual(["B"]);
    expect(
      cutawayWallsForShot({
        eye: besideWallB,
        room,
        cabinetDepthMm: 600,
        ownWall: "B",
      }),
    ).toEqual([]);
  });
});

describe("a right-hand L is the mirror of a left-hand one", () => {
  propertyTest.prop(
    [
      fc.integer({ min: L.wallA.minMm, max: L.wallA.maxMm }),
      fc.integer({ min: L.wallB.minMm, max: L.wallB.maxMm }),
      fc.constantFrom(600, 700),
    ],
    { seed: SEED, numRuns: 200 },
  )(
    "hides the same walls for the mirrored eye, picture by picture",
    (widthMm, depthMm, cabinetDepthMm) => {
      const left: DesignRoom = { shape: "L", widthMm, depthMm, heightMm: 2600 };
      const right: DesignRoom = { ...left, cornerDirection: "right" };
      const leftPictures = picturesOf(left, recordsAt(cabinetDepthMm));
      const rightPictures = picturesOf(right, recordsAt(cabinetDepthMm));

      for (const [at, picture] of leftPictures.entries()) {
        const mirrored = required(rightPictures[at], "mirrored picture");
        const cutLeft = cutawayWallsForShot({
          eye: picture.preset.position,
          room: left,
          cabinetDepthMm,
          ownWall: picture.ownWall,
        });
        const cutRight = cutawayWallsForShot({
          eye: mirrored.preset.position,
          room: right,
          cabinetDepthMm,
          ownWall: mirrored.ownWall,
        });

        expect(mirrored.view).toBe(picture.view);
        expect(mirrored.preset.position[0]).toBeCloseTo(
          -picture.preset.position[0],
          6,
        );
        expect(cutRight).toEqual(cutLeft);
      }
    },
  );
});
