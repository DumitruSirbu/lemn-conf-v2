// Adversarial QA for the open-fronts view (ADR 0195 Amendment A): the fridge's hinge side read in world space, the
// opener's open-then-close identity, geometry ownership, the drainer's reach, the appliance doors and A4's durations.
// Bodies are mounted through `syncSolidBodies`, as the app mounts them, so the tags a hand-mounted body lacks
// (`tagBodyWidth`, `markTopCabinet`, the fold joint, the push-hidden bars) are present.
import {
  derivePlacementRecords,
  isTopCabinet,
  KITCHEN_L_BODY_CATALOG,
  KITCHEN_L_DESIGN,
  NO_FRONT_ASSEMBLY_MM,
  shellPlusFrontMm,
  type Design,
  type DesignRoom,
  type Frame,
  type PlacementRecord,
} from "@lemnaria/configurator-domain";
import { fc } from "@fast-check/vitest";
import * as THREE from "three";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import { isFrontMesh } from "../src/finishes.js";
import {
  createFrontOpener,
  frontGroupsOf,
  UNDAMPED_FRONT_MOTION,
  type FrontMotion,
  type FrontOpener,
} from "../src/front-opener.js";
import { frontOpeningOf } from "../src/front-opening-kind.js";
import { makeKit, type Kit } from "../src/kitchen-parts.js";
import { syncSolidBodies } from "../src/scene-sync.js";
import { isMesh } from "../src/three-guards.js";
import {
  createHeadlessCanvas,
  installHeadlessDocument,
} from "./support/headless-canvas.js";
import { required } from "./support/required.js";
import { recordsOf, seated, uShell } from "./support/u-scene.js";

const FPS = 1 / 60;
const DAMPED_MOTION: FrontMotion = { isDamped: true };
const L_ROOM: DesignRoom = KITCHEN_L_DESIGN.room;

let kit: Kit;
let solidsRoot: THREE.Group;

beforeAll(() => {
  installHeadlessDocument();
  kit = makeKit({ createCanvas: createHeadlessCanvas });
});

beforeEach(() => {
  solidsRoot = new THREE.Group();
});

// ------------------------------------------------------------------------------------------------
// Harness
// ------------------------------------------------------------------------------------------------

type RecordOverrides = Partial<Omit<PlacementRecord, "frame">> & {
  readonly id: string;
  readonly frame?: Partial<Frame>;
};

function makeRecord(overrides: RecordOverrides): PlacementRecord {
  return {
    buildId: "wall-lift",
    kind: "wall_cabinet",
    col: "A|2.00",
    wall: "A",
    rotated: false,
    band: "wall",
    widthMm: 600,
    heightMm: 700,
    canFinish: true,
    canHandle: true,
    canReplace: true,
    canDelete: true,
    fixedWidth: false,
    kitchenSettings: {},
    occupiedDepth: shellPlusFrontMm(NO_FRONT_ASSEMBLY_MM),
    ...overrides,
    frame: {
      x: 2,
      y0: 1.5,
      z: 0.2,
      ry: 0,
      w: 0.6,
      h: 0.7,
      d: 0.4,
      ...overrides.frame,
    },
  };
}

function sync(records: readonly PlacementRecord[], room: DesignRoom = L_ROOM) {
  syncSolidBodies({ kit, solidsRoot, records, room });
  solidsRoot.updateMatrixWorld(true);
}

function mounted(placementId: string): THREE.Object3D {
  return required(
    solidsRoot.children.find(
      (child) => child.userData["placementId"] === placementId,
    ),
    `${placementId} mounted`,
  );
}

function runToRest(opener: FrontOpener): number {
  let frames = 0;
  while (opener.step(FPS)) {
    frames += 1;
    if (frames > 1200) throw new Error("the fronts never came to rest");
  }
  solidsRoot.updateMatrixWorld(true);
  return frames;
}

function open(
  opener: FrontOpener,
  ids: readonly string[],
  motion = UNDAMPED_FRONT_MOTION,
) {
  opener.setOpen(new Set(ids), motion);
}

/** Everything a viewer could see of a tree, so "closing gives back the body as built" is a string compare. */
function snapshot(root: THREE.Object3D): string {
  const lines: string[] = [];
  root.traverse((node) => {
    const mesh = isMesh(node) ? node : undefined;
    const materials = mesh
      ? [mesh.material].flat().map((material) => material.uuid)
      : [];
    lines.push(
      [
        node.name,
        node.visible,
        node.position
          .toArray()
          .map((v) => v.toFixed(6))
          .join(","),
        node.quaternion
          .toArray()
          .map((v) => v.toFixed(6))
          .join(","),
        node.scale
          .toArray()
          .map((v) => v.toFixed(6))
          .join(","),
        node.children.length,
        mesh?.geometry.uuid ?? "",
        materials.join("+"),
      ].join("|"),
    );
  });
  return lines.join("\n");
}

function geometriesUnder(root: THREE.Object3D): Set<THREE.BufferGeometry> {
  const found = new Set<THREE.BufferGeometry>();
  root.traverse((node) => {
    if (isMesh(node)) found.add(node.geometry);
  });
  return found;
}

function countNamed(root: THREE.Object3D, name: string): number {
  let count = 0;
  root.traverse((node) => {
    if (node.name === name) count += 1;
  });
  return count;
}

function setRecordOf(
  id: string,
  records: readonly PlacementRecord[],
): PlacementRecord {
  return required(
    records.find((record) => record.id === id),
    `record ${id}`,
  );
}

// ------------------------------------------------------------------------------------------------
// Fridge hinge side, judged in world space against the run's own ends (A6)
// ------------------------------------------------------------------------------------------------

interface DoorReading {
  readonly hingeSign: -1 | 0 | 1;
  readonly barSign: -1 | 0 | 1;
  readonly hasVerticalBar: boolean;
}

const SIGN_EPSILON_M = 1e-4;
const sign = (value: number): -1 | 0 | 1 =>
  Math.abs(value) < SIGN_EPSILON_M ? 0 : value > 0 ? 1 : -1;

/** The body's own width axis in the world, as `rotation.y = ry` turns +x: (cos ry, 0, -sin ry), seen from above. */
function widthAxisOf(ry: number): THREE.Vector3 {
  return new THREE.Vector3(Math.cos(ry), 0, -Math.sin(ry));
}

function slabBoxIn(door: THREE.Object3D): THREE.Box3 {
  const slab = required(door.children.find(isFrontMesh), "door slab");
  slab.geometry.computeBoundingBox();
  return required(slab.geometry.boundingBox, "slab box")
    .clone()
    .translate(slab.position);
}

/** Which side of its own slab a door is hinged on and carries its bar, as the world sees them along `axis`. */
function readDoor(door: THREE.Object3D, axis: THREE.Vector3): DoorReading {
  const kind = frontOpeningOf(door);
  const slab = slabBoxIn(door);
  const centre = slab.getCenter(new THREE.Vector3());
  const hinge = new THREE.Vector3(
    kind === "hinge-left" ? slab.min.x : slab.max.x,
    centre.y,
    slab.min.z,
  );
  const alongOf = (local: THREE.Vector3) =>
    local.clone().applyMatrix4(door.matrixWorld).dot(axis);
  const bar = required(door.getObjectByName("handle"), "door bar");
  const barBox = new THREE.Box3().setFromObject(bar);
  const barCentre = barBox.getCenter(new THREE.Vector3()).dot(axis);
  const centreAlong = alongOf(centre);
  const barSize = barBox.getSize(new THREE.Vector3());
  return {
    hingeSign: sign(alongOf(hinge) - centreAlong),
    barSign: sign(barCentre - centreAlong),
    hasVerticalBar: barSize.y > barSize.x + barSize.z,
  };
}

/** Where a body stands along its wall's axis, from its frame alone. */
function alongOf(record: PlacementRecord): number {
  const axis = widthAxisOf(record.frame.ry);
  return record.frame.x * axis.x + record.frame.z * axis.z;
}

/** The side of the run's declared middle a body stands on: +1 towards the axis' end, -1 towards its start. */
function endSignOf(
  record: PlacementRecord,
  records: readonly PlacementRecord[],
): -1 | 0 | 1 {
  const onWall = records.filter((other) => other.wall === record.wall);
  const spans = onWall.map((other) => [
    alongOf(other) - other.frame.w / 2,
    alongOf(other) + other.frame.w / 2,
  ]);
  const middle =
    (Math.min(...spans.map(([min]) => min ?? 0)) +
      Math.max(...spans.map(([, max]) => max ?? 0))) /
    2;
  return sign(alongOf(record) - middle);
}

/** Every door of a fridge housing, read in the world: tall fridge door, freezer door, top flap. */
function readFridge(id: string, ry: number): DoorReading[] {
  const axis = widthAxisOf(ry);
  return frontGroupsOf(mounted(id))
    .filter((door) => frontOpeningOf(door)?.startsWith("hinge"))
    .map((door) => readDoor(door, axis));
}

/** What the ADR promises of every door of a fridge on `endSign`'s side: hinge nearer the end, bar on the far edge. */
function expectedReadings(endSign: -1 | 0 | 1, doors: DoorReading[]) {
  // A tie, or a lone fridge, keeps the right: +1 along its own axis.
  const hinge = endSign === 0 ? 1 : endSign;
  return doors.map((door) => ({
    hingeSign: hinge,
    barSign: door.hasVerticalBar ? -hinge : 0,
  }));
}

function reduceToSigns(doors: DoorReading[]) {
  return doors.map((door) => ({
    hingeSign: door.hingeSign,
    barSign: door.barSign,
  }));
}

function withBuild(
  design: Design,
  swaps: Readonly<Record<string, string>>,
): Design {
  return {
    ...design,
    placements: design.placements.map((placement) => {
      const buildId = swaps[placement.id];
      if (buildId === undefined) return placement;
      return {
        ...placement,
        body: {
          ...placement.body,
          buildId,
          widthMm: 600,
          heightMm: 2200,
        },
      };
    }),
  };
}

function seededRecordsWithFridgesAt(ids: readonly string[]): PlacementRecord[] {
  const swaps = Object.fromEntries(
    ids.map((id) => [id, "tall-fridge-housing"]),
  );
  return derivePlacementRecords(
    withBuild(KITCHEN_L_DESIGN, swaps),
    KITCHEN_L_BODY_CATALOG,
  );
}

describe("a fridge housing hinges at its wall's end, whatever wall and turn it stands on (A6)", () => {
  // p4: far end of wall A; p1: wall A's middle; p5: wall B near the corner; p7: wall B's far end.
  it.each([
    ["wall A, far end", ["p4"]],
    ["wall A, middle", ["p1"]],
    ["wall B (rotated), corner end", ["p5"]],
    ["wall B (rotated), far end", ["p7"]],
    ["two fridges on wall B", ["p5", "p7"]],
    ["a fridge on each wall", ["p4", "p7"]],
  ])(
    "%s: every door of every fridge hinges nearer the end, its bar on the far edge",
    (_label, ids) => {
      const records = seededRecordsWithFridgesAt(ids);
      sync(records);

      for (const id of ids) {
        const record = setRecordOf(id, records);
        const doors = readFridge(id, record.frame.ry);
        expect(doors.length).toBe(3);
        expect(reduceToSigns(doors)).toEqual(
          expectedReadings(endSignOf(record, records), doors),
        );
      }
    },
  );

  it("repeated syncs leave the doors exactly where the first one put them", () => {
    const records = seededRecordsWithFridgesAt(["p5", "p7"]);
    sync(records);
    const first = snapshot(solidsRoot);

    sync(records);
    sync(records);

    expect(snapshot(solidsRoot)).toBe(first);
  });

  it("a fridge alone on its wall keeps the right, on wall A and on rotated wall B", () => {
    for (const [wall, ry, x, z] of [
      ["A", 0, 2, 0.3],
      ["B", Math.PI / 2, 0.3, 2],
    ] as const) {
      solidsRoot.clear();
      const alone = makeRecord({
        id: "alone",
        buildId: "tall-fridge-housing",
        kind: "tall_unit",
        band: "column",
        wall,
        heightMm: 2200,
        frame: { x, y0: 0, z, ry, h: 2.2, d: 0.6 },
      });
      sync([alone]);

      const doors = readFridge("alone", ry);

      expect(reduceToSigns(doors)).toEqual(expectedReadings(0, doors));
    }
  });

  it("the free edge swings out into the room and the hinge edge stays put, on wall B too", () => {
    const records = seededRecordsWithFridgesAt(["p5"]);
    sync(records);
    const record = setRecordOf("p5", records);
    const fridge = mounted("p5");
    const tall = required(
      frontGroupsOf(fridge).find(
        (door) => slabBoxIn(door).getSize(new THREE.Vector3()).y > 1,
      ),
      "tall door",
    );
    const slab = slabBoxIn(tall);
    const kind = frontOpeningOf(tall);
    const edgeX = (isHinge: boolean) =>
      isHinge === (kind === "hinge-left") ? slab.min.x : slab.max.x;
    const edgeAt = (isHinge: boolean) =>
      new THREE.Vector3(edgeX(isHinge), 0, slab.min.z);
    const hingeBefore = edgeAt(true).applyMatrix4(tall.matrixWorld);
    const freeBefore = edgeAt(false).applyMatrix4(tall.matrixWorld);
    const opener = createFrontOpener({ kit, solidsRoot });

    open(opener, ["p5"]);
    runToRest(opener);

    const hingeAfter = edgeAt(true).applyMatrix4(tall.matrixWorld);
    const freeAfter = edgeAt(false).applyMatrix4(tall.matrixWorld);
    const intoTheRoom = new THREE.Vector3(
      Math.sin(record.frame.ry),
      0,
      Math.cos(record.frame.ry),
    );
    expect(hingeAfter.distanceTo(hingeBefore)).toBeLessThan(1e-6);
    expect(freeAfter.sub(freeBefore).dot(intoTheRoom)).toBeGreaterThan(0.3);
  });
});

describe("a fridge beside a U's mirrored right-corner pieces hinges at the run's real end (ADR 0132 mirror wrapper)", () => {
  const U = { widthMm: 4500, depthMm: 3000, wallCMm: 3600, heightMm: 2600 };

  function uRecordsWithFridgeAt(alongMm: number): PlacementRecord[] {
    const design = uShell(U);
    return recordsOf({
      ...design,
      placements: [
        ...design.placements,
        {
          id: "fridge",
          wall: "A",
          alongMm,
          y0Mm: 0,
          body: {
            buildId: "tall-fridge-housing",
            widthMm: 600,
            heightMm: 2200,
          },
        },
      ],
    });
  }

  /** The world box of every closed body on wall A except the fridge, along the width axis. */
  function liveRunMiddle(): number {
    const axis = widthAxisOf(0);
    let min = Infinity;
    let max = -Infinity;
    for (const body of solidsRoot.children) {
      if (body.userData["wall"] !== "A") continue;
      const box = new THREE.Box3().setFromObject(body);
      min = Math.min(min, box.min.dot(axis), box.max.dot(axis));
      max = Math.max(max, box.min.dot(axis), box.max.dot(axis));
    }
    return (min + max) / 2;
  }

  it("the mirrored corner pieces are really mounted in a wrapper (the case under test is reached)", () => {
    sync(uRecordsWithFridgeAt(1200), uShell(U).room);

    const wrapped = solidsRoot.children.filter(
      (child) => child.name === "right_corner_wrapper",
    );

    expect(wrapped.length).toBeGreaterThan(0);
  });

  it("the hinge follows the side of the run's middle the fridge stands on, along the whole of wall A", () => {
    const room = uShell(U).room;
    const endsSeen = new Set<number>();
    fc.assert(
      fc.property(fc.integer({ min: 1000, max: 3500 }), (alongMm) => {
        solidsRoot.clear();
        const records = uRecordsWithFridgeAt(alongMm);
        sync(records, room);
        const fridge = setRecordOf("fridge", records);
        const declared = endSignOf(fridge, records);
        const liveGap = alongMm / 1000 - liveRunMiddle();
        // Near the middle the two readings may legitimately disagree; away from it both must name the same end.
        fc.pre(Math.abs(liveGap) > 0.05 && declared !== 0);

        const doors = readFridge("fridge", 0);

        endsSeen.add(declared);
        expect(declared).toBe(sign(liveGap));
        expect(reduceToSigns(doors)).toEqual(expectedReadings(declared, doors));
      }),
      { numRuns: 40 },
    );
    // The sweep must have stood the fridge on both sides of the middle, or it proved one side only.
    expect([...endsSeen].sort()).toEqual([-1, 1]);
  });
});

describe("a fridge on a U's side walls B and C (both rotated, wall C beside the mirrored corner pieces)", () => {
  const U = { widthMm: 4500, depthMm: 3000, wallCMm: 3600, heightMm: 2600 };

  it.each([
    ["B", 1200],
    ["B", 2400],
    ["C", 1200],
    ["C", 2400],
  ] as const)(
    "wall %s, fridge at %i mm with a pantry at the far end: hinge nearer the end, bar on the far edge",
    (wall, alongMm) => {
      const design = uShell(U);
      const fridge = seated(kit, {
        id: "fridge",
        wall,
        alongMm,
        y0Mm: 0,
        buildId: "tall-fridge-housing",
        heightMm: 2200,
      });
      const pantry = seated(kit, {
        id: "pantry",
        wall,
        alongMm: 2900,
        y0Mm: 0,
        buildId: "tall-pantry",
        heightMm: 2200,
      });
      const records = recordsOf({
        ...design,
        placements: [...design.placements, fridge, pantry],
      });
      sync(records, design.room);
      const record = setRecordOf("fridge", records);

      const doors = readFridge("fridge", record.frame.ry);

      expect(doors.length).toBe(3);
      expect(reduceToSigns(doors)).toEqual(
        expectedReadings(endSignOf(record, records), doors),
      );
    },
  );

  it("both ends are exercised: a fridge nearer the corner and one nearer the far end hinge on opposite sides", () => {
    const hingeAt = (alongMm: number) => {
      solidsRoot.clear();
      const design = uShell(U);
      const placements = [
        seated(kit, {
          id: "fridge",
          wall: "C",
          alongMm,
          y0Mm: 0,
          buildId: "tall-fridge-housing",
          heightMm: 2200,
        }),
        seated(kit, {
          id: "pantry",
          wall: "C",
          alongMm: 2900,
          y0Mm: 0,
          buildId: "tall-pantry",
          heightMm: 2200,
        }),
      ];
      const records = recordsOf({
        ...design,
        placements: [...design.placements, ...placements],
      });
      sync(records, design.room);
      return readFridge("fridge", setRecordOf("fridge", records).frame.ry)[0]
        ?.hingeSign;
    };

    const nearCorner = required(hingeAt(1200), "hinge near the corner");
    const nearFarEnd = required(hingeAt(2400), "hinge near the far end");
    expect(nearCorner).toBe(-nearFarEnd);
  });
});

describe("a held-open fridge takes its new side once shut, however it is shut (A6)", () => {
  /** Fridge `f` on wall A at x = 2 with one 600 mm neighbour at `neighbourX`. */
  function fridgeAndNeighbour(neighbourX: number): PlacementRecord[] {
    const column = (id: string, buildId: string, x: number) =>
      makeRecord({
        id,
        buildId,
        kind: "tall_unit",
        band: "column",
        heightMm: 2200,
        frame: { x, y0: 0, z: 0.3, h: 2.2, d: 0.6 },
      });
    return [
      column("f", "tall-fridge-housing", 2),
      column("n", "tall-pantry", neighbourX),
    ];
  }

  const hingesOf = (id: string) =>
    new Set(
      frontGroupsOf(mounted(id))
        .map((door) => frontOpeningOf(door))
        .filter((kind) => kind?.startsWith("hinge")),
    );

  it("closed by stepping, the wall end it now has decides (existing behaviour, as control)", () => {
    sync(fridgeAndNeighbour(1.2));
    expect(hingesOf("f")).toEqual(new Set(["hinge-right"]));
    const opener = createFrontOpener({ kit, solidsRoot });
    open(opener, ["f"]);
    runToRest(opener);
    sync(fridgeAndNeighbour(2.8));
    expect(hingesOf("f")).toEqual(new Set(["hinge-right"]));

    open(opener, []);
    runToRest(opener);

    expect(hingesOf("f")).toEqual(new Set(["hinge-left"]));
  });

  // Known and latent, so it is `it.fails`: `kitchen-stage.tsx` calls `dispose()` only when the stage unmounts, so no
  // stale side is ever drawn today. It turns red the day dispose() re-orients (remove `.fails` then), or the day
  // something calls dispose() on a stage that stays on screen (then it is a visible defect).
  it.fails(
    "closed by dispose(), the wall end it now has decides as well",
    () => {
      sync(fridgeAndNeighbour(1.2));
      const opener = createFrontOpener({ kit, solidsRoot });
      open(opener, ["f"]);
      runToRest(opener);
      sync(fridgeAndNeighbour(2.8));
      expect(hingesOf("f")).toEqual(new Set(["hinge-right"]));

      opener.dispose();

      // dispose() shuts the door without `step()`'s re-orientation, so the fridge keeps its stale side and its bar
      // lands on the wrong edge until some later edit re-syncs the scene.
      expect(hingesOf("f")).toEqual(new Set(["hinge-left"]));
    },
  );
});

// ------------------------------------------------------------------------------------------------
// Open then close gives back exactly the body that was built
// ------------------------------------------------------------------------------------------------

const PUSH_KITCHEN = { handle: "push" } as const;

interface Scenario {
  readonly label: string;
  readonly records: () => PlacementRecord[];
  readonly ids: readonly string[];
}

const column = (
  id: string,
  buildId: string,
  extra: Partial<RecordOverrides> = {},
) =>
  makeRecord({
    id,
    buildId,
    kind: "tall_unit",
    band: "column",
    heightMm: 2200,
    frame: { y0: 0, z: 0.3, h: 2.2, d: 0.6, ...extra.frame },
    ...extra,
  });

const SCENARIOS: readonly Scenario[] = [
  {
    label: "wall-lift on the wall row (1.5)",
    records: () => [makeRecord({ id: "a", opensOnALift: true })],
    ids: ["a"],
  },
  {
    label: "wall-lift on the top row (2.2)",
    records: () => [
      makeRecord({
        id: "a",
        opensOnALift: true,
        heightMm: 400,
        frame: { y0: 2.2, h: 0.4 },
      }),
    ],
    ids: ["a"],
  },
  {
    label: "wall-lift over a fridge (rises into the top row)",
    records: () => [
      makeRecord({
        id: "a",
        opensOnALift: true,
        heightMm: 750,
        frame: { y0: 1.85, h: 0.75 },
      }),
    ],
    ids: ["a"],
  },
  {
    label: "tall-oven-tower",
    records: () => [column("a", "tall-oven-tower")],
    ids: ["a"],
  },
  {
    label: "tall-oven-tower in a push kitchen",
    records: () => [
      column("a", "tall-oven-tower", { kitchenSettings: PUSH_KITCHEN }),
    ],
    ids: ["a"],
  },
  {
    label: "tall-fridge-housing",
    records: () => [column("a", "tall-fridge-housing")],
    ids: ["a"],
  },
  {
    label: "base-dishwasher",
    records: () => [
      makeRecord({
        id: "a",
        buildId: "base-dishwasher",
        kind: "base_cabinet",
        band: "base",
        heightMm: 820,
        frame: { y0: 0, h: 0.82, d: 0.58 },
      }),
    ],
    ids: ["a"],
  },
  {
    label: "base-3drawer",
    records: () => [
      makeRecord({
        id: "a",
        buildId: "base-3drawer",
        kind: "base_cabinet",
        band: "base",
        heightMm: 820,
        frame: { y0: 0, h: 0.82, d: 0.58 },
      }),
    ],
    ids: ["a"],
  },
];

describe("open then close gives back every body exactly as it was mounted", () => {
  it.each(SCENARIOS)("$label", ({ records, ids }) => {
    sync(records());
    const before = snapshot(solidsRoot);
    const opener = createFrontOpener({ kit, solidsRoot });

    open(opener, ids);
    runToRest(opener);
    expect(snapshot(solidsRoot)).not.toBe(before);
    open(opener, []);
    runToRest(opener);

    expect(snapshot(solidsRoot)).toBe(before);
  });

  it.each(SCENARIOS)("$label: dispose while open", ({ records, ids }) => {
    sync(records());
    const before = snapshot(solidsRoot);
    const opener = createFrontOpener({ kit, solidsRoot });
    open(opener, ids);
    runToRest(opener);

    opener.dispose();

    expect(snapshot(solidsRoot)).toBe(before);
  });

  it.each(SCENARIOS)(
    "$label: dispose half-way through opening",
    ({ records, ids }) => {
      sync(records());
      const before = snapshot(solidsRoot);
      const opener = createFrontOpener({ kit, solidsRoot });
      open(opener, ids);
      for (let frame = 0; frame < 25; frame += 1) opener.step(FPS);

      opener.dispose();

      expect(snapshot(solidsRoot)).toBe(before);
    },
  );

  it.each(SCENARIOS)(
    "$label: re-opened half-way through closing, then closed",
    ({ records, ids }) => {
      sync(records());
      const before = snapshot(solidsRoot);
      const opener = createFrontOpener({ kit, solidsRoot });
      open(opener, ids);
      runToRest(opener);
      const interiorsWhenFirstOpen = countNamed(solidsRoot, "open_interior");
      const nodesWhenFirstOpen = snapshot(solidsRoot).split("\n").length;
      open(opener, []);
      for (let frame = 0; frame < 20; frame += 1) opener.step(FPS);

      open(opener, ids);
      runToRest(opener);
      expect(countNamed(solidsRoot, "open_interior")).toBe(
        interiorsWhenFirstOpen,
      );
      expect(snapshot(solidsRoot).split("\n").length).toBe(nodesWhenFirstOpen);
      open(opener, []);
      runToRest(opener);

      expect(snapshot(solidsRoot)).toBe(before);
    },
  );

  it.each(SCENARIOS)(
    "$label: ten open-close cycles add nothing",
    ({ records, ids }) => {
      sync(records());
      const before = snapshot(solidsRoot);
      const opener = createFrontOpener({ kit, solidsRoot });

      for (let cycle = 0; cycle < 10; cycle += 1) {
        open(opener, ids);
        runToRest(opener);
        open(opener, []);
        runToRest(opener);
      }

      expect(snapshot(solidsRoot)).toBe(before);
    },
  );

  it("opening one body leaves its neighbour exactly as it was", () => {
    sync([
      column("a", "tall-oven-tower"),
      column("b", "tall-fridge-housing", { frame: { x: 3 } }),
    ]);
    const neighbourBefore = snapshot(mounted("b"));
    const opener = createFrontOpener({ kit, solidsRoot });

    open(opener, ["a"]);
    runToRest(opener);

    expect(snapshot(mounted("b"))).toBe(neighbourBefore);
  });

  it("the seeded kitchen, every body open at once, closes back to the seeded scene (damped and not)", () => {
    for (const motion of [UNDAMPED_FRONT_MOTION, DAMPED_MOTION]) {
      solidsRoot.clear();
      const records = derivePlacementRecords(
        KITCHEN_L_DESIGN,
        KITCHEN_L_BODY_CATALOG,
      );
      sync(records);
      const before = snapshot(solidsRoot);
      const opener = createFrontOpener({ kit, solidsRoot });

      open(
        opener,
        records.map((record) => record.id),
        motion,
      );
      runToRest(opener);
      open(opener, [], motion);
      runToRest(opener);

      expect(snapshot(solidsRoot)).toBe(before);
    }
  });

  it("a push kitchen's seeded scene, every body open at once, closes back to the seeded scene", () => {
    const records = derivePlacementRecords(
      KITCHEN_L_DESIGN,
      KITCHEN_L_BODY_CATALOG,
    ).map((record) => ({ ...record, kitchenSettings: PUSH_KITCHEN }));
    sync(records);
    const before = snapshot(solidsRoot);
    const opener = createFrontOpener({ kit, solidsRoot });

    open(
      opener,
      records.map((record) => record.id),
    );
    runToRest(opener);
    open(opener, []);
    runToRest(opener);

    expect(snapshot(solidsRoot)).toBe(before);
  });
});

describe("resync and re-mount while open", () => {
  it("resync with nothing re-mounted changes nothing and adds no second interior", () => {
    sync([column("a", "tall-oven-tower")]);
    const opener = createFrontOpener({ kit, solidsRoot });
    open(opener, ["a"]);
    runToRest(opener);
    const open1 = snapshot(solidsRoot);

    opener.resync();
    opener.resync();

    expect(opener.step(FPS)).toBe(false);
    expect(snapshot(solidsRoot)).toBe(open1);
  });

  it("a body re-mounted while open (a finish change) is shown open at once, and closes to the re-mounted body as built", () => {
    const wallLift = (finish: boolean) =>
      makeRecord({
        id: "a",
        opensOnALift: true,
        ...(finish ? { handleMode: "black" as const } : {}),
      });
    sync([wallLift(false)]);
    const opener = createFrontOpener({ kit, solidsRoot });
    open(opener, ["a"]);
    runToRest(opener);

    sync([wallLift(true)]);
    const rebuiltClosed = snapshot(mounted("a"));
    opener.resync();
    expect(opener.step(FPS)).toBe(false);
    expect(countNamed(mounted("a"), "open_fold_panels")).toBe(1);
    open(opener, []);
    runToRest(opener);

    expect(snapshot(mounted("a"))).toBe(rebuiltClosed);
  });

  it("a body the scene removed while open is not touched by dispose and does not throw", () => {
    sync([column("a", "tall-oven-tower")]);
    const opener = createFrontOpener({ kit, solidsRoot });
    open(opener, ["a"]);
    runToRest(opener);

    sync([]);

    expect(() => {
      opener.dispose();
    }).not.toThrow();
    expect(solidsRoot.children.length).toBe(0);
  });

  it("asking again for what is already open does not restart the motion", () => {
    sync([column("a", "tall-fridge-housing")]);
    const opener = createFrontOpener({ kit, solidsRoot });
    open(opener, ["a"]);
    for (let frame = 0; frame < 30; frame += 1) opener.step(FPS);
    const mid = snapshot(solidsRoot);

    open(opener, ["a"]);

    expect(snapshot(solidsRoot)).toBe(mid);
  });
});

// ------------------------------------------------------------------------------------------------
// Geometry ownership: what the view builds it frees; what it did not build it never frees
// ------------------------------------------------------------------------------------------------

describe("the view frees the geometry it built and never one it borrowed", () => {
  const OVER_A_SINK: Scenario = {
    label: "wall cabinet over the seeded sink (drainer)",
    records: () =>
      derivePlacementRecords(KITCHEN_L_DESIGN, KITCHEN_L_BODY_CATALOG),
    ids: ["p0", "p11", "p1", "p5", "p7", "p3"],
  };

  it.each([...SCENARIOS, OVER_A_SINK])("$label", ({ records, ids }) => {
    sync(records());
    const atRest = geometriesUnder(solidsRoot);
    const opener = createFrontOpener({ kit, solidsRoot });
    open(opener, ids);
    runToRest(opener);
    const whileOpen = geometriesUnder(solidsRoot);
    const disposed = new Set<THREE.BufferGeometry>();
    for (const geometry of whileOpen) {
      geometry.addEventListener("dispose", () => disposed.add(geometry));
    }
    const added = [...whileOpen].filter((geometry) => !atRest.has(geometry));

    open(opener, []);
    runToRest(opener);

    const leaked = added.filter((geometry) => !disposed.has(geometry));
    const survivors = [...geometriesUnder(solidsRoot)];
    const freedToo = [...disposed].filter(
      (geometry) => atRest.has(geometry) || kit.ownsGeometry(geometry),
    );
    expect(added.length).toBeGreaterThan(0);
    expect(leaked).toEqual([]);
    expect(survivors.every((geometry) => atRest.has(geometry))).toBe(true);
    expect(freedToo).toEqual([]);
  });

  it("dispose() frees what it built as well, and still frees nothing borrowed", () => {
    sync([
      column("a", "tall-oven-tower"),
      column("b", "tall-fridge-housing", { frame: { x: 3 } }),
    ]);
    const atRest = geometriesUnder(solidsRoot);
    const opener = createFrontOpener({ kit, solidsRoot });
    open(opener, ["a", "b"]);
    runToRest(opener);
    const whileOpen = geometriesUnder(solidsRoot);
    const disposed = new Set<THREE.BufferGeometry>();
    for (const geometry of whileOpen) {
      geometry.addEventListener("dispose", () => disposed.add(geometry));
    }

    opener.dispose();

    const leaked = [...whileOpen].filter(
      (geometry) => !atRest.has(geometry) && !disposed.has(geometry),
    );
    const freedBorrowed = [...disposed].filter(
      (geometry) => atRest.has(geometry) || kit.ownsGeometry(geometry),
    );
    expect(leaked).toEqual([]);
    expect(freedBorrowed).toEqual([]);
  });
});

// ------------------------------------------------------------------------------------------------
// A5: the drainer hangs over the sink, not over any sink anywhere that shares an x
// ------------------------------------------------------------------------------------------------

describe("the plate drainer stands in the cabinet over the sink only (A5)", () => {
  const wallCabinet = (id: string, x: number, wall: "A" | "B" = "A") =>
    makeRecord({
      id,
      buildId: "wall-2door-600",
      wall,
      frame:
        wall === "A" ? { x, z: 0.145 } : { x: 0.145, z: x, ry: Math.PI / 2 },
    });
  const sinkBase = (id: string, wall: "A" | "B", x: number, z: number) =>
    makeRecord({
      id,
      buildId: "base-sink-800",
      kind: "base_cabinet",
      band: "base",
      wall,
      widthMm: 800,
      heightMm: 820,
      frame: {
        x,
        z,
        y0: 0,
        w: 0.8,
        h: 0.82,
        d: 0.58,
        ry: wall === "A" ? 0 : Math.PI / 2,
      },
    });

  const hasDrainer = (id: string) =>
    mounted(id).getObjectByName("open_dish_rack") !== undefined;

  function openOnly(id: string): void {
    const opener = createFrontOpener({ kit, solidsRoot });
    open(opener, [id]);
    runToRest(opener);
  }

  it("control: a wall cabinet straight over a sink on its own wall opens on the drainer", () => {
    sync([wallCabinet("w", 1.3), sinkBase("s", "A", 1.3, 0.29)]);

    openOnly("w");

    expect(hasDrainer("w")).toBe(true);
  });

  it("a sink on wall B, 2 m along it, does not give wall A's corner cabinet a drainer", () => {
    // The sink's world x is 0.3 and the cabinet spans x 0..0.6, but the sink is on the other wall.
    sync([wallCabinet("w", 0.3), sinkBase("s", "B", 0.3, 2)]);

    openOnly("w");

    expect(hasDrainer("w")).toBe(false);
  });

  it("a sink on wall A does not give a wall-B cabinet whose span happens to cross it a drainer", () => {
    sync([wallCabinet("w", 2, "B"), sinkBase("s", "A", 1.3, 0.29)]);

    openOnly("w");

    expect(hasDrainer("w")).toBe(false);
  });

  it("a sink centred exactly on the joint of two wall cabinets still has a drainer over it (how many is the owner's call)", () => {
    sync([
      wallCabinet("left", 1),
      wallCabinet("right", 1.6),
      sinkBase("s", "A", 1.3, 0.29),
    ]);
    const opener = createFrontOpener({ kit, solidsRoot });
    open(opener, ["left", "right"]);
    runToRest(opener);

    const drainers = ["left", "right"].filter(hasDrainer);

    // Observed: both cabinets span the centre, so both get one. A5 says "spans", so two is within the letter;
    // whether one sink should show two drainers is a question for the owner, not an assertion here.
    expect(drainers.length).toBeGreaterThanOrEqual(1);
  });
});

// ------------------------------------------------------------------------------------------------
// A7: an appliance's door moves, and no cabinet hardware is drawn on it
// ------------------------------------------------------------------------------------------------

describe("the oven's and microwave's doors (A7)", () => {
  it("open as fronts of their own and draw no hinge, lift or runner hardware on themselves", () => {
    sync([column("a", "tall-oven-tower")]);
    const opener = createFrontOpener({ kit, solidsRoot });

    open(opener, ["a"]);
    runToRest(opener);

    const doors: THREE.Object3D[] = [];
    mounted("a").traverse((node) => {
      if (node.name === "open_appliance_door") doors.push(node);
    });
    expect(doors.length).toBe(2);
    expect(doors.map((door) => frontOpeningOf(door)).sort()).toEqual([
      "drop",
      "hinge-left",
    ]);
    for (const door of doors) {
      expect(countNamed(door, "open_hardware_moving")).toBe(0);
    }
    let hardwareOnADoor = 0;
    mounted("a").traverse((node) => {
      if (
        node.name !== "open_hardware_fixed" &&
        node.name !== "open_hardware_moving"
      )
        return;
      for (let up: THREE.Object3D | null = node; up; up = up.parent) {
        if (up.name === "open_appliance_door") hardwareOnADoor += 1;
      }
    });
    expect(hardwareOnADoor).toBe(0);
  });

  /** The box the opener turns the door about: every mesh directly on the door's group, in the group's own frame. */
  function turnedBoxOf(door: THREE.Object3D): THREE.Box3 {
    const box = new THREE.Box3();
    for (const mesh of door.children.filter(isMesh)) {
      mesh.geometry.computeBoundingBox();
      box.union(
        required(mesh.geometry.boundingBox, "mesh box")
          .clone()
          .translate(mesh.position),
      );
    }
    return box;
  }

  const worldPoint = (door: THREE.Object3D, local: THREE.Vector3) =>
    door.localToWorld(local.clone());

  function openedDoors(): { oven: THREE.Object3D; microwave: THREE.Object3D } {
    const found: THREE.Object3D[] = [];
    mounted("a").traverse((node) => {
      if (node.name === "open_appliance_door") found.push(node);
    });
    return {
      oven: required(
        found.find((door) => frontOpeningOf(door) === "drop"),
        "oven door",
      ),
      microwave: required(
        found.find((door) => frontOpeningOf(door) === "hinge-left"),
        "microwave door",
      ),
    };
  }

  it("the oven's door drops about its bottom edge, which stays put, and comes forward into the room", () => {
    sync([column("a", "tall-oven-tower")]);
    const opener = createFrontOpener({ kit, solidsRoot });
    open(opener, ["a"]);
    solidsRoot.updateMatrixWorld(true);
    const { oven } = openedDoors();
    const slab = turnedBoxOf(oven);
    const centre = slab.getCenter(new THREE.Vector3());
    const hingeLocal = new THREE.Vector3(centre.x, slab.min.y, slab.min.z);
    const edgeLocal = new THREE.Vector3(centre.x, slab.max.y, slab.min.z);
    const hingeClosed = worldPoint(oven, hingeLocal);
    const edgeClosed = worldPoint(oven, edgeLocal);

    runToRest(opener);

    const hingeOpen = worldPoint(oven, hingeLocal);
    const edgeOpen = worldPoint(oven, edgeLocal);
    expect(hingeOpen.distanceTo(hingeClosed)).toBeLessThan(1e-6);
    expect(edgeClosed.y - edgeOpen.y).toBeGreaterThan(0.2);
    expect(edgeOpen.z - edgeClosed.z).toBeGreaterThan(0.2);
  });

  it("the microwave's door swings about its left edge, which stays put, its free edge into the room", () => {
    sync([column("a", "tall-oven-tower")]);
    const opener = createFrontOpener({ kit, solidsRoot });
    open(opener, ["a"]);
    solidsRoot.updateMatrixWorld(true);
    const { microwave } = openedDoors();
    const slab = turnedBoxOf(microwave);
    const centre = slab.getCenter(new THREE.Vector3());
    const hingeLocal = new THREE.Vector3(slab.min.x, centre.y, slab.min.z);
    const edgeLocal = new THREE.Vector3(slab.max.x, centre.y, slab.min.z);
    const hingeClosed = worldPoint(microwave, hingeLocal);
    const edgeClosed = worldPoint(microwave, edgeLocal);

    runToRest(opener);

    const hingeOpen = worldPoint(microwave, hingeLocal);
    const edgeOpen = worldPoint(microwave, edgeLocal);
    expect(hingeOpen.distanceTo(hingeClosed)).toBeLessThan(1e-6);
    expect(edgeOpen.z - edgeClosed.z).toBeGreaterThan(0.2);
  });
});

// ------------------------------------------------------------------------------------------------
// A6: bins on the fridge's door only
// ------------------------------------------------------------------------------------------------

describe("the housing's doors while open (A6)", () => {
  it("only the fridge's tall door carries bins; the freezer door and the top flap carry none", () => {
    sync([column("a", "tall-fridge-housing")]);
    const opener = createFrontOpener({ kit, solidsRoot });

    open(opener, ["a"]);
    runToRest(opener);

    const doors = frontGroupsOf(mounted("a"));
    const heightOf = (door: THREE.Object3D) =>
      slabBoxIn(door).getSize(new THREE.Vector3()).y;
    const withBins = doors.filter(
      (door) => countNamed(door, "fridge_door_bin_trims") > 0,
    );
    expect(doors.length).toBe(3);
    expect(withBins.length).toBe(1);
    expect(
      heightOf(required(withBins[0], "the door with bins")),
    ).toBeGreaterThan(1);
  });

  it("the fridge door is the upper, taller one and the freezer door sits beneath it", () => {
    sync([column("a", "tall-fridge-housing")]);
    const doors = frontGroupsOf(mounted("a"))
      .map((door) => new THREE.Box3().setFromObject(door))
      .sort((a, b) => a.min.y - b.min.y);
    const freezer = required(doors[0], "freezer door");
    const fridge = required(doors[1], "fridge door");
    const flap = required(doors[2], "top flap");

    expect(freezer.max.y).toBeLessThanOrEqual(fridge.min.y + 0.01);
    expect(fridge.max.y).toBeLessThanOrEqual(flap.min.y + 0.01);
    expect(fridge.max.y - fridge.min.y).toBeGreaterThan(
      freezer.max.y - freezer.min.y,
    );
  });
});

// ------------------------------------------------------------------------------------------------
// A1 / A3 through the mount: joint, motion and bar follow `isTopCabinet`
// ------------------------------------------------------------------------------------------------

/** §6.5's module line written out here, not read from the code under test. */
const isTopCabinetBy = (y0Mm: number, heightMm: number): boolean =>
  y0Mm >= 2200 || y0Mm + heightMm > 2200;

describe("a lift-up's joint, motion and bar follow the top-cabinet rule at every boundary (A1, A3)", () => {
  const liftAt = (
    y0Mm: number,
    heightMm: number,
    kitchen: PlacementRecord["kitchenSettings"],
  ) =>
    makeRecord({
      id: "a",
      opensOnALift: true,
      kitchenSettings: kitchen,
      heightMm,
      frame: { y0: y0Mm / 1000, h: heightMm / 1000 },
    });

  const readLift = (y0Mm: number, heightMm: number) => {
    solidsRoot.clear();
    sync([liftAt(y0Mm, heightMm, PUSH_KITCHEN)]);
    const body = mounted("a");
    const joints: boolean[] = [];
    const bars: boolean[] = [];
    body.traverse((node) => {
      if (node.name === "fold_joint") joints.push(node.visible);
      if (node.name === "handle") {
        node.traverse((part) => {
          if (isMesh(part)) bars.push(part.visible);
        });
      }
    });
    const opener = createFrontOpener({ kit, solidsRoot });
    open(opener, ["a"]);
    runToRest(opener);
    return {
      joints,
      bars,
      isFolded: countNamed(body, "open_fold_panels") === 1,
    };
  };

  it.each([
    [1500, 700, "top exactly at 2200 from below"],
    [1500, 701, "top 1 mm over 2200"],
    [1500, 699, "top 1 mm under 2200"],
    [2199, 1, "floor 1 mm under the line, top exactly on it"],
    [2199, 2, "floor 1 mm under the line, top 1 mm over"],
    [2200, 400, "floor exactly on the line"],
    [2201, 400, "floor 1 mm over the line"],
    [1850, 750, "over a fridge"],
  ])("y0 %i, h %i (%s)", (y0Mm, heightMm) => {
    const isTop = isTopCabinetBy(y0Mm, heightMm);
    expect(isTopCabinet({ y0Mm, heightMm })).toBe(isTop);

    const lift = readLift(y0Mm, heightMm);

    expect(lift.joints).toEqual([!isTop]);
    expect(lift.isFolded).toBe(!isTop);
    // In a push kitchen a top cabinet's lift keeps its push (bar hidden); below, the bar is drawn.
    expect(lift.bars.length).toBeGreaterThan(0);
    expect(lift.bars.every((visible) => visible === !isTop)).toBe(true);
  });

  it("holds over every floor and height around the line", () => {
    const outcomesSeen = new Set<boolean>();
    fc.assert(
      fc.property(
        fc.integer({ min: 1400, max: 2300 }),
        fc.integer({ min: 300, max: 1000 }),
        (y0Mm, heightMm) => {
          const isTop = isTopCabinetBy(y0Mm, heightMm);

          const lift = readLift(y0Mm, heightMm);

          outcomesSeen.add(isTop);
          expect(lift.joints).toEqual([!isTop]);
          expect(lift.isFolded).toBe(!isTop);
          expect(lift.bars.every((visible) => visible === !isTop)).toBe(true);
        },
      ),
      { numRuns: 60 },
    );
    expect(outcomesSeen.size).toBe(2);
  });

  it("the same lift moved up and down the line keeps agreeing with the rule (a re-sync, not a re-mount)", () => {
    const sequence: readonly (readonly [number, number])[] = [
      [1500, 700],
      [1500, 701],
      [2200, 400],
      [1500, 700],
      [2199, 2],
      [2199, 1],
    ];
    for (const [y0Mm, heightMm] of sequence) {
      sync([liftAt(y0Mm, heightMm, PUSH_KITCHEN)]);
      const joints: boolean[] = [];
      mounted("a").traverse((node) => {
        if (node.name === "fold_joint") joints.push(node.visible);
      });
      expect(joints).toEqual([!isTopCabinetBy(y0Mm, heightMm)]);
    }
  });
});

// ------------------------------------------------------------------------------------------------
// A4: the pace, in 60 Hz frames
// ------------------------------------------------------------------------------------------------

describe("A4: opening takes 1.2 s and closing 1.0 s (1.4 s damped); a lift or fold-up takes 1.4 times as long", () => {
  const FRAME_TOLERANCE = 2;

  function framesToOpenAndClose(
    records: PlacementRecord[],
    motion: FrontMotion,
  ): { opening: number; closing: number } {
    solidsRoot.clear();
    sync(records);
    const opener = createFrontOpener({ kit, solidsRoot });
    open(opener, [records[0]?.id ?? "a"], motion);
    const opening = runToRest(opener);
    open(opener, [], motion);
    const closing = runToRest(opener);
    return { opening, closing };
  }

  const hinged = () => [
    makeRecord({
      id: "a",
      buildId: "wall-2door-600",
      kitchenSettings: { handle: "steel" },
    }),
  ];
  const lift = () => [makeRecord({ id: "a", opensOnALift: true })];

  it("a hinged door: 1.2 s open, 1.0 s closed", () => {
    const { opening, closing } = framesToOpenAndClose(
      hinged(),
      UNDAMPED_FRONT_MOTION,
    );
    expect(Math.abs(opening - 1.2 * 60)).toBeLessThanOrEqual(FRAME_TOLERANCE);
    expect(Math.abs(closing - 1.0 * 60)).toBeLessThanOrEqual(FRAME_TOLERANCE);
  });

  it("a fold-up lift: 1.68 s open, 1.4 s closed", () => {
    const { opening, closing } = framesToOpenAndClose(
      lift(),
      UNDAMPED_FRONT_MOTION,
    );
    expect(Math.abs(opening - 1.2 * 1.4 * 60)).toBeLessThanOrEqual(
      FRAME_TOLERANCE,
    );
    expect(Math.abs(closing - 1.0 * 1.4 * 60)).toBeLessThanOrEqual(
      FRAME_TOLERANCE,
    );
  });

  it("a damped hinged door closes in 1.4 s", () => {
    const { closing } = framesToOpenAndClose(hinged(), DAMPED_MOTION);
    // The damper slows the last quarter of the travel; the ADR's "1.4 s damped" is the whole closing time.
    expect(Math.abs(closing - 1.4 * 60)).toBeLessThanOrEqual(FRAME_TOLERANCE);
  });

  it("a top-row lift (one flap) is as slow as a fold-up: both are on a gas strut", () => {
    const top = [
      makeRecord({
        id: "a",
        opensOnALift: true,
        heightMm: 400,
        frame: { y0: 2.2, h: 0.4 },
      }),
    ];
    const { opening } = framesToOpenAndClose(top, UNDAMPED_FRONT_MOTION);
    expect(Math.abs(opening - 1.2 * 1.4 * 60)).toBeLessThanOrEqual(
      FRAME_TOLERANCE,
    );
  });
});

describe("A1/A8: concealed hinges down a door's hinge edge: 2, 3 over 900 mm, 4 over 1600 mm", () => {
  /** One single-door wall cabinet of `heightMm`; its leaf is the body less 6 mm of reveal. */
  function hingesOnTheLeaf(heightMm: number): {
    leafMm: number;
    hinges: number;
  } {
    solidsRoot.clear();
    sync([
      makeRecord({
        id: "a",
        buildId: "wall-cabinet",
        widthMm: 300,
        heightMm,
        frame: { w: 0.3, h: heightMm / 1000 },
      }),
    ]);
    const opener = createFrontOpener({ kit, solidsRoot });
    open(opener, ["a"]);
    const leaf = required(frontGroupsOf(mounted("a"))[0], "the door leaf");
    const leafMm = Math.round(
      slabBoxIn(leaf).getSize(new THREE.Vector3()).y * 1000,
    );
    return { leafMm, hinges: countNamed(mounted("a"), "hinge_plate") };
  }

  const hingesFor = (leafMm: number) =>
    leafMm > 1600 ? 4 : leafMm > 900 ? 3 : 2;

  it.each([
    [906, 900, 2],
    [907, 901, 3],
    [1605, 1599, 3],
    [1606, 1600, 3],
    [1607, 1601, 4],
  ])(
    "a body %i mm tall (a %i mm leaf) takes %i hinges",
    (heightMm, leafMm, expected) => {
      const read = hingesOnTheLeaf(heightMm);

      expect(read.leafMm).toBe(leafMm);
      expect(read.hinges).toBe(expected);
    },
  );

  it("every millimetre either side of both thresholds agrees with the rule", () => {
    const heights = [
      ...Array.from({ length: 41 }, (_, step) => 880 + step),
      ...Array.from({ length: 41 }, (_, step) => 1580 + step),
    ];
    const wrong = heights
      .map(hingesOnTheLeaf)
      .filter((read) => read.hinges !== hingesFor(read.leafMm))
      .map(
        (read) => `${String(read.leafMm)} mm leaf drew ${String(read.hinges)}`,
      );

    expect(wrong).toEqual([]);
  });
});

describe("the clock the view is driven by", () => {
  it("a frame hitch (a whole minute in one step) opens and closes in one call each and leaves nothing moving", () => {
    sync([column("a", "tall-fridge-housing")]);
    const before = snapshot(solidsRoot);
    const opener = createFrontOpener({ kit, solidsRoot });

    open(opener, ["a"]);
    expect(opener.step(60)).toBe(false);
    open(opener, []);
    expect(opener.step(60)).toBe(false);

    expect(snapshot(solidsRoot)).toBe(before);
  });

  it("a zero-length step moves nothing and reports motion still owed", () => {
    sync([column("a", "tall-fridge-housing")]);
    const opener = createFrontOpener({ kit, solidsRoot });
    open(opener, ["a"]);
    const start = snapshot(solidsRoot);

    expect(opener.step(0)).toBe(true);

    expect(snapshot(solidsRoot)).toBe(start);
  });

  it("a negative step (a clock stepped backwards) never leaves a front past its closed pose", () => {
    sync([column("a", "tall-fridge-housing")]);
    const before = snapshot(solidsRoot);
    const opener = createFrontOpener({ kit, solidsRoot });
    open(opener, ["a"]);

    opener.step(-0.5);
    open(opener, []);
    runToRest(opener);

    expect(snapshot(solidsRoot)).toBe(before);
  });

  // Hardening only, so it is `it.fails`: the app's delta is R3F's clock delta (`kitchen-stage.tsx` useFrame), which is
  // never NaN. Today one NaN step leaves every moving front's progress NaN for good (`Math.min`/`Math.max` keep NaN),
  // so `step()` reports motion forever and the body is never restored; only dispose() recovers.
  it.fails(
    "a NaN step does not wedge the view: a later real step still brings it to rest",
    () => {
      sync([column("a", "tall-fridge-housing")]);
      const before = snapshot(solidsRoot);
      const opener = createFrontOpener({ kit, solidsRoot });
      open(opener, ["a"]);

      opener.step(Number.NaN);
      open(opener, []);

      expect(() => runToRest(opener)).not.toThrow();
      expect(snapshot(solidsRoot)).toBe(before);
    },
  );
});
