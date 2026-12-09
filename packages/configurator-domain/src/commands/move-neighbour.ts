// ADR 0191 decision 3's questions about the wall, asked before anything moves: which column the selected
// one would swap with, and whether anything else stands across the pair. On a corner side (ADR 0195) the
// partner stands on the corner's other wall, and the same questions are asked of both walls.
//
// Every extent is read from stored millimetres, never `Column.w`: that is the minimum over members and
// goes stale after a delete (see `plan-width-funding.ts`). An occupied column is measured by its members
// (`resolveColumnExtent`), a member-less one by its frozen extent (`emptyColumnExtent`). The resize
// pipeline (`splitColumnMembers`) is not used: it refuses a column holding a fixed-width appliance, and a
// move must swap those.
import type { BodyLabel } from "../catalog.js";
import type { Corner } from "../corner-of.js";
import type { Design, DesignWall } from "../design.js";
import {
  MILLIMETRES_PER_METRE,
  toExactMillimetres,
  toMetres,
} from "../millimetres.js";
import type { Column, PlacementRecord } from "../void-engine.js";
import {
  cornerAssemblyOn,
  cornerBesideSelected,
  EDGE_TOLERANCE_MM,
  holdsAStructuralMember,
  otherWallOf,
  partnerPastTheCorner,
  spansOverlap,
  spanWidthMm,
  type ColumnSpan,
  type FarWall,
  type WallSide,
} from "./corner-assembly.js";
import type { MoveContext } from "./move-context.js";
import { emptyColumnExtent, looseCentreMm } from "./plan-width-funding.js";
import type { MoveSide, RejectionDetail } from "./rejection.js";
import { findPlacement, isHood } from "./resolve-column-members.js";
import {
  resolveColumnExtent,
  type ExtentSource,
} from "./resolve-column-width.js";
import { centredSpansOverlap } from "./validate-width-result.js";
import type { ExtentMm, Resolved } from "./width-resize-model.js";

export { spanWidthMm, type ColumnSpan };

/** The two adjacent columns a move swaps, in along-wall order. */
export interface SwapPair {
  readonly lower: ColumnSpan;
  readonly higher: ColumnSpan;
}

/** The two columns a move over a corner exchanges (ADR 0195 decision 1): the selected one, on its own wall,
 *  and the partner past the corner, on `partnerWall`. */
export interface JumpPair {
  readonly selected: ColumnSpan;
  readonly partner: ColumnSpan;
  readonly partnerWall: DesignWall;
}

/** What a move writes: a swap on one wall, or a jump that exchanges two columns across a corner. */
export type MovePlan =
  | { readonly kind: "swap"; readonly pair: SwapPair }
  | { readonly kind: "jump"; readonly pair: JumpPair };

type LabelledRefusal =
  | "MOVE_NO_NEIGHBOUR"
  | "MOVE_TOWARD_CORNER"
  | "MOVE_CORNER_IS_STRUCTURAL"
  | "MOVE_COLUMNS_NOT_ALIGNED"
  | "COLUMN_MISMATCH";

/** The refusals, in the order they are asked: the selected column is structural; on a corner side, ADR 0195
 *  decision 12's steps; otherwise nothing abuts on that side; what abuts is a corner; a third column stands
 *  across the pair. A side that passes them is a swap, or on a corner side a jump. */
export function resolveMovePlan(context: MoveContext): Resolved<MovePlan> {
  const side = wallSideOf(context);
  if (!side) return refusedWith("COLUMN_MISMATCH", context.label);
  if (holdsAStructuralMember(side.selected)) {
    return refusedWith("MOVE_CORNER_IS_STRUCTURAL", context.label);
  }

  const corner = cornerBesideSelected(side);
  return corner === undefined
    ? resolveSwapWithNeighbour(context, side)
    : resolveJumpPair(context, { ...side, corner });
}

type WallSideInput = Pick<
  MoveContext,
  "design" | "columns" | "records" | "record" | "towards"
>;

/** Whether the command judges this side to face a corner (ADR 0195 decision 11's amendment): the selected column
 *  is found and holds no structural member, and either a corner stands beside it (`resolveMovePlan` then takes
 *  the jump) or the column abutting on that side holds a corner piece (the swap's `MOVE_TOWARD_CORNER`). It uses
 *  the helpers `resolveMovePlan` branches on, so a refusal's flag and the branch cannot disagree. */
export function facesACorner(input: WallSideInput): boolean {
  const side = wallSideOf(input);
  if (!side || holdsAStructuralMember(side.selected)) return false;
  return cornerBesideSelected(side) !== undefined || abutsACornerPiece(side);
}

/** The selected column's wall, its columns, and the side it would move towards; `undefined` where the column
 *  is not among them. */
function wallSideOf(input: WallSideInput): WallSide | undefined {
  const { record, towards } = input;
  const spans = spansOnWall(input, record.wall);
  const selected = spans.find((span) => span.key === record.col);
  return selected && { wall: record.wall, spans, selected, towards };
}

/** What abuts the selected column on its side holds a corner piece, which never moves. */
function abutsACornerPiece({ spans, selected, towards }: WallSide): boolean {
  return spansAbuttingOn(spans, selected, towards).some(holdsAStructuralMember);
}

function resolveSwapWithNeighbour(
  context: MoveContext,
  side: WallSide,
): Resolved<MovePlan> {
  const { label } = context;
  const { spans, selected, towards } = side;
  const neighbour = widestSpan(spansAbuttingOn(spans, selected, towards));
  if (!neighbour) return refusedWith("MOVE_NO_NEIGHBOUR", label);
  if (abutsACornerPiece(side)) return refusedWith("MOVE_TOWARD_CORNER", label);

  const pair = orderedPair(selected, neighbour, towards);
  if (spans.some((span) => standsAcross(span, pair))) {
    return refusedWith("MOVE_COLUMNS_NOT_ALIGNED", label);
  }
  return { ok: true, value: { kind: "swap", pair } };
}

interface CornerSide extends WallSide {
  readonly corner: Corner;
}

/** ADR 0195 decision 12's steps 2a to 5 on a corner side: a selected column standing over the corner, no
 *  partner, the partner's exact width, the width, then a third column across either span. A jump that passes
 *  them is the plan. */
function resolveJumpPair(
  context: MoveContext,
  side: CornerSide,
): Resolved<MovePlan> {
  const { label } = context;
  if (standsOverTheCorner(side)) {
    return refusedWith("MOVE_COLUMNS_NOT_ALIGNED", label);
  }
  const far = farWallOf(context, side);
  const partner = far && partnerPastTheCorner(far, side.corner);
  if (!far || !partner) return refusedWith("MOVE_TOWARD_CORNER", label);

  const partnerWidth = exactWidthOf(partner);
  if (!partnerWidth.ok) return partnerWidth;
  if (spanWidthMm(side.selected) !== partnerWidth.value) {
    return widthDiffersRefusal(label, side.selected, partner);
  }
  if (overlapsAThirdColumn(side.spans, side.selected, far.spans, partner)) {
    return refusedWith("MOVE_COLUMNS_NOT_ALIGNED", label);
  }
  const pair = { selected: side.selected, partner, partnerWall: far.wall };
  return { ok: true, value: { kind: "jump", pair } };
}

/** ADR 0195 decision 6a: the selected column overlaps a column of the corner's assembly on its own wall, so
 *  it stands over the corner and never jumps. One that only touches the selected column is no overlap. */
function standsOverTheCorner(side: CornerSide): boolean {
  return cornerAssemblyOn(side.spans, side.corner).some((member) =>
    spansOverlap(member, side.selected),
  );
}

/** Decision 5: a jump compares whole millimetres. A gap partner that is off the millimetre grid is refused,
 *  never rounded. (`extentOfGap`'s loose reading stays the screen for third columns and swaps.) */
function exactWidthOf(partner: ColumnSpan): Resolved<number> {
  const { column } = partner;
  if (partner.members.length > 0 || !column) {
    return { ok: true, value: spanWidthMm(partner) };
  }
  const extent = emptyColumnExtent(column);
  if (extent) return { ok: true, value: extent.widthMm };
  const isWidthOffGrid = toExactMillimetres(column.w) === undefined;
  return {
    ok: false,
    detail: {
      code: "NON_INTEGER_MILLIMETRES",
      params: isWidthOffGrid
        ? { field: "widthMm", valueMm: column.w * MILLIMETRES_PER_METRE }
        : { field: "centreMm", valueMm: looseCentreMm(column) },
    },
  };
}

function farWallOf(
  context: MoveContext,
  side: CornerSide,
): FarWall | undefined {
  const wall = otherWallOf(context.records, side.corner, side.wall);
  return wall && { wall, spans: spansOnWall(context, wall) };
}

/** ADR 0195 decision 6: a column other than the pair's own overlaps the span the selected column leaves on
 *  its wall or the one the partner leaves on its own. No column is exempt. */
function overlapsAThirdColumn(
  selectedWall: readonly ColumnSpan[],
  selected: ColumnSpan,
  partnerWall: readonly ColumnSpan[],
  partner: ColumnSpan,
): boolean {
  const isAcross = (spans: readonly ColumnSpan[], span: ColumnSpan) =>
    spans.some((other) => other !== span && spansOverlap(other, span));
  return isAcross(selectedWall, selected) || isAcross(partnerWall, partner);
}

function widthDiffersRefusal(
  label: BodyLabel,
  selected: ColumnSpan,
  partner: ColumnSpan,
): { readonly ok: false; readonly detail: RejectionDetail } {
  return {
    ok: false,
    detail: {
      code: "MOVE_ACROSS_CORNER_WIDTH_DIFFERS",
      params: {
        label,
        widthMm: spanWidthMm(selected),
        partnerWidthMm: spanWidthMm(partner),
        isPartnerEmpty: partner.members.length === 0,
      },
    },
  };
}

/** Every column on one wall: those the frozen map holds and those a body is filed under, so a column the
 *  map lost still stands in the way. */
function spansOnWall(
  context: Pick<MoveContext, "design" | "columns" | "records">,
  wall: DesignWall,
): readonly ColumnSpan[] {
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
