// Which side an integrated fridge's doors hinge on (ADR 0195 A6): the side nearer its wall's end, so the door swings
// towards the end and the fridge opens onto the kitchen; the bar stands on the edge away from the hinge.
//
// Decided over the mounted scene, not at build: a neighbour moving changes the wall's end without the fridge's own
// record changing. `scene-sync.ts` runs it after every sync, and the open-fronts view once a fridge it held open is
// shut again — a door held open keeps its side until then, so its bar never lands on its hinge edge mid-swing.
import * as THREE from "three";

import { bodyWidthOf, isHeldOpen } from "./body-tags.js";
import { frontOpeningOf, markFrontOpening } from "./front-opening-kind.js";
import { FRIDGE_APPLIANCE_MESH_NAME } from "./kitchen-parts.js";
import { wallOf } from "./wall-tag.js";

const HANDLE_NAME = "handle";

type HingeSide = "hinge-left" | "hinge-right";

export function isFridgeHousing(body: THREE.Object3D): boolean {
  return body.getObjectByName(FRIDGE_APPLIANCE_MESH_NAME) !== undefined;
}

/** Hinges every door of a fridge housing — the fridge's, the freezer's and the top box's flap, so the column opens one
 *  way — on its wall-end side, and moves their bars to the other edge. Idempotent. */
export function orientFridgeDoors(solidsRoot: THREE.Object3D): void {
  solidsRoot.updateMatrixWorld(true);
  for (const mounted of solidsRoot.children) {
    if (!isFridgeHousing(mounted)) continue;
    const side = hingeSideAtWallEnd(mounted, solidsRoot);
    for (const door of fridgeDoorsOf(mounted)) {
      if (!isHeldOpen(door)) hingeDoorOn(door, side);
    }
  }
}

function fridgeDoorsOf(body: THREE.Object3D): THREE.Object3D[] {
  const doors: THREE.Object3D[] = [];
  body.traverse((node) => {
    const kind = frontOpeningOf(node);
    if (kind === "hinge-left" || kind === "hinge-right") doors.push(node);
  });
  return doors;
}

/** Which side of the run's middle the fridge stands on, along its own width axis (+x is the right of a person facing
 *  it). A fridge on no wall, or alone on it, keeps the right. Each body counts as its declared width about its origin,
 *  so a neighbour's open door never moves the run. */
function hingeSideAtWallEnd(
  body: THREE.Object3D,
  solidsRoot: THREE.Object3D,
): HingeSide {
  const wall = wallOf(body);
  if (wall === undefined) return "hinge-right";
  const toBody = body.matrixWorld.clone().invert();
  let runMin = Infinity;
  let runMax = -Infinity;
  for (const other of solidsRoot.children) {
    if (wallOf(other) !== wall) continue;
    const [min, max] = widthSpanIn(other, toBody);
    runMin = Math.min(runMin, min);
    runMax = Math.max(runMax, max);
  }
  return (runMin + runMax) / 2 <= 0 ? "hinge-right" : "hinge-left";
}

/** The body's declared width about its origin, along the fridge's x; a body no sync tagged counts as its box. */
function widthSpanIn(
  body: THREE.Object3D,
  toFridge: THREE.Matrix4,
): [number, number] {
  const width = bodyWidthOf(body);
  if (width === undefined) {
    const box = new THREE.Box3().setFromObject(body).applyMatrix4(toFridge);
    return [box.min.x, box.max.x];
  }
  const origin = new THREE.Vector3().applyMatrix4(body.matrixWorld);
  const x = origin.applyMatrix4(toFridge).x;
  return [x - width / 2, x + width / 2];
}

/** Re-tags the door and, when its side changes, mirrors its bars about the slab's middle (the door group's origin). */
function hingeDoorOn(door: THREE.Object3D, side: HingeSide): void {
  if (frontOpeningOf(door) === side) return;
  markFrontOpening(door, side);
  for (const child of door.children) {
    if (child.name === HANDLE_NAME) child.position.x = -child.position.x;
  }
}
