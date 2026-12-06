// What marks the selected body or opening: four amber L-shaped corner marks standing just outside the front face of a
// body's record frame, or a dashed amber line on an opening's own box. Nothing is drawn on the body: no outline, no
// tint, no rim, so its doors, handles and finish read exactly as unselected (M16 plan §3.2). Each mark is anchored to
// the **frame**, never to the mounted mesh (DEVELOPMENT-SPEC §3.1: the frame is authoritative, `w` is the carcass), as
// `preview-outline.ts`'s box is, so a tap, a proud front or a handle cannot move it. Lines are `LineSegments2` because
// WebGL ignores `LineBasicMaterial.linewidth` on desktop, so a basic line is always 1 px wide.
import type { DesignWall, Frame } from "@lemnaria/configurator-domain";
import * as THREE from "three";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";

import type { SelectionKind } from "./picking.js";
import { isMesh, toMaterials } from "./three-guards.js";
import {
  NOOP_RAYCAST,
  VOID_DASH_SIZE_M,
  VOID_GAP_SIZE_M,
} from "./void-mesh.js";
import { tagWall } from "./wall-tag.js";

/** The name of the group `buildSelectionOutline` returns. A thumbnail capture hides every overlay by name, so the name
 *  is exported for it to read rather than copied. */
export const SELECTION_OUTLINE_NAME = "selection_outline";

/**
 * The one colour of every selection, whatever the finish (M16 plan §3.2, §3.3). The marks stand outside the body on
 * what surrounds it, so no front's colour lies under them and nothing chooses a colour from the finish. MDF's RAL
 * picker admits `#d97706` on a front; the top and bottom legs still stand on the worktop, the plinth, the floor or
 * the wall.
 */
export const SELECTION_HIGHLIGHT_COLOR = 0xd97706;

/** Screen-space pixels: `LineSegments2` draws camera-facing quads, so the width takes effect at any distance, unlike
 *  `linewidth` on an ordinary `LineBasicMaterial`, which ANGLE and every desktop OpenGL driver ignore. */
export const SELECTION_LINE_WIDTH_PX = 3;

/**
 * How far outside the front rectangle each mark's corner stands, so the mark lies on what surrounds the body and never
 * on its front. Millimetres, not pixels. Frame H draws a 600 mm base 128 px wide, about 4.7 mm to the pixel, with its
 * corner 4.5 px outside the rectangle: 21 mm, which is also well past the half of a `SELECTION_LINE_WIDTH_PX` line a
 * screen-space mark spans, so the line never straddles the edge until the body is under about 45 px wide.
 */
export const SELECTION_MARK_OFFSET_M = 0.02;

/**
 * A leg is this share of the frame's shorter side, clamped to [`SELECTION_MARK_LEG_MIN_M`,
 * `SELECTION_MARK_LEG_MAX_M`], and never more than `SELECTION_MARK_LEG_CEILING_FRACTION` of that side. Frame H's leg is
 * 14 px on that 128 px body, 66 mm or 0.11 of the side. The ceiling is below a half, so the two legs along one edge
 * never reach its midpoint however small the body: the edge midpoints are where a preview's dotted box paints and the
 * marks must not.
 */
export const SELECTION_MARK_LEG_FRACTION = 0.11;
export const SELECTION_MARK_LEG_MIN_M = 0.03;
export const SELECTION_MARK_LEG_MAX_M = 0.08;
export const SELECTION_MARK_LEG_CEILING_FRACTION = 0.4;

/** Pulls the void's dashes a hair toward the camera so an edge lying on a face of the slot's own box, or on the floor
 *  or a neighbour's coplanar front, wins the depth test instead of z-fighting it. Far too small to lift a dash past
 *  a neighbour's front that stands in front of it. */
const VOID_DASH_POLYGON_OFFSET = -1;

/** Above the room and the overflow wash (`OVERFLOW_MARK_RENDER_ORDER`), below `preview-outline.ts`'s dotted box
 *  (`PREVIEW_RENDER_ORDER`): the prediction is what the customer is asking about, and it overlaps the body it
 *  replaces. */
const SELECTION_RENDER_ORDER = 1001;

const CORNER_SIGNS: readonly (readonly [number, number])[] = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

export interface SelectionOutlineInput {
  readonly kind: SelectionKind;
  /** A placement record's `frame`, or the void record itself, which carries the same fields. */
  readonly frame: Frame;
  /** The wall the record stands on. The group is tagged with it, which is all `applyCutaway` reads to hide the
   *  selection of a cut-away run (ADR 0132): a frame-anchored mark has no mesh to inherit the tag from. */
  readonly wall: DesignWall;
}

export interface SelectionOutline {
  /** Add it to the room root (outside the picked subtrees), so it inherits the room's mirror (ADR 0129 D4). */
  readonly group: THREE.Group;
  /** A body's eight corner-mark segments, or a void's twelve dashed box edges. */
  readonly line: LineSegments2;
}

/**
 * Builds the selection of one body (four corner marks on its frame's front plane, depth test off so every corner shows
 * where a neighbour or the worktop covers it) or of one void (a dashed line on its own box, no marks, depth-tested so
 * a neighbour's front hides the dashes behind it). Nothing here is a raycast target (`NOOP_RAYCAST`, DEVELOPMENT-SPEC §6.1).
 */
export function buildSelectionOutline(
  input: SelectionOutlineInput,
): SelectionOutline {
  const { frame } = input;
  const isVoid = input.kind === "void";
  const geometry = isVoid ? voidBoxEdges(frame) : cornerMarks(frame);
  const line = new LineSegments2(
    geometry,
    isVoid ? voidDashMaterial() : cornerMarkMaterial(),
  );
  line.name = isVoid ? "selection_void_dashes" : "selection_corner_marks";
  line.renderOrder = SELECTION_RENDER_ORDER;
  line.computeLineDistances();
  line.raycast = NOOP_RAYCAST;

  const group = new THREE.Group();
  group.name = SELECTION_OUTLINE_NAME;
  tagWall(group, input.wall);
  group.position.set(frame.x, frame.y0 + frame.h / 2, frame.z);
  group.rotation.y = frame.ry;
  group.add(line);
  return { group, line };
}

/** Geometries and materials: a selection owns everything inside it, as `disposeVoidMesh` does. Detach it before
 *  calling. */
export function disposeSelectionOutline(outline: THREE.Object3D): void {
  outline.traverse((node) => {
    // `LineSegments2` is a `Mesh`.
    if (!isMesh(node)) return;
    node.geometry.dispose();
    for (const material of toMaterials(node.material)) material.dispose();
  });
}

/** One corner mark's leg, from the frame's shorter side by the rule `SELECTION_MARK_LEG_*` states. */
export function cornerMarkLegM(frame: Pick<Frame, "w" | "h">): number {
  const shorterSide = Math.min(frame.w, frame.h);
  const clamped = Math.min(
    Math.max(
      SELECTION_MARK_LEG_FRACTION * shorterSide,
      SELECTION_MARK_LEG_MIN_M,
    ),
    SELECTION_MARK_LEG_MAX_M,
  );
  return Math.min(clamped, SELECTION_MARK_LEG_CEILING_FRACTION * shorterSide);
}

/** Four L's, local to the frame's centre. Each corner stands `SELECTION_MARK_OFFSET_M` outside the front rectangle
 *  and its two legs run inward along the rectangle's edges, parallel to them (frame H, `M459.0 416.8 V402.8 H473.0`). */
function cornerMarks(frame: Frame): LineSegmentsGeometry {
  const leg = cornerMarkLegM(frame);
  const frontZ = frame.d / 2;
  const segments: number[] = [];
  for (const [signX, signY] of CORNER_SIGNS) {
    const cornerX = signX * (frame.w / 2 + SELECTION_MARK_OFFSET_M);
    const cornerY = signY * (frame.h / 2 + SELECTION_MARK_OFFSET_M);
    segments.push(
      ...legSegment([cornerX, cornerY, frontZ], [-signX * leg, 0]),
      ...legSegment([cornerX, cornerY, frontZ], [0, -signY * leg]),
    );
  }
  return new LineSegmentsGeometry().setPositions(segments);
}

/** One leg as two points, six numbers: from `corner` to `corner` moved by `runXY` in the front plane. */
function legSegment(
  corner: readonly [number, number, number],
  runXY: readonly [number, number],
): number[] {
  const [cornerX, cornerY, cornerZ] = corner;
  return [
    cornerX,
    cornerY,
    cornerZ,
    cornerX + runXY[0],
    cornerY + runXY[1],
    cornerZ,
  ];
}

/** The twelve edges of the void's own box, on its frame rather than inset like the blue dashes (`void-mesh.ts`
 *  insets those by `VOID_INSET_M` so they never overhang a neighbour). */
function voidBoxEdges(frame: Frame): LineSegmentsGeometry {
  const box = new THREE.BoxGeometry(frame.w, frame.h, frame.d);
  const edges = new THREE.EdgesGeometry(box);
  const geometry = new LineSegmentsGeometry().fromEdgesGeometry(edges);
  // Built only to be read: the line geometry copied the positions.
  box.dispose();
  edges.dispose();
  return geometry;
}

/** Every corner must show even where a neighbour, the worktop or the camera angle covers it. */
function cornerMarkMaterial(): LineMaterial {
  return selectionMaterial({ isDashed: false, isDepthTested: false });
}

/** Depth-tested: a dash behind a neighbouring front is hidden by it, as the blue dashes of an unselected void are. */
function voidDashMaterial(): LineMaterial {
  const material = selectionMaterial({ isDashed: true, isDepthTested: true });
  material.polygonOffset = true;
  material.polygonOffsetFactor = VOID_DASH_POLYGON_OFFSET;
  material.polygonOffsetUnits = VOID_DASH_POLYGON_OFFSET;
  return material;
}

function selectionMaterial(kind: {
  readonly isDashed: boolean;
  readonly isDepthTested: boolean;
}): LineMaterial {
  return new LineMaterial({
    color: SELECTION_HIGHLIGHT_COLOR,
    linewidth: SELECTION_LINE_WIDTH_PX,
    dashed: kind.isDashed,
    // A selected opening keeps the dash rhythm of an unselected one, in amber instead of blue: edges along the whole
    // box read "this empty slot", corners read "this cabinet".
    dashSize: VOID_DASH_SIZE_M,
    gapSize: VOID_GAP_SIZE_M,
    transparent: true,
    depthTest: kind.isDepthTested,
    depthWrite: false,
    // An interface colour is not part of the photograph: tone mapping would desaturate it.
    toneMapped: false,
    // `LineSegments2` builds its quads in screen space, but three flips `gl.frontFace` when `matrixWorld`'s determinant
    // is negative (`WebGLRenderer.js`), which would cull every segment under a mirrored root. Double-siding a
    // screen-space quad hides nothing; the ban on `DoubleSide` applies to body geometry only (ADR 0129 Amendment (a)).
    side: THREE.DoubleSide,
  });
}
