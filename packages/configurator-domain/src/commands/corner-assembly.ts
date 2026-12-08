// ADR 0195 decisions 2 to 4: which columns stand at a corner, whether the selected column is beside it, and
// which column stands past it on the corner's other wall. Questions only: nothing here writes, and widths and
// alignment are the move's to decide (`move-neighbour.ts`).
//
// Pure over column spans, so this leaf imports no function from the module that measures them. A corner is found
// by what a body is (`PlacementRecord.corner`, ADR 0121), never by a coordinate.
import type { Corner } from "../corner-of.js";
import type { DesignWall } from "../design.js";
import { MILLIMETRES_PER_METRE } from "../millimetres.js";
import type { Column, PlacementRecord } from "../void-engine.js";
import type { MoveSide } from "./rejection.js";
import { OVERLAP_EPSILON_M } from "./validate-width-result.js";

/** How close two along-wall edges must be to touch: the one float-noise tolerance a span overlap is judged
 *  by too (`centredSpansOverlap`), since the coordinates are whole or half millimetres. */
export const EDGE_TOLERANCE_MM = OVERLAP_EPSILON_M * MILLIMETRES_PER_METRE;

/** One column on a wall, measured along it. `members` is empty for a gap. */
export interface ColumnSpan {
  readonly key: string;
  readonly leftMm: number;
  readonly rightMm: number;
  readonly members: readonly PlacementRecord[];
  /** The frozen map's entry, absent only where a body is filed under a key the map does not hold. */
  readonly column: Column | undefined;
}

export function spanWidthMm(span: ColumnSpan): number {
  return span.rightMm - span.leftMm;
}

/** Decision 4: the end of `wall` a corner stands at, in the coordinate the wall is measured in. Walls B and C
 *  start at their corner. Wall A starts at the left corner (`room-transforms.ts`), so the right corner is its
 *  higher end. The one place a wall letter is tied to a corner's end. */
export function cornerEndOf(wall: DesignWall, corner: Corner): MoveSide {
  return wall === "A" && corner === "right" ? "higher" : "lower";
}

/** The selected column and the wall it stands on, with the side it would move towards. */
export interface WallSide {
  readonly wall: DesignWall;
  readonly spans: readonly ColumnSpan[];
  readonly selected: ColumnSpan;
  readonly towards: MoveSide;
}

/** The other wall of a corner, and its columns. */
export interface FarWall {
  readonly wall: DesignWall;
  readonly spans: readonly ColumnSpan[];
}

/** Decision 2: the columns on one wall that hold a member of `corner`, and the member-less columns whose span
 *  overlaps one of them. One step, never transitive, and never an occupied column. */
export function cornerAssemblyOn(
  spans: readonly ColumnSpan[],
  corner: Corner,
): readonly ColumnSpan[] {
  const structural = spans.filter((span) => holdsAMemberOf(span, corner));
  const overlappingGaps = spans.filter(
    (span) =>
      span.members.length === 0 &&
      structural.some((piece) => spansOverlap(span, piece)),
  );
  return [...structural, ...overlappingGaps];
}

/** Decision 3: the corner the selected column is beside when it moves towards `towards`, or `undefined`.
 *  The nearest column on that side, edge to edge, must belong to that corner's assembly, with no column
 *  between. Space no column records is ignored, and so is a column standing over the corner. An assembly member
 *  wins a tie. A corner stands at one end of the wall, so a side facing the other end is never a corner side. */
export function cornerBesideSelected(side: WallSide): Corner | undefined {
  return cornersOn(side.spans).find((corner) => {
    if (cornerEndOf(side.wall, corner) !== side.towards) return false;
    const assembly = cornerAssemblyOn(side.spans, corner);
    const ranked = side.spans.filter(
      (span) => !isOverTheCorner(span, assembly),
    );
    return nearestColumnsOn({ ...side, spans: ranked }).some((span) =>
      assembly.includes(span),
    );
  });
}

/** Whether a column outside the assembly stands over one of its members, as a customer's cabinet does in the
 *  upper-row space over an X-leg. */
export function isOverTheCorner(
  span: ColumnSpan,
  assembly: readonly ColumnSpan[],
): boolean {
  return (
    !assembly.includes(span) &&
    assembly.some((member) => spansOverlap(span, member))
  );
}

/** Decision 4: the other wall of `corner`, the wall its structural members stand on besides `wall`.
 *  `undefined` where no second wall, or more than one, holds them. */
export function otherWallOf(
  records: readonly PlacementRecord[],
  corner: Corner,
  wall: DesignWall,
): DesignWall | undefined {
  const walls = new Set(
    records
      .filter((record) => record.corner === corner && record.wall !== wall)
      .map((record) => record.wall),
  );
  const [only, ...rest] = walls;
  return rest.length === 0 ? only : undefined;
}

/** Decision 4: the nearest column past the corner assembly's far edge on its other wall, with no column
 *  between. Of columns equally near the widest wins, then the key, so a refusal names the same column every
 *  time. A column that starts inside the assembly stands over the corner: it is never a candidate and never
 *  moves. It refuses the move only where it overlaps the partner's span (decision 6). A column holding a
 *  structural member never moves either, so it is no partner. */
export function partnerPastTheCorner(
  far: FarWall,
  corner: Corner,
): ColumnSpan | undefined {
  const assembly = cornerAssemblyOn(far.spans, corner);
  if (assembly.length === 0) return undefined;
  const end = cornerEndOf(far.wall, corner);
  const farEdgeMm = farEdgeOf(assembly, end);
  const distanceOf = (span: ColumnSpan): number =>
    end === "lower" ? span.leftMm - farEdgeMm : farEdgeMm - span.rightMm;
  const nearest = far.spans
    .filter((span) => !assembly.includes(span))
    .map((span) => ({ span, distanceMm: distanceOf(span) }))
    .filter(({ distanceMm }) => distanceMm >= -EDGE_TOLERANCE_MM)
    .sort(
      (left, right) =>
        left.distanceMm - right.distanceMm ||
        spanWidthMm(right.span) - spanWidthMm(left.span) ||
        left.span.key.localeCompare(right.span.key),
    )[0]?.span;
  return nearest && !holdsAStructuralMember(nearest) ? nearest : undefined;
}

/** Whether the column holds a corner piece, which never moves. */
export function holdsAStructuralMember(span: ColumnSpan): boolean {
  return span.members.some((member) => member.corner !== undefined);
}

/** Whether two columns share more than a touching edge. */
export function spansOverlap(left: ColumnSpan, right: ColumnSpan): boolean {
  const overlapMm =
    Math.min(left.rightMm, right.rightMm) - Math.max(left.leftMm, right.leftMm);
  return overlapMm > EDGE_TOLERANCE_MM;
}

/** The assembly's edge away from the corner: the corner stands at `end` of the wall. */
function farEdgeOf(assembly: readonly ColumnSpan[], end: MoveSide): number {
  return end === "lower"
    ? Math.max(...assembly.map((span) => span.rightMm))
    : Math.min(...assembly.map((span) => span.leftMm));
}

/** Every column the selected one could meet first on that side: those nearest it, edge to edge, within the
 *  touching tolerance of one another. A column overlapping the selected one is not ahead of it. */
function nearestColumnsOn(side: WallSide): readonly ColumnSpan[] {
  const ahead = side.spans
    .filter((span) => span !== side.selected)
    .map((span) => ({ span, distanceMm: distanceAhead(span, side) }))
    .filter(({ distanceMm }) => distanceMm >= -EDGE_TOLERANCE_MM);
  const nearestMm = Math.min(...ahead.map(({ distanceMm }) => distanceMm));
  return ahead
    .filter(({ distanceMm }) => distanceMm - nearestMm <= EDGE_TOLERANCE_MM)
    .map(({ span }) => span);
}

function distanceAhead(span: ColumnSpan, side: WallSide): number {
  const { selected, towards } = side;
  return towards === "higher"
    ? span.leftMm - selected.rightMm
    : selected.leftMm - span.rightMm;
}

function cornersOn(spans: readonly ColumnSpan[]): readonly Corner[] {
  const corners = spans
    .flatMap((span) => span.members)
    .flatMap((member) => (member.corner === undefined ? [] : [member.corner]));
  return [...new Set(corners)];
}

function holdsAMemberOf(span: ColumnSpan, corner: Corner): boolean {
  return span.members.some((member) => member.corner === corner);
}
