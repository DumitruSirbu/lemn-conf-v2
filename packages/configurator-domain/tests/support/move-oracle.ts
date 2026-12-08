// What a move should do, worked out from the document alone: the stored placements and the stored empty
// columns, never the command's own helpers. A second reading of the same rule, so a test that holds the command
// to it can fail when the command is wrong. That includes ADR 0195's corner side, assembly and partner: they are
// read here from the placements, the catalogue's `structuralReason` and the room's shape, and `corner-assembly.ts`
// is never called.
import type { DesignWall } from "../../src/design.js";
import { EXTRACTOR_HOOD_KIND } from "../../src/catalog.js";
import type { MoveSide } from "../../src/commands/rejection.js";
import type { PlacementRecord } from "../../src/void-engine.js";
import type { MoveWorld } from "./move-world.js";

const TOLERANCE_MM = 1e-6;

export interface OracleSpan {
  readonly leftMm: number;
  readonly rightMm: number;
  /** Placement ids filed under the column; empty for a gap. */
  readonly ids: readonly string[];
  readonly hasACorner: boolean;
  /** The corners the column's structural members belong to, read by wall and position, never by `cornerOf`. */
  readonly corners: readonly CornerName[];
}

type CornerName = "left" | "right";

export type MoveClass =
  | "selected-is-corner"
  | "wall-end"
  | "toward-corner"
  | "non-integer"
  | "width-differs"
  | "jump"
  | "overlap"
  | "occupied"
  | "empty";

export interface OracleClassification {
  readonly kind: MoveClass;
  readonly selected: OracleSpan;
  readonly neighbour?: OracleSpan;
}

/** The refusal each class stands for; the two classes that are accepted stand for none. */
export const REFUSAL_OF_CLASS: Readonly<Record<MoveClass, string | undefined>> =
  {
    "selected-is-corner": "MOVE_CORNER_IS_STRUCTURAL",
    "wall-end": "MOVE_NO_NEIGHBOUR",
    "toward-corner": "MOVE_TOWARD_CORNER",
    "non-integer": "NON_INTEGER_MILLIMETRES",
    "width-differs": "MOVE_ACROSS_CORNER_WIDTH_DIFFERS",
    // The jump is not yet written: a corner side that passes every refusal is still refused for want of a partner.
    jump: "MOVE_TOWARD_CORNER",
    overlap: "MOVE_COLUMNS_NOT_ALIGNED",
    occupied: undefined,
    empty: undefined,
  };

export function classifyMove(
  world: MoveWorld,
  record: PlacementRecord,
  towards: MoveSide,
): OracleClassification {
  const spans = spansOnWall(world, record.wall);
  const selected = spans.find((span) => span.ids.includes(record.id));
  if (!selected) throw new Error(`${record.id} stands in no column`);
  if (selected.hasACorner) return { kind: "selected-is-corner", selected };

  const corner = cornerBeside(world, { spans, selected, towards });
  if (corner) return classifyJump(world, { selected, corner, spans });

  const abutting = spans.filter(
    (span) => span !== selected && abuts(span, selected, towards),
  );
  const neighbour = [...abutting].sort(
    (left, right) =>
      right.rightMm - right.leftMm - (left.rightMm - left.leftMm),
  )[0];
  if (!neighbour) return { kind: "wall-end", selected };
  if (abutting.some((span) => span.hasACorner)) {
    return { kind: "toward-corner", selected, neighbour };
  }
  const left = Math.min(selected.leftMm, neighbour.leftMm);
  const right = Math.max(selected.rightMm, neighbour.rightMm);
  const isAcross = spans.some(
    (span) =>
      span !== selected &&
      span !== neighbour &&
      Math.min(span.rightMm, right) - Math.max(span.leftMm, left) >
        TOLERANCE_MM,
  );
  if (isAcross) return { kind: "overlap", selected, neighbour };
  return {
    kind: neighbour.ids.length === 0 ? "empty" : "occupied",
    selected,
    neighbour,
  };
}

interface WallSide {
  readonly spans: readonly OracleSpan[];
  readonly selected: OracleSpan;
  readonly towards: MoveSide;
}

/** ADR 0195 decision 3: the corner the nearest column on that side belongs to, when it does. A column standing over
 *  the corner (outside its assembly, overlapping a member of it) is not ranked, as unrecorded space is not. */
function cornerBeside(
  world: MoveWorld,
  side: WallSide,
): CornerName | undefined {
  const { spans, selected, towards } = side;
  const wall = wallOfSpan(world, selected);
  const corners: readonly CornerName[] = ["left", "right"];
  return corners.find((corner) => {
    if (cornerEnd(wall, corner) !== towards) return false;
    const assembly = assemblyOf(spans, corner);
    const ahead = spans
      .filter((span) => span !== selected && !isOverTheCorner(span, assembly))
      .map((span) => ({ span, gap: gapAhead(span, selected, towards) }))
      .filter(({ gap }) => gap >= -TOLERANCE_MM);
    const nearest = Math.min(...ahead.map(({ gap }) => gap));
    return ahead.some(
      ({ span, gap }) =>
        gap - nearest <= TOLERANCE_MM && assembly.includes(span),
    );
  });
}

function isOverTheCorner(
  span: OracleSpan,
  assembly: readonly OracleSpan[],
): boolean {
  return (
    !assembly.includes(span) &&
    assembly.some((member) => overlaps(member, span))
  );
}

function overlaps(left: OracleSpan, right: OracleSpan): boolean {
  return (
    Math.min(left.rightMm, right.rightMm) -
      Math.max(left.leftMm, right.leftMm) >
    TOLERANCE_MM
  );
}

/** Decisions 4 to 6 and 12: a selected column over the corner, no partner, a width off the millimetre grid, the
 *  width, then a third column across either span. */
function classifyJump(
  world: MoveWorld,
  corner: {
    readonly selected: OracleSpan;
    readonly corner: CornerName;
    readonly spans: readonly OracleSpan[];
  },
): OracleClassification {
  const { selected, spans } = corner;
  const isOverTheLeg = assemblyOf(spans, corner.corner).some((member) =>
    overlaps(member, selected),
  );
  if (isOverTheLeg) return { kind: "overlap", selected };
  const partner = partnerPast(
    world,
    wallOfSpan(world, selected),
    corner.corner,
  );
  if (!partner) return { kind: "toward-corner", selected };
  if (!Number.isInteger(widthOf(partner.span))) {
    return { kind: "non-integer", selected, neighbour: partner.span };
  }
  if (widthOf(partner.span) !== widthOf(selected)) {
    return { kind: "width-differs", selected, neighbour: partner.span };
  }
  const isAcross =
    hasAThirdColumn(spans, selected) ||
    hasAThirdColumn(partner.wallSpans, partner.span);
  return {
    kind: isAcross ? "overlap" : "jump",
    selected,
    neighbour: partner.span,
  };
}

/** Decision 6: a column other than the span itself overlaps it. No column is exempt. */
function hasAThirdColumn(
  spans: readonly OracleSpan[],
  span: OracleSpan,
): boolean {
  return spans.some((other) => other !== span && overlaps(other, span));
}

/** Decision 2: the columns holding a member of the corner, and the member-less ones overlapping one of them. */
function assemblyOf(
  spans: readonly OracleSpan[],
  corner: CornerName,
): readonly OracleSpan[] {
  const structural = spans.filter((span) => span.corners.includes(corner));
  const gaps = spans.filter(
    (span) =>
      span.ids.length === 0 &&
      structural.some(
        (piece) =>
          Math.min(piece.rightMm, span.rightMm) -
            Math.max(piece.leftMm, span.leftMm) >
          TOLERANCE_MM,
      ),
  );
  return [...structural, ...gaps];
}

/** Decision 4: the nearest column past the far edge of the corner's assembly on its other wall, with no column
 *  between, and none that holds a structural member. */
function partnerPast(world: MoveWorld, wall: DesignWall, corner: CornerName) {
  const farWall = (["A", "B", "C"] as const).find(
    (candidate) =>
      candidate !== wall &&
      spansOnWall(world, candidate).some((span) =>
        span.corners.includes(corner),
      ),
  );
  if (!farWall) return undefined;
  const wallSpans = spansOnWall(world, farWall);
  const assembly = assemblyOf(wallSpans, corner);
  const end = cornerEnd(farWall, corner);
  const edge =
    end === "lower"
      ? Math.max(...assembly.map((span) => span.rightMm))
      : Math.min(...assembly.map((span) => span.leftMm));
  const past = wallSpans
    .filter((span) => !assembly.includes(span))
    .map((span) => ({
      span,
      distance: end === "lower" ? span.leftMm - edge : edge - span.rightMm,
    }))
    .filter(({ distance }) => distance >= -TOLERANCE_MM)
    .sort(
      (left, right) =>
        left.distance - right.distance ||
        widthOf(right.span) - widthOf(left.span),
    )[0];
  if (!past || past.span.hasACorner) return undefined;
  return { span: past.span, wallSpans, assembly };
}

/** Where a corner stands on a wall: B and C start at their corner, A starts at the left one. */
function cornerEnd(wall: DesignWall, corner: CornerName): MoveSide {
  return wall === "A" && corner === "right" ? "higher" : "lower";
}

function gapAhead(
  span: OracleSpan,
  selected: OracleSpan,
  towards: MoveSide,
): number {
  return towards === "higher"
    ? span.leftMm - selected.rightMm
    : selected.leftMm - span.rightMm;
}

function wallOfSpan(world: MoveWorld, span: OracleSpan): DesignWall {
  const id = span.ids[0];
  const record = world.records.find((candidate) => candidate.id === id);
  if (!record) throw new Error("a selected column stands on a wall");
  return record.wall;
}

export function widthOf(span: OracleSpan): number {
  return span.rightMm - span.leftMm;
}

function abuts(
  span: OracleSpan,
  selected: OracleSpan,
  towards: MoveSide,
): boolean {
  const gap =
    towards === "higher"
      ? span.leftMm - selected.rightMm
      : selected.leftMm - span.rightMm;
  return Math.abs(gap) < TOLERANCE_MM;
}

/** Occupied columns from the stored placements grouped by the key each stands under, and gaps from the stored
 *  empty columns. A hood measures a column only when it is all the column holds. */
function spansOnWall(
  world: MoveWorld,
  wall: DesignWall,
): readonly OracleSpan[] {
  const keys = [
    ...new Set(
      world.records
        .filter((record) => record.wall === wall)
        .map((record) => record.col),
    ),
  ];
  const occupied = keys.map((key) => occupiedSpan(world, key));
  const gaps = (world.design.emptyColumns ?? [])
    .filter((entry) => entry.wall === wall)
    .map(
      (entry): OracleSpan => ({
        leftMm: entry.alongMm - entry.widthMm / 2,
        rightMm: entry.alongMm + entry.widthMm / 2,
        ids: [],
        hasACorner: false,
        corners: [],
      }),
    );
  return [...occupied, ...gaps];
}

function occupiedSpan(world: MoveWorld, key: string): OracleSpan {
  const members = world.records.filter((record) => record.col === key);
  const bodies = members.filter(
    (member) => member.kind !== EXTRACTOR_HOOD_KIND,
  );
  const measured = (bodies.length > 0 ? bodies : members).map((member) => {
    const placement = world.design.placements.find(
      ({ id }) => id === member.id,
    );
    if (!placement) throw new Error(`no placement ${member.id}`);
    return placement;
  });
  return {
    leftMm: Math.min(...measured.map((p) => p.alongMm - p.body.widthMm / 2)),
    rightMm: Math.max(...measured.map((p) => p.alongMm + p.body.widthMm / 2)),
    ids: members.map((member) => member.id),
    hasACorner: members.some((member) => isStructural(world, member)),
    corners: members
      .filter((member) => isStructural(world, member))
      .map((member) => cornerOfStructuralBody(world, member)),
  };
}

function isStructural(world: MoveWorld, member: PlacementRecord): boolean {
  return world.catalog.get(member.buildId)?.structuralReason === "corner";
}

/** ADR 0132: a wall B piece is the left corner's and a wall C piece the right's. On wall A an L has one corner,
 *  the left, and a U's X-legs split at the room's midpoint. */
function cornerOfStructuralBody(
  world: MoveWorld,
  member: PlacementRecord,
): CornerName {
  if (member.wall === "B") return "left";
  if (member.wall === "C") return "right";
  const { room } = world.design;
  const placement = world.design.placements.find(({ id }) => id === member.id);
  if (!placement) throw new Error(`no placement ${member.id}`);
  const isRight = room.shape === "U" && placement.alongMm >= room.widthMm / 2;
  return isRight ? "right" : "left";
}
