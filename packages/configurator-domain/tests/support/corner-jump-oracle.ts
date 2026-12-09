// What a move toward a corner should answer (ADR 0195 decisions 1 to 6, 6a and 12, with the rulings of its dated
// note), worked out from the stored document
// alone: the placements, the stored empty columns and the room's shape. It imports nothing from the command, from
// `corner-assembly.ts`, from `corner-of.ts` or from `move-oracle.ts` (the older oracle for the same rules), so a
// test that holds the command to it can fail when the command is wrong. A column is read as the stored millimetres
// of its members, never `Column.w` (a minimum over members that goes stale after a delete).
import { EXTRACTOR_HOOD_KIND } from "../../src/catalog.js";
import type { MoveSide } from "../../src/commands/rejection.js";
import type { DesignWall } from "../../src/design.js";
import type { PlacementRecord } from "../../src/void-engine.js";
import type { MoveWorld } from "./move-world.js";

const TOLERANCE_MM = 1e-6;
/** `toExactMillimetres`' reach, restated: a figure this close to a whole millimetre is on the grid. */
const GRID_TOLERANCE_MM = 1e-3;

export type OracleCorner = "left" | "right";

/** One column on a wall, measured along it. `ids` is empty for a stored empty column. */
export interface OracleColumn {
  readonly wall: DesignWall;
  readonly leftMm: number;
  readonly rightMm: number;
  readonly ids: readonly string[];
  /** The corner this column holds a structural member of, if any. */
  readonly corner: OracleCorner | undefined;
  /** What the document stores of a member-less column, in its own millimetres, so a figure off the millimetre
   *  grid can be told from one on it. Absent on an occupied column. */
  readonly stored?: { readonly centreMm: number; readonly widthMm: number };
}

export interface JumpPair {
  readonly selected: OracleColumn;
  readonly partner: OracleColumn;
  readonly corner: OracleCorner;
  /** The partner's left edge minus the selected column's, each in its own wall's coordinate. */
  readonly deltaMm: number;
  /** Whether a member of the corner's assembly on the partner's wall overlaps the partner's span. Ruling 1 says it
   *  cannot: the far edge is the assembly's own extreme. The selected span has no counterpart, because an overlap
   *  there is the selection standing over the corner, which is refused before a pair exists. */
  readonly assemblyIntrudesOnThePartner: boolean;
  /** Whether ranking the pressed side passed a column over the corner that stood at least as near as the assembly
   *  member it settled on (ruling 5). */
  readonly isRankedPastAColumnOverTheCorner: boolean;
  /** The space no column records between the selected column and the assembly member nearest it. */
  readonly unrecordedMm: number;
  /** Whether that nearest member is a member-less column over the corner rather than a corner piece. */
  readonly isBesideAGap: boolean;
}

export type JumpJudgement =
  | { readonly kind: "structural" }
  | { readonly kind: "not-a-corner-side" }
  /** Decision 6a: the selected column's span overlaps a column of the corner's assembly on its own wall. */
  | { readonly kind: "over-the-corner"; readonly corner: OracleCorner }
  | { readonly kind: "no-partner"; readonly corner: OracleCorner }
  /** Ruling 2: a member-less partner whose width, or else its centre, is off the millimetre grid. */
  | {
      readonly kind: "non-integer";
      readonly pair: JumpPair;
      readonly field: "widthMm" | "centreMm";
      readonly valueMm: number;
    }
  | {
      readonly kind: "width-differs";
      readonly pair: JumpPair;
      readonly widthMm: number;
      readonly partnerWidthMm: number;
      readonly isPartnerEmpty: boolean;
    }
  | {
      readonly kind: "not-aligned";
      readonly pair: JumpPair;
      readonly on: "selected-wall" | "partner-wall";
    }
  | { readonly kind: "clear"; readonly pair: JumpPair };

export function judgeMoveTowardCorner(
  world: MoveWorld,
  record: PlacementRecord,
  towards: MoveSide,
): JumpJudgement {
  const columns = columnsOn(world, record.wall);
  const selected = columns.find((column) => column.ids.includes(record.id));
  if (!selected) throw new Error(`${record.id} stands in no column`);
  if (selected.corner !== undefined) return { kind: "structural" };
  const beside = cornerBesideOn(columns, selected, towards);
  if (beside === undefined) return { kind: "not-a-corner-side" };
  const { corner } = beside;
  if (standsOverTheCorner(columns, selected, corner)) {
    return { kind: "over-the-corner", corner };
  }

  const otherWall = otherWallOf(record.wall, corner);
  const otherColumns = columnsOn(world, otherWall);
  const partner = partnerPastTheCorner(otherColumns, corner);
  if (!partner) return { kind: "no-partner", corner };
  const pair = pairOf(columns, otherColumns, { selected, partner, beside });

  const offGrid = offGridReadingOf(partner);
  if (offGrid) return { kind: "non-integer", pair, ...offGrid };

  const widthMm = widthOf(selected);
  const partnerWidthMm = widthOf(partner);
  if (Math.abs(widthMm - partnerWidthMm) > TOLERANCE_MM) {
    const isPartnerEmpty = partner.ids.length === 0;
    return {
      kind: "width-differs",
      pair,
      widthMm,
      partnerWidthMm,
      isPartnerEmpty,
    };
  }
  if (hasAThirdColumnAcross(columns, selected)) {
    return { kind: "not-aligned", pair, on: "selected-wall" };
  }
  if (hasAThirdColumnAcross(otherColumns, partner)) {
    return { kind: "not-aligned", pair, on: "partner-wall" };
  }
  return { kind: "clear", pair };
}

/** A side faces a corner when the document puts a corner beside the selected column: the judgement is neither
 *  structural nor not-a-corner-side. A swap refused for a corner piece abutting (`MOVE_TOWARD_CORNER`) is not
 *  modelled here as a corner side. */
export function isACornerSide(judgement: JumpJudgement): boolean {
  return (
    judgement.kind !== "structural" && judgement.kind !== "not-a-corner-side"
  );
}

export function widthOf(column: OracleColumn): number {
  return column.rightMm - column.leftMm;
}

/** ADR 0195 decision 4, restated: the corner stands at the lower end of walls B and C, and at the lower or the
 *  higher end of wall A for the left or the right corner. */
export function endOfWall(wall: DesignWall, corner: OracleCorner): MoveSide {
  return wall === "A" && corner === "right" ? "higher" : "lower";
}

/** The side a body on `wall` presses to move toward `corner`, which is also the side that jumps back from there. */
export const sideTowardCorner = endOfWall;

export function otherWallOf(
  wall: DesignWall,
  corner: OracleCorner,
): DesignWall {
  if (wall !== "A") return "A";
  return corner === "left" ? "B" : "C";
}

// ---------------------------------------------------------------------------------------------------------------
// Columns, read from the document.

export function columnsOn(
  world: MoveWorld,
  wall: DesignWall,
): readonly OracleColumn[] {
  const keys = [
    ...new Set(
      world.records
        .filter((record) => record.wall === wall)
        .map((record) => record.col),
    ),
  ];
  const occupied = keys.map((key) => occupiedColumn(world, key, wall));
  const gaps = (world.design.emptyColumns ?? [])
    .filter((entry) => entry.wall === wall)
    .map(
      (entry): OracleColumn => ({
        wall,
        leftMm: entry.alongMm - entry.widthMm / 2,
        rightMm: entry.alongMm + entry.widthMm / 2,
        ids: [],
        corner: undefined,
        stored: { centreMm: entry.alongMm, widthMm: entry.widthMm },
      }),
    );
  return [...occupied, ...gaps];
}

/** A hood measures a column only when it is all the column holds (ADR 0195 decision 5). */
function occupiedColumn(
  world: MoveWorld,
  key: string,
  wall: DesignWall,
): OracleColumn {
  const members = world.records.filter((record) => record.col === key);
  const bodies = members.filter(
    (member) => member.kind !== EXTRACTOR_HOOD_KIND,
  );
  const measured = (bodies.length > 0 ? bodies : members).map((member) =>
    placementOf(world, member.id),
  );
  return {
    wall,
    leftMm: Math.min(...measured.map((p) => p.alongMm - p.body.widthMm / 2)),
    rightMm: Math.max(...measured.map((p) => p.alongMm + p.body.widthMm / 2)),
    ids: members.map((member) => member.id),
    corner: members
      .map((member) => cornerOfMember(world, member))
      .find(isDefined),
  };
}

function isDefined<T>(value: T | undefined): value is T {
  return value !== undefined;
}

function placementOf(world: MoveWorld, id: string) {
  const placement = world.design.placements.find(
    (candidate) => candidate.id === id,
  );
  if (!placement) throw new Error(`no placement ${id}`);
  return placement;
}

/** ADR 0121 restated from what a body is: a structural corner body, on wall B or C or, on wall A, the half of a
 *  U it stands in (an L or a straight room has the left corner only). */
function cornerOfMember(
  world: MoveWorld,
  member: PlacementRecord,
): OracleCorner | undefined {
  if (world.catalog.get(member.buildId)?.structuralReason !== "corner") {
    return undefined;
  }
  if (member.wall === "B") return "left";
  if (member.wall === "C") return "right";
  const { room } = world.design;
  if (room.shape !== "U") return "left";
  return placementOf(world, member.id).alongMm < room.widthMm / 2
    ? "left"
    : "right";
}

// ---------------------------------------------------------------------------------------------------------------
// The assembly, the corner side and the partner.

/** The columns holding a structural member of `corner`, and the member-less columns whose span overlaps one of
 *  them (decision 2). One step: an occupied column never joins, so nothing is transitive. */
export function assemblyOn(
  columns: readonly OracleColumn[],
  corner: OracleCorner,
): readonly OracleColumn[] {
  const structural = columns.filter((column) => column.corner === corner);
  if (structural.length === 0) return [];
  const overlapping = columns.filter(
    (column) =>
      column.ids.length === 0 &&
      structural.some((member) => overlapMm(column, member) > TOLERANCE_MM),
  );
  return [...structural, ...overlapping];
}

/** Decision 3 with rulings 3.2 and 5: a corner stands at one end of the wall, so only the corner whose end faces
 *  `towards` is asked. Its assembly must hold the nearest column on the pressed side, an assembly member winning
 *  a tie. Space no column records is ignored, and so is a column standing over the corner. */
function cornerBesideOn(
  columns: readonly OracleColumn[],
  selected: OracleColumn,
  towards: MoveSide,
): BesideACorner | undefined {
  const distanceOf = (column: OracleColumn) =>
    towards === "higher"
      ? column.leftMm - selected.rightMm
      : selected.leftMm - column.rightMm;
  const corners: readonly OracleCorner[] = ["left", "right"];
  for (const corner of corners) {
    if (endOfWall(selected.wall, corner) !== towards) continue;
    const assembly = assemblyOn(columns, corner);
    const ranked = columns.filter(
      (column) =>
        column !== selected &&
        distanceOf(column) >= -TOLERANCE_MM &&
        !isOverTheCorner(column, assembly),
    );
    if (ranked.length === 0) continue;
    const nearestMm = Math.min(...ranked.map(distanceOf));
    const via = ranked
      .filter((column) => distanceOf(column) - nearestMm < TOLERANCE_MM)
      .find((column) => assembly.includes(column));
    if (via === undefined) continue;
    const isPastAColumnOverTheCorner = columns.some(
      (column) =>
        column !== selected &&
        isOverTheCorner(column, assembly) &&
        distanceOf(column) >= -TOLERANCE_MM &&
        distanceOf(column) - nearestMm < TOLERANCE_MM,
    );
    return { corner, via, unrecordedMm: nearestMm, isPastAColumnOverTheCorner };
  }
  return undefined;
}

/** Ruling 5: a column outside the corner's assembly whose span overlaps a member of it. */
function isOverTheCorner(
  column: OracleColumn,
  assembly: readonly OracleColumn[],
): boolean {
  return (
    !assembly.includes(column) &&
    assembly.some((member) => overlapMm(member, column) > TOLERANCE_MM)
  );
}

/** Decision 6a: the selected column overlaps a member of the corner's assembly on its own wall. A touch is no
 *  overlap. */
function standsOverTheCorner(
  columns: readonly OracleColumn[],
  selected: OracleColumn,
  corner: OracleCorner,
): boolean {
  return assemblyOn(columns, corner).some(
    (member) => overlapMm(member, selected) > TOLERANCE_MM,
  );
}

/** Ruling 2: where a member-less partner's figures are off the millimetre grid (as far as `1e-3` mm), the figure
 *  that is: the width first, then the centre. An occupied partner is read from its members, whole by schema. */
function offGridReadingOf(
  partner: OracleColumn,
): { field: "widthMm" | "centreMm"; valueMm: number } | undefined {
  const { stored } = partner;
  if (stored === undefined) return undefined;
  if (!isOnTheGrid(stored.widthMm)) {
    return { field: "widthMm", valueMm: stored.widthMm };
  }
  if (!isOnTheGrid(stored.centreMm)) {
    return { field: "centreMm", valueMm: stored.centreMm };
  }
  return undefined;
}

function isOnTheGrid(millimetres: number): boolean {
  return Math.abs(millimetres - Math.round(millimetres)) <= GRID_TOLERANCE_MM;
}

interface BesideACorner {
  readonly corner: OracleCorner;
  readonly isPastAColumnOverTheCorner: boolean;
  /** The assembly member that stands nearest on the pressed side. */
  readonly via: OracleColumn;
  readonly unrecordedMm: number;
}

/** Decision 4: the nearest column past the far edge of the corner's assembly on the other wall, no column
 *  between. A column that starts inside the assembly is not past it. Ties go to the widest. A column holding a
 *  structural member of either corner is no partner (a corner piece never moves, DEVELOPMENT-SPEC section 11 row 16):
 *  where it is the nearest, there is none, and the column behind it is not looked at. */
function partnerPastTheCorner(
  otherColumns: readonly OracleColumn[],
  corner: OracleCorner,
): OracleColumn | undefined {
  const assembly = assemblyOn(otherColumns, corner);
  const wall = otherColumns[0]?.wall;
  if (assembly.length === 0 || wall === undefined) return undefined;
  const isLowerEnd = endOfWall(wall, corner) === "lower";
  const farEdgeMm = isLowerEnd
    ? Math.max(...assembly.map((column) => column.rightMm))
    : Math.min(...assembly.map((column) => column.leftMm));
  const distanceOf = (column: OracleColumn) =>
    isLowerEnd ? column.leftMm - farEdgeMm : farEdgeMm - column.rightMm;
  const past = otherColumns.filter(
    (column) =>
      !assembly.includes(column) && distanceOf(column) >= -TOLERANCE_MM,
  );
  if (past.length === 0) return undefined;
  const nearestMm = Math.min(...past.map(distanceOf));
  const nearest = past
    .filter((column) => distanceOf(column) - nearestMm < TOLERANCE_MM)
    .sort((left, right) => widthOf(right) - widthOf(left))[0];
  return nearest?.corner === undefined ? nearest : undefined;
}

function pairOf(
  columns: readonly OracleColumn[],
  otherColumns: readonly OracleColumn[],
  found: {
    selected: OracleColumn;
    partner: OracleColumn;
    beside: BesideACorner;
  },
): JumpPair {
  const { selected, partner, beside } = found;
  const { corner } = beside;
  const intruders = assemblyOn(otherColumns, corner).filter(
    (member) => overlapMm(member, partner) > TOLERANCE_MM,
  );
  return {
    selected,
    partner,
    corner,
    deltaMm: partner.leftMm - selected.leftMm,
    assemblyIntrudesOnThePartner: intruders.length > 0,
    isRankedPastAColumnOverTheCorner: beside.isPastAColumnOverTheCorner,
    unrecordedMm: beside.unrecordedMm,
    isBesideAGap: beside.via.ids.length === 0,
  };
}

/** Decision 6 without an exemption: any column other than the span itself that overlaps it. */
function hasAThirdColumnAcross(
  columns: readonly OracleColumn[],
  span: OracleColumn,
): boolean {
  return columns.some(
    (column) => column !== span && overlapMm(column, span) > TOLERANCE_MM,
  );
}

function overlapMm(left: OracleColumn, right: OracleColumn): number {
  return (
    Math.min(left.rightMm, right.rightMm) - Math.max(left.leftMm, right.leftMm)
  );
}

// ---------------------------------------------------------------------------------------------------------------
// What the judgement means as a verdict.

/** The code a corner side is refused with. `undefined` where the answer is the ordinary swap's, which this oracle
 *  does not judge, or where the jump is accepted (a clear pair). */
export function refusalCodeOf(judgement: JumpJudgement): string | undefined {
  switch (judgement.kind) {
    case "structural":
      return "MOVE_CORNER_IS_STRUCTURAL";
    case "over-the-corner":
      return "MOVE_COLUMNS_NOT_ALIGNED";
    case "no-partner":
      return "MOVE_TOWARD_CORNER";
    case "non-integer":
      return "NON_INTEGER_MILLIMETRES";
    case "width-differs":
      return "MOVE_ACROSS_CORNER_WIDTH_DIFFERS";
    case "not-aligned":
      return "MOVE_COLUMNS_NOT_ALIGNED";
    case "clear":
    case "not-a-corner-side":
      return undefined;
  }
}
