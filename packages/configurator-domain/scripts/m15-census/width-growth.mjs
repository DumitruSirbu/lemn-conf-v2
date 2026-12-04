// M15 plan §13 / G-Q5: of the `setWidth` growths of +50 mm the command accepts, how many leave two placement frames
// overlapping in a shared band that did not overlap before.
import { columnWidthChoices, setWidth } from "../../src/commands/set-width.ts";
import { derivePlacementRecords } from "../../src/void-engine.ts";
import { OCCURRED_AT, probeAt } from "./harness-context.mjs";
import { tally, worldAlongMm } from "./spans.mjs";

/** @typedef {import("../../src/void-engine.js").PlacementRecord} PlacementRecord */
/** @typedef {import("./extinde.mjs").DesignView} DesignView */
/** @typedef {import("./census-acc.mjs").CensusAccumulator} CensusAccumulator */

export const GROWTH_STEP_MM = 50;

/** Float noise from the millimetre to metre round trip: the same slack `validate-width-result.ts` uses to tell
 *  "touching" from "overlapping". Restated here, not imported, because that module exported its predicate only in
 *  W1, and this harness must also run against the tree before W1 (the baseline digest's commit). */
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

/**
 * Tries `record`'s +50 mm growth where it is a legal width, and counts the overlap it creates.
 * @param {DesignView} view
 * @param {PlacementRecord} record
 * @param {Set<string>} pairsBefore
 * @param {CensusAccumulator} acc
 * @param {string} where
 */
export function measureWidthGrowth(view, record, pairsBefore, acc, where) {
  const choices = columnWidthChoices({
    design: view.design,
    catalog: view.catalog,
    target: { kind: "placement", id: record.id },
  });
  const widthMm = (choices?.currentWidthMm ?? Number.NaN) + GROWTH_STEP_MM;
  if (!choices?.sizesMm.includes(widthMm)) {
    acc.growthNotOffered += 1;
    return;
  }
  acc.growthAttempted += 1;
  const result = probeAt(view.depthMm).use((probe) =>
    setWidth({
      design: view.design,
      catalog: view.catalog,
      columns: view.recorded,
      probe,
      target: { kind: "placement", id: record.id },
      widthMm,
      occurredAt: OCCURRED_AT,
    }),
  );
  if (!result.ok) {
    acc.growthRefused += 1;
    tally(acc.growthRefusedByCode, result.reason.code);
    return;
  }
  acc.growthAccepted += 1;
  const created = [
    ...overlappingFramePairs(
      derivePlacementRecords(result.design, view.catalog),
    ),
  ].filter((pair) => !pairsBefore.has(pair));
  if (created.length === 0) return;
  acc.growthOverlapping += 1;
  tally(acc.growthOverlappingByLabel, record.buildId);
  if (acc.growthOverlapExamples.length < 8) {
    acc.growthOverlapExamples.push(
      `${where} ${record.buildId} ${record.id} ${String(record.widthMm)}->${String(widthMm)}: ${created.join(", ")}`,
    );
  }
}
