// A two-panel fold-up flap for the open-fronts view (`front-opener.ts`), moving as a bi-fold lift (Blum Aventos HF) does:
// the upper panel turns up about the carcass's top edge, and the lower panel hangs from the joint parallel to the
// carcass's front the whole way. At its stop the upper panel stands 50° past level, so the lower one hangs well out in
// front, its face to the room and its foot just under the carcass's top: the opening is clear. The hinge line moves out
// by a panel's thickness on the way, so the upper panel's back edge clears whatever stands above.
//
// While the flap is open its own children (the slab and its bar) are hidden and two half-height panels stand in their
// place, identical to the slab at rest; on close they are removed and the slab shown again.
import * as THREE from "three";

import { isFrontMesh } from "./finishes.js";
import {
  attachFoldHardware,
  type FoldHardware,
  poseFoldHardware,
} from "./fold-up-hardware.js";
import type { KitMaterials } from "./kitchen-parts.js";
import { isMesh } from "./three-guards.js";

/** How far the upper panel turns from hanging: 90° is level, so this is the Aventos HF's stop 50° past it (ADR 0195 A2). */
export const FOLD_UP_OPEN_ANGLE_RAD = THREE.MathUtils.degToRad(140);
/** The joint between the two panels. */
const FOLD_JOINT_GAP_M = 0.003;
const FOLD_PANELS_NAME = "open_fold_panels";
/** On a mesh this view cloned rather than built: its geometry is the scene's, so closing must not free it. */
export const SHARED_GEOMETRY_KEY = "sharesSceneGeometry";

export interface FoldPanels {
  readonly root: THREE.Group;
  readonly upperPivot: THREE.Group;
  readonly lowerPivot: THREE.Group;
  readonly hidden: readonly THREE.Object3D[];
  readonly hardware: FoldHardware;
  /** Where the hinge line stands shut, and how far out it moves by the time the stack is parked. */
  readonly hingeRestZ: number;
  readonly hingeTravelZ: number;
}

/** Builds the two panels on `front` (a tagged front group) from its slab's box in the group's frame. */
export function attachFoldPanels(
  front: THREE.Object3D,
  slab: THREE.Box3,
  materials: KitMaterials,
): FoldPanels {
  const hidden = front.children.filter((child) => child.visible);
  const material = slabMaterialOf(front);
  const widthM = slab.max.x - slab.min.x;
  const thicknessM = slab.max.z - slab.min.z;
  const panelHeightM = (slab.max.y - slab.min.y - FOLD_JOINT_GAP_M) / 2;
  const midX = (slab.min.x + slab.max.x) / 2;

  const root = new THREE.Group();
  root.name = FOLD_PANELS_NAME;
  const upperPivot = new THREE.Group();
  upperPivot.position.set(midX, slab.max.y, slab.min.z);
  const lowerPivot = new THREE.Group();
  lowerPivot.position.set(0, -(panelHeightM + FOLD_JOINT_GAP_M), 0);
  upperPivot.add(
    foldPanel(widthM, panelHeightM, thicknessM, material, "fold_panel_upper"),
  );
  lowerPivot.add(
    foldPanel(widthM, panelHeightM, thicknessM, material, "fold_panel_lower"),
  );
  upperPivot.add(lowerPivot);
  root.add(upperPivot);
  const hardware = attachFoldHardware(
    { root, upperPivot },
    { slab, panelHeightM },
    materials,
  );

  // The bar rides on the lower panel, where the hand lifts it.
  const lowerPivotRest = new THREE.Vector3(
    midX,
    slab.max.y - panelHeightM - FOLD_JOINT_GAP_M,
    slab.min.z,
  );
  for (const handle of hidden.filter((child) => child.name === "handle")) {
    const copy = handle.clone();
    copy.traverse((node) => {
      node.userData[SHARED_GEOMETRY_KEY] = true;
    });
    copy.position.sub(lowerPivotRest);
    lowerPivot.add(copy);
  }

  for (const child of hidden) child.visible = false;
  front.add(root);
  return {
    root,
    upperPivot,
    lowerPivot,
    hidden,
    hardware,
    hingeRestZ: slab.min.z,
    hingeTravelZ: thicknessM,
  };
}

/** Folds the pair for `travel` (0 shut, 1 open). The lower panel turns back exactly as far as the upper turns up, which
 *  keeps it parallel to the carcass's front. */
export function poseFoldPanels(panels: FoldPanels, travel: number): void {
  const angle = travel * FOLD_UP_OPEN_ANGLE_RAD;
  panels.upperPivot.rotation.x = -angle;
  panels.lowerPivot.rotation.x = angle;
  panels.upperPivot.position.z =
    panels.hingeRestZ + panels.hingeTravelZ * travel;
  poseFoldHardware(panels.hardware, panels.upperPivot);
}

export function detachFoldPanels(panels: FoldPanels): void {
  panels.root.removeFromParent();
  panels.root.traverse((node) => {
    if (isMesh(node) && node.userData[SHARED_GEOMETRY_KEY] !== true)
      node.geometry.dispose();
  });
  for (const child of panels.hidden) child.visible = true;
}

function foldPanel(
  widthM: number,
  heightM: number,
  thicknessM: number,
  material: THREE.Material | THREE.Material[],
  name: string,
): THREE.Mesh {
  const panel = new THREE.Mesh(
    new THREE.BoxGeometry(widthM, heightM, thicknessM),
    material,
  );
  panel.name = name;
  panel.position.set(0, -heightM / 2, thicknessM / 2);
  panel.castShadow = true;
  panel.receiveShadow = true;
  return panel;
}

function slabMaterialOf(
  front: THREE.Object3D,
): THREE.Material | THREE.Material[] {
  const slab = front.children.find((child) => isFrontMesh(child));
  if (!slab || !isMesh(slab)) {
    throw new Error(
      `The fold-up front "${front.name}" has no front slab to fold`,
    );
  }
  return slab.material;
}
