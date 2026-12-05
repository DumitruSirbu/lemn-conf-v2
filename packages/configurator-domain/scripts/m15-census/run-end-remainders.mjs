// M15 plan §13, addition 3: the bare run-end remainders `0 < r < 200`, by cause: the baseline plan §9's AC-G1 is measured against.
//
// The remainder is read from the generation log's plan, which `generateKitchen` stores after its last plan step
// (`planComposition`, `generate-kitchen.ts`: composer, then `withTheFreeEndsFilled`). A remainder the fill took is
// already 0 there, so every figure left is a bare end.
import {
  OVEN_TOWER_BUILD_ID,
  DOOR_COLUMN_BUILD_ID,
} from "../../src/generation/tall-end-rule.ts";
import { DOOR_BASE_BUILD_ID } from "../../src/generation/body-choice.ts";
import { ABSORB_STEP_MM } from "../../src/generation/leftover-rule.ts";
import { WALL_CABINET_BUILD_ID } from "../../src/generation/upper-policy.ts";
import { tally } from "./spans.mjs";

/** @typedef {import("../../src/generation/generate-kitchen.js").GenerationLog} GenerationLog */
/** @typedef {import("../../src/generation/run-layout.js").UPlannedGenerationBase} PlannedBase */
/** @typedef {import("../../src/void-engine.js").BodyCatalog} BodyCatalog */
/** @typedef {import("./spans.mjs").Span} Span */
/** @typedef {import("./census-acc.mjs").CensusAccumulator} CensusAccumulator */

export const BARE_REMAINDER_BELOW_MM = 200;
/** The width the fill's tolerance in the built design is judged by: plan and design are both whole millimetres. */
const BUILT_MATCH_TOLERANCE_MM = 1;

/**
 * The cause names, in the order the README states them.
 */
export const REMAINDER_CAUSES = {
  fridgeStepResidue:
    "beside the fridge, door cabinet inboard: less than one 50 mm step left (C5 took the whole steps)",
  fridgeCeilingLimited:
    "beside the fridge, door cabinet inboard: a step or more left because the cabinet reached its ceiling (C5)",
  fridgeNoDoorCabinet:
    "beside the fridge, inboard body is not a door cabinet (C5 does not apply)",
  tallColumnAtEnd: "a tall column ends the run (E6 or O10 left the remainder)",
  noAbsorbReachesIt:
    "no absorb rule reaches the end: whole-module leftover under the fill floor",
  fillFloorOrMore:
    "at or above the fill floor yet still bare (the fill should have taken it)",
  basePlannedButNotPlaced:
    "a planned base on this wall was not placed, so the plan's figure is not the bare floor",
  noBaseOnWall:
    "no planned base stands on the wall: the whole free run is the remainder (a stub past the corner)",
};

/**
 * What a wall's free end looks like to the rules that run before the fill.
 * @param {object} wall
 * @param {number} wall.remainderMm
 * @param {readonly PlannedBase[]} wall.basesLowToHigh
 * @param {number} wall.fillFloorMm
 * @param {boolean} wall.hasUnplacedBase
 * @returns {string}
 */
export function causeOfRemainder({
  remainderMm,
  basesLowToHigh,
  fillFloorMm,
  hasUnplacedBase,
}) {
  if (hasUnplacedBase) return REMAINDER_CAUSES.basePlannedButNotPlaced;
  if (remainderMm >= fillFloorMm) return REMAINDER_CAUSES.fillFloorOrMore;
  const last = basesLowToHigh.at(-1);
  if (last === undefined) return REMAINDER_CAUSES.noBaseOnWall;
  if (last.role === "fridge")
    return causeBesideTheFridge(last, basesLowToHigh, remainderMm);
  if (
    last.buildId === OVEN_TOWER_BUILD_ID ||
    last.buildId === DOOR_COLUMN_BUILD_ID
  ) {
    return REMAINDER_CAUSES.tallColumnAtEnd;
  }
  return REMAINDER_CAUSES.noAbsorbReachesIt;
}

/**
 * @param {PlannedBase} fridge
 * @param {readonly PlannedBase[]} basesLowToHigh
 * @param {number} remainderMm
 * @returns {string}
 */
function causeBesideTheFridge(fridge, basesLowToHigh, remainderMm) {
  const inboard = basesLowToHigh.find((base) => base.endMm === fridge.startMm);
  if (inboard?.buildId !== DOOR_BASE_BUILD_ID)
    return REMAINDER_CAUSES.fridgeNoDoorCabinet;
  return remainderMm < ABSORB_STEP_MM
    ? REMAINDER_CAUSES.fridgeStepResidue
    : REMAINDER_CAUSES.fridgeCeilingLimited;
}

/**
 * The narrowest width the fill's column accepts (`declaredFreeEndFill`): the larger of the two bodies' floors.
 * @param {BodyCatalog} catalog
 * @returns {number}
 */
export function fillFloorOf(catalog) {
  const floors = [DOOR_BASE_BUILD_ID, WALL_CABINET_BUILD_ID].map(
    (buildId) => catalog.get(buildId)?.minWidthMm,
  );
  if (floors.some((floor) => floor === undefined)) {
    throw new Error(
      "m15-census: the catalogue declares no width floor for the fill's bodies",
    );
  }
  return Math.max(...floors.map((floor) => floor ?? 0));
}

/**
 * @typedef {object} RemainderContext
 * @property {string} roomKey
 * @property {BodyCatalog} catalog
 * @property {ReadonlyMap<string, Span>} spans the built design's columns
 */

/**
 * @typedef {object} BareEnd
 * @property {string} wall
 * @property {number} remainderMm
 * @property {readonly PlannedBase[]} basesLowToHigh the wall's planned bases, corner to free end
 * @property {string} cause
 */

/**
 * The walls of a composed room whose remainder is bare: above zero and below `belowMm`.
 * @param {GenerationLog} log
 * @param {{ belowMm: number, fillFloorMm: number }} limits
 * @returns {BareEnd[]}
 */
export function bareEndsOf(log, { belowMm, fillFloorMm }) {
  const { plan } = log;
  /** @type {Partial<Record<string, number>>} */
  const remainderByWall = plan.remainderMm;
  const unplacedBaseIds = new Set(
    log.steps
      .filter((step) => step.status === "not_placed")
      .map((step) => step.id),
  );
  /** @type {BareEnd[]} */
  const ends = [];
  for (const [wall, remainderMm] of Object.entries(remainderByWall)) {
    if (remainderMm === undefined || remainderMm <= 0 || remainderMm >= belowMm)
      continue;
    const basesLowToHigh = plan.bases
      .filter((base) => base.wall === wall)
      .sort((a, b) => a.endMm - b.endMm);
    const cause = causeOfRemainder({
      remainderMm,
      basesLowToHigh,
      fillFloorMm,
      hasUnplacedBase: basesLowToHigh.some((base) =>
        unplacedBaseIds.has(base.id),
      ),
    });
    ends.push({ wall, remainderMm, basesLowToHigh, cause });
  }
  return ends;
}

/**
 * Tallies every wall's remainder of one composed room.
 * @param {GenerationLog} log
 * @param {RemainderContext} context
 * @param {CensusAccumulator} acc
 */
export function measureRunEndRemainders(log, context, acc) {
  const fillFloorMm = fillFloorOf(context.catalog);
  tally(acc.fillFloorSeen, String(fillFloorMm));
  for (const remainderMm of Object.values(log.plan.remainderMm)) {
    if (remainderMm >= fillFloorMm) acc.remainderAtOrAboveFloor += 1;
  }
  const ends = bareEndsOf(log, {
    belowMm: BARE_REMAINDER_BELOW_MM,
    fillFloorMm,
  });
  for (const { wall, remainderMm, basesLowToHigh, cause } of ends) {
    acc.bareRemainders += 1;
    tally(acc.bareRemainderByCause, cause);
    tally(
      acc.bareRemainderByEndBody,
      basesLowToHigh.at(-1)?.buildId ?? "(no base on the wall)",
    );
    tally(acc.bareRemainderByWall, wall);
    tally(acc.bareRemainderMm, String(remainderMm));
    if (!isStandingInTheBuiltDesign(context.spans, wall, remainderMm))
      acc.remainderNotInBuiltDesign += 1;
    if (acc.bareRemainderExamples.length < 8) {
      acc.bareRemainderExamples.push(
        `${context.roomKey} wall ${wall} r=${String(remainderMm)}: ${cause}`,
      );
    }
  }
}

/**
 * Whether the built design holds an empty column on `wall` of about the remainder's width: the plan's figure
 * confirmed against what was built, not against the plan's own arithmetic.
 * @param {ReadonlyMap<string, Span>} spans
 * @param {string} wall
 * @param {number} remainderMm
 * @returns {boolean}
 */
function isStandingInTheBuiltDesign(spans, wall, remainderMm) {
  return [...spans.values()].some(
    (span) =>
      span.wall === wall &&
      !span.occupied &&
      Math.abs(span.right - span.left - remainderMm) <=
        BUILT_MATCH_TOLERANCE_MM,
  );
}
