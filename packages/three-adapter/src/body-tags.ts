// Facts `scene-sync.ts` and the open-fronts view (`front-opener.ts`) write on a mounted body or front, so the modules
// that read them agree with the record instead of re-deriving it from geometry that an open front has moved. A leaf:
// writers and readers share these keys without importing each other.
import type * as THREE from "three";

const TOP_CABINET_KEY = "isTopCabinet";
const BODY_WIDTH_KEY = "bodyWidthM";
const HELD_OPEN_KEY = "isHeldOpen";

/** The domain's `isTopCabinet` answer for the body's record (ADR 0195 A3): a fold-up on it lifts in one piece. */
export function markTopCabinet(body: THREE.Object3D, isTop: boolean): void {
  body.userData[TOP_CABINET_KEY] = isTop;
}

/** `undefined` for a body no sync has mounted (a caller seating builders by hand). */
export function topCabinetTagOf(body: THREE.Object3D): boolean | undefined {
  const value: unknown = body.userData[TOP_CABINET_KEY];
  return typeof value === "boolean" ? value : undefined;
}

/** The record's width, centred on the body's origin, as its frame declares it. */
export function tagBodyWidth(body: THREE.Object3D, widthM: number): void {
  body.userData[BODY_WIDTH_KEY] = widthM;
}

export function bodyWidthOf(body: THREE.Object3D): number | undefined {
  const value: unknown = body.userData[BODY_WIDTH_KEY];
  return typeof value === "number" ? value : undefined;
}

/** Set while the open-fronts view holds a front away from its rest pose; cleared when it is back at rest. */
export function markHeldOpen(front: THREE.Object3D, isHeld: boolean): void {
  front.userData[HELD_OPEN_KEY] = isHeld;
}

export function isHeldOpen(front: THREE.Object3D): boolean {
  return front.userData[HELD_OPEN_KEY] === true;
}
