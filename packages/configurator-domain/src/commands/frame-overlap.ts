// Whether two placement frames occupy the same space: along their wall and in height, by more than float noise.
// Shared by the width guard (ADR 0192) and the move's hood check (ADR 0191 decision 3), which ask the same question
// of different pairs.
import type { PlacementRecord } from "../void-engine.js";
import { alongWallM } from "./along-wall.js";

/** Float noise from the millimetre↔metre round trip, for the one comparison that must distinguish
 *  "these two runs touch" from "this opening lies over that body". Touching is not overlapping. */
export const OVERLAP_EPSILON_M = 1e-6;

/** Whether two frames on one wall share a stretch of it and a stretch of height. The caller has matched the walls. */
export function framesOverlap(
  left: PlacementRecord,
  right: PlacementRecord,
): boolean {
  return (
    centredSpansOverlap(
      alongWallM(left.wall, left.frame),
      left.frame.w,
      alongWallM(right.wall, right.frame),
      right.frame.w,
    ) && verticalExtentOverlaps(left.frame, right.frame)
  );
}

/** A height band: `y0` is its underside and `h` its height, as a frame and a frozen region both read. */
export interface VerticalExtent {
  readonly y0: number;
  readonly h: number;
}

export function verticalExtentOverlaps(
  left: VerticalExtent,
  right: VerticalExtent,
): boolean {
  return centredSpansOverlap(
    left.y0 + left.h / 2,
    left.h,
    right.y0 + right.h / 2,
    right.h,
  );
}

/** Two centred spans overlap when the gap between their edges is positive by more than float noise. */
export function centredSpansOverlap(
  leftCentre: number,
  leftSize: number,
  rightCentre: number,
  rightSize: number,
): boolean {
  const gap =
    Math.min(leftCentre + leftSize / 2, rightCentre + rightSize / 2) -
    Math.max(leftCentre - leftSize / 2, rightCentre - rightSize / 2);
  return gap > OVERLAP_EPSILON_M;
}
