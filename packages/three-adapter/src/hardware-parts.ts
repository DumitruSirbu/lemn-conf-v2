// The pieces the open-fronts view draws its cabinet hardware from (`front-hardware.ts`, `fold-up-hardware.ts`): plain
// blocks, a concealed hinge's leaf half, and a rod stretched between two points that move apart as a front opens.
// A view only: none of it is in the catalogue or priced, and the opener frees it on close.
import * as THREE from "three";

import type { KitMaterials } from "./kitchen-parts.js";

/** A concealed hinge's leaf half, as Blum's CLIP top: the round cover over its cup and the flange screwed to the leaf. */
const HINGE_FLANGE_SIZE_M: THREE.Vector3Tuple = [0.04, 0.05, 0.003];
const HINGE_CAP_RADIUS_M = 0.0125;
const HINGE_CAP_DEPTH_M = 0.004;
const CAP_SEGMENTS = 20;
const UP = new THREE.Vector3(0, 1, 0);

/** A block of hardware: `size` and `centre` in its parent's frame. */
export function hardwareBox(
  size: THREE.Vector3Tuple,
  material: THREE.Material,
  name: string,
  centre: THREE.Vector3Tuple,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
  mesh.name = name;
  mesh.position.set(...centre);
  mesh.castShadow = true;
  return mesh;
}

/** A hinge's leaf half on the back of a leaf, its face towards -z (into the carcass), centred on `centre`. */
export function hingeOnLeaf(
  materials: KitMaterials,
  centre: THREE.Vector3Tuple,
): THREE.Group {
  const hinge = new THREE.Group();
  hinge.name = "hinge_leaf_half";
  hinge.position.set(...centre);
  hinge.add(
    hardwareBox(HINGE_FLANGE_SIZE_M, materials.steel, "hinge_flange", [
      0,
      0,
      -HINGE_FLANGE_SIZE_M[2] / 2,
    ]),
  );
  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(
      HINGE_CAP_RADIUS_M,
      HINGE_CAP_RADIUS_M,
      HINGE_CAP_DEPTH_M,
      CAP_SEGMENTS,
    ),
    materials.steel,
  );
  cap.name = "hinge_cap";
  cap.rotation.x = Math.PI / 2;
  cap.position.z = -HINGE_FLANGE_SIZE_M[2] - HINGE_CAP_DEPTH_M / 2;
  hinge.add(cap);
  return hinge;
}

/** A rod of this cross-section, one metre long along y until `stretchBetween` sizes it. */
export function stretchableRod(
  section: readonly [number, number],
  material: THREE.Material,
  name: string,
): THREE.Mesh {
  return hardwareBox([section[0], 1, section[1]], material, name, [0, 0, 0]);
}

/** Lays a `stretchableRod` from `from` to `to`, both in its parent's frame. */
export function stretchBetween(
  rod: THREE.Object3D,
  from: THREE.Vector3,
  to: THREE.Vector3,
): void {
  const span = to.clone().sub(from);
  const length = span.length();
  rod.position.copy(from).addScaledVector(span, 0.5);
  rod.scale.y = Math.max(length, 1e-4);
  if (length > 0) rod.quaternion.setFromUnitVectors(UP, span.normalize());
}

/** Places `piece` part-way along the span from `from` to `to`, turned along it. */
export function placeAlong(
  piece: THREE.Object3D,
  span: { readonly from: THREE.Vector3; readonly to: THREE.Vector3 },
  share: number,
): void {
  const direction = span.to.clone().sub(span.from);
  piece.position.copy(span.from).addScaledVector(direction, share);
  if (direction.lengthSq() > 0) {
    piece.quaternion.setFromUnitVectors(UP, direction.normalize());
  }
}
