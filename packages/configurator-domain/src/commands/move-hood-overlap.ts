// ADR 0191 decision 3's last frame question: a hood may overhang its run, so a move can carry one over a
// frame it never stood over. Only overlaps the move creates count: a pair that already overlapped is not
// this command's doing, and refusing it would block every move on a wall that was never clean.
import type { Design, DesignPlacement, DesignRoom } from "../design.js";
import { placementExtendsPastOwnWall } from "../queries/overflowing-placements.js";
import type { Column, PlacementRecord } from "../void-engine.js";
import { alongWallM } from "./along-wall.js";
import { isHood } from "./resolve-column-members.js";
import { centredSpansOverlap } from "./validate-width-result.js";

/** Whether the move leaves a hood's frame over another column's frame in a shared height. Columns are the
 *  ones the bodies stood in before the move: a hood always overlaps its own column's bodies' span, and the
 *  relation inside a column is unchanged by a translation. */
export function createsAHoodOverlap(
  before: readonly PlacementRecord[],
  after: readonly PlacementRecord[],
): boolean {
  // ADR 0191 decision 3: a pair that overlapped before the move never refuses it, so only pairs absent before count.
  const columnBefore = new Map(before.map((record) => [record.id, record.col]));
  const overlapsBefore = hoodOverlapPairs(before, columnBefore);
  return [...hoodOverlapPairs(after, columnBefore)].some(
    (pair) => !overlapsBefore.has(pair),
  );
}

function hoodOverlapPairs(
  records: readonly PlacementRecord[],
  columnBefore: ReadonlyMap<string, string>,
): ReadonlySet<string> {
  const pairs = new Set<string>();
  for (const hood of records.filter(isHood)) {
    for (const other of records) {
      if (other.id === hood.id || other.wall !== hood.wall) continue;
      if (columnBefore.get(other.id) === columnBefore.get(hood.id)) continue;
      if (framesOverlap(hood, other)) pairs.add(pairKey(hood, other));
    }
  }
  return pairs;
}

function framesOverlap(left: PlacementRecord, right: PlacementRecord): boolean {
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
interface VerticalExtent {
  readonly y0: number;
  readonly h: number;
}

function verticalExtentOverlaps(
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

/** Order-free, so two hoods overlapping each other are one pair. */
function pairKey(left: PlacementRecord, right: PlacementRecord): string {
  return left.id < right.id
    ? `${left.id}|${right.id}`
    : `${right.id}|${left.id}`;
}

/** What a state is judged on by `createsAHoodOverGap`: the bodies and the frozen map. */
interface WallState {
  readonly records: readonly PlacementRecord[];
  readonly columns: ReadonlyMap<string, Column>;
}

/** Whether the move leaves a hood over an empty column it did not stand over: the space would be lost to the
 *  store's clip, which drops a gap whole once a body stands on it. A pair that already stood is not the move's. */
export function createsAHoodOverGap(
  before: WallState,
  after: WallState,
): boolean {
  const standingBefore = hoodOverGapPairs(before);
  return [...hoodOverGapPairs(after)].some((pair) => !standingBefore.has(pair));
}

function hoodOverGapPairs(state: WallState): ReadonlySet<string> {
  const occupied = new Set(state.records.map((record) => record.col));
  const gaps = [...state.columns.values()].filter(
    (column) => !occupied.has(column.key),
  );
  const pairs = new Set<string>();
  for (const hood of state.records.filter(isHood)) {
    for (const gap of gaps) {
      if (gap.wall === hood.wall && overhangs(hood, gap)) {
        pairs.add(`${hood.id}|${gap.key}`);
      }
    }
  }
  return pairs;
}

/** The hood's frame over the gap's stretch of wall, at a height the gap records as free. */
function overhangs(hood: PlacementRecord, gap: Column): boolean {
  const isAlong = centredSpansOverlap(
    alongWallM(hood.wall, hood.frame),
    hood.frame.w,
    alongWallM(gap.wall, gap),
    gap.w,
  );
  return (
    isAlong &&
    gap.regions.some(([floorM, topM]) =>
      verticalExtentOverlaps(hood.frame, { y0: floorM, h: topM - floorM }),
    )
  );
}

/** The design a move was asked of and the one it would write. */
interface DesignPair {
  readonly before: Design;
  readonly after: Design;
}

/** Whether the move leaves a hood before its wall's start or past its end where it was not: a hood overhangs its
 *  column, so one at the end of a run can be carried over the edge, and the result would then carry a validator
 *  issue its start did not (`PLACEMENT_BEFORE_WALL_START`, `PLACEMENT_PAST_WALL_END`), which no accepted move may
 *  add. A breach already there is not the move's (ADR 0191 decision 3). The end is the validator's own predicate; the start restates its bound
 *  (centre minus half the width below zero), because the validator keeps that one private. */
export function carriesAHoodOffTheWall(
  designs: DesignPair,
  afterRecords: readonly PlacementRecord[],
): boolean {
  const { before, after } = designs;
  const hoodIds = new Set(afterRecords.filter(isHood).map((hood) => hood.id));
  const placementsBefore = new Map(
    before.placements.map((placement) => [placement.id, placement]),
  );
  return after.placements.some((placement) => {
    const was = placementsBefore.get(placement.id);
    return (
      hoodIds.has(placement.id) &&
      was !== undefined &&
      isOffTheWall(placement, after.room) &&
      !isOffTheWall(was, before.room)
    );
  });
}

function isOffTheWall(placement: DesignPlacement, room: DesignRoom): boolean {
  const startsBeforeWall = placement.alongMm - placement.body.widthMm / 2 < 0;
  return startsBeforeWall || placementExtendsPastOwnWall(placement, room);
}
