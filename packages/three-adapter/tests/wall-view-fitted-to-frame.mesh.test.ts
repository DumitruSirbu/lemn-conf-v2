// M21 W7 S2b, C-8 on built geometry: the fitted wall view holds the real bodies of its wall, and after the shot's
// cutaway nothing the picture still draws contains its eye.
//
// `wall-view-fitted-to-frame.property.test.ts` proves the run box fits. This builds the kitchen the product generates
// for each room with the real builders and asks the two questions the box cannot: does every body filed on the wall
// project inside the frame less its margin, and does the eye stand clear of every body the shot leaves drawn. The
// rooms include the narrow L with a long wall B, where wall A's eye lands inside wall B's hood or oven tower unless
// the shot cuts wall B (`cutawayWallsForShot`).
import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  cornerDirectionOf,
  createBodyProbeLease,
  derivePlacementRecords,
  generateKitchen,
  type BodyProbeFactory,
  type DesignRoom,
  type DesignWall,
  type PlacementRecord,
} from "@lemnaria/configurator-domain";
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";

import { applyCornerDirection } from "../src/corner-direction.js";
import { cutawayWallsForShot, EYE_CLEARANCE_M } from "../src/cutaway.js";
import { disposeKit } from "../src/kit-disposal.js";
import { makeKit } from "../src/kitchen-parts.js";
import { createBodyProbe } from "../src/measure-built-body.js";
import { syncSolidBodies } from "../src/scene-sync.js";
import {
  CAMERA_FIELD_OF_VIEW_DEGREES,
  wallViewFittedToFrame,
  type CameraPreset,
  type WallViewId,
} from "../src/stage.js";
import {
  createHeadlessCanvas,
  installHeadlessDocument,
} from "./support/headless-canvas.js";

const OCCURRED_AT = "2026-09-11T12:00:00.000Z";
const FOUR_BY_THREE = 4 / 3;
/** The share of the frame's half-extent left empty on every side (the spec's `FRAME_FIT_MARGIN`, restated). */
const NDC_LIMIT = 1 - 0.05;
const NDC_TOLERANCE = 1e-6;
// About a second alone for the sweep below; sized at 10x for the slower runner the unit gate shares across packages.
const SWEEP_TIMEOUT_MS = 30_000;

const WALL_OF_VIEW: Readonly<Record<WallViewId, DesignWall>> = {
  wallA: "A",
  wallB: "B",
  wallC: "C",
};
const VIEWS_OF_SHAPE: Readonly<
  Record<DesignRoom["shape"], readonly WallViewId[]>
> = {
  linear: ["wallA"],
  L: ["wallA", "wallB"],
  U: ["wallA", "wallB", "wallC"],
};

function narrowL(
  widthMm: number,
  depthMm: number,
  heightMm: number,
  cornerDirection: "left" | "right",
): DesignRoom {
  return { shape: "L", widthMm, depthMm, heightMm, cornerDirection };
}

const ROOMS: readonly DesignRoom[] = [
  { shape: "linear", widthMm: 3000, depthMm: 3400, heightMm: 2600 },
  { shape: "linear", widthMm: 6000, depthMm: 3400, heightMm: 2600 },
  narrowL(3560, 2920, 2600, "left"),
  narrowL(3560, 2920, 2600, "right"),
  ...(["left", "right"] as const).flatMap((direction) =>
    [900, 1000].flatMap((widthMm) =>
      [4500, 6000].flatMap((depthMm) =>
        [2200, 2600, 3000].map((heightMm) =>
          narrowL(widthMm, depthMm, heightMm, direction),
        ),
      ),
    ),
  ),
  { shape: "U", widthMm: 4000, depthMm: 3000, wallCMm: 4500, heightMm: 2600 },
  { shape: "U", widthMm: 3000, depthMm: 6000, wallCMm: 3000, heightMm: 2200 },
];

beforeAll(() => {
  installHeadlessDocument();
});

interface DrawnBody {
  readonly id: string;
  readonly buildId: string;
  readonly wall: DesignWall;
  readonly box: THREE.Box3;
}

interface BuiltKitchen {
  readonly records: readonly PlacementRecord[];
  readonly cabinetDepthMm: number;
  readonly bodies: readonly DrawnBody[];
}

function realProbeFactory(): BodyProbeFactory {
  return (cabinetDepthMm) => {
    const kit = makeKit({ createCanvas: createHeadlessCanvas, cabinetDepthMm });
    const referenceRoom = kit.builders["kitchen-l"]();
    return createBodyProbeLease(createBodyProbe(kit, referenceRoom), () => {
      disposeKit(kit, referenceRoom);
    });
  };
}

/** The kitchen the product generates for `room`, mounted by the real builders under a group mirrored as the room
 *  is, so each body's box is where the camera sees it. */
function buildKitchenFor(room: DesignRoom): BuiltKitchen {
  const generated = generateKitchen({
    room,
    occurredAt: OCCURRED_AT,
    probeAt: realProbeFactory(),
  });
  if (!generated.ok) {
    throw new Error(
      `generateKitchen refused ${JSON.stringify(room)}: ${generated.reason.code}`,
    );
  }
  const { design } = generated;
  const cabinetDepthMm = cabinetDepthMmOf(design);
  const records = derivePlacementRecords(
    design,
    buildKitchenLBodyCatalog(cabinetDepthMm),
  );
  const kit = makeKit({ createCanvas: createHeadlessCanvas, cabinetDepthMm });
  const roomGroup = new THREE.Group();
  const solidsRoot = new THREE.Group();
  roomGroup.add(solidsRoot);
  applyCornerDirection(roomGroup, cornerDirectionOf(room));
  syncSolidBodies({ kit, solidsRoot, records, room });
  roomGroup.updateWorldMatrix(true, true);
  return {
    records,
    cabinetDepthMm,
    bodies: drawnBodiesOf(solidsRoot, records),
  };
}

function drawnBodiesOf(
  solidsRoot: THREE.Object3D,
  records: readonly PlacementRecord[],
): DrawnBody[] {
  const wallOfRecord = new Map(records.map((record) => [record.id, record]));
  return solidsRoot.children.flatMap((child): DrawnBody[] => {
    const record = wallOfRecord.get(String(child.userData["placementId"]));
    const box = new THREE.Box3().setFromObject(child);
    if (record === undefined || box.isEmpty()) return [];
    return [{ id: record.id, buildId: record.buildId, wall: record.wall, box }];
  });
}

function cameraOf(shot: CameraPreset): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(
    CAMERA_FIELD_OF_VIEW_DEGREES,
    FOUR_BY_THREE,
    0.01,
    1000,
  );
  camera.position.set(...shot.position);
  camera.lookAt(new THREE.Vector3(...shot.target));
  camera.updateMatrixWorld();
  return camera;
}

function cornersOf(box: THREE.Box3): THREE.Vector3[] {
  return [box.min.x, box.max.x].flatMap((x) =>
    [box.min.y, box.max.y].flatMap((y) =>
      [box.min.z, box.max.z].map((z) => new THREE.Vector3(x, y, z)),
    ),
  );
}

/** The largest share of the frame's half-extent any corner of `box` reaches; a corner behind the eye is infinite. */
function frameShareOf(
  box: THREE.Box3,
  camera: THREE.PerspectiveCamera,
): number {
  return Math.max(
    ...cornersOf(box).map((corner) => {
      const viewZ = corner.clone().applyMatrix4(camera.matrixWorldInverse).z;
      if (viewZ >= 0) return Number.POSITIVE_INFINITY;
      const ndc = corner.clone().project(camera);
      return Math.max(Math.abs(ndc.x), Math.abs(ndc.y));
    }),
  );
}

function labelOf(room: DesignRoom): string {
  const { shape, widthMm, depthMm, wallCMm, heightMm, cornerDirection } = room;
  return [
    shape,
    `${String(widthMm)}x${String(depthMm)}${wallCMm === undefined ? "" : `x${String(wallCMm)}`}`,
    `h${String(heightMm)}`,
    cornerDirection ?? "",
  ].join(" ");
}

interface ShotReport {
  readonly cutCount: number;
}

/** One view of one built kitchen: its wall's bodies are inside the frame, and the picture's eye is in no drawn body. */
function expectShotHoldsAndIsClear(
  room: DesignRoom,
  kitchen: BuiltKitchen,
  id: WallViewId,
): ShotReport {
  const wall = WALL_OF_VIEW[id];
  const shot = wallViewFittedToFrame({
    id,
    room,
    records: kitchen.records,
    aspect: FOUR_BY_THREE,
  });
  const camera = cameraOf(shot);
  const where = `${labelOf(room)} ${id}`;

  for (const body of kitchen.bodies.filter((each) => each.wall === wall)) {
    expect(
      frameShareOf(body.box, camera),
      `${where}: ${body.id} (${body.buildId}) leaves the frame`,
    ).toBeLessThanOrEqual(NDC_LIMIT + NDC_TOLERANCE);
  }

  const cut = cutawayWallsForShot({
    eye: shot.position,
    room,
    cabinetDepthMm: kitchen.cabinetDepthMm,
    ownWall: wall,
  });
  const eye = new THREE.Vector3(...shot.position);
  for (const body of kitchen.bodies.filter(
    (each) => !cut.includes(each.wall),
  )) {
    expect(
      body.box.clone().expandByScalar(EYE_CLEARANCE_M).containsPoint(eye),
      `${where}: the eye stands inside ${body.id} (${body.buildId}) on wall ${body.wall}, cut ${JSON.stringify(cut)}`,
    ).toBe(false);
  }
  return { cutCount: cut.length };
}

describe("generated kitchens, real builders", () => {
  it(
    "every wall's bodies fit its fitted view, and the eye is in no body the shot leaves drawn",
    () => {
      let shotsThatCut = 0;
      for (const room of ROOMS) {
        const kitchen = buildKitchenFor(room);
        expect(
          new Set(kitchen.bodies.map((body) => body.wall)).size,
          `${labelOf(room)} has bodies on every one of its walls`,
        ).toBe(VIEWS_OF_SHAPE[room.shape].length);
        for (const id of VIEWS_OF_SHAPE[room.shape]) {
          const { cutCount } = expectShotHoldsAndIsClear(room, kitchen, id);
          if (cutCount > 0) shotsThatCut += 1;
        }
      }

      expect(
        shotsThatCut,
        "the sweep reaches shots whose eye is in a wall's bodies, so the cut is exercised",
      ).toBeGreaterThan(0);
    },
    SWEEP_TIMEOUT_MS,
  );
});
