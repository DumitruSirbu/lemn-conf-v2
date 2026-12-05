// ADR 0191 decision 3's questions about the wall, asked before anything moves: which column the selected
// one would swap with, and whether anything else stands across the pair.
//
// Every extent is read from stored millimetres, never `Column.w`: that is the minimum over members and
// goes stale after a delete (see `plan-width-funding.ts`). An occupied column is measured by its members
// (`resolveColumnExtent`), a member-less one by its frozen extent (`emptyColumnExtent`). The resize
// pipeline (`splitColumnMembers`) is not used: it refuses a column holding a fixed-width appliance, and a
// move must swap those.
import type { BodyLabel } from "../catalog.js";
import type { Design } from "../design.js";
import { MILLIMETRES_PER_METRE, toMetres } from "../millimetres.js";
import type { Column, PlacementRecord } from "../void-engine.js";
import type { MoveContext } from "./move-context.js";
import { emptyColumnExtent, looseCentreMm } from "./plan-width-funding.js";
import type { MoveSide, RejectionDetail } from "./rejection.js";
import { findPlacement, isHood } from "./resolve-column-members.js";
import {
  resolveColumnExtent,
  type ExtentSource,
} from "./resolve-column-width.js";
import {
  centredSpansOverlap,
  OVERLAP_EPSILON_M,
} from "./validate-width-result.js";
import type { ExtentMm, Resolved } from "./width-resize-model.js";

/** How close two along-wall edges must be to touch: the one float-noise tolerance a span overlap is judged
 *  by too (`centredSpansOverlap`), since the coordinates are whole or half millimetres. */
const EDGE_TOLERANCE_MM = OVERLAP_EPSILON_M * MILLIMETRES_PER_METRE;

/** One column on a wall, measured along it. `members` is empty for a gap. */
export interface ColumnSpan {
  readonly key: string;
  readonly leftMm: number;
  readonly rightMm: number;
  readonly members: readonly PlacementRecord[];
  /** The frozen map's entry, absent only where a body is filed under a key the map does not hold. */
  readonly column: Column | undefined;
}

/** The two adjacent columns a move swaps, in along-wall order. */
export interface SwapPair {
  readonly lower: ColumnSpan;
  readonly higher: ColumnSpan;
}

type LabelledRefusal =
  | "MOVE_NO_NEIGHBOUR"
  | "MOVE_TOWARD_CORNER"
  | "MOVE_CORNER_IS_STRUCTURAL"
  | "MOVE_COLUMNS_NOT_ALIGNED"
  | "COLUMN_MISMATCH";

/** The refusals, in the order they are asked: the selected column is structural; nothing abuts on that
 *  side; what abuts is a corner; a third column stands across the pair. A corner is asked before alignment
 *  because a corner's neighbours are what overlap it. */
export function resolveSwapPair(context: MoveContext): Resolved<SwapPair> {
  const { record, label, towards } = context;
  const spans = spansOnWall(context);
  const selected = spans.find((span) => span.key === record.col);
  if (!selected) return refusedWith("COLUMN_MISMATCH", label);
  if (holdsAStructuralMember(selected)) {
    return refusedWith("MOVE_CORNER_IS_STRUCTURAL", label);
  }

  const abutting = spansAbuttingOn(spans, selected, towards);
  const neighbour = widestSpan(abutting);
  if (!neighbour) return refusedWith("MOVE_NO_NEIGHBOUR", label);
  if (abutting.some(holdsAStructuralMember)) {
    return refusedWith("MOVE_TOWARD_CORNER", label);
  }

  const pair = orderedPair(selected, neighbour, towards);
  if (spans.some((span) => standsAcross(span, pair))) {
    return refusedWith("MOVE_COLUMNS_NOT_ALIGNED", label);
  }
  return { ok: true, value: pair };
}

export function spanWidthMm(span: ColumnSpan): number {
  return span.rightMm - span.leftMm;
}

/** Every column on one wall: those the frozen map holds and those a body is filed under, so a column the
 *  map lost still stands in the way. */
function spansOnWall(context: MoveContext): readonly ColumnSpan[] {
  const wall = context.record.wall;
  const membersByKey = membersByColumnKey(context.records);
  const keys = new Set([...context.columns.keys(), ...membersByKey.keys()]);
  const spans: ColumnSpan[] = [];
  for (const key of keys) {
    const members = membersByKey.get(key) ?? [];
    const column = context.columns.get(key);
    if ((members[0]?.wall ?? column?.wall) !== wall) continue;
    const span = measureSpan(context.design, { key, members, column });
    if (span) spans.push(span);
  }
  return spans;
}

function membersByColumnKey(
  records: readonly PlacementRecord[],
): ReadonlyMap<string, readonly PlacementRecord[]> {
  const grouped = new Map<string, PlacementRecord[]>();
  for (const record of records) {
    const bucket = grouped.get(record.col);
    if (bucket) bucket.push(record);
    else grouped.set(record.col, [record]);
  }
  return grouped;
}

interface UnmeasuredColumn {
  readonly key: string;
  readonly members: readonly PlacementRecord[];
  readonly column: Column | undefined;
}

function measureSpan(
  design: Design,
  unmeasured: UnmeasuredColumn,
): ColumnSpan | undefined {
  const extent =
    unmeasured.members.length > 0
      ? extentOfMembers(design, unmeasured.members)
      : extentOfGap(unmeasured.column);
  if (!extent || extent.widthMm <= 0) return undefined;
  return {
    ...unmeasured,
    leftMm: extent.centreMm - extent.widthMm / 2,
    rightMm: extent.centreMm + extent.widthMm / 2,
  };
}

/** The union of the members' stored extents. A hood overhangs its run by design, so it measures the
 *  column only when it is all the column holds. */
function extentOfMembers(
  design: Design,
  members: readonly PlacementRecord[],
): ExtentMm | undefined {
  const bodies = members.filter((member) => !isHood(member));
  const measured = bodies.length > 0 ? bodies : members;
  const [first, ...rest] = measured.flatMap((member) =>
    storedExtentOf(design, member),
  );
  return first === undefined
    ? undefined
    : resolveColumnExtent([first, ...rest]);
}

function storedExtentOf(
  design: Design,
  record: PlacementRecord,
): readonly ExtentSource[] {
  const placement = findPlacement(design, record.id);
  if (!placement) return [];
  return [{ alongMm: placement.alongMm, widthMm: placement.body.widthMm }];
}

/** A gap off the millimetre grid is still measured, loosely: it can stand across a pair that is exactly on
 *  it. Only the pair's own gap must be exact, which `planTranslation` asks. */
function extentOfGap(column: Column | undefined): ExtentMm | undefined {
  if (!column) return undefined;
  return (
    emptyColumnExtent(column) ?? {
      centreMm: looseCentreMm(column),
      widthMm: column.w * MILLIMETRES_PER_METRE,
    }
  );
}

function holdsAStructuralMember(span: ColumnSpan): boolean {
  return span.members.some((member) => member.corner !== undefined);
}

function spansAbuttingOn(
  spans: readonly ColumnSpan[],
  selected: ColumnSpan,
  towards: MoveSide,
): readonly ColumnSpan[] {
  return spans.filter(
    (span) =>
      span.key !== selected.key &&
      (towards === "higher"
        ? Math.abs(span.leftMm - selected.rightMm) < EDGE_TOLERANCE_MM
        : Math.abs(span.rightMm - selected.leftMm) < EDGE_TOLERANCE_MM),
  );
}

/** Where two columns abut one edge, the widest is the neighbour and ties break on the key, so a refusal
 *  names the same column every time. A second one abutting overlaps the first and refuses the move as
 *  not aligned. */
function widestSpan(spans: readonly ColumnSpan[]): ColumnSpan | undefined {
  return [...spans].sort(
    (left, right) =>
      spanWidthMm(right) - spanWidthMm(left) ||
      left.key.localeCompare(right.key),
  )[0];
}

function orderedPair(
  selected: ColumnSpan,
  neighbour: ColumnSpan,
  towards: MoveSide,
): SwapPair {
  return towards === "higher"
    ? { lower: selected, higher: neighbour }
    : { lower: neighbour, higher: selected };
}

/** Whether a column other than the pair overlaps the span the pair occupies together. */
function standsAcross(span: ColumnSpan, pair: SwapPair): boolean {
  if (span.key === pair.lower.key || span.key === pair.higher.key) return false;
  const unionMm = pair.higher.rightMm - pair.lower.leftMm;
  return centredSpansOverlap(
    toMetres((span.leftMm + span.rightMm) / 2),
    toMetres(spanWidthMm(span)),
    toMetres(pair.lower.leftMm + unionMm / 2),
    toMetres(unionMm),
  );
}

function refusedWith(
  code: LabelledRefusal,
  label: BodyLabel,
): { readonly ok: false; readonly detail: RejectionDetail } {
  return { ok: false, detail: { code, params: { label } } };
}
