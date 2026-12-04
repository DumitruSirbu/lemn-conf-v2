// The oracle for ADR 0192: the pairs of same-wall placement frames that overlap along the wall and in
// height. It restates the command's predicate (a positive gap above float noise, so abutting is not overlapping)
// from the frames alone, so a test of `setWidth`'s guard does not call the guard's own code to judge it.
import type { PlacementRecord } from "../../src/void-engine.js";

const OVERLAP_EPSILON_M = 1e-6;

interface Span {
  readonly startM: number;
  readonly endM: number;
}

/** Each overlapping pair as `"idA & idB"`, ids sorted, so two sets of pairs compare by membership. */
export function overlappingFramePairs(
  records: readonly PlacementRecord[],
): ReadonlySet<string> {
  const pairs = new Set<string>();
  for (const [index, left] of records.entries()) {
    for (const right of records.slice(index + 1)) {
      if (left.wall === right.wall && framesOverlap(left, right)) {
        pairs.add([left.id, right.id].sort().join(" & "));
      }
    }
  }
  return pairs;
}

/** The pairs `after` holds that `before` did not: what a growth must leave empty. */
export function pairsAddedBy(
  before: readonly PlacementRecord[],
  after: readonly PlacementRecord[],
): readonly string[] {
  const existing = overlappingFramePairs(before);
  return [...overlappingFramePairs(after)].filter(
    (pair) => !existing.has(pair),
  );
}

function framesOverlap(left: PlacementRecord, right: PlacementRecord): boolean {
  return (
    spansOverlap(alongSpan(left), alongSpan(right)) &&
    spansOverlap(heightSpan(left), heightSpan(right))
  );
}

/** Wall A runs along `x`; walls B and C along `z` (ADR 0132 decision 1). */
function alongSpan(record: PlacementRecord): Span {
  const centreM = record.wall === "A" ? record.frame.x : record.frame.z;
  return {
    startM: centreM - record.frame.w / 2,
    endM: centreM + record.frame.w / 2,
  };
}

function heightSpan(record: PlacementRecord): Span {
  return {
    startM: record.frame.y0,
    endM: record.frame.y0 + record.frame.h,
  };
}

function spansOverlap(left: Span, right: Span): boolean {
  return (
    Math.min(left.endM, right.endM) - Math.max(left.startM, right.startM) >
    OVERLAP_EPSILON_M
  );
}
