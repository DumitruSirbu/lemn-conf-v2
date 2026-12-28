// M21 W7 S2b, acceptance criterion C-8: a fitted wall view holds its wall's whole run box.
//
// `wallViewFittedToFrame` stands at the least distance that puts all eight corners of a wall's run box inside the
// frame less the framing margin. `cameraPresetsForRoom` stands at one fixed distance (DEVELOPMENT-SPEC §11 row 21),
// which frames about 4.7 m at 4:3, so a 6 m wall loses the cabinets at its ends: that is the falsifier, and the
// fixed examples below hold it without relying on a sampled room.
//
// Nothing here restates the source's arithmetic. The expected box is written out in the test from the room and the
// bodies' declared depths, and the projection is a real `PerspectiveCamera`'s.
import {
  APPROVED_ROOM_POLICY,
  buildKitchenLBodyCatalog,
  derivePlacementRecords,
  KITCHEN_L_DESIGN,
  MAX_ROOM_DEPTH_MM,
  MAX_ROOM_WIDTH_MM,
  type DesignPlacement,
  type DesignRoom,
  type DesignWall,
  type PlacementRecord,
} from "@lemnaria/configurator-domain";
import { fc, test as propertyTest } from "@fast-check/vitest";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  CAMERA_FIELD_OF_VIEW_DEGREES,
  findCameraPresetForRoom,
  KITCHEN_TOP_M,
  wallViewFittedToFrame,
  type CameraPreset,
  type WallViewId,
} from "../src/stage.js";
import { required } from "./support/required.js";

const FOUR_BY_THREE = 4 / 3;
/** The share of the frame's half-extent left empty on every side (the spec's `FRAME_FIT_MARGIN`, restated). */
const FRAME_MARGIN = 0.05;
const NDC_LIMIT = 1 - FRAME_MARGIN;
const NDC_TOLERANCE = 1e-6;
const PROPERTY_SEED = 20_261_227;
const PROPERTY_RUNS = 120;

// ------------------------------------------------------------------------------------------------
// The bodies, by their declared finished depth at each cabinet depth (millimetres).
// ------------------------------------------------------------------------------------------------

/** `base-cabinet` finishes at its worktop's front edge (the depth + 20), the hob-and-oven base at its oven's bar
 *  (28 further), and the freestanding fridge at its door bars: 742 whatever the depth. */
const FINISHED_DEPTH_MM: Readonly<
  Record<string, Readonly<Record<number, number>>>
> = {
  "base-cabinet": { 600: 620, 700: 720 },
  "base-hob-oven": { 600: 648, 700: 748 },
  "fridge-free": { 600: 742, 700: 742 },
};

const BODY_SIZES: Readonly<
  Record<string, { widthMm: number; heightMm: number }>
> = {
  "base-cabinet": { widthMm: 600, heightMm: 860 },
  "base-hob-oven": { widthMm: 600, heightMm: 860 },
  "fridge-free": { widthMm: 700, heightMm: 1850 },
};

const BUILD_IDS = Object.keys(FINISHED_DEPTH_MM);
const CABINET_DEPTHS_MM = [600, 700] as const;
const WALLS: readonly DesignWall[] = ["A", "B", "C"];

type Layout = Readonly<{
  cabinetDepthMm: number;
  bodiesByWall: Readonly<Record<DesignWall, readonly string[]>>;
}>;

const layoutArbitrary: fc.Arbitrary<Layout> = fc.record({
  cabinetDepthMm: fc.constantFrom(...CABINET_DEPTHS_MM),
  bodiesByWall: fc.record({
    A: fc.subarray(BUILD_IDS),
    B: fc.subarray(BUILD_IDS),
    C: fc.subarray(BUILD_IDS),
  }),
});

function recordsOf(layout: Layout): PlacementRecord[] {
  const placements = WALLS.flatMap((wall) =>
    layout.bodiesByWall[wall].map(
      (buildId, index): DesignPlacement => ({
        id: `${wall}${String(index)}`,
        wall,
        alongMm: 1000 + index * 800,
        y0Mm: 0,
        body: { buildId, ...required(BODY_SIZES[buildId], buildId) },
      }),
    ),
  );
  return derivePlacementRecords(
    { ...KITCHEN_L_DESIGN, placements },
    buildKitchenLBodyCatalog(layout.cabinetDepthMm),
  );
}

/** The deepest finished depth on `wall`, in metres, from the table above; 0 for a wall with no body. */
function expectedDepthM(layout: Layout, wall: DesignWall): number {
  return (
    Math.max(
      0,
      ...layout.bodiesByWall[wall].map((buildId) =>
        required(
          FINISHED_DEPTH_MM[buildId]?.[layout.cabinetDepthMm],
          `${buildId} at ${String(layout.cabinetDepthMm)}`,
        ),
      ),
    ) / 1000
  );
}

// ------------------------------------------------------------------------------------------------
// The expected run box, written from the room.
// ------------------------------------------------------------------------------------------------

const WALL_OF_VIEW: Readonly<Record<WallViewId, DesignWall>> = {
  wallA: "A",
  wallB: "B",
  wallC: "C",
};

function lengthOfWallM(wall: DesignWall, room: DesignRoom): number {
  if (wall === "A") return room.widthMm / 1000;
  if (wall === "B") return room.depthMm / 1000;
  return required(room.wallCMm, "wall C's length") / 1000;
}

/** The eight corners of the wall's run box: along its entered length, floor to the top of the taller of the room and
 *  the kitchen, and out from the wall plane by `depthM`. A right-hand room is the left-hand one with x negated. */
function expectedCorners(
  room: DesignRoom,
  wall: DesignWall,
  depthM: number,
): THREE.Vector3[] {
  const lengthM = lengthOfWallM(wall, room);
  const widthM = room.widthMm / 1000;
  const topM = Math.max(room.heightMm / 1000, KITCHEN_TOP_M);
  const xs: Record<DesignWall, readonly number[]> = {
    A: [0, lengthM],
    B: [0, depthM],
    C: [widthM - depthM, widthM],
  };
  const zs: Record<DesignWall, readonly number[]> = {
    A: [0, depthM],
    B: [0, lengthM],
    C: [0, lengthM],
  };
  const mirror = room.cornerDirection === "right" ? -1 : 1;
  return xs[wall].flatMap((x) =>
    [0, topM].flatMap((y) =>
      zs[wall].map((z) => new THREE.Vector3(mirror * x, y, z)),
    ),
  );
}

// ------------------------------------------------------------------------------------------------
// Projection.
// ------------------------------------------------------------------------------------------------

function cameraOf(shot: CameraPreset, aspect: number): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(
    CAMERA_FIELD_OF_VIEW_DEGREES,
    aspect,
    0.01,
    1000,
  );
  camera.position.set(...shot.position);
  camera.lookAt(new THREE.Vector3(...shot.target));
  camera.updateMatrixWorld();
  return camera;
}

/** How far the corner is from the frame's edge, as a share of its half-extent: 1 is the edge, 0 the middle. The
 *  corner must also be ahead of the eye, or a projection would fold it back into the frame. */
function frameShareOf(
  corner: THREE.Vector3,
  camera: THREE.PerspectiveCamera,
): number {
  const viewZ = corner.clone().applyMatrix4(camera.matrixWorldInverse).z;
  expect(viewZ, "the corner is ahead of the eye").toBeLessThan(0);
  const ndc = corner.clone().project(camera);
  return Math.max(Math.abs(ndc.x), Math.abs(ndc.y));
}

function unit(from: readonly number[], to: readonly number[]): THREE.Vector3 {
  return new THREE.Vector3(
    (to[0] ?? 0) - (from[0] ?? 0),
    (to[1] ?? 0) - (from[1] ?? 0),
    (to[2] ?? 0) - (from[2] ?? 0),
  ).normalize();
}

interface ViewCase {
  readonly id: WallViewId;
  readonly room: DesignRoom;
  readonly layout: Layout;
  readonly aspect: number;
}

/** C-8, for one view: every corner of the wall's run box is inside the frame less its margin, one of them touches
 *  that margin (so the distance is the least, not merely enough), the shot looks at the box's centre, and it looks
 *  from the live preset's direction. */
function expectWallHeld(view: ViewCase): void {
  const { id, room, layout, aspect } = view;
  const wall = WALL_OF_VIEW[id];
  const shot = wallViewFittedToFrame({
    id,
    room,
    records: recordsOf(layout),
    aspect,
  });
  const corners = expectedCorners(room, wall, expectedDepthM(layout, wall));
  const camera = cameraOf(shot, aspect);
  const shares = corners.map((corner) => frameShareOf(corner, camera));

  expect(shot.id).toBe(id);
  for (const share of shares) {
    expect(share, `${id}: a corner outside the frame`).toBeLessThanOrEqual(
      NDC_LIMIT + NDC_TOLERANCE,
    );
  }
  expect(
    Math.max(...shares),
    `${id}: no corner touches the margin, so the eye stands further back than it must`,
  ).toBeGreaterThanOrEqual(NDC_LIMIT - NDC_TOLERANCE);
  expectLooksAtCentreOf(corners, shot);
  expectLiveDirection(view, shot);
}

function expectLooksAtCentreOf(
  corners: readonly THREE.Vector3[],
  shot: CameraPreset,
): void {
  const centre = new THREE.Box3()
    .setFromPoints([...corners])
    .getCenter(new THREE.Vector3());
  expect(shot.target[0]).toBeCloseTo(centre.x, 9);
  expect(shot.target[1]).toBeCloseTo(centre.y, 9);
  expect(shot.target[2]).toBeCloseTo(centre.z, 9);
}

function expectLiveDirection(view: ViewCase, shot: CameraPreset): void {
  const live = findCameraPresetForRoom(view.id, view.room);
  const fitted = unit(shot.target, shot.position);
  const expected = unit(live.target, live.position);
  expect(fitted.distanceTo(expected)).toBeLessThan(1e-9);
}

// ------------------------------------------------------------------------------------------------
// The rooms: every shape and corner direction, up to the approved maximum and up to the stored one.
// ------------------------------------------------------------------------------------------------

const L_POLICY = required(APPROVED_ROOM_POLICY.buildableShapes.L, "L policy");
const U_POLICY = required(APPROVED_ROOM_POLICY.buildableShapes.U, "U policy");
const LINEAR_POLICY = required(
  APPROVED_ROOM_POLICY.buildableShapes.linear,
  "linear policy",
);
const HEIGHTS = APPROVED_ROOM_POLICY.heightBounds;

interface Ceiling {
  readonly label: string;
  readonly wallMaxMm: number;
  readonly widthMaxMm: number;
}

const APPROVED_CEILING: Ceiling = {
  label: "up to the approved 6000 mm",
  wallMaxMm: L_POLICY.wallB.maxMm,
  widthMaxMm: L_POLICY.wallA.maxMm,
};
const STORED_CEILING: Ceiling = {
  label: "up to the stored maximum",
  wallMaxMm: MAX_ROOM_DEPTH_MM,
  widthMaxMm: MAX_ROOM_WIDTH_MM,
};

const heightArbitrary = fc.integer({
  min: HEIGHTS.minMm,
  max: HEIGHTS.maxMm,
});

const WALL_VIEWS_OF_SHAPE: Readonly<
  Record<DesignRoom["shape"], readonly WallViewId[]>
> = {
  linear: ["wallA"],
  L: ["wallA", "wallB"],
  U: ["wallA", "wallB", "wallC"],
};

interface RoomArm {
  readonly name: string;
  readonly views: readonly WallViewId[];
  readonly roomsUpTo: (ceiling: Ceiling) => fc.Arbitrary<DesignRoom>;
}

const ROOM_ARMS: readonly RoomArm[] = [
  {
    name: "a straight room",
    views: WALL_VIEWS_OF_SHAPE.linear,
    roomsUpTo: ({ widthMaxMm }) =>
      fc.record({
        shape: fc.constant("linear" as const),
        widthMm: fc.integer({
          min: LINEAR_POLICY.wallA.minMm,
          max: widthMaxMm,
        }),
        depthMm: fc.constant(LINEAR_POLICY.depthMm),
        heightMm: heightArbitrary,
      }),
  },
  ...(["left", "right"] as const).map(
    (direction): RoomArm => ({
      name: `a ${direction}-hand L`,
      views: WALL_VIEWS_OF_SHAPE.L,
      roomsUpTo: ({ wallMaxMm, widthMaxMm }) =>
        fc.record({
          shape: fc.constant("L" as const),
          widthMm: fc.integer({ min: L_POLICY.wallA.minMm, max: widthMaxMm }),
          depthMm: fc.integer({ min: L_POLICY.wallB.minMm, max: wallMaxMm }),
          heightMm: heightArbitrary,
          cornerDirection: fc.constant(direction),
        }),
    }),
  ),
  {
    name: "a U",
    views: WALL_VIEWS_OF_SHAPE.U,
    roomsUpTo: ({ wallMaxMm, widthMaxMm }) =>
      fc.record({
        shape: fc.constant("U" as const),
        widthMm: fc.integer({ min: U_POLICY.wallA.minMm, max: widthMaxMm }),
        depthMm: fc.integer({ min: U_POLICY.wallB.minMm, max: wallMaxMm }),
        wallCMm: fc.integer({ min: U_POLICY.wallC.minMm, max: wallMaxMm }),
        heightMm: heightArbitrary,
      }),
  },
];

describe("C-8: a fitted wall view holds the wall's whole run box", () => {
  for (const ceiling of [APPROVED_CEILING, STORED_CEILING]) {
    for (const arm of ROOM_ARMS) {
      describe(`${arm.name}, ${ceiling.label}`, () => {
        propertyTest.prop([arm.roomsUpTo(ceiling), layoutArbitrary], {
          seed: PROPERTY_SEED,
          numRuns: PROPERTY_RUNS,
        })("every wall's view holds its box at 4:3", (room, layout) => {
          for (const id of arm.views) {
            expectWallHeld({ id, room, layout, aspect: FOUR_BY_THREE });
          }
        });
      });
    }
  }
});

// ------------------------------------------------------------------------------------------------
// Fixed examples: the ends of each range, where a sampled sweep reaches about never, and the 6 m wall the fixed
// distance loses.
// ------------------------------------------------------------------------------------------------

const DEEP_LAYOUT: Layout = {
  cabinetDepthMm: 700,
  bodiesByWall: {
    A: ["base-hob-oven"],
    B: ["fridge-free"],
    C: ["base-cabinet"],
  },
};
const EMPTY_LAYOUT: Layout = {
  cabinetDepthMm: 600,
  bodiesByWall: { A: [], B: [], C: [] },
};

const ENDS_OF_THE_RANGES: readonly (readonly [string, DesignRoom])[] = [
  [
    "straight, minimum",
    {
      shape: "linear",
      widthMm: LINEAR_POLICY.wallA.minMm,
      depthMm: LINEAR_POLICY.depthMm,
      heightMm: HEIGHTS.minMm,
    },
  ],
  [
    "straight, 6000 mm",
    {
      shape: "linear",
      widthMm: 6000,
      depthMm: LINEAR_POLICY.depthMm,
      heightMm: HEIGHTS.maxMm,
    },
  ],
  [
    "straight, MAX_ROOM_WIDTH_MM",
    {
      shape: "linear",
      widthMm: MAX_ROOM_WIDTH_MM,
      depthMm: LINEAR_POLICY.depthMm,
      heightMm: HEIGHTS.maxMm,
    },
  ],
  ...(["left", "right"] as const).flatMap(
    (direction): readonly (readonly [string, DesignRoom])[] => [
      [
        `${direction} L, minimum`,
        {
          shape: "L",
          widthMm: L_POLICY.wallA.minMm,
          depthMm: L_POLICY.wallB.minMm,
          heightMm: HEIGHTS.minMm,
          cornerDirection: direction,
        },
      ],
      [
        `${direction} L, 6000 x 6000`,
        {
          shape: "L",
          widthMm: 6000,
          depthMm: 6000,
          heightMm: HEIGHTS.maxMm,
          cornerDirection: direction,
        },
      ],
      [
        `${direction} L, stored maximum`,
        {
          shape: "L",
          widthMm: MAX_ROOM_WIDTH_MM,
          depthMm: MAX_ROOM_DEPTH_MM,
          heightMm: HEIGHTS.maxMm,
          cornerDirection: direction,
        },
      ],
      [
        `${direction} L, 900 wide with a 6000 wall B`,
        {
          shape: "L",
          widthMm: L_POLICY.wallA.minMm,
          depthMm: 6000,
          heightMm: HEIGHTS.minMm,
          cornerDirection: direction,
        },
      ],
    ],
  ),
  [
    "U, minimum",
    {
      shape: "U",
      widthMm: U_POLICY.wallA.minMm,
      depthMm: U_POLICY.wallB.minMm,
      wallCMm: U_POLICY.wallC.minMm,
      heightMm: HEIGHTS.minMm,
    },
  ],
  [
    "U, 6000 on every wall",
    {
      shape: "U",
      widthMm: 6000,
      depthMm: 6000,
      wallCMm: 6000,
      heightMm: HEIGHTS.maxMm,
    },
  ],
  [
    "U, stored maximum, B and C unequal",
    {
      shape: "U",
      widthMm: MAX_ROOM_WIDTH_MM,
      depthMm: MAX_ROOM_DEPTH_MM,
      wallCMm: 4321,
      heightMm: HEIGHTS.maxMm,
    },
  ],
];

const ASPECTS: readonly (readonly [string, number])[] = [
  ["4:3", FOUR_BY_THREE],
  ["a 390 x 844 phone", 390 / 844],
  ["16:9", 16 / 9],
];

describe("C-8 at the ends of each range", () => {
  it.each(ENDS_OF_THE_RANGES)("%s holds every wall", (_name, room) => {
    for (const layout of [EMPTY_LAYOUT, DEEP_LAYOUT]) {
      for (const id of WALL_VIEWS_OF_SHAPE[room.shape]) {
        expectWallHeld({ id, room, layout, aspect: FOUR_BY_THREE });
      }
    }
  });

  it.each(ASPECTS)("holds every wall of a 6000 mm U at %s", (_name, aspect) => {
    const room: DesignRoom = {
      shape: "U",
      widthMm: 6000,
      depthMm: 6000,
      wallCMm: 5000,
      heightMm: 2600,
    };
    for (const id of WALL_VIEWS_OF_SHAPE[room.shape]) {
      expectWallHeld({ id, room, layout: DEEP_LAYOUT, aspect });
    }
  });

  it("holds the wall a fixed-distance preset loses: 6 m wall A, 4:3, frame less its margin", () => {
    const room: DesignRoom = {
      shape: "linear",
      widthMm: 6000,
      depthMm: LINEAR_POLICY.depthMm,
      heightMm: 2600,
    };
    const live = findCameraPresetForRoom("wallA", room);
    const liveShares = expectedCorners(room, "A", 0.62).map((corner) =>
      frameShareOf(corner, cameraOf(live, FOUR_BY_THREE)),
    );

    expect(
      Math.max(...liveShares),
      "the live preset already holds a 6 m wall, so this test could not tell the two apart",
    ).toBeGreaterThan(NDC_LIMIT);
    expectWallHeld({
      id: "wallA",
      room,
      layout: {
        ...EMPTY_LAYOUT,
        bodiesByWall: { A: ["base-cabinet"], B: [], C: [] },
      },
      aspect: FOUR_BY_THREE,
    });
  });
});

// ------------------------------------------------------------------------------------------------
// The depth belongs to the wall it is filed on, and the distance grows with the wall.
// ------------------------------------------------------------------------------------------------

describe("the run box's depth", () => {
  const room: DesignRoom = {
    shape: "U",
    widthMm: 4500,
    depthMm: 3000,
    wallCMm: 3600,
    heightMm: 2600,
  };

  it("reads each wall's own deepest body, so a body on another wall does not deepen it", () => {
    const onlyFridgeOnB: Layout = {
      cabinetDepthMm: 600,
      bodiesByWall: { A: ["base-cabinet"], B: ["fridge-free"], C: [] },
    };

    for (const id of ["wallA", "wallB", "wallC"] as const) {
      expectWallHeld({
        id,
        room,
        layout: onlyFridgeOnB,
        aspect: FOUR_BY_THREE,
      });
    }
    const wallA = wallViewFittedToFrame({
      id: "wallA",
      room,
      records: recordsOf(onlyFridgeOnB),
      aspect: FOUR_BY_THREE,
    });
    expect(
      wallA.target[2],
      "A's box is 620 mm deep, not the fridge's 742",
    ).toBeCloseTo(0.31, 9);
  });

  it("is the deeper of two bodies on one wall, whatever their order", () => {
    const deepFirst = recordsOf({
      cabinetDepthMm: 700,
      bodiesByWall: { A: ["base-hob-oven", "base-cabinet"], B: [], C: [] },
    });
    const deepLast = recordsOf({
      cabinetDepthMm: 700,
      bodiesByWall: { A: ["base-cabinet", "base-hob-oven"], B: [], C: [] },
    });
    const view = (records: readonly PlacementRecord[]) =>
      wallViewFittedToFrame({
        id: "wallA",
        room,
        records,
        aspect: FOUR_BY_THREE,
      });

    expect(view(deepFirst)).toEqual(view(deepLast));
    expect(view(deepFirst).target[2]).toBeCloseTo(0.374, 9);
  });

  it("stands further back as a wall grows, linearly in the length once the width decides the fit", () => {
    const distanceFor = (widthMm: number): number => {
      const shot = wallViewFittedToFrame({
        id: "wallA",
        room: { shape: "linear", widthMm, depthMm: 3400, heightMm: 2600 },
        records: [],
        aspect: FOUR_BY_THREE,
      });
      return new THREE.Vector3(...shot.position).distanceTo(
        new THREE.Vector3(...shot.target),
      );
    };

    const [short, long, longer] = [4000, 5000, 6000].map(distanceFor);
    expect(long).toBeGreaterThan(required(short, "short"));
    expect(
      (required(longer, "longer") - required(long, "long")) / 1000,
    ).toBeCloseTo(
      (required(long, "long") - required(short, "short")) / 1000,
      6,
    );
  });
});

// ------------------------------------------------------------------------------------------------
// A wall the room does not have.
// ------------------------------------------------------------------------------------------------

describe("a wall the room does not have", () => {
  const straight: DesignRoom = {
    shape: "linear",
    widthMm: 3000,
    depthMm: LINEAR_POLICY.depthMm,
    heightMm: 2600,
  };
  const l: DesignRoom = {
    shape: "L",
    widthMm: 3000,
    depthMm: 3000,
    heightMm: 2600,
  };
  const absent: readonly (readonly [string, WallViewId, DesignRoom])[] = [
    ["wall B of a straight room", "wallB", straight],
    ["wall C of a straight room", "wallC", straight],
    ["wall C of an L", "wallC", l],
  ];

  it.each(absent)(
    "%s throws, and never answers another wall's view",
    (_name, id, room) => {
      expect(() =>
        wallViewFittedToFrame({ id, room, records: [], aspect: FOUR_BY_THREE }),
      ).toThrow(/Unknown camera preset/);
    },
  );
});
