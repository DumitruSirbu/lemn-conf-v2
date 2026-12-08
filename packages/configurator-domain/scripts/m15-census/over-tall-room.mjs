// M16 W0, one composed room: where the full-height bodies stand, what stands over each, and every wall-level or
// top-level void of 200 mm or more, classified by what is under it and by the rule that explains it. Read-only.
import { isBackWallBaseOnly } from "../../src/generation/run-layout.ts";
import { LEVEL_SNAP_M, LEVELS, recomputeVoids } from "../../src/void-engine.ts";
import {
  CEILING_UNDER_2600_RULE,
  FULL_HEIGHT_BAND,
  LARGE_U_WALL_A_RULE,
  NOTHING_UNDER,
  OTHER_RULE,
  OVER_FULL_HEIGHT_RULE,
} from "./over-tall-vocabulary.mjs";
import { worldAlongMm } from "./spans.mjs";

/** @typedef {import("../../src/void-engine.js").PlacementRecord} PlacementRecord */
/** @typedef {import("../../src/void-engine.js").VoidRecord} VoidRecord */
/** @typedef {import("./extinde.mjs").DesignView} DesignView */

/**
 * What stands over a full-height body: a placement on the same wall that overlaps it along the wall and starts at or
 * above its top.
 * @typedef {object} OverBody
 * @property {string} buildId
 * @property {number} y0Mm
 * @property {number} heightMm
 * @property {number} widthMm
 * @property {number} depthMm
 */

/**
 * @typedef {object} FullHeightBody
 * @property {string} id
 * @property {string} buildId
 * @property {string} wall
 * @property {number} alongMm
 * @property {number} widthMm
 * @property {number} y0Mm
 * @property {number} heightMm
 * @property {readonly OverBody[]} over empty when nothing stands over it
 */

/**
 * @typedef {object} ClassifiedVoid
 * @property {string} wall
 * @property {number} alongMm
 * @property {number} widthMm
 * @property {number} y0Mm
 * @property {number} heightMm
 * @property {string} under the build id of the full-height body under it, else of the highest body under it, else `nothing`
 * @property {string} underBand `column` for a full-height body, else the band of `under`, else `none`
 * @property {string} rule one of `VOID_RULES` (`over-tall-vocabulary.mjs`)
 */

/**
 * @typedef {object} OverTallRoom
 * @property {string} roomKey
 * @property {number} ceilingMm
 * @property {number} placements
 * @property {boolean} isLargeUBackWall whether `isBackWallBaseOnly` holds for the room
 * @property {readonly FullHeightBody[]} bodies
 * @property {readonly ClassifiedVoid[]} voids
 */

const NO_BAND = "none";
const STANDARD_CEILING_MM = 2600;
const MIN_VOID_WIDTH_M = 0.2;
const WIDTH_EPSILON_M = 1e-6;
const MM_PER_M = 1000;
const WALL_LEVEL_START_M = wallLevelStartM();

/** @returns {number} where the wall row's level starts, in metres: the second of `LEVELS` (base, wall, top) */
function wallLevelStartM() {
  const wallLevel = LEVELS[1];
  if (wallLevel === undefined)
    throw new Error("over-tall: LEVELS declares no wall level");
  return wallLevel[0];
}

/**
 * @param {DesignView} view
 * @param {string} roomKey
 * @returns {OverTallRoom}
 */
export function measureOverTallRoom(view, roomKey) {
  const { design, records, columns } = view;
  const isLargeUBackWall = isBackWallBaseOnly(design.room);
  const ceilingMm = design.room.heightMm;
  const voids = recomputeVoids(records, columns)
    .filter(isWallOrTopLevelAndWideEnough)
    .map((void_) =>
      classifyVoid(void_, records, { isLargeUBackWall, ceilingMm }),
    );
  return {
    roomKey,
    ceilingMm,
    placements: design.placements.length,
    isLargeUBackWall,
    bodies: records.filter(isFullHeight).map((body) => bodyOf(body, records)),
    voids,
  };
}

/** @param {PlacementRecord} record */
function isFullHeight(record) {
  return record.band === FULL_HEIGHT_BAND;
}

/**
 * A void whose top is above the base row's line and that is at least 200 mm wide. The top, not the start, so a span
 * that begins mid-level and runs on up (`collapseMidLevelStart`) is a wall-level void too.
 * @param {VoidRecord} void_
 */
function isWallOrTopLevelAndWideEnough(void_) {
  const isAboveTheBaseRow =
    void_.y0 + void_.h > WALL_LEVEL_START_M - LEVEL_SNAP_M;
  return isAboveTheBaseRow && void_.w >= MIN_VOID_WIDTH_M - WIDTH_EPSILON_M;
}

/**
 * @param {PlacementRecord} body
 * @param {readonly PlacementRecord[]} records
 * @returns {FullHeightBody}
 */
function bodyOf(body, records) {
  const bodyTopM = body.frame.y0 + body.frame.h;
  const over = records
    .filter(
      (other) =>
        other !== body &&
        other.wall === body.wall &&
        overlapAlongWallM(body.wall, other.frame, body.frame) >
          WIDTH_EPSILON_M &&
        other.frame.y0 >= bodyTopM - LEVEL_SNAP_M,
    )
    .map((other) => ({
      buildId: other.buildId,
      y0Mm: toMm(other.frame.y0),
      heightMm: toMm(other.frame.h),
      widthMm: toMm(other.frame.w),
      depthMm: toMm(other.frame.d),
    }));
  return {
    id: body.id,
    buildId: body.buildId,
    wall: body.wall,
    alongMm: toMm(alongCentreM(body.wall, body.frame)),
    widthMm: toMm(body.frame.w),
    y0Mm: toMm(body.frame.y0),
    heightMm: toMm(body.frame.h),
    over,
  };
}

/**
 * @param {VoidRecord} void_
 * @param {readonly PlacementRecord[]} records
 * @param {{ isLargeUBackWall: boolean, ceilingMm: number }} room
 * @returns {ClassifiedVoid}
 */
function classifyVoid(void_, records, room) {
  const under = bodyUnder(void_, records);
  return {
    wall: void_.wall,
    alongMm: toMm(alongCentreM(void_.wall, void_)),
    widthMm: toMm(void_.w),
    y0Mm: toMm(void_.y0),
    heightMm: toMm(void_.h),
    under: under?.buildId ?? NOTHING_UNDER,
    underBand: under?.band ?? NO_BAND,
    rule: ruleOf(void_, under, room),
  };
}

/**
 * The first rule that holds, in `VOID_RULES` order. `under` is kept apart from it, so a void the large U or the
 * ceiling explains still says whether a full-height body stands under it.
 * @param {VoidRecord} void_
 * @param {PlacementRecord | undefined} under
 * @param {{ isLargeUBackWall: boolean, ceilingMm: number }} room
 * @returns {string}
 */
function ruleOf(void_, under, room) {
  if (room.isLargeUBackWall && void_.wall === "A") return LARGE_U_WALL_A_RULE;
  if (isCappedByALowCeiling(void_, room.ceilingMm))
    return CEILING_UNDER_2600_RULE;
  if (under !== undefined && isFullHeight(under)) return OVER_FULL_HEIGHT_RULE;
  return OTHER_RULE;
}

/**
 * @param {VoidRecord} void_
 * @param {number} ceilingMm
 */
function isCappedByALowCeiling(void_, ceilingMm) {
  return (
    ceilingMm < STANDARD_CEILING_MM && toMm(void_.y0 + void_.h) >= ceilingMm - 1
  );
}

/**
 * What stands directly under a void: a full-height body on its wall that overlaps it along the wall, else the
 * overlapping placement with the highest top that ends at or below the void's start.
 * @param {VoidRecord} void_
 * @param {readonly PlacementRecord[]} records
 * @returns {PlacementRecord | undefined}
 */
function bodyUnder(void_, records) {
  const below = records.filter(
    (record) =>
      record.wall === void_.wall &&
      overlapAlongWallM(void_.wall, record.frame, void_) > WIDTH_EPSILON_M &&
      record.frame.y0 + record.frame.h <= void_.y0 + LEVEL_SNAP_M,
  );
  const fullHeight = below.find(isFullHeight);
  if (fullHeight !== undefined) return fullHeight;
  return below.reduce(
    /** @param {PlacementRecord | undefined} highest @param {PlacementRecord} record */
    (highest, record) =>
      highest === undefined ||
      record.frame.y0 + record.frame.h > highest.frame.y0 + highest.frame.h
        ? record
        : highest,
    undefined,
  );
}

/**
 * How far two boxes on one wall overlap along it, in metres: the part of their along-wall spans they share.
 * @param {string} wall
 * @param {{ x: number, z: number, w: number }} left
 * @param {{ x: number, z: number, w: number }} right
 * @returns {number}
 */
function overlapAlongWallM(wall, left, right) {
  const leftCentre = alongCentreM(wall, left);
  const rightCentre = alongCentreM(wall, right);
  return (
    Math.min(leftCentre + left.w / 2, rightCentre + right.w / 2) -
    Math.max(leftCentre - left.w / 2, rightCentre - right.w / 2)
  );
}

/**
 * @param {string} wall
 * @param {{ x: number, z: number }} box
 * @returns {number}
 */
function alongCentreM(wall, box) {
  return worldAlongMm(wall, box) / MM_PER_M;
}

/** @param {number} metres */
function toMm(metres) {
  return Math.round(metres * MM_PER_M);
}
