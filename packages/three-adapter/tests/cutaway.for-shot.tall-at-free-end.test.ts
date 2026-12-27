// A still of wall A in a narrow L, with a tall body at wall B's free end (ADR 0132 A8.1 for a still).
//
// Wall A's fitted view stands past the end of a short wall B, in its body zone, looking back along it, so a tall body at
// B's free end stands in front of the lens and hides much of wall A. The run bound `cutawayWallsForShot` once had kept B
// drawn there. The kitchen is built the way a customer builds it: generated for the room, the last two base columns of
// wall B deleted and a pantry inserted into the opening that leaves, through the domain's own commands, on real builders.
// What is measured is how much of wall A the lens can still see: rays from the eye to a grid on the front of each of
// wall A's bodies, blocked when a drawn body of another wall stands in the way.
import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  createBodyProbeLease,
  deriveColumns,
  derivePlacementRecords,
  generateKitchen,
  insertBody,
  recomputeVoids,
  removePlacement,
  type BodyProbeFactory,
  type Design,
  type DesignRoom,
  type DesignWall,
  type PlacementRecord,
} from "@lemnaria/configurator-domain";
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";

import { applyCutaway, cutawayWallsForShot } from "../src/cutaway.js";
import { disposeKit } from "../src/kit-disposal.js";
import { makeKit } from "../src/kitchen-parts.js";
import { createBodyProbe } from "../src/measure-built-body.js";
import { syncSolidBodies } from "../src/scene-sync.js";
import { wallViewFittedToFrame } from "../src/stage.js";
import {
  createHeadlessCanvas,
  installHeadlessDocument,
} from "./support/headless-canvas.js";
import { required } from "./support/required.js";

const OCCURRED_AT = "2026-12-27T10:00:00.000Z";
const WALL_B_MM = 3000;
const GRID = 4;
/** How much of wall A a free-end tall hides from the still's eye before the cut, at the narrowest L: the sweep below
 *  would pass vacuously if the tall hid nothing. */
const SEEN_HIDING_AT_LEAST = 0.2;

beforeAll(() => {
  installHeadlessDocument();
});

function realProbeFactory(): BodyProbeFactory {
  return (cabinetDepthMm) => {
    const kit = makeKit({ createCanvas: createHeadlessCanvas, cabinetDepthMm });
    const referenceRoom = kit.builders["kitchen-l"]();
    return createBodyProbeLease(createBodyProbe(kit, referenceRoom), () => {
      disposeKit(kit, referenceRoom);
    });
  };
}

interface TallAtTheFreeEnd {
  readonly design: Design;
  readonly tallId: string;
}

/** The generated kitchen of `room` with wall B's last two base columns deleted and a pantry inserted where they were. */
function withATallAtWallBsFreeEnd(room: DesignRoom): TallAtTheFreeEnd {
  const generated = generateKitchen({
    room,
    occurredAt: OCCURRED_AT,
    probeAt: realProbeFactory(),
  });
  if (!generated.ok) {
    throw new Error(`generateKitchen refused: ${generated.reason.code}`);
  }
  const cabinetDepthMm = cabinetDepthMmOf(generated.design);
  const catalog = buildKitchenLBodyCatalog(cabinetDepthMm);
  const emptied = deleteLastTwoBaseColumnsOfWallB(generated.design, catalog);
  const records = derivePlacementRecords(emptied, catalog);
  const columns = deriveColumns(
    records,
    {
      emptyColumns: emptied.emptyColumns,
      columnExtents: emptied.columnExtents,
    },
    emptied.room,
  );
  const opening = required(
    recomputeVoids(records, columns)
      .filter((each) => each.wall === "B" && each.y0 === 0)
      .at(-1),
    "the opening at wall B's free end",
  );
  const kit = makeKit({ createCanvas: createHeadlessCanvas, cabinetDepthMm });
  const inserted = insertBody({
    design: emptied,
    catalog,
    columns,
    voids: recomputeVoids(records, columns),
    target: { kind: "void", id: opening.id },
    buildId: "tall-pantry",
    probe: createBodyProbe(kit, kit.builders["kitchen-l"]()),
    occurredAt: OCCURRED_AT,
  });
  if (!inserted.ok) {
    throw new Error(
      `inserting the pantry was refused: ${inserted.reason.code}`,
    );
  }
  const before = new Set(emptied.placements.map((placement) => placement.id));
  const added = required(
    inserted.design.placements.find((placement) => !before.has(placement.id)),
    "the inserted pantry",
  );
  return { design: inserted.design, tallId: added.id };
}

function deleteLastTwoBaseColumnsOfWallB(
  design: Design,
  catalog: ReturnType<typeof buildKitchenLBodyCatalog>,
): Design {
  const columnsAlong = [
    ...new Set(
      design.placements
        .filter(
          (placement) =>
            placement.wall === "B" &&
            placement.body.buildId.startsWith("base-") &&
            placement.alongMm > 1500,
        )
        .map((placement) => placement.alongMm),
    ),
  ]
    .sort((a, b) => a - b)
    .slice(-2);
  return design.placements
    .filter(
      (placement) =>
        placement.wall === "B" && columnsAlong.includes(placement.alongMm),
    )
    .reduce((current, placement) => {
      const removed = removePlacement({
        design: current,
        catalog,
        target: { kind: "placement", id: placement.id },
        occurredAt: OCCURRED_AT,
      });
      if (!removed.ok) {
        throw new Error(`deleting ${placement.id} was refused`);
      }
      return removed.design;
    }, design);
}

interface MountedStill {
  readonly eye: THREE.Vector3;
  readonly cutWalls: readonly DesignWall[];
  readonly bodies: readonly THREE.Object3D[];
  readonly solids: THREE.Object3D;
  readonly voids: THREE.Object3D;
  readonly records: readonly PlacementRecord[];
  readonly tallId: string;
}

function mountWallAStill(kitchen: TallAtTheFreeEnd): MountedStill {
  const { design, tallId } = kitchen;
  const cabinetDepthMm = cabinetDepthMmOf(design);
  const records = derivePlacementRecords(
    design,
    buildKitchenLBodyCatalog(cabinetDepthMm),
  );
  const roomGroup = new THREE.Group();
  const solids = new THREE.Group();
  solids.name = "solids";
  const voids = new THREE.Group();
  voids.name = "voids";
  roomGroup.add(solids, voids);
  syncSolidBodies({
    kit: makeKit({ createCanvas: createHeadlessCanvas, cabinetDepthMm }),
    solidsRoot: solids,
    records,
    room: design.room,
  });
  roomGroup.updateMatrixWorld(true);
  const shot = wallViewFittedToFrame({
    id: "wallA",
    room: design.room,
    records,
    aspect: 4 / 3,
  });
  return {
    eye: new THREE.Vector3(...shot.position),
    cutWalls: cutawayWallsForShot({
      eye: shot.position,
      room: design.room,
      cabinetDepthMm,
      ownWall: "A",
    }),
    bodies: solids.children.filter(
      (child) => typeof child.userData["placementId"] === "string",
    ),
    solids,
    voids,
    records,
    tallId,
  };
}

/** The share of sample points on the fronts of wall A's bodies that the tall hides from the eye: only wall A's bodies and
 *  the tall are in the way, so the answer is the tall's alone, and a cut of the tall's wall takes it out of the way. */
function shareOfWallAHiddenByTheTall(still: MountedStill): number {
  const wallOf = new Map(
    still.records.map((record) => [record.id, record.wall]),
  );
  const idOf = (body: THREE.Object3D): string =>
    String(body.userData["placementId"]);
  const inTheWay = still.bodies.filter(
    (body) =>
      body.visible &&
      (wallOf.get(idOf(body)) === "A" || idOf(body) === still.tallId),
  );
  const raycaster = new THREE.Raycaster();
  let blocked = 0;
  let total = 0;
  for (const body of still.bodies.filter(
    (each) => wallOf.get(idOf(each)) === "A",
  )) {
    for (const point of frontGridOf(body)) {
      const toPoint = point.clone().sub(still.eye);
      raycaster.set(still.eye, toPoint.clone().normalize());
      raycaster.far = toPoint.length() - 0.02;
      const first = raycaster.intersectObjects(inTheWay, true)[0];
      total += 1;
      if (
        first !== undefined &&
        idOf(bodyOf(first.object, still.solids)) === still.tallId
      ) {
        blocked += 1;
      }
    }
  }
  return blocked / total;
}

function frontGridOf(body: THREE.Object3D): THREE.Vector3[] {
  const box = new THREE.Box3().setFromObject(body);
  const at = (low: number, high: number, step: number): number =>
    low + ((step + 0.5) / GRID) * (high - low);
  return Array.from({ length: GRID * GRID }, (_unused, index) => {
    const column = index % GRID;
    const row = Math.floor(index / GRID);
    return new THREE.Vector3(
      at(box.min.x, box.max.x, column),
      at(box.min.y, box.max.y, row),
      box.max.z,
    );
  });
}

function bodyOf(
  object: THREE.Object3D,
  solids: THREE.Object3D,
): THREE.Object3D {
  let node = object;
  while (node.parent !== solids && node.parent !== null) node = node.parent;
  return node;
}

describe("wall A's still of a narrow L with a pantry at wall B's free end", () => {
  it.each([900, 1000, 1200])(
    "%i mm wide: the pantry hides wall A until the shot cuts wall B, and then none of it",
    (widthMm) => {
      const still = mountWallAStill(
        withATallAtWallBsFreeEnd({
          shape: "L",
          widthMm,
          depthMm: WALL_B_MM,
          heightMm: 2600,
        }),
      );
      const tall = required(
        still.records.find((record) => record.id === still.tallId),
        "the pantry's record",
      );
      expect(tall.wall).toBe("B");
      expect(tall.heightMm).toBeGreaterThanOrEqual(2000);
      expect(
        still.eye.z,
        "the eye stands past the end of wall B",
      ).toBeGreaterThan(WALL_B_MM / 1000);

      const hiddenBeforeTheCut = shareOfWallAHiddenByTheTall(still);
      applyCutaway(still.solids, still.voids, still.cutWalls);
      const hiddenAfterTheCut = shareOfWallAHiddenByTheTall(still);

      expect(still.cutWalls).toEqual(["B"]);
      expect(hiddenBeforeTheCut).toBeGreaterThanOrEqual(
        widthMm === 1200 ? SEEN_HIDING_AT_LEAST : 0.4,
      );
      expect(hiddenAfterTheCut).toBe(0);
    },
  );
});
