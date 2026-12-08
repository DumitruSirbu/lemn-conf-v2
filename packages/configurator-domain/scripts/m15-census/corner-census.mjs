// The corner census (M17 W0, plan §6 item 3): for each corner of each composed room, seen from each of its two walls,
// what stands beside the corner assembly, what today's `moveColumn` says about a move toward it, what stands past the
// corner on the other wall, whether the two have the same width, whether they are aligned, and what the hood checks
// predict. The unit is one side (`<corner> <wall>`): the column nearest the assembly on that wall (the *selected*
// column) and the first column past the other wall's assembly (the *partner*), ADR 0195 decisions 1 to 6.
//
// It reads the finished design and changes nothing. A jump is never run: `moveColumn` is called only for TODAY's
// verdict toward the corner, and the hood outcome is a prediction (`corner-hood.mjs`).
import { moveColumn } from "../../src/commands/move-column.ts";
import { generate } from "./census-lib.mjs";
import { viewOf } from "./census-room.mjs";
import { addExample, newCornerAccumulator } from "./corner-accumulator.mjs";
import {
  assemblyOf,
  cornerEnd,
  cornerWalls,
  farEdgeMm,
  firstColumnPast,
  hasThirdColumnOver,
  separationMm,
} from "./corner-geometry.mjs";
import {
  hasAHoodWiderThanItself,
  holdsAHood,
  predictedHoodOutcome,
} from "./corner-hood.mjs";
import { roomKey, ROOM_HEIGHT_MM } from "./grid.mjs";
import { catalogueReach, offWallReachMm } from "./reach-table.mjs";
import { OCCURRED_AT, yieldEvery } from "./harness-context.mjs";
import { EXTRACTOR_HOOD_KIND } from "../../src/body-kinds.ts";
import { spansOf, TOL_MM, tally } from "./spans.mjs";

/** @typedef {import("./grid.mjs").RoomInput} RoomInput */
/** @typedef {import("./extinde.mjs").DesignView} DesignView */
/** @typedef {import("./corner-accumulator.mjs").CornerAccumulator} CornerAccumulator */
/** @typedef {import("./corner-geometry.mjs").End} End */
/** @typedef {import("./spans.mjs").Span} Span */

/**
 * One wall of one corner: its columns, the corner assembly on it, and the first column past it.
 * @typedef {object} Side
 * @property {string} corner
 * @property {string} wall
 * @property {End} end
 * @property {readonly Span[]} wallSpans
 * @property {{ structural: Span[], gaps: Span[], all: Span[] }} assembly
 * @property {number} farEdgeMm
 * @property {Span | undefined} first
 */

/**
 * @typedef {object} RoomContext
 * @property {string} roomKey
 * @property {number} depthMm
 * @property {boolean} isApproved whether every wall is at or above the approved minimum (ADR 0125)
 * @property {boolean} isWitness whether the side's full record is kept
 */

/** The rooms ADR 0195 names as witnesses, run at both depths: the owner's L and the two U rooms with unrecorded space,
 *  then the approved minimum rooms (ADR 0125), kept so that a room that does not compose says so. */
const WITNESS_ROOMS = /** @type {RoomInput[]} */ ([
  { shape: "L", widthMm: 3600, depthMm: 2400, heightMm: ROOM_HEIGHT_MM },
  {
    shape: "L",
    widthMm: 3600,
    depthMm: 2400,
    heightMm: ROOM_HEIGHT_MM,
    cornerDirection: "right",
  },
  {
    shape: "U",
    widthMm: 3651,
    depthMm: 2653,
    wallCMm: 2777,
    heightMm: ROOM_HEIGHT_MM,
  },
  {
    shape: "U",
    widthMm: 2827,
    depthMm: 3540,
    wallCMm: 3653,
    heightMm: ROOM_HEIGHT_MM,
  },
  { shape: "L", widthMm: 900, depthMm: 1000, heightMm: ROOM_HEIGHT_MM },
  {
    shape: "U",
    widthMm: 2700,
    depthMm: 1000,
    wallCMm: 1000,
    heightMm: ROOM_HEIGHT_MM,
  },
]);

/**
 * The smallest room the owner approved (ADR 0125, `approved-room-policy.ts`), per shape.
 * @type {Record<string, { widthMm: number, depthMm: number, wallCMm: number }>}
 */
const APPROVED_MINIMA_MM = {
  L: { widthMm: 900, depthMm: 1000, wallCMm: 0 },
  U: { widthMm: 2700, depthMm: 1000, wallCMm: 1000 },
};

/**
 * @param {string} slice `witness`, or a slice of the grid
 * @param {(slice: string) => Iterable<RoomInput>} gridRooms
 * @returns {Iterable<RoomInput>}
 */
export function cornerRoomsOfSlice(slice, gridRooms) {
  return slice === "witness" ? WITNESS_ROOMS : gridRooms(slice);
}

/**
 * @param {Iterable<RoomInput>} rooms
 * @param {number} depthMm
 * @param {{ isWitness: boolean }} options
 * @returns {Promise<CornerAccumulator>}
 */
export async function runCornerSlice(rooms, depthMm, options) {
  const acc = newCornerAccumulator();
  for (const room of rooms) {
    acc.rooms += 1;
    await yieldEvery(acc.rooms);
    const generated = generate(room, depthMm);
    if ("thrown" in generated || !generated.ok) {
      if (options.isWitness)
        acc.details.push({
          room: roomKey(room),
          depth: depthMm,
          composed: false,
          reason:
            "thrown" in generated ? generated.thrown : generated.reason.code,
        });
      continue;
    }
    acc.composed += 1;
    const context = {
      roomKey: roomKey(room),
      depthMm,
      isApproved: isApprovedRoom(room),
      isWitness: options.isWitness,
    };
    const view = viewOf(generated.design);
    tallyObservedReach(view, acc);
    censusCorners(view, acc, context);
  }
  if (options.isWitness) acc.catalogueReach = catalogueReach(depthMm);
  return acc;
}

/**
 * @param {DesignView} view
 * @param {CornerAccumulator} acc
 */
function tallyObservedReach(view, acc) {
  const roomWidthM = view.design.room.widthMm / 1000;
  for (const record of view.records) {
    const reachMm = offWallReachMm(record, roomWidthM);
    acc.reachMm[record.buildId] = Math.max(
      acc.reachMm[record.buildId] ?? 0,
      reachMm,
    );
  }
}

/**
 * @param {RoomInput} room
 * @returns {boolean}
 */
function isApprovedRoom(room) {
  const minima = APPROVED_MINIMA_MM[room.shape];
  if (minima === undefined) return false;
  return (
    room.widthMm >= minima.widthMm &&
    room.depthMm >= minima.depthMm &&
    (room.wallCMm ?? 0) >= minima.wallCMm
  );
}

/**
 * @param {DesignView} view
 * @param {CornerAccumulator} acc
 * @param {RoomContext} context
 */
function censusCorners(view, acc, context) {
  const spans = spansOf(view.records, view.columns, view.catalog);
  for (const [corner, walls] of cornerWalls(view.records)) {
    const [first, second] = walls;
    if (walls.length !== 2 || first === undefined || second === undefined) {
      tally(acc.anomalies, `${corner} corner on walls ${walls.join(",")}`);
      continue;
    }
    tally(acc.roomsWithCorner, corner);
    const sides = [first, second].map((wall) =>
      sideOf([...spans.values()], { corner, wall }),
    );
    for (const side of sides) tallyFarEdge(side, view, acc, context);
    const outcomes = [
      judgeSide(view, { side: sides[0], other: sides[1] }, acc, context),
      judgeSide(view, { side: sides[1], other: sides[0] }, acc, context),
    ];
    if (outcomes.some((outcome) => outcome.isSameWidth))
      tally(acc.roomsSameWidth, corner);
    if (outcomes.some((outcome) => outcome.isOffered))
      tally(acc.roomsOffered, corner);
  }
}

/**
 * @param {readonly Span[]} spans
 * @param {{ corner: string, wall: string }} where
 * @returns {Side}
 */
function sideOf(spans, where) {
  const wallSpans = spans.filter((span) => span.wall === where.wall);
  const assembly = assemblyOf(wallSpans, where.corner);
  const end = cornerEnd(where.wall, where.corner);
  const farEdge = farEdgeMm(assembly.all, end);
  return {
    ...where,
    end,
    wallSpans,
    assembly,
    farEdgeMm: farEdge,
    first: firstColumnPast(wallSpans, assembly, { end, farEdge }),
  };
}

/**
 * The assembly's far edge as a distance from the corner: the reach table's "narrowest assembly far edge" (plan §6 item 4).
 * @param {Side} side
 * @param {DesignView} view
 * @param {CornerAccumulator} acc
 * @param {RoomContext} context
 */
function tallyFarEdge(side, view, acc, context) {
  const wallLengthMm = side.wall === "A" ? view.design.room.widthMm : 0;
  const fromCornerMm =
    side.end === "lower" ? side.farEdgeMm : wallLengthMm - side.farEdgeMm;
  const key = `${side.corner} ${side.wall} | ${context.isApproved ? "approved" : "outside"} | ${String(fromCornerMm)}`;
  tally(acc.farEdge, key);
  acc.farEdgeRoom[key] ??= context.roomKey;
}

/**
 * What one side's census records, and whether the pair is a same-width pair and a jump that would be offered.
 * @param {DesignView} view
 * @param {{ side: Side | undefined, other: Side | undefined }} sides
 * @param {CornerAccumulator} acc
 * @param {RoomContext} context
 * @returns {{ isSameWidth: boolean, isOffered: boolean }}
 */
function judgeSide(view, sides, acc, context) {
  const { side, other } = sides;
  const none = { isSameWidth: false, isOffered: false };
  if (side === undefined || other === undefined) return none;
  const where = `${side.corner} ${side.wall}`;
  tally(acc.sides, where);
  const firstKind = kindOf(side.first);
  tally(acc.firstColumn, `${where} | ${firstKind}`);
  const detail = { room: context.roomKey, depth: context.depthMm, where };
  if (firstKind !== "occupied" || side.first === undefined) {
    keepDetail(acc, context, { ...detail, firstKind });
    return none;
  }
  const selected = side.first;
  const adjacency = adjacencyOf(selected, side);
  const verdict = todaysVerdict(view, selected, side.end);
  tally(acc.classes, `${where} | ${adjacency.flags}`);
  tally(acc.verdicts, `${where} | ${adjacency.flags} | ${verdict}`);
  tally(acc.separationMm, `${where} | ${String(adjacency.nearestPieceMm)}`);
  if (adjacency.nearestPieceMm >= 200)
    addExample(
      acc,
      "separation of 200 mm or more",
      `${context.roomKey} @${String(context.depthMm)} ${where}: ${String(adjacency.nearestPieceMm)} mm`,
    );
  addExample(
    acc,
    `${where} | ${adjacency.flags} | ${verdict}`,
    `${context.roomKey} @${String(context.depthMm)} ${selected.key}`,
  );
  const jump = judgeJump(view, { side, other, selected, adjacency }, acc);
  keepDetail(acc, context, { ...detail, firstKind, adjacency, verdict, jump });
  return jump;
}

/**
 * @param {Span | undefined} span
 * @returns {"occupied" | "gap" | "none" | "other corner's piece"}
 */
function kindOf(span) {
  if (span === undefined) return "none";
  if (span.members.some((member) => member.corner !== undefined))
    return "other corner's piece";
  return span.occupied ? "occupied" : "gap";
}

/**
 * How the selected column meets the assembly. The classes are not exclusive (ADR 0195 *Context*, "what those two counts
 * are not"), so they are joined into one key and an overlap is counted once.
 * @param {Span} selected
 * @param {Side} side
 * @returns {{ flags: string, nearestPieceMm: number }}
 */
function adjacencyOf(selected, side) {
  const nearestPieceMm = Math.min(
    ...side.assembly.structural
      .map((piece) => separationMm(selected, piece, side.end))
      .filter((distance) => distance >= -TOL_MM),
  );
  const isAbutted = (/** @type {Span} */ span) =>
    Math.abs(separationMm(selected, span, side.end)) <= TOL_MM;
  const flags = [
    nearestPieceMm <= TOL_MM ? "abuts" : "separated",
    side.assembly.gaps.some(isAbutted) ? "via-gap" : "",
    hasThirdColumnOver(side.wallSpans, selected, side.assembly.all)
      ? "blocked"
      : "",
  ].filter((flag) => flag !== "");
  return { flags: flags.join("+"), nearestPieceMm: round(nearestPieceMm) };
}

/**
 * Today's answer to a move toward the corner, from the real command.
 * @param {DesignView} view
 * @param {Span} selected
 * @param {End} towards
 * @returns {string} `accepted`, or the refusal's code
 */
function todaysVerdict(view, selected, towards) {
  const target =
    selected.members.find((member) => member.kind !== EXTRACTOR_HOOD_KIND) ??
    selected.members[0];
  if (target === undefined) return "no member";
  const result = moveColumn({
    design: view.design,
    catalog: view.catalog,
    columns: view.recorded,
    target: { kind: "placement", id: target.id },
    towards,
    occurredAt: OCCURRED_AT,
  });
  return result.ok ? "accepted" : result.reason.code;
}

/**
 * Partner, width, alignment and hood: whether a jump from this side would be offered.
 * @param {DesignView} view
 * @param {{ side: Side, other: Side, selected: Span, adjacency: { flags: string } }} jump
 * @param {CornerAccumulator} acc
 * @returns {{ isSameWidth: boolean, isOffered: boolean, partner: string, width?: string, alignment?: string, hood?: string }}
 */
function judgeJump(view, jump, acc) {
  const { side, other, selected } = jump;
  const where = `${side.corner} ${side.wall}`;
  const partner = other.first;
  const partnerClass = kindOf(partner);
  tally(acc.partner, `${where} | ${partnerClass}`);
  const none = { isSameWidth: false, isOffered: false, partner: partnerClass };
  if (partner === undefined || partnerClass === "other corner's piece")
    return none;
  const widthMm = selected.right - selected.left;
  const differenceMm = Math.round(partner.right - partner.left - widthMm);
  const isSameWidth = Math.abs(differenceMm) < TOL_MM;
  tally(
    acc.widths,
    `${where} | ${partnerClass} | ${isSameWidth ? "same" : "different"}`,
  );
  tally(
    acc.widthDelta,
    `${where} | ${partnerClass} | ${bucketOf(differenceMm)}`,
  );
  if (!isSameWidth)
    return { ...none, partner: partnerClass, width: "different" };
  const alignment = alignmentOf(jump, partner);
  tally(acc.alignment, `${where} | ${alignment}`);
  if (alignment !== "aligned")
    return {
      isSameWidth,
      isOffered: false,
      partner: partnerClass,
      width: "same",
      alignment,
    };
  const hood = hoodOf(view, { selected, partner }, { acc, where });
  const isOffered = hood === "no hood" || hood === "clear";
  if (isOffered) tally(acc.offered, where);
  return {
    isSameWidth,
    isOffered,
    partner: partnerClass,
    width: "same",
    alignment,
    hood,
  };
}

/**
 * Decision 6 on both walls, and the members of either column sharing one extent.
 * @param {{ side: Side, other: Side, selected: Span, adjacency: { flags: string } }} jump
 * @param {Span} partner
 * @returns {string} `aligned`, or what is not
 */
function alignmentOf(jump, partner) {
  const { other, selected } = jump;
  const reasons = [
    jump.adjacency.flags.includes("blocked")
      ? "third column on the selected wall"
      : "",
    hasThirdColumnOver(other.wallSpans, partner, other.assembly.all)
      ? "third column on the partner's wall"
      : "",
    selected.memberMisaligned || partner.memberMisaligned
      ? "members' extents differ"
      : "",
  ].filter((reason) => reason !== "");
  return reasons.length === 0
    ? "aligned"
    : `not aligned: ${reasons.join(" + ")}`;
}

/**
 * @param {DesignView} view
 * @param {{ selected: Span, partner: Span }} pair
 * @param {{ acc: CornerAccumulator, where: string }} into
 * @returns {string} the predicted hood outcome, or `no hood`
 */
function hoodOf(view, pair, into) {
  const carriers = [
    holdsAHood(pair.selected) ? "selected" : "",
    holdsAHood(pair.partner) ? "partner" : "",
  ].filter((carrier) => carrier !== "");
  if (carriers.length === 0) return "no hood";
  if (
    hasAHoodWiderThanItself(pair.selected) ||
    hasAHoodWiderThanItself(pair.partner)
  )
    tally(into.acc.hoodWiderThanColumn, into.where);
  const outcome = predictedHoodOutcome(view, pair);
  tally(into.acc.hood, `${into.where} | ${carriers.join(" + ")} | ${outcome}`);
  return outcome;
}

/**
 * @param {number} differenceMm
 * @returns {string}
 */
function bucketOf(differenceMm) {
  const size = Math.abs(differenceMm);
  if (size === 0) return "0";
  if (size < 50) return "1 to 49";
  if (size === 50) return "50";
  if (size < 100) return "51 to 99";
  if (size < 300) return "100 to 299";
  if (size < 600) return "300 to 599";
  return "600 or more";
}

/**
 * @param {number} valueMm
 * @returns {number} to a tenth of a millimetre, so float noise does not split a bucket
 */
function round(valueMm) {
  return Math.round(valueMm * 10) / 10;
}

/**
 * @param {CornerAccumulator} acc
 * @param {RoomContext} context
 * @param {Record<string, unknown>} detail
 */
function keepDetail(acc, context, detail) {
  if (context.isWitness) acc.details.push(detail);
}
