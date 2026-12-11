// A column's occupied extent along its wall, and what a move toward either neighbour would meet (ADR 0191).
import { EXTRACTOR_HOOD_KIND } from "../../src/body-kinds.ts";

/** @typedef {import("../../src/void-engine.js").PlacementRecord} PlacementRecord */
/** @typedef {import("../../src/void-engine.js").Column} Column */
/** @typedef {import("../../src/void-engine.js").BodyCatalog} BodyCatalog */
/** @typedef {Record<string, number>} Tally */

/**
 * One column's extent along its wall in millimetres. An occupied column's extent is its non-hood members' (a hood
 * keeps its own width, ADR 0035 d6); an empty column's is its own.
 * @typedef {object} Span
 * @property {string} key
 * @property {import("../../src/design.js").DesignWall} wall
 * @property {number} left
 * @property {number} right
 * @property {boolean} occupied
 * @property {boolean} structural a corner piece, which never moves
 * @property {boolean} memberMisaligned the non-hood members do not share one extent
 * @property {boolean} hoodOnlyMisaligned only a hood differs
 * @property {readonly PlacementRecord[]} members
 */

/** @typedef {"lower" | "higher"} Direction */
/** @typedef {{ cls: string, sub?: string, neighbour?: Span, overlapAlso?: boolean }} MoveVerdict */

/** Two edges closer than this are one edge. */
export const TOL_MM = 0.5;

/** @type {readonly Direction[]} */
export const DIRECTIONS = ["lower", "higher"];

/**
 * @param {string} wall
 * @param {{ x: number, z: number }} point
 * @returns {number}
 */
export function worldAlongMm(wall, point) {
  return (wall === "A" ? point.x : point.z) * 1000;
}

/**
 * @param {Tally} counts
 * @param {string} key
 * @param {number} [amount]
 */
export function tally(counts, key, amount = 1) {
  counts[key] = (counts[key] ?? 0) + amount;
}

/**
 * @param {readonly PlacementRecord[]} records
 * @param {ReadonlyMap<string, Column>} columns
 * @param {BodyCatalog} catalog
 * @returns {Map<string, Span>}
 */
export function spansOf(records, columns, catalog) {
  /** @type {Map<string, PlacementRecord[]>} */
  const membersByColumn = new Map();
  for (const record of records) {
    const members = membersByColumn.get(record.col) ?? [];
    members.push(record);
    membersByColumn.set(record.col, members);
  }
  /** @type {Map<string, Span>} */
  const spans = new Map();
  for (const column of columns.values()) {
    const members = membersByColumn.get(column.key) ?? [];
    spans.set(
      column.key,
      members.length === 0
        ? emptySpanOf(column)
        : occupiedSpanOf(column, members, catalog),
    );
  }
  return spans;
}

/**
 * @param {Column} column
 * @returns {Span}
 */
function emptySpanOf(column) {
  const centreMm = worldAlongMm(column.wall, column);
  const widthMm = column.w * 1000;
  return {
    key: column.key,
    wall: column.wall,
    left: centreMm - widthMm / 2,
    right: centreMm + widthMm / 2,
    occupied: false,
    structural: false,
    memberMisaligned: false,
    hoodOnlyMisaligned: false,
    members: [],
  };
}

/**
 * @param {Column} column
 * @param {readonly PlacementRecord[]} members
 * @param {BodyCatalog} catalog
 * @returns {Span}
 */
function occupiedSpanOf(column, members, catalog) {
  const nonHood = members.filter(
    (member) => member.kind !== EXTRACTOR_HOOD_KIND,
  );
  const governing = nonHood.length > 0 ? nonHood : members;
  const governingExtents = governing.map(extentOf);
  const memberMisaligned = extentsDiffer(governingExtents);
  return {
    key: column.key,
    wall: column.wall,
    left: Math.min(...governingExtents.map((extent) => extent[0])),
    right: Math.max(...governingExtents.map((extent) => extent[1])),
    occupied: true,
    structural: members.some(
      (member) => catalog.get(member.buildId)?.structuralReason === "corner",
    ),
    memberMisaligned,
    hoodOnlyMisaligned:
      !memberMisaligned && extentsDiffer(members.map(extentOf)),
    members: [...members],
  };
}

/**
 * @param {PlacementRecord} record
 * @returns {[number, number]}
 */
function extentOf(record) {
  const centreMm = worldAlongMm(record.wall, record.frame);
  return [centreMm - record.widthMm / 2, centreMm + record.widthMm / 2];
}

/**
 * @param {readonly (readonly [number, number])[]} extents
 * @returns {boolean}
 */
function extentsDiffer(extents) {
  const [first] = extents;
  if (first === undefined) return false;
  return extents.some(
    (extent) =>
      Math.abs(extent[0] - first[0]) > TOL_MM ||
      Math.abs(extent[1] - first[1]) > TOL_MM,
  );
}

/**
 * @param {readonly [number, number]} extent
 * @param {Span} span
 * @returns {number}
 */
function overlapMm(extent, span) {
  return Math.min(extent[1], span.right) - Math.max(extent[0], span.left);
}

/**
 * What a move of `self` toward `direction` would meet, as ADR 0191 d2 and d3 read it.
 * @param {Span} self
 * @param {Direction} direction
 * @param {readonly Span[]} wallSpans
 * @returns {MoveVerdict}
 */
export function moveClass(self, direction, wallSpans) {
  if (self.structural) {
    const verdict = moveClass(
      { ...self, structural: false },
      direction,
      wallSpans,
    );
    return {
      cls: "self structural (corner)",
      overlapAlso:
        verdict.cls === "blocked by overlap" || verdict.overlapAlso === true,
    };
  }
  const edge = direction === "higher" ? self.right : self.left;
  const others = wallSpans.filter((span) => span.key !== self.key);
  const facingEdge = (/** @type {Span} */ span) =>
    direction === "higher" ? span.left : span.right;
  const abutting = others.filter(
    (span) => Math.abs(facingEdge(span) - edge) <= TOL_MM,
  );
  if (abutting.length === 0)
    return verdictWithoutAbutment(others, edge, direction);
  const [neighbour] = abutting;
  if (abutting.length > 1 || neighbour === undefined) {
    if (abutting.some((span) => span.structural)) return { cls: "corner" };
    return { cls: "blocked by overlap", sub: "two columns abut the edge" };
  }
  return verdictBesideNeighbour(self, neighbour, others);
}

/**
 * @param {readonly Span[]} others
 * @param {number} edge
 * @param {Direction} direction
 * @returns {MoveVerdict}
 */
function verdictWithoutAbutment(others, edge, direction) {
  if (
    others.some(
      (span) => span.left < edge - TOL_MM && span.right > edge + TOL_MM,
    )
  ) {
    return {
      cls: "blocked by overlap",
      sub: "no clean edge (a column straddles it)",
    };
  }
  const isBeyond = (/** @type {Span} */ span) =>
    direction === "higher"
      ? span.left > edge + TOL_MM
      : span.right < edge - TOL_MM;
  return others.some(isBeyond)
    ? { cls: "hole (unmapped gap)" }
    : { cls: "wall end" };
}

/**
 * @param {Span} self
 * @param {Span} neighbour
 * @param {readonly Span[]} others
 * @returns {MoveVerdict}
 */
function verdictBesideNeighbour(self, neighbour, others) {
  const union = /** @type {[number, number]} */ ([
    Math.min(self.left, neighbour.left),
    Math.max(self.right, neighbour.right),
  ]);
  const thirdColumnOverlaps = others.some(
    (span) => span.key !== neighbour.key && overlapMm(union, span) > TOL_MM,
  );
  const memberTest = self.memberMisaligned || neighbour.memberMisaligned;
  if (neighbour.structural)
    return {
      cls: "corner",
      neighbour,
      overlapAlso: thirdColumnOverlaps || memberTest,
    };
  if (thirdColumnOverlaps || memberTest) {
    return {
      cls: "blocked by overlap",
      sub: blockedReason(thirdColumnOverlaps, memberTest),
      neighbour,
    };
  }
  return {
    cls: neighbour.occupied ? "occupied and aligned" : "empty column",
    neighbour,
  };
}

/**
 * @param {boolean} thirdColumnOverlaps
 * @param {boolean} memberTest
 * @returns {string}
 */
function blockedReason(thirdColumnOverlaps, memberTest) {
  if (thirdColumnOverlaps && memberTest) return "both tests";
  return thirdColumnOverlaps
    ? "ADR 0191 d3 third-column overlap only"
    : "members' extents differ only";
}
