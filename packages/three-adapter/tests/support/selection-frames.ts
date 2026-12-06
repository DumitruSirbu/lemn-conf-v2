// What a selection test hands the adapter: a record's frame, never a mounted mesh (DEVELOPMENT-SPEC §3.1).
import type {
  Frame,
  PlacementRecord,
  VoidRecord,
} from "@lemnaria/configurator-domain";
import * as THREE from "three";

import type { SelectionOutlineInput } from "../../src/selection-outline.js";
import { required } from "./required.js";

/** What a drawn body may extend past its record frame by: the worktop's 40 mm on top and its front overhang, and the
 *  carcass's 20 mm behind the wall plane. The frame is the carcass (DEVELOPMENT-SPEC §3.1). */
export const FRAME_TO_DRAWN_BODY_GAP_M = 0.08;

/** The input the stage builds for a selected placement: the record's own frame and wall. */
export function selectionOfPlacement(
  records: readonly PlacementRecord[],
  id: string,
): SelectionOutlineInput {
  const record = required(
    records.find((held) => held.id === id),
    `placement record ${id}`,
  );
  return { kind: "placement", frame: record.frame, wall: record.wall };
}

/** The input the stage builds for a selected void: the void record is its own frame. */
export function selectionOfVoid(opening: VoidRecord): SelectionOutlineInput {
  return { kind: "void", frame: opening, wall: opening.wall };
}

/** The room-space box of the frame's `w x h x d` volume, centred on its plan point at half its height and yawed by
 *  its `ry` (the placement `preview-outline.ts` and `void-mesh.ts` give it). */
export function worldBoxOfFrame(frame: Frame): THREE.Box3 {
  const box = new THREE.Box3(
    new THREE.Vector3(-frame.w / 2, -frame.h / 2, -frame.d / 2),
    new THREE.Vector3(frame.w / 2, frame.h / 2, frame.d / 2),
  );
  const placement = new THREE.Matrix4().compose(
    new THREE.Vector3(frame.x, frame.y0 + frame.h / 2, frame.z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, frame.ry, 0)),
    new THREE.Vector3(1, 1, 1),
  );
  return box.applyMatrix4(placement);
}
