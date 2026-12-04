// The collision predicate: same-wall placement frames that overlap along the wall and in height (M15 plan §9, "Width
// growth never collides"). It is restated here and not imported from `validate-width-result.ts`, so that the harness
// also runs against trees older than that module's export of it.
import { worldAlongMm } from "./spans.mjs";

/** @typedef {import("../../src/void-engine.js").PlacementRecord} PlacementRecord */

/** Float noise from the millimetre to metre round trip: the same slack `validate-width-result.ts` uses to tell
 *  "touching" from "overlapping". */
const OVERLAP_EPSILON_M = 1e-6;

/**
 * Two centred spans overlap when the gap between their edges is positive by more than float noise.
 * @param {number} leftCentre
 * @param {number} leftSize
 * @param {number} rightCentre
 * @param {number} rightSize
 * @returns {boolean}
 */
function centredSpansOverlap(leftCentre, leftSize, rightCentre, rightSize) {
  const gap =
    Math.min(leftCentre + leftSize / 2, rightCentre + rightSize / 2) -
    Math.max(leftCentre - leftSize / 2, rightCentre - rightSize / 2);
  return gap > OVERLAP_EPSILON_M;
}

/**
 * The pairs of same-wall frames that overlap along the wall and in height, by the overlap predicate the command's
 * own guard uses (`validate-width-result.ts`: overlapping, not merely adjoining).
 * @param {readonly PlacementRecord[]} records
 * @returns {Set<string>}
 */
export function overlappingFramePairs(records) {
  /** @type {Set<string>} */
  const pairs = new Set();
  for (const [index, left] of records.entries()) {
    for (const right of records.slice(index + 1)) {
      if (left.wall === right.wall && framesOverlap(left, right)) {
        pairs.add([left.id, right.id].sort().join(" & "));
      }
    }
  }
  return pairs;
}

/**
 * @param {PlacementRecord} left
 * @param {PlacementRecord} right
 * @returns {boolean}
 */
function framesOverlap(left, right) {
  const alongLeftM = worldAlongMm(left.wall, left.frame) / 1000;
  const alongRightM = worldAlongMm(right.wall, right.frame) / 1000;
  return (
    centredSpansOverlap(alongLeftM, left.frame.w, alongRightM, right.frame.w) &&
    centredSpansOverlap(
      left.frame.y0 + left.frame.h / 2,
      left.frame.h,
      right.frame.y0 + right.frame.h / 2,
      right.frame.h,
    )
  );
}
