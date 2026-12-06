// Where an action would leave its bodies: a dotted box per predicted frame, drawn before a click and for a moment
// after one. Each box comes from the record's own frame (DEVELOPMENT-SPEC §3.1: the opening, by carcass width), never
// from a mounted mesh, so a push-to-open handle or a proud front cannot inflate it, and the box exists for a body that
// is not mounted yet. Nothing here is a raycast target (§6.1: void outlines once stole clicks).
import type { Frame } from "@lemnaria/configurator-domain";
import * as THREE from "three";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";

import { SELECTION_HIGHLIGHT_COLOR } from "./selection-outline.js";
import { isMesh, toMaterials } from "./three-guards.js";
import { NOOP_RAYCAST } from "./void-mesh.js";

/** The name of the group `buildPreviewOutline` returns. A thumbnail capture hides every overlay by name, so the name is
 *  exported for it to read rather than copied. */
export const PREVIEW_OUTLINE_NAME = "position_preview_outline";

/** The selection's amber, deliberately: one hue for "this" and "where it would go", told apart by form (four corner
 *  marks against a dotted box along every edge) and not by colour. A void's unselected blue stays distinct. */
export const PREVIEW_OUTLINE_COLOR = SELECTION_HIGHLIGHT_COLOR;

/** Screen-space pixels, as the selection outline's are: `LineSegments2` quads, since `linewidth` is ignored on
 *  desktop GL. */
export const PREVIEW_OUTLINE_WIDTH_PX = 2.5;

/** The mockups' 7:5 dash rhythm, in metres. */
const DASH_SIZE_M = 0.035;
const GAP_SIZE_M = 0.025;

/** Above the selection's corner marks (`SELECTION_RENDER_ORDER`): the prediction is what the customer is asking
 *  about, and it overlaps the body it replaces. */
const PREVIEW_RENDER_ORDER = 1002;

/** All the outline reads of a placement: the frame, which is authoritative for occupancy. */
export interface PreviewTarget {
  readonly frame: Frame;
}

export interface PreviewOutline {
  /** One child per target, in order. Add it to the room root (outside the picked subtrees), so it inherits the
   *  room's mirror (ADR 0129 D4) and no raycast over the bodies can reach it. */
  readonly group: THREE.Group;
}

/** A dotted box at each target's frame: `w x h x d`, centred on the frame's plan point at half its height, yawed by
 *  the frame's own `ry` (the same placement `void-mesh.ts` gives a void). */
export function buildPreviewOutline(
  targets: readonly PreviewTarget[],
): PreviewOutline {
  const group = new THREE.Group();
  group.name = PREVIEW_OUTLINE_NAME;
  for (const { frame } of targets) group.add(buildFrameBox(frame));
  return { group };
}

/** Geometries and materials: the outline owns everything inside it. Detach it before calling. */
export function disposePreviewOutline(outline: THREE.Object3D): void {
  outline.traverse((node) => {
    // `LineSegments2` is a `Mesh`.
    if (!isMesh(node)) return;
    node.geometry.dispose();
    for (const material of toMaterials(node.material)) material.dispose();
  });
}

function buildFrameBox(frame: Frame): LineSegments2 {
  const box = new THREE.BoxGeometry(frame.w, frame.h, frame.d);
  const edges = new THREE.EdgesGeometry(box);
  const geometry = new LineSegmentsGeometry().fromEdgesGeometry(edges);
  // Built only to be read: the line geometry copied the positions.
  box.dispose();
  edges.dispose();

  const line = new LineSegments2(geometry, dottedMaterial());
  line.name = "position_preview_box";
  line.renderOrder = PREVIEW_RENDER_ORDER;
  line.computeLineDistances();
  line.raycast = NOOP_RAYCAST;
  line.position.set(frame.x, frame.y0 + frame.h / 2, frame.z);
  line.rotation.y = frame.ry;
  return line;
}

function dottedMaterial(): LineMaterial {
  return new LineMaterial({
    color: PREVIEW_OUTLINE_COLOR,
    linewidth: PREVIEW_OUTLINE_WIDTH_PX,
    dashed: true,
    dashSize: DASH_SIZE_M,
    gapSize: GAP_SIZE_M,
    transparent: true,
    // Drawn over the body it would replace, which would otherwise hide most of it.
    depthTest: false,
    depthWrite: false,
    // An interface colour is not part of the photograph (`selection-outline.ts`).
    toneMapped: false,
    // Screen-space quads under a mirrored root would be culled by a flipped front face (`selection-outline.ts`).
    side: THREE.DoubleSide,
  });
}
