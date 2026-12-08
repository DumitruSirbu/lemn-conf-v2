// M16 W0, one slice: generates every grid room and folds `measureOverTallRoom`'s record into the slice's accumulator,
// which `CENSUS_MODE=over-tall` writes as JSON and `aggregate-over-tall.mjs` sums. Read-only.
import { generate } from "./census-lib.mjs";
import { viewOf } from "./census-room.mjs";
import { roomKey } from "./grid.mjs";
import { yieldEvery } from "./harness-context.mjs";
import { measureOverTallRoom } from "./over-tall-room.mjs";
import {
  EXAMPLE_LIMIT,
  FULL_HEIGHT_BAND,
  VOID_RULES,
} from "./over-tall-vocabulary.mjs";
import { tally } from "./spans.mjs";

/** @typedef {import("./grid.mjs").RoomInput} RoomInput */
/** @typedef {import("./jsonl-writer.mjs").JsonlWriter} JsonlWriter */
/** @typedef {import("./over-tall-room.mjs").OverTallRoom} OverTallRoom */
/** @typedef {import("./spans.mjs").Tally} Tally */

/** The largest value seen and the room that held it. Summing two accumulators keeps the larger. */
/** @typedef {{ max: number, room: string }} Largest */

/**
 * @typedef {object} RuleCount
 * @property {number} count
 * @property {Tally} byUnder the build id under the void, or `nothing`
 * @property {Tally} byWall
 * @property {Tally} byHeightMm
 * @property {string[]} examples
 */

/**
 * @typedef {object} OverTallAccumulator
 * @property {number} ceilingMm
 * @property {number} depthMm
 * @property {number} rooms
 * @property {number} composed
 * @property {number} refused
 * @property {number} thrown
 * @property {string[]} thrownExamples
 * @property {Largest} maxPlacements
 * @property {number} fullHeightBodies
 * @property {number} fullHeightBodiesWithNothingOver
 * @property {Tally} fullHeightByBuildId
 * @property {Tally} fullHeightWithNothingOverByBuildId
 * @property {Tally} fullHeightByWall
 * @property {Tally} standsOver what stands over a full-height body: `buildId y0 height`
 * @property {string[]} nothingOverExamples
 * @property {number} largeUComposed
 * @property {number} largeUWithFullHeightOnWallA
 * @property {number} largeUWallAFullHeightBodies
 * @property {Largest} largeUWallAMostFullHeightBodies
 * @property {Tally} largeUWallAFullHeightByBuildId
 * @property {string[]} largeUWallAExamples
 * @property {number} voids
 * @property {Record<string, RuleCount>} voidsByRule keyed by `VOID_RULES`
 */

const THROWN_EXAMPLE_LIMIT = 5;

/** @returns {OverTallAccumulator} */
export function newOverTallAccumulator() {
  return {
    ceilingMm: 0,
    depthMm: 0,
    rooms: 0,
    composed: 0,
    refused: 0,
    thrown: 0,
    thrownExamples: [],
    maxPlacements: { max: 0, room: "" },
    fullHeightBodies: 0,
    fullHeightBodiesWithNothingOver: 0,
    fullHeightByBuildId: {},
    fullHeightWithNothingOverByBuildId: {},
    fullHeightByWall: {},
    standsOver: {},
    nothingOverExamples: [],
    largeUComposed: 0,
    largeUWithFullHeightOnWallA: 0,
    largeUWallAFullHeightBodies: 0,
    largeUWallAMostFullHeightBodies: { max: 0, room: "" },
    largeUWallAFullHeightByBuildId: {},
    largeUWallAExamples: [],
    voids: 0,
    voidsByRule: Object.fromEntries(
      VOID_RULES.map((rule) => [
        rule,
        { count: 0, byUnder: {}, byWall: {}, byHeightMm: {}, examples: [] },
      ]),
    ),
  };
}

/**
 * @param {Iterable<RoomInput>} rooms
 * @param {number} depthMm the cabinet depth every room is generated at
 * @param {JsonlWriter | undefined} [records] when given, every composed room's record is written to it
 * @returns {Promise<OverTallAccumulator>}
 */
export async function runOverTallSlice(rooms, depthMm, records) {
  const acc = newOverTallAccumulator();
  acc.depthMm = depthMm;
  for (const room of rooms) {
    acc.rooms += 1;
    acc.ceilingMm = room.heightMm;
    await yieldEvery(acc.rooms);
    const key = roomKey(room);
    const out = generate(room, depthMm);
    if ("thrown" in out) {
      acc.thrown += 1;
      if (acc.thrownExamples.length < THROWN_EXAMPLE_LIMIT)
        acc.thrownExamples.push(`${key}: ${out.thrown}`);
    } else if (!out.ok) {
      acc.refused += 1;
    } else {
      acc.composed += 1;
      const record = measureOverTallRoom(viewOf(out.design), key);
      records?.write(record);
      foldRoomInto(acc, record);
    }
  }
  return acc;
}

/**
 * @param {OverTallAccumulator} acc
 * @param {OverTallRoom} record
 */
function foldRoomInto(acc, record) {
  if (record.placements > acc.maxPlacements.max)
    acc.maxPlacements = { max: record.placements, room: record.roomKey };
  foldBodies(acc, record);
  foldVoids(acc, record);
}

/**
 * @param {OverTallAccumulator} acc
 * @param {OverTallRoom} record
 */
function foldBodies(acc, record) {
  for (const body of record.bodies) {
    acc.fullHeightBodies += 1;
    tally(acc.fullHeightByBuildId, body.buildId);
    tally(acc.fullHeightByWall, body.wall);
    if (body.over.length === 0) {
      acc.fullHeightBodiesWithNothingOver += 1;
      tally(acc.fullHeightWithNothingOverByBuildId, body.buildId);
      pushExample(acc.nothingOverExamples, describeBody(record, body));
    }
    for (const over of body.over)
      tally(
        acc.standsOver,
        `${over.buildId} y0 ${String(over.y0Mm)} h ${String(over.heightMm)}`,
      );
  }
  foldLargeUWallA(acc, record);
}

/**
 * The full-height bodies on wall A of a large U, the room `isBackWallBaseOnly` names.
 * @param {OverTallAccumulator} acc
 * @param {OverTallRoom} record
 */
function foldLargeUWallA(acc, record) {
  if (!record.isLargeUBackWall) return;
  acc.largeUComposed += 1;
  const onWallA = record.bodies.filter((body) => body.wall === "A");
  if (onWallA.length === 0) return;
  acc.largeUWithFullHeightOnWallA += 1;
  acc.largeUWallAFullHeightBodies += onWallA.length;
  if (onWallA.length > acc.largeUWallAMostFullHeightBodies.max)
    acc.largeUWallAMostFullHeightBodies = {
      max: onWallA.length,
      room: record.roomKey,
    };
  for (const body of onWallA) {
    tally(acc.largeUWallAFullHeightByBuildId, body.buildId);
    pushExample(acc.largeUWallAExamples, describeBody(record, body));
  }
}

/**
 * @param {OverTallAccumulator} acc
 * @param {OverTallRoom} record
 */
function foldVoids(acc, record) {
  for (const found of record.voids) {
    const ruleCount = acc.voidsByRule[found.rule];
    if (ruleCount === undefined)
      throw new Error(
        `over-tall: a void carries the unknown rule "${found.rule}"`,
      );
    acc.voids += 1;
    ruleCount.count += 1;
    tally(ruleCount.byUnder, found.under);
    tally(ruleCount.byWall, found.wall);
    tally(ruleCount.byHeightMm, String(found.heightMm));
    pushExample(
      ruleCount.examples,
      `${record.roomKey} ${found.wall}@${String(found.alongMm)} w${String(found.widthMm)} ` +
        `y0 ${String(found.y0Mm)} h ${String(found.heightMm)} under ${found.under}` +
        (found.underBand === FULL_HEIGHT_BAND ? " (full height)" : ""),
    );
  }
}

/**
 * @param {OverTallRoom} record
 * @param {OverTallRoom["bodies"][number]} body
 * @returns {string}
 */
function describeBody(record, body) {
  const over = body.over.map(
    (one) => `${one.buildId} y0 ${String(one.y0Mm)} h ${String(one.heightMm)}`,
  );
  return (
    `${record.roomKey} ${body.buildId} ${body.wall}@${String(body.alongMm)} w${String(body.widthMm)} ` +
    `y0 ${String(body.y0Mm)} h ${String(body.heightMm)} over: ${over.length === 0 ? "nothing" : over.join(", ")}`
  );
}

/**
 * @param {string[]} examples
 * @param {string} example
 */
function pushExample(examples, example) {
  if (examples.length < EXAMPLE_LIMIT) examples.push(example);
}
