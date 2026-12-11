// Where a corner stands on a wall and which columns surround it, as ADR 0196 decisions 2 to 4 read it (M17 W0).
// Restated here, not imported: the production module (`corner-assembly.ts`) does not exist until W1a, and W0 measures
// before it. Pure over `Span`s (`spans.mjs`), so the census can be read against the rule it will later be held to.
import { TOL_MM } from "./spans.mjs";

/** @typedef {import("./spans.mjs").Span} Span */
/** @typedef {"lower" | "higher"} End */

/**
 * The corner's end of a wall: B and C start at their corner; A's origin is the left corner, so the right corner is its
 * higher end (`room-transforms.ts`). An L is always the "left" corner whatever `cornerDirection` says (`corner-of.ts`).
 * @param {string} wall
 * @param {string} corner
 * @returns {End}
 */
export function cornerEnd(wall, corner) {
  return wall === "A" && corner === "right" ? "higher" : "lower";
}

/**
 * Each corner of the room and the walls its structural members stand on, read off the records' own `corner`.
 * @param {readonly { corner?: string, wall: string }[]} records
 * @returns {Map<string, string[]>}
 */
export function cornerWalls(records) {
  /** @type {Map<string, Set<string>>} */
  const walls = new Map();
  for (const record of records) {
    if (record.corner === undefined) continue;
    const onCorner = walls.get(record.corner) ?? new Set();
    onCorner.add(record.wall);
    walls.set(record.corner, onCorner);
  }
  return new Map([...walls].map(([corner, set]) => [corner, [...set].sort()]));
}

/**
 * The corner assembly on one wall (decision 2): the columns holding a member of that corner, plus the member-less
 * columns whose span overlaps one of them. One step, never transitive, never an occupied column.
 * @param {readonly Span[]} wallSpans
 * @param {string} corner
 * @returns {{ structural: Span[], gaps: Span[], all: Span[] }}
 */
export function assemblyOf(wallSpans, corner) {
  const structural = wallSpans.filter((span) =>
    span.members.some((member) => member.corner === corner),
  );
  const gaps = wallSpans.filter(
    (span) =>
      !span.occupied &&
      !structural.includes(span) &&
      structural.some((piece) => overlapMm(span, piece) > TOL_MM),
  );
  return { structural, gaps, all: [...structural, ...gaps] };
}

/**
 * The assembly's edge away from the corner, as a coordinate along the wall (decision 4).
 * @param {readonly Span[]} assembly
 * @param {End} end the corner's end of the wall
 * @returns {number}
 */
export function farEdgeMm(assembly, end) {
  return end === "lower"
    ? Math.max(...assembly.map((span) => span.right))
    : Math.min(...assembly.map((span) => span.left));
}

/**
 * The first column past the assembly's far edge: the nearest one that does not overlap the assembly, with no column
 * between, space no column records ignored (decisions 3 and 4). Of equal candidates the widest, then the key.
 * @param {readonly Span[]} wallSpans
 * @param {{ all: readonly Span[] }} assembly
 * @param {{ end: End, farEdge: number }} corner
 * @returns {Span | undefined}
 */
export function firstColumnPast(wallSpans, assembly, corner) {
  const distanceOf = (/** @type {Span} */ span) =>
    corner.end === "lower"
      ? span.left - corner.farEdge
      : corner.farEdge - span.right;
  return wallSpans
    .filter((span) => !assembly.all.includes(span))
    .filter((span) => distanceOf(span) >= -TOL_MM)
    .sort(
      (left, right) =>
        distanceOf(left) - distanceOf(right) ||
        right.right - right.left - (left.right - left.left) ||
        left.key.localeCompare(right.key),
    )[0];
}

/**
 * How far `column` stands from `piece` on the corner side, edge to edge (negative when they overlap).
 * @param {Span} column
 * @param {Span} piece
 * @param {End} end the corner's end of the wall
 * @returns {number}
 */
export function separationMm(column, piece, end) {
  return end === "lower"
    ? column.left - piece.right
    : piece.left - column.right;
}

/**
 * @param {Span} left
 * @param {Span} right
 * @returns {number} how far the two spans overlap along the wall, negative when apart
 */
export function overlapMm(left, right) {
  return Math.min(left.right, right.right) - Math.max(left.left, right.left);
}

/**
 * Whether a column other than `span` overlaps it and is no part of the assembly: decision 6's third column.
 * @param {readonly Span[]} wallSpans
 * @param {Span} span
 * @param {readonly Span[]} assembly
 * @returns {boolean}
 */
export function hasThirdColumnOver(wallSpans, span, assembly) {
  return wallSpans.some(
    (other) =>
      other !== span &&
      !assembly.includes(other) &&
      overlapMm(other, span) > TOL_MM,
  );
}

/**
 * ADR 0196 decision 3, as amended 2026-12-09: whether a move of `selected` toward `towards` is a corner side, that is,
 * the nearest column on that side (edge to edge, unrecorded space ignored, an assembly member winning a tie) belongs
 * to the assembly of the corner standing at that end of the wall. A column standing over that corner (outside its
 * assembly, overlapping a member of it) is not ranked. A column of an assembly is never a corner side: it is structural.
 * @param {{ selected: Span, towards: End, wallSpans: readonly Span[] }} move
 * @param {readonly { end: End, all: readonly Span[] }[]} assemblies the assemblies on this wall
 * @returns {boolean}
 */
export function isCornerSide(move, assemblies) {
  const { selected, towards, wallSpans } = move;
  if (assemblies.some((assembly) => assembly.all.includes(selected)))
    return false;
  const distanceOf = (/** @type {Span} */ span) =>
    towards === "higher"
      ? span.left - selected.right
      : selected.left - span.right;
  return assemblies
    .filter((assembly) => assembly.end === towards)
    .some((assembly) => {
      const ahead = wallSpans
        .filter(
          (span) => span !== selected && !isOverTheCorner(span, assembly.all),
        )
        .map((span) => ({ span, distance: distanceOf(span) }))
        .filter(({ distance }) => distance >= -TOL_MM);
      if (ahead.length === 0) return false;
      const nearest = Math.min(...ahead.map(({ distance }) => distance));
      return ahead.some(
        ({ span, distance }) =>
          distance - nearest <= TOL_MM && assembly.all.includes(span),
      );
    });
}

/**
 * Whether a column outside an assembly stands over one of its members.
 * @param {Span} span
 * @param {readonly Span[]} assembly
 * @returns {boolean}
 */
export function isOverTheCorner(span, assembly) {
  return (
    !assembly.includes(span) &&
    assembly.some((member) => overlapMm(span, member) > TOL_MM)
  );
}
