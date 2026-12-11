// The hardware the open-fronts view (`front-opener.ts`) draws on a front while it is open, so the customer sees what
// moves it: concealed hinges on a hinged leaf, a lift box and arm each side of a single lift-up flap (as Blum's Aventos
// HK), and a full-extension runner each side of a drawer. A fold-up's own hardware is `fold-up-hardware.ts`.
//
// Each front gets two groups: the half that rides on the front, and the half fixed in the carcass, which stands in the
// front's parent at the front's rest pose, so both are written in the front's own frame. A link between the halves —
// a hinge's knuckle, a lift's arm — is re-laid every frame between its two ends. A view only: none of it is in the
// catalogue or priced, and it is freed on close.
import * as THREE from "three";

import { APPLIANCE_DOOR_KEY } from "./appliance-doors.js";
import type { FrontOpeningKind } from "./front-opening-kind.js";
import {
  hardwareBox,
  hingeOnLeaf,
  placeAlong,
  stretchableRod,
  stretchBetween,
} from "./hardware-parts.js";
import type { KitMaterials } from "./kitchen-parts.js";
import { isMesh } from "./three-guards.js";

/** How far in from the slab's edge a carcass side's inner face stands: the side less the door's overlay reveal. */
const SIDE_INNER_FACE_M = 0.016;

/** A hinge's centre sits this far in from its leaf's hinge edge, and its first and last this far from the leaf's ends. */
const HINGE_CUP_INSET_M = 0.0225;
const HINGE_END_DISTANCE_M = 0.1;
/** ADR 0070: a leaf taller than 900 mm takes a third hinge; past 1600 mm a fourth. Compared in whole millimetres: a
 *  slab's float32 height reads a 1600 mm leaf as a hair over 1.6 m. */
const THIRD_HINGE_ABOVE_MM = 900;
const FOURTH_HINGE_ABOVE_MM = 1600;
const MM_PER_M = 1000;
const HINGE_PLATE_SIZE_M: THREE.Vector3Tuple = [0.004, 0.05, 0.04];
const HINGE_ARM_SIZE_M: THREE.Vector3Tuple = [0.012, 0.018, 0.05];
const HINGE_ARM_SETBACK_M = 0.03;
const HINGE_KNUCKLE_SECTION_M: readonly [number, number] = [0.014, 0.012];

const LIFT_BOX_SIZE_M: THREE.Vector3Tuple = [0.022, 0.12, 0.17];
const LIFT_BOX_DROP_M = 0.1;
const LIFT_BOX_SETBACK_M = 0.1;
const LIFT_ARM_ROOT_DROP_M = 0.06;
const LIFT_ARM_ROOT_SETBACK_M = 0.04;
/** The arm meets the flap this share of its height down from the top edge. */
const LIFT_BRACKET_SHARE = 0.4;
const LIFT_BRACKET_SIZE_M: THREE.Vector3Tuple = [0.02, 0.05, 0.022];
const LIFT_ARM_SECTION_M: readonly [number, number] = [0.012, 0.008];
const LIFT_SLEEVE_SIZE_M: THREE.Vector3Tuple = [0.018, 0.05, 0.014];
const LIFT_SLEEVE_SHARE = 0.45;

/** A drawer's runners: the carcass rail and the drawer rail beside it, level with the drawer box's floor. */
const RUNNER_HEIGHT_M = 0.035;
const RUNNER_FLOOR_RISE_M = 0.03;
const CARCASS_RAIL_WIDTH_M = 0.006;
const DRAWER_RAIL_WIDTH_M = 0.004;
const RUNNER_SETBACK_M = 0.05;

const FIXED_GROUP_NAME = "open_hardware_fixed";
const MOVING_GROUP_NAME = "open_hardware_moving";

/** What the hardware is laid out from: the front, its motion, its slab's box in its own frame, the carcass depth. */
export interface FrontHardwareSite {
  readonly group: THREE.Object3D;
  readonly kind: FrontOpeningKind;
  readonly slab: THREE.Box3;
  readonly carcassDepthM: number;
  readonly restPosition: THREE.Vector3;
  readonly restQuaternion: THREE.Quaternion;
  /** Which of the slab's side edges stand at a carcass side rather than against another leaf: a lift is fitted only
   *  there, so a two-leaf top cabinet has a mechanism at each side and none in the middle. */
  readonly edgesAtCarcassSides: {
    readonly min: boolean;
    readonly max: boolean;
  };
}

/** A link's two ends: one in the fixed half's frame, one in the front's. */
interface Link {
  readonly rod: THREE.Mesh;
  readonly sleeve: THREE.Mesh | null;
  readonly fixedEnd: THREE.Vector3;
  readonly movingEnd: THREE.Vector3;
}

export interface FrontHardware {
  readonly fixed: THREE.Group;
  readonly moving: THREE.Group;
  readonly links: readonly Link[];
  readonly restInverse: THREE.Matrix4;
}

/** Builds the hardware for the front's motion, or `null` for one drawn without (a dishwasher's drop door). */
export function attachFrontHardware(
  site: FrontHardwareSite,
  materials: KitMaterials,
): FrontHardware | null {
  const parent = site.group.parent;
  const isApplianceDoor = site.group.userData[APPLIANCE_DOOR_KEY] === true;
  if (!parent || isApplianceDoor || !hasHardware(site.kind)) return null;
  const fixed = new THREE.Group();
  fixed.name = FIXED_GROUP_NAME;
  fixed.position.copy(site.restPosition);
  fixed.quaternion.copy(site.restQuaternion);
  const moving = new THREE.Group();
  moving.name = MOVING_GROUP_NAME;
  const links = buildFor(site, { fixed, moving }, materials);
  parent.add(fixed);
  site.group.add(moving);
  const restInverse = new THREE.Matrix4()
    .compose(site.restPosition, site.restQuaternion, new THREE.Vector3(1, 1, 1))
    .invert();
  return { fixed, moving, links, restInverse };
}

/** Re-lays every link between its fixed end and the front's end, wherever the front now stands. */
export function poseFrontHardware(
  hardware: FrontHardware,
  front: THREE.Object3D,
): void {
  front.updateMatrix();
  for (const link of hardware.links) {
    const movingEnd = link.movingEnd
      .clone()
      .applyMatrix4(front.matrix)
      .applyMatrix4(hardware.restInverse);
    stretchBetween(link.rod, link.fixedEnd, movingEnd);
    if (link.sleeve) {
      placeAlong(
        link.sleeve,
        { from: link.fixedEnd, to: movingEnd },
        LIFT_SLEEVE_SHARE,
      );
    }
  }
}

export function detachFrontHardware(hardware: FrontHardware): void {
  for (const half of [hardware.fixed, hardware.moving]) {
    half.removeFromParent();
    half.traverse((node) => {
      if (isMesh(node)) node.geometry.dispose();
    });
  }
}

function hasHardware(kind: FrontOpeningKind): boolean {
  return kind !== "drop" && kind !== "fold-up";
}

interface Halves {
  readonly fixed: THREE.Group;
  readonly moving: THREE.Group;
}

function buildFor(
  site: FrontHardwareSite,
  halves: Halves,
  materials: KitMaterials,
): Link[] {
  switch (site.kind) {
    case "hinge-left":
    case "hinge-right":
      return buildHinges(site, halves, materials);
    case "lift":
      return buildLiftArms(site, halves, materials);
    case "drawer":
      buildRunners(site, halves, materials);
      return [];
    default:
      return [];
  }
}

/** Concealed hinges down the hinge edge: the leaf half on the door, the mounting plate and arm on the carcass side, and
 *  the knuckle between them. */
function buildHinges(
  site: FrontHardwareSite,
  halves: Halves,
  materials: KitMaterials,
): Link[] {
  const { slab } = site;
  const isLeft = site.kind === "hinge-left";
  const edgeX = isLeft ? slab.min.x : slab.max.x;
  const inward = isLeft ? 1 : -1;
  const back = slab.min.z;
  const atInset = (insetM: number) => edgeX + inward * insetM;

  return hingeRowsOf(slab).map((y) => {
    halves.moving.add(
      hingeOnLeaf(materials, [atInset(HINGE_CUP_INSET_M), y, back]),
    );
    halves.fixed.add(
      hardwareBox(HINGE_PLATE_SIZE_M, materials.steel, "hinge_plate", [
        atInset(SIDE_INNER_FACE_M + HINGE_PLATE_SIZE_M[0] / 2),
        y,
        back - HINGE_ARM_SETBACK_M,
      ]),
      hardwareBox(HINGE_ARM_SIZE_M, materials.steel, "hinge_arm", [
        atInset(
          SIDE_INNER_FACE_M + HINGE_PLATE_SIZE_M[0] + HINGE_ARM_SIZE_M[0] / 2,
        ),
        y,
        back - HINGE_ARM_SETBACK_M,
      ]),
    );
    const rod = stretchableRod(
      HINGE_KNUCKLE_SECTION_M,
      materials.steel,
      "hinge_knuckle",
    );
    halves.fixed.add(rod);
    return {
      rod,
      sleeve: null,
      fixedEnd: new THREE.Vector3(
        atInset(
          SIDE_INNER_FACE_M + HINGE_PLATE_SIZE_M[0] + HINGE_ARM_SIZE_M[0] / 2,
        ),
        y,
        back - HINGE_ARM_SETBACK_M + HINGE_ARM_SIZE_M[2] / 2,
      ),
      movingEnd: new THREE.Vector3(atInset(HINGE_CUP_INSET_M), y, back - 0.004),
    };
  });
}

/** Two hinges a short way in from each end, a third over 900 mm, a fourth over 1600 mm, spread evenly. */
function hingeRowsOf(slab: THREE.Box3): number[] {
  const heightM = slab.max.y - slab.min.y;
  const heightMm = Math.round(heightM * MM_PER_M);
  const count =
    heightMm > FOURTH_HINGE_ABOVE_MM
      ? 4
      : heightMm > THIRD_HINGE_ABOVE_MM
        ? 3
        : 2;
  const lowest = slab.min.y + Math.min(HINGE_END_DISTANCE_M, heightM / 4);
  const highest = slab.max.y - Math.min(HINGE_END_DISTANCE_M, heightM / 4);
  return Array.from(
    { length: count },
    (_, index) => lowest + ((highest - lowest) * index) / (count - 1),
  );
}

/** A lift box on each carcass side under the top board, its arm reaching a bracket on the flap's back. */
function buildLiftArms(
  site: FrontHardwareSite,
  halves: Halves,
  materials: KitMaterials,
): Link[] {
  const { slab } = site;
  const back = slab.min.z;
  const heightM = slab.max.y - slab.min.y;
  const sides = [
    {
      edgeX: slab.min.x,
      inward: 1,
      isAtCarcassSide: site.edgesAtCarcassSides.min,
    },
    {
      edgeX: slab.max.x,
      inward: -1,
      isAtCarcassSide: site.edgesAtCarcassSides.max,
    },
  ].filter((side) => side.isAtCarcassSide);
  return sides.map(({ edgeX, inward }) => {
    const x = edgeX + inward * (SIDE_INNER_FACE_M + LIFT_BOX_SIZE_M[0] / 2);
    halves.fixed.add(
      hardwareBox(LIFT_BOX_SIZE_M, materials.carcass, "lift_box", [
        x,
        slab.max.y - LIFT_BOX_DROP_M,
        back - LIFT_BOX_SETBACK_M,
      ]),
    );
    const bracket = new THREE.Vector3(
      x,
      slab.max.y - heightM * LIFT_BRACKET_SHARE,
      back - LIFT_BRACKET_SIZE_M[2] / 2,
    );
    halves.moving.add(
      hardwareBox(
        LIFT_BRACKET_SIZE_M,
        materials.dark,
        "lift_bracket",
        bracket.toArray(),
      ),
    );
    const rod = stretchableRod(LIFT_ARM_SECTION_M, materials.steel, "lift_arm");
    const sleeve = hardwareBox(
      LIFT_SLEEVE_SIZE_M,
      materials.dark,
      "lift_arm_sleeve",
      [0, 0, 0],
    );
    halves.fixed.add(rod, sleeve);
    return {
      rod,
      sleeve,
      fixedEnd: new THREE.Vector3(
        x,
        slab.max.y - LIFT_ARM_ROOT_DROP_M,
        back - LIFT_ARM_ROOT_SETBACK_M,
      ),
      movingEnd: bracket,
    };
  });
}

/** A full-extension runner each side: the carcass rail stays, the drawer rail runs out with the drawer. */
function buildRunners(
  site: FrontHardwareSite,
  halves: Halves,
  materials: KitMaterials,
): void {
  const { slab } = site;
  const back = slab.min.z;
  const railLength = Math.max(0.2, site.carcassDepthM - RUNNER_SETBACK_M);
  const y = slab.min.y + RUNNER_FLOOR_RISE_M;
  const z = back - railLength / 2;
  for (const [edgeX, inward] of [
    [slab.min.x, 1],
    [slab.max.x, -1],
  ] as const) {
    const carcassRailX =
      edgeX + inward * (SIDE_INNER_FACE_M + CARCASS_RAIL_WIDTH_M / 2);
    halves.fixed.add(
      hardwareBox(
        [CARCASS_RAIL_WIDTH_M, RUNNER_HEIGHT_M, railLength],
        materials.steel,
        "runner_carcass_rail",
        [carcassRailX, y, z],
      ),
    );
    halves.moving.add(
      hardwareBox(
        [DRAWER_RAIL_WIDTH_M, RUNNER_HEIGHT_M * 0.8, railLength],
        materials.steel,
        "runner_drawer_rail",
        [
          carcassRailX +
            (inward * (CARCASS_RAIL_WIDTH_M + DRAWER_RAIL_WIDTH_M)) / 2,
          y,
          z,
        ],
      ),
    );
  }
}
