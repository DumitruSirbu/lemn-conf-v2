// The open-fronts view: the scene opens a cabinet's doors and drawers so the customer can see inside it.
//
// It is a view of the scene, never a change to the design. Nothing here is saved, priced or measured: the body
// probe builds its own bodies (`measure-built-body.ts`), the selection outline is drawn from the record's frame, and
// the mechanism counts come from the catalogue (`hardware-mechanisms.ts`). Each front moves by the motion its builder
// tagged it with (`front-opening-kind.ts`) — a leaf swings on its hinge edge, a drawer runs out, a lift-up flap
// rises, a dishwasher door drops — and how it moves follows the kitchen's hardware: a push-to-open front first pops
// out of its latch, and a damped (soft-close) hinge or runner slows down before it shuts.
//
// A carcass is built as one solid box (`carcass_shell`), so a body that opens is hollowed while it is open: the
// shell and the dark liner behind the fronts are hidden, and side, top and bottom boards (plus shelves, or a box
// behind each drawer front) stand in their place. Everything added is removed and freed when the body has closed
// again; a body the scene rebuilds while open is disposed with its tree (`disposeSolidBody`).
import * as THREE from "three";

import { isFrontMesh } from "./finishes.js";
import { frontOpeningOf, type FrontOpeningKind } from "./front-opening-kind.js";
import type { Kit } from "./kitchen-parts.js";
import { isMesh } from "./three-guards.js";

/** How the kitchen's hardware moves a front: the one input the hardware class gives the scene. */
export interface FrontMotion {
  /** Hinges and runners with a damper (soft-close): the closing front slows before it meets the carcass. */
  readonly isDamped: boolean;
}

export const UNDAMPED_FRONT_MOTION: FrontMotion = { isDamped: false };

export interface FrontOpenerInput {
  readonly kit: Kit;
  /** The `solids` group whose children carry `userData.placementId` (`scene-sync.ts`). */
  readonly solidsRoot: THREE.Object3D;
}

export interface FrontOpener {
  /** Opens the bodies whose placement id is in `openIds` and closes every other body, animated by `step`. */
  setOpen(openIds: ReadonlySet<string>, motion: FrontMotion): void;
  /** Re-applies the last request after the bodies were re-mounted: a rebuilt body that should be open is shown open at
   *  once, with no animation, since it was open before it was rebuilt. */
  resync(): void;
  /** Advances every moving front by `deltaSeconds`. True while anything is still moving, so the caller draws again. */
  step(deltaSeconds: number): boolean;
  /** Closes everything at once and removes every board this view added. */
  dispose(): void;
}

/** How far a hinged leaf swings: a little past square, as a 110° hinge is usually fitted and stopped. */
export const HINGE_OPEN_ANGLE_RAD = THREE.MathUtils.degToRad(95);
/** How far a lift-up flap rises past horizontal. */
export const LIFT_OPEN_ANGLE_RAD = THREE.MathUtils.degToRad(100);
/** How far a dishwasher's decor door drops: short of flat, where its stay stops it. */
export const DROP_OPEN_ANGLE_RAD = THREE.MathUtils.degToRad(80);
/** How much of the carcass depth the top drawer of a stack runs out on a full-extension runner. */
export const DRAWER_TRAVEL_SHARE = 0.75;
/** Each drawer below the top one runs out this much less of the top one's travel, so a stack opens as a cascade and
 *  every drawer's box shows rather than hiding under the one above it. */
export const DRAWER_CASCADE_STEP = 0.22;
const DRAWER_MIN_TRAVEL_SHARE = 0.3;
/** How far a push-to-open latch throws a front before the hand takes over. */
export const PUSH_POP_M = 0.008;

const OPEN_SECONDS = 0.6;
const CLOSE_SECONDS = 0.45;
const DAMPED_CLOSE_SECONDS = 0.7;
/** The share of the closing travel a damper slows, and the slowest it lets the front go there. */
const DAMPER_ZONE = 0.25;
const DAMPER_MIN_SPEED = 0.18;
/** The share of a push-to-open front's travel spent popping out of the latch. */
const PUSH_POP_SHARE = 0.15;

const BOARD_M = 0.016;
const DRAWER_BOARD_M = 0.012;
/** The depth used when a body has no solid shell to read one from. */
const FALLBACK_CARCASS_DEPTH_M = 0.5;

const PLACEMENT_ID_KEY = "placementId";
const SHELL_MESH_NAME = "carcass_shell";
const LINER_MESH_NAME = "front_liner";
const INTERIOR_GROUP_NAME = "open_interior";
const DRAWER_BOX_NAME = "open_drawer_box";

interface FrontState {
  readonly group: THREE.Object3D;
  readonly body: THREE.Object3D;
  readonly kind: FrontOpeningKind;
  readonly restPosition: THREE.Vector3;
  readonly restQuaternion: THREE.Quaternion;
  /** The slab's box in the front group's own frame. */
  readonly slab: THREE.Box3;
  progress: number;
  target: number;
  isPush: boolean;
  drawerBox: THREE.Object3D | null;
  /** For a drawer: 0 for the top drawer of its body, 1 for the one under it, and so on. */
  drawerRank: number;
}

interface BodyState {
  readonly hidden: THREE.Object3D[];
  readonly interior: THREE.Group[];
}

export function createFrontOpener(input: FrontOpenerInput): FrontOpener {
  const { kit, solidsRoot } = input;
  const fronts = new Map<THREE.Object3D, FrontState>();
  const bodies = new Map<THREE.Object3D, BodyState>();
  let requested: ReadonlySet<string> = new Set();
  let motion: FrontMotion = UNDAMPED_FRONT_MOTION;

  const apply = (snapNewlyOpened: boolean) => {
    forgetDetached();
    for (const body of solidsRoot.children) {
      const placementId = body.userData[PLACEMENT_ID_KEY] as string | undefined;
      if (placementId === undefined) continue;
      const shouldOpen = requested.has(placementId);
      const bodyFronts = frontGroupsOf(body);
      if (bodyFronts.length === 0) continue;
      for (const group of bodyFronts) {
        let state = fronts.get(group);
        if (!state) {
          if (!shouldOpen) continue;
          state = createFrontState(group, body);
          fronts.set(group, state);
          if (snapNewlyOpened) state.progress = 1;
        }
        state.target = shouldOpen ? 1 : 0;
        if (shouldOpen) state.isPush = !hasVisibleHandle(group);
      }
      if (shouldOpen && !bodies.has(body)) {
        bodies.set(body, hollowBody(body, kit));
      }
      if (shouldOpen) {
        for (const group of bodyFronts) {
          const state = fronts.get(group);
          if (state && state.kind === "drawer" && !state.drawerBox) {
            state.drawerBox = addDrawerBox(state, carcassDepthOf(body), kit);
          }
          if (state) pose(state);
        }
      }
    }
  };

  /** Bodies the scene removed (a resize, a swap, a finish change re-mounts them) are no longer ours to restore: their
   *  trees, with the boards added to them, were disposed by `disposeSolidBody`. */
  const forgetDetached = () => {
    for (const [group, state] of fronts) {
      if (!isUnder(state.body, solidsRoot)) fronts.delete(group);
    }
    for (const body of bodies.keys()) {
      if (!isUnder(body, solidsRoot)) bodies.delete(body);
    }
  };

  const closeBodyIfShut = (body: THREE.Object3D) => {
    for (const state of fronts.values()) {
      if (state.body === body) return;
    }
    const hollowed = bodies.get(body);
    if (!hollowed) return;
    restoreBody(hollowed);
    bodies.delete(body);
  };

  return {
    setOpen(openIds, nextMotion) {
      requested = new Set(openIds);
      motion = nextMotion;
      apply(false);
    },
    resync() {
      apply(true);
    },
    step(deltaSeconds) {
      forgetDetached();
      let isMoving = false;
      const shut = new Set<THREE.Object3D>();
      for (const [group, state] of fronts) {
        if (state.progress !== state.target) {
          advance(state, deltaSeconds, motion);
          pose(state);
        }
        if (state.progress !== state.target) {
          isMoving = true;
          continue;
        }
        if (state.target === 0) {
          removeDrawerBox(state);
          fronts.delete(group);
          shut.add(state.body);
        }
      }
      for (const body of shut) closeBodyIfShut(body);
      return isMoving;
    },
    dispose() {
      for (const state of fronts.values()) {
        state.progress = 0;
        state.target = 0;
        pose(state);
        removeDrawerBox(state);
      }
      fronts.clear();
      for (const hollowed of bodies.values()) restoreBody(hollowed);
      bodies.clear();
      requested = new Set();
    },
  };
}

/** Every tagged front in a body, wherever its builder nested it. */
export function frontGroupsOf(body: THREE.Object3D): THREE.Object3D[] {
  const found: THREE.Object3D[] = [];
  body.traverse((node) => {
    if (frontOpeningOf(node) !== undefined) found.push(node);
  });
  return found;
}

function createFrontState(
  group: THREE.Object3D,
  body: THREE.Object3D,
): FrontState {
  const kind = frontOpeningOf(group) ?? "hinge-left";
  return {
    group,
    body,
    kind,
    restPosition: group.position.clone(),
    restQuaternion: group.quaternion.clone(),
    slab: slabBoxOf(group),
    progress: 0,
    target: 0,
    isPush: false,
    drawerBox: null,
    drawerRank: kind === "drawer" ? drawerRankOf(group, body) : 0,
  };
}

/** How many of the body's drawers stand above this one (by their seat), so the top drawer is rank 0. */
function drawerRankOf(group: THREE.Object3D, body: THREE.Object3D): number {
  return frontGroupsOf(body).filter(
    (other) =>
      other !== group &&
      frontOpeningOf(other) === "drawer" &&
      other.position.y > group.position.y,
  ).length;
}

/** The share of the carcass depth a drawer of this rank runs out. */
export function drawerTravelShare(rank: number): number {
  return Math.max(
    DRAWER_MIN_TRAVEL_SHARE,
    DRAWER_TRAVEL_SHARE * (1 - DRAWER_CASCADE_STEP * rank),
  );
}

/** The front slab's box in its group's frame: the box a hinge edge, a lift edge or a drawer's back is read from. */
function slabBoxOf(group: THREE.Object3D): THREE.Box3 {
  const slab = group.children.find((child) => isFrontMesh(child));
  const box = new THREE.Box3();
  if (!slab || !isMesh(slab)) return box.setFromObject(group);
  const geometry = slab.geometry;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  box.copy(geometry.boundingBox ?? new THREE.Box3());
  box.translate(slab.position);
  return box;
}

/** A push-to-open front has its bar hidden (§6.5) or none built: it opens from its latch, not from a pull. */
function hasVisibleHandle(group: THREE.Object3D): boolean {
  let isVisible = false;
  for (const child of group.children) {
    if (child.name !== "handle") continue;
    child.traverse((part) => {
      if (isMesh(part) && part.visible) isVisible = true;
    });
  }
  return isVisible;
}

function advance(
  state: FrontState,
  deltaSeconds: number,
  motion: FrontMotion,
): void {
  const isOpening = state.target > state.progress;
  if (isOpening) {
    state.progress = Math.min(
      state.target,
      state.progress + deltaSeconds / OPEN_SECONDS,
    );
    return;
  }
  const seconds = motion.isDamped ? DAMPED_CLOSE_SECONDS : CLOSE_SECONDS;
  // The damper takes over for the last stretch: the front slows to a creep rather than slamming shut.
  const speed =
    motion.isDamped && state.progress < DAMPER_ZONE
      ? Math.max(DAMPER_MIN_SPEED, state.progress / DAMPER_ZONE)
      : 1;
  state.progress = Math.max(
    state.target,
    state.progress - (deltaSeconds / seconds) * speed,
  );
}

const scratchAxis = new THREE.Vector3();
const scratchPivot = new THREE.Vector3();
const scratchOffset = new THREE.Vector3();
const scratchTurn = new THREE.Quaternion();

/** Places the front for its progress: the latch pop (push-to-open) first, then the swing, run or rise. */
function pose(state: FrontState): void {
  const { group, restPosition, restQuaternion, slab } = state;
  const p = state.progress;
  const popShare = state.isPush ? PUSH_POP_SHARE : 0;
  const pop = popShare > 0 ? smoothstep(Math.min(1, p / popShare)) : 0;
  const travel = easeInOutCubic(
    clamp01(popShare > 0 ? (p - popShare) / (1 - popShare) : p),
  );

  group.quaternion.copy(restQuaternion);
  group.position.copy(restPosition);
  // The pop is straight out of the carcass, along the front's own outward normal.
  if (pop > 0) {
    scratchOffset.set(0, 0, pop * PUSH_POP_M).applyQuaternion(restQuaternion);
    group.position.add(scratchOffset);
  }
  if (travel === 0) return;

  if (state.kind === "drawer") {
    const run =
      travel * drawerTravelShare(state.drawerRank) * carcassDepthOf(state.body);
    scratchOffset.set(0, 0, run).applyQuaternion(restQuaternion);
    group.position.add(scratchOffset);
    return;
  }

  // A rotation about an edge of the slab: pivot and axis in the slab's frame, turned into the parent's.
  const { axis, pivot, angle } = hingeOf(state.kind, slab, travel);
  scratchAxis.copy(axis).applyQuaternion(restQuaternion);
  scratchTurn.setFromAxisAngle(scratchAxis, angle);
  scratchPivot.copy(pivot).applyQuaternion(restQuaternion).add(group.position);
  group.quaternion.premultiply(scratchTurn);
  scratchOffset.copy(pivot).applyQuaternion(group.quaternion);
  group.position.copy(scratchPivot).sub(scratchOffset);
}

const Y_AXIS = new THREE.Vector3(0, 1, 0);
const X_AXIS = new THREE.Vector3(1, 0, 0);

/** The edge each motion turns about, on the slab's back face, and the signed angle that swings it towards the room
 *  (+z is out of the carcass). */
function hingeOf(
  kind: Exclude<FrontOpeningKind, "drawer">,
  slab: THREE.Box3,
  travel: number,
): { axis: THREE.Vector3; pivot: THREE.Vector3; angle: number } {
  const back = slab.min.z;
  const midY = (slab.min.y + slab.max.y) / 2;
  const midX = (slab.min.x + slab.max.x) / 2;
  switch (kind) {
    case "hinge-left":
      return {
        axis: Y_AXIS,
        pivot: new THREE.Vector3(slab.min.x, midY, back),
        angle: -travel * HINGE_OPEN_ANGLE_RAD,
      };
    case "hinge-right":
      return {
        axis: Y_AXIS,
        pivot: new THREE.Vector3(slab.max.x, midY, back),
        angle: travel * HINGE_OPEN_ANGLE_RAD,
      };
    case "lift":
      return {
        axis: X_AXIS,
        pivot: new THREE.Vector3(midX, slab.max.y, back),
        angle: -travel * LIFT_OPEN_ANGLE_RAD,
      };
    case "drop":
      return {
        axis: X_AXIS,
        pivot: new THREE.Vector3(midX, slab.min.y, back),
        angle: travel * DROP_OPEN_ANGLE_RAD,
      };
  }
}

/** The local boxes of a body's solid shells, each in its own parent's frame. */
function shellsOf(
  body: THREE.Object3D,
): { mesh: THREE.Mesh; box: THREE.Box3 }[] {
  const shells: { mesh: THREE.Mesh; box: THREE.Box3 }[] = [];
  body.traverse((node) => {
    if (!isMesh(node) || node.name !== SHELL_MESH_NAME) return;
    const geometry = node.geometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const box = (geometry.boundingBox ?? new THREE.Box3()).clone();
    box.min.multiply(node.scale);
    box.max.multiply(node.scale);
    box.translate(node.position);
    shells.push({ mesh: node, box });
  });
  return shells;
}

function carcassDepthOf(body: THREE.Object3D): number {
  let depth = 0;
  for (const { box } of shellsOf(body)) {
    depth = Math.max(depth, box.max.z - box.min.z);
  }
  return depth > 0 ? depth : FALLBACK_CARCASS_DEPTH_M;
}

/** Hides the solid shell and the liner and builds the open carcass in their place. Shelves only in a body with no
 *  drawers: a drawer stack is boxes, not shelves. */
function hollowBody(body: THREE.Object3D, kit: Kit): BodyState {
  const hidden: THREE.Object3D[] = [];
  const interior: THREE.Group[] = [];
  const hasDrawers = frontGroupsOf(body).some(
    (group) => frontOpeningOf(group) === "drawer",
  );

  body.traverse((node) => {
    if (isMesh(node) && node.name === LINER_MESH_NAME && node.visible) {
      hidden.push(node);
    }
  });

  for (const { mesh, box } of shellsOf(body)) {
    if (!mesh.visible || !mesh.parent) continue;
    const material = Array.isArray(mesh.material)
      ? (mesh.material[0] ?? kit.M.carcass)
      : mesh.material;
    const group = new THREE.Group();
    group.name = INTERIOR_GROUP_NAME;
    const w = box.max.x - box.min.x;
    const h = box.max.y - box.min.y;
    const d = box.max.z - box.min.z;
    const cx = (box.min.x + box.max.x) / 2;
    const cz = (box.min.z + box.max.z) / 2;
    const board = (
      bw: number,
      bh: number,
      bd: number,
      x: number,
      y: number,
      z: number,
      boardMaterial: THREE.Material,
      name: string,
    ) => {
      const piece = new THREE.Mesh(
        new THREE.BoxGeometry(bw, bh, bd),
        boardMaterial,
      );
      piece.name = name;
      piece.position.set(x, y, z);
      piece.castShadow = mesh.castShadow;
      piece.receiveShadow = true;
      group.add(piece);
    };
    board(
      BOARD_M,
      h,
      d,
      box.min.x + BOARD_M / 2,
      box.min.y + h / 2,
      cz,
      material,
      "interior_side",
    );
    board(
      BOARD_M,
      h,
      d,
      box.max.x - BOARD_M / 2,
      box.min.y + h / 2,
      cz,
      material,
      "interior_side",
    );
    board(
      w,
      BOARD_M,
      d,
      cx,
      box.min.y + BOARD_M / 2,
      cz,
      material,
      "interior_bottom",
    );
    board(
      w,
      BOARD_M,
      d,
      cx,
      box.max.y - BOARD_M / 2,
      cz,
      material,
      "interior_top",
    );
    // A back of its own, in the interior board: not every builder lines its shell with `carcass_back`.
    board(
      w - 2 * BOARD_M,
      h - 2 * BOARD_M,
      0.004,
      cx,
      box.min.y + h / 2,
      box.min.z + 0.002,
      kit.M.interior,
      "interior_back",
    );
    if (!hasDrawers) {
      const shelfDepth = d - 0.04;
      const shelfZ = box.min.z + 0.004 + shelfDepth / 2;
      for (const y of shelfHeightsFor(box.min.y, h)) {
        board(
          w - 2 * BOARD_M - 0.002,
          BOARD_M,
          shelfDepth,
          cx,
          y,
          shelfZ,
          kit.M.interior,
          "interior_shelf",
        );
      }
    }
    mesh.parent.add(group);
    interior.push(group);
    hidden.push(mesh);
  }

  for (const node of hidden) node.visible = false;
  return { hidden, interior };
}

/** One shelf in a base or wall carcass, one every ~380 mm in a tall one; none in a box too short to need one. */
export function shelfHeightsFor(bottomY: number, heightM: number): number[] {
  if (heightM < 0.45) return [];
  const count = heightM < 1 ? 1 : Math.floor(heightM / 0.38);
  const pitch = heightM / (count + 1);
  return Array.from({ length: count }, (_, i) => bottomY + pitch * (i + 1));
}

function restoreBody(state: BodyState): void {
  for (const node of state.hidden) node.visible = true;
  for (const group of state.interior) {
    group.removeFromParent();
    disposeBoards(group);
  }
}

/** A drawer's box, hung behind its front so it runs out with it. */
function addDrawerBox(
  state: FrontState,
  carcassDepth: number,
  kit: Kit,
): THREE.Object3D {
  const { slab } = state;
  const w = slab.max.x - slab.min.x;
  const h = slab.max.y - slab.min.y;
  const depth = Math.max(0.2, carcassDepth - 0.05);
  const boxW = Math.max(0.1, w - 0.05);
  const boxH = Math.min(h - 0.04, Math.max(0.08, h * 0.6));
  const bottomY = slab.min.y + 0.025;
  const back = slab.min.z;
  const cx = (slab.min.x + slab.max.x) / 2;
  const group = new THREE.Group();
  group.name = DRAWER_BOX_NAME;
  const part = (
    bw: number,
    bh: number,
    bd: number,
    x: number,
    y: number,
    z: number,
  ) => {
    const piece = new THREE.Mesh(
      new THREE.BoxGeometry(bw, bh, bd),
      kit.M.interior,
    );
    piece.name = "drawer_box_board";
    piece.position.set(x, y, z);
    piece.receiveShadow = true;
    group.add(piece);
  };
  const midZ = back - depth / 2;
  part(
    DRAWER_BOARD_M,
    boxH,
    depth,
    cx - boxW / 2 + DRAWER_BOARD_M / 2,
    bottomY + boxH / 2,
    midZ,
  );
  part(
    DRAWER_BOARD_M,
    boxH,
    depth,
    cx + boxW / 2 - DRAWER_BOARD_M / 2,
    bottomY + boxH / 2,
    midZ,
  );
  part(
    boxW,
    boxH,
    DRAWER_BOARD_M,
    cx,
    bottomY + boxH / 2,
    back - depth + DRAWER_BOARD_M / 2,
  );
  part(boxW, DRAWER_BOARD_M, depth, cx, bottomY + DRAWER_BOARD_M / 2, midZ);
  state.group.add(group);
  return group;
}

function removeDrawerBox(state: FrontState): void {
  if (!state.drawerBox) return;
  state.drawerBox.removeFromParent();
  disposeBoards(state.drawerBox);
  state.drawerBox = null;
}

/** Frees the geometry this view made. Materials are the kit's, shared, and stay. */
function disposeBoards(root: THREE.Object3D): void {
  root.traverse((node) => {
    if (isMesh(node)) node.geometry.dispose();
  });
}

function isUnder(node: THREE.Object3D, root: THREE.Object3D): boolean {
  for (
    let current: THREE.Object3D | null = node;
    current;
    current = current.parent
  ) {
    if (current === root) return true;
  }
  return false;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function smoothstep(value: number): number {
  const t = clamp01(value);
  return t * t * (3 - 2 * t);
}

function easeInOutCubic(value: number): number {
  const t = clamp01(value);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}
