// What `syncSolidBodies` decides for the open-fronts view (ADR 0195) from where a body stands rather than how it was
// built: a lift-up in the top row lifts in one piece and shows no fold joint (A3), and a fridge housing hinges on the
// side nearer its wall's end, a neighbour's move included (A6).
import {
  KITCHEN_L_DESIGN,
  NO_FRONT_ASSEMBLY_MM,
  shellPlusFrontMm,
  type Frame,
  type PlacementRecord,
} from "@lemnaria/configurator-domain";
import * as THREE from "three";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import { frontOpeningOf } from "../src/front-opening-kind.js";
import {
  FOLD_JOINT_MESH_NAME,
  makeKit,
  type Kit,
} from "../src/kitchen-parts.js";
import { syncSolidBodies } from "../src/scene-sync.js";
import {
  createHeadlessCanvas,
  installHeadlessDocument,
} from "./support/headless-canvas.js";

const WALL_ROW_Y0_M = 1.5;
const TOP_ROW_Y0_M = 2.2;
const FRIDGE_ID = "fridge";
const NEIGHBOUR_ID = "neighbour";

let kit: Kit;
let solidsRoot: THREE.Group;

beforeAll(() => {
  installHeadlessDocument();
  kit = makeKit({ createCanvas: createHeadlessCanvas });
});

beforeEach(() => {
  solidsRoot = new THREE.Group();
});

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
      y0: WALL_ROW_Y0_M,
      z: 0.2,
      ry: 0,
      w: 0.6,
      h: 0.7,
      d: 0.4,
      ...overrides.frame,
    },
  };
}

function sync(records: readonly PlacementRecord[]): void {
  syncSolidBodies({ kit, solidsRoot, records, room: KITCHEN_L_DESIGN.room });
}

function mounted(placementId: string): THREE.Object3D {
  const body = solidsRoot.children.find(
    (child) => child.userData["placementId"] === placementId,
  );
  if (!body) throw new Error(`${placementId} is not mounted`);
  return body;
}

function jointVisibility(body: THREE.Object3D): boolean[] {
  const visible: boolean[] = [];
  body.traverse((node) => {
    if (node.name === FOLD_JOINT_MESH_NAME) visible.push(node.visible);
  });
  return visible;
}

describe("a lift-up's fold joint follows the row it stands in", () => {
  it("shows in the wall row, hides in the top row, and shows again when the same body moves back down", () => {
    const wallRow = makeRecord({ id: "lift" });
    const topRow = makeRecord({
      id: "lift",
      heightMm: 400,
      frame: { y0: TOP_ROW_Y0_M, h: 0.4 },
    });

    sync([wallRow]);
    expect(jointVisibility(mounted("lift"))).toEqual([true]);
    sync([topRow]);
    expect(jointVisibility(mounted("lift"))).toEqual([false]);
    sync([wallRow]);
    expect(jointVisibility(mounted("lift"))).toEqual([true]);
  });
});

describe("a fridge housing hinges on its wall-end side, closed", () => {
  const fridgeAt = (x: number) =>
    makeRecord({
      id: FRIDGE_ID,
      buildId: "tall-fridge-housing",
      kind: "tall_unit",
      band: "column",
      heightMm: 2200,
      frame: { x, y0: 0, h: 2.2, d: 0.6 },
    });
  const neighbourAt = (x: number) =>
    makeRecord({
      id: NEIGHBOUR_ID,
      buildId: "tall-fridge-housing",
      kind: "tall_unit",
      band: "column",
      heightMm: 2200,
      frame: { x, y0: 0, h: 2.2, d: 0.6 },
    });
  const sidesOf = (body: THREE.Object3D): Set<string | undefined> => {
    const sides = new Set<string | undefined>();
    body.traverse((node) => {
      const kind = frontOpeningOf(node);
      if (kind === "hinge-left" || kind === "hinge-right") sides.add(kind);
    });
    return sides;
  };

  it("on the right at the right end, and on the left once a neighbour moves past it — the fridge's own record unchanged", () => {
    sync([fridgeAt(2), neighbourAt(1)]);
    expect(sidesOf(mounted(FRIDGE_ID))).toEqual(new Set(["hinge-right"]));
    const fridgeInstance = mounted(FRIDGE_ID);

    sync([fridgeAt(2), neighbourAt(3)]);

    expect(mounted(FRIDGE_ID)).toBe(fridgeInstance);
    expect(sidesOf(mounted(FRIDGE_ID))).toEqual(new Set(["hinge-left"]));
  });
});
