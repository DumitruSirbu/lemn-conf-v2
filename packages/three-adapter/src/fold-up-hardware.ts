// The lift hardware the open-fronts view draws inside a fold-up flap (`fold-up-front.ts`) while it is open, as on the
// Blum Aventos HF (ADR 0195 A2): on each carcass side a lift box near the front under the top board,
// its telescopic arm running up to a bracket on the back of the upper panel; and the hinges that join the upper panel to
// the carcass and to the lower panel. A view only: none of it is in the catalogue or priced, and it is freed on close.
import * as THREE from "three";

import {
  hardwareBox,
  hingeOnLeaf,
  placeAlong,
  stretchableRod,
  stretchBetween,
} from "./hardware-parts.js";
import type { KitMaterials } from "./kitchen-parts.js";

/** A carcass side less the door's reveal: how far in from the slab's edge the side's inner face stands. */
const SIDE_INSET_M = 0.015;
const LIFT_BOX_SIZE_M: THREE.Vector3Tuple = [0.022, 0.1, 0.16];
/** How far below the carcass's top, and behind its front, the lift box's centre sits. */
const LIFT_BOX_DROP_M = 0.11;
const LIFT_BOX_SETBACK_M = 0.1;
/** Where the arm leaves the box: its front top corner. */
const ARM_ROOT_DROP_M = 0.07;
const ARM_ROOT_SETBACK_M = 0.04;
/** Where the arm meets the upper panel: a share of the panel's height down from the hinge line, behind its back. */
const BRACKET_SHARE_OF_PANEL = 0.35;
const BRACKET_STANDOFF_M = 0.012;
const BRACKET_SIZE_M: THREE.Vector3Tuple = [0.02, 0.06, 0.024];
const ARM_SECTION_M: readonly [number, number] = [0.012, 0.008];
const SLEEVE_SIZE_M: THREE.Vector3Tuple = [0.018, 0.05, 0.014];
const SLEEVE_SHARE_OF_ARM = 0.45;
const HINGE_INSET_M = 0.09;
const HINGE_EDGE_DISTANCE_M = 0.04;

/** The slab's measures the hardware is placed from, in the front group's frame. */
export interface FoldHardwareFrame {
  readonly slab: THREE.Box3;
  readonly panelHeightM: number;
}

interface LiftArm {
  readonly root: THREE.Vector3;
  readonly bracketOnPanel: THREE.Vector3;
  readonly rod: THREE.Mesh;
  readonly sleeve: THREE.Mesh;
}

export interface FoldHardware {
  readonly arms: readonly LiftArm[];
}

/** Adds the lift boxes and arms to `root` and the hinges and brackets to `upperPivot`, the upper panel's pivot. */
export function attachFoldHardware(
  parts: { readonly root: THREE.Group; readonly upperPivot: THREE.Group },
  frame: FoldHardwareFrame,
  materials: KitMaterials,
): FoldHardware {
  const { slab, panelHeightM } = frame;
  const midX = (slab.min.x + slab.max.x) / 2;
  const sideOffsetM =
    (slab.max.x - slab.min.x) / 2 - SIDE_INSET_M - LIFT_BOX_SIZE_M[0] / 2;
  addHinges(parts.upperPivot, frame, materials);

  const arms = [-1, 1].map((side) => {
    const x = midX + side * sideOffsetM;
    parts.root.add(
      hardwareBox(LIFT_BOX_SIZE_M, materials.carcass, "fold_lift_box", [
        x,
        slab.max.y - LIFT_BOX_DROP_M,
        slab.min.z - LIFT_BOX_SETBACK_M,
      ]),
    );
    const bracketOnPanel = new THREE.Vector3(
      side * sideOffsetM,
      -panelHeightM * BRACKET_SHARE_OF_PANEL,
      -BRACKET_STANDOFF_M,
    );
    parts.upperPivot.add(
      hardwareBox(
        BRACKET_SIZE_M,
        materials.dark,
        "fold_lift_bracket",
        bracketOnPanel.toArray(),
      ),
    );
    const rod = stretchableRod(ARM_SECTION_M, materials.steel, "fold_lift_arm");
    const sleeve = hardwareBox(
      SLEEVE_SIZE_M,
      materials.dark,
      "fold_lift_arm_sleeve",
      [0, 0, 0],
    );
    parts.root.add(rod, sleeve);
    const root = new THREE.Vector3(
      x,
      slab.max.y - ARM_ROOT_DROP_M,
      slab.min.z - ARM_ROOT_SETBACK_M,
    );
    return { root, bracketOnPanel, rod, sleeve };
  });
  return { arms };
}

/** Stretches each arm from its lift box to its bracket, wherever the upper panel now stands. */
export function poseFoldHardware(
  hardware: FoldHardware,
  upperPivot: THREE.Object3D,
): void {
  upperPivot.updateMatrix();
  for (const arm of hardware.arms) {
    const bracket = arm.bracketOnPanel.clone().applyMatrix4(upperPivot.matrix);
    stretchBetween(arm.rod, arm.root, bracket);
    placeAlong(
      arm.sleeve,
      { from: arm.root, to: bracket },
      SLEEVE_SHARE_OF_ARM,
    );
  }
}

/** Two hinges at the carcass's top edge and two at the joint, on the upper panel's back. */
function addHinges(
  upperPivot: THREE.Group,
  frame: FoldHardwareFrame,
  materials: KitMaterials,
): void {
  const halfWidthM = (frame.slab.max.x - frame.slab.min.x) / 2;
  const rowsY = [
    -HINGE_EDGE_DISTANCE_M,
    -(frame.panelHeightM - HINGE_EDGE_DISTANCE_M),
  ];
  for (const y of rowsY) {
    for (const side of [-1, 1]) {
      const hinge = hingeOnLeaf(materials, [
        side * (halfWidthM - HINGE_INSET_M),
        y,
        0,
      ]);
      hinge.name = "fold_hinge";
      upperPivot.add(hinge);
    }
  }
}
