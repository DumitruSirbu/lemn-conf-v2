// The facts a rebuilt column is checked against before the resize is accepted: no opening may
// have appeared where a body physically stands, every body the move touched must land under a
// column key the updated map actually holds, and a growth may not put one body into another (ADR 0192).
import type { BodyLabel } from "../catalog.js";
import type { DesignPlacement } from "../design.js";
import {
  recomputeVoids,
  type Column,
  type PlacementRecord,
  type VoidRecord,
} from "../void-engine.js";
import { alongWallM } from "./along-wall.js";
import { framesOverlap, centredSpansOverlap } from "./frame-overlap.js";
import type { RejectionDetail } from "./rejection.js";

export { centredSpansOverlap, OVERLAP_EPSILON_M } from "./frame-overlap.js";

export type OverlapSet = ReadonlySet<string>;

/** `RESIZE_OPENS_GAP` as ADR 0031 restates it, asked as a question: no opening may appear where a body
 *  physically stands. A before/after comparison of the whole opening set fires on every legal resize,
 *  because the empty column funding the move shrinks.
 *
 *  Still reachable: the empty column's extent is frozen (ADR 0011 Gap D) while its width moves, so
 *  widening it past what its members covered can bring its load-time regions over a body in a
 *  neighbouring column (clear `A|1.30`, narrow `A|0.75` to 200 on the shipped kitchen).
 *
 *  Refusing is the conservative direction (§9: a resize that cannot be represented is refused before
 *  it is offered), but only when both sides answer this way: the caller treats `true` as one side
 *  declining to fund the move, not as the end of the scan.
 *
 *  It asks about the difference, not about the world: scanning every opening against every body would
 *  let one pre-existing overlap refuse every resize anywhere, on both sides, for a reason unrelated to
 *  the move. */
export function opensAnOpeningOverABody(
  before: OverlapSet,
  records: readonly PlacementRecord[],
  columns: ReadonlyMap<string, Column>,
  exemptIds: ReadonlySet<string>,
): boolean {
  const after = bodiesUnderOpenings(records, columns, exemptIds);
  return [...after].some((placementId) => !before.has(placementId));
}

/** ADR 0192 decision 1: whether `after` holds a pair of same-wall frames overlapping along the wall and in height
 *  that did not overlap in `before`. A difference, like `opensAnOpeningOverABody`: a pair that already overlapped
 *  never refuses (decision 5), so a start that is not clean does not block every growth on its wall. Pairs are
 *  matched by placement id; a placement `before` does not hold counts as a pair that did not overlap. */
export function createsAFrameOverlap(
  before: readonly PlacementRecord[],
  after: readonly PlacementRecord[],
): boolean {
  const recordBefore = new Map(before.map((record) => [record.id, record]));
  return after.some((left, index) =>
    after.slice(index + 1).some((right) => {
      if (left.wall !== right.wall || !framesOverlap(left, right)) return false;
      return !overlappedBefore(
        recordBefore.get(left.id),
        recordBefore.get(right.id),
      );
    }),
  );
}

function overlappedBefore(
  left: PlacementRecord | undefined,
  right: PlacementRecord | undefined,
): boolean {
  return (
    left !== undefined && right !== undefined && framesOverlap(left, right)
  );
}

/** Which bodies currently have an opening derived on top of them, by placement id and not by opening,
 *  so the comparison survives the one thing a resize always does to an opening: move it onto a new
 *  column key. */
export function bodiesUnderOpenings(
  records: readonly PlacementRecord[],
  columns: ReadonlyMap<string, Column>,
  exemptIds: ReadonlySet<string>,
): OverlapSet {
  const covered = new Set<string>();
  for (const opening of recomputeVoids(records, columns)) {
    for (const record of records) {
      // The hoods of the column being resized are exempt: a hood hangs over its run and keeps its own
      // width while the cabinets beneath it change (ADR 0039, ADR 0035 decision 6), so it overhangs
      // the strip its own shrink vacated, and every shrink of a column holding one would refuse.
      // Scoped to this column's hoods: exempting every hood would let an opening grow across a hood
      // in a different, overlapping column. Excluded from the before set as well, so this stays a
      // difference.
      if (exemptIds.has(record.id)) continue;
      if (standsInOpening(record, opening)) covered.add(record.id);
    }
  }
  return covered;
}

/** Overlapping, not merely adjoining, as `overlapsAlongWall` in `void-engine.js` draws it: an opening
 *  that starts exactly where a body ends is the normal case. */
function standsInOpening(
  record: PlacementRecord,
  opening: VoidRecord,
): boolean {
  if (record.wall !== opening.wall) return false;
  const recordAlongM = alongWallM(record.wall, record.frame);
  const openingAlongM = alongWallM(opening.wall, opening);
  return (
    centredSpansOverlap(
      recordAlongM,
      record.frame.w,
      openingAlongM,
      opening.w,
    ) &&
    centredSpansOverlap(
      record.frame.y0 + record.frame.h / 2,
      record.frame.h,
      opening.y0 + opening.h / 2,
      opening.h,
    )
  );
}

/** ADR 0011 Gap D for the one command that moves a body between columns: every body this operation
 *  moved must land in a key the updated map holds. A body filed under a key nothing derived is a
 *  phantom column that §4 never sees (no void, no opening, no way back), so it is asserted, as
 *  `insertBody` does. */
export function refuseColumnDrift(
  columns: ReadonlyMap<string, Column>,
  records: readonly PlacementRecord[],
  rebuilt: ReadonlyMap<string, DesignPlacement>,
  label: BodyLabel,
): RejectionDetail | undefined {
  const drifted = records.find(
    (record) => rebuilt.has(record.id) && !columns.has(record.col),
  );
  if (!drifted) return undefined;
  return { code: "COLUMN_MISMATCH", params: { label } };
}
