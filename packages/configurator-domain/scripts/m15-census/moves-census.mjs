// The whole-grid check that an ordinary move is accepted (plan §9, "Move"): every placement-direction the census
// classes as *occupied and aligned* or *empty column* is handed to the real `moveColumn`, with the room's recorded
// column map, and the verdicts are tallied. Only a hood that would overlap (`MOVE_HOOD_OVERLAPS`) and a column off the
// whole-millimetre grid (`NON_INTEGER_MILLIMETRES`) may refuse one; any other code is a failure. Every Nth accepted
// move is also sampled: its result must hold no frame-overlap pair the start did not, and no refusal-severity
// validator issue the start did not, on the design after reconciliation.
//
// `moveColumn` exists only from the commit that added it, so unlike the rest of this harness this mode cannot run
// against older trees.
import { moveColumn } from "../../src/commands/move-column.ts";
import { derivePlacementRecords } from "../../src/void-engine.ts";
import { newFatalIssueCount } from "./attempt-verdict.mjs";
import { generate } from "./census-lib.mjs";
import { viewOf } from "./census-room.mjs";
import { overlappingFramePairs } from "./frame-overlap.mjs";
import { roomKey } from "./grid.mjs";
import { OCCURRED_AT, yieldEvery } from "./harness-context.mjs";
import { EXAMPLE_LIMIT, newMovesAccumulator } from "./moves-accumulator.mjs";
import { DIRECTIONS, moveClass, spansOf, tally } from "./spans.mjs";

/** @typedef {import("./grid.mjs").RoomInput} RoomInput */
/** @typedef {import("./extinde.mjs").DesignView} DesignView */
/** @typedef {import("./moves-accumulator.mjs").MovesAccumulator} MovesAccumulator */
/** @typedef {import("./spans.mjs").Span} Span */
/** @typedef {import("./spans.mjs").Direction} Direction */
/** @typedef {import("../../src/void-engine.js").PlacementRecord} PlacementRecord */
/** @typedef {import("../../src/commands/command-result.js").CommandSuccess} CommandSuccess */

const MOVABLE_CLASSES = ["occupied and aligned", "empty column"];

/**
 * One slice's running state: the tallies, how many accepted moves have been seen, and how often to sample one.
 * @typedef {object} SliceState
 * @property {MovesAccumulator} acc
 * @property {number} checkEvery
 * @property {number} acceptedSoFar
 */

/**
 * Where one move happens, for the examples.
 * @typedef {object} RoomContext
 * @property {string} roomKey
 * @property {number} depthMm
 */

/**
 * @param {Iterable<RoomInput>} rooms
 * @param {number} depthMm
 * @param {{ checkEvery: number }} options sample every `checkEvery`th accepted move of the slice
 * @returns {Promise<MovesAccumulator>}
 */
export async function runMovesSlice(rooms, depthMm, options) {
  const state = {
    acc: newMovesAccumulator(),
    checkEvery: options.checkEvery,
    acceptedSoFar: 0,
  };
  for (const room of rooms) {
    state.acc.rooms += 1;
    await yieldEvery(state.acc.rooms);
    const generated = generate(room, depthMm);
    if ("thrown" in generated || !generated.ok) continue;
    state.acc.composed += 1;
    moveEveryOrdinaryPlacement(viewOf(generated.design), state, {
      roomKey: roomKey(room),
      depthMm,
    });
  }
  return state.acc;
}

/**
 * @param {DesignView} view
 * @param {SliceState} state
 * @param {RoomContext} context
 */
function moveEveryOrdinaryPlacement(view, state, context) {
  const spans = spansOf(view.records, view.columns, view.catalog);
  const allSpans = [...spans.values()];
  const room = {
    view,
    pairsBefore: lazilyOnce(() => overlappingFramePairs(view.records)),
  };
  for (const record of view.records) {
    const self = spans.get(record.col);
    if (self === undefined) continue;
    const onWall = allSpans.filter((span) => span.wall === self.wall);
    for (const dir of DIRECTIONS) {
      const cls = moveClass(self, dir, onWall).cls;
      if (MOVABLE_CLASSES.includes(cls)) {
        attemptMove(room, { record, dir, cls }, state, context);
      }
    }
  }
}

/**
 * @template T
 * @param {() => T} compute
 * @returns {() => T} the same function, computing on first use only
 */
function lazilyOnce(compute) {
  /** @type {{ value: T } | undefined} */
  let cached;
  return () => (cached ??= { value: compute() }).value;
}

/**
 * Moves one placement one way, tallies the verdict, and samples an accepted move.
 * @param {{ view: DesignView, pairsBefore: () => Set<string> }} room
 * @param {{ record: PlacementRecord, dir: Direction, cls: string }} move
 * @param {SliceState} state
 * @param {RoomContext} context
 */
function attemptMove(room, move, state, context) {
  const { view } = room;
  const { acc } = state;
  tally(acc.attemptedByClass, move.cls);
  const result = moveColumn({
    design: view.design,
    catalog: view.catalog,
    columns: view.recorded,
    target: { kind: "placement", id: move.record.id },
    towards: move.dir,
    occurredAt: OCCURRED_AT,
  });
  if (!result.ok) {
    recordRefusal(acc, result.reason.code, move, context);
    return;
  }
  tally(acc.acceptedByClass, move.cls);
  state.acceptedSoFar += 1;
  if (isSampled(state)) {
    checkAcceptedMove(view, result, room.pairsBefore(), acc, {
      ...context,
      label: `${move.record.id} ${move.dir}`,
    });
  }
}

/**
 * @param {SliceState} state
 * @returns {boolean} whether the accepted move just counted is every `checkEvery`th one
 */
function isSampled(state) {
  return state.acceptedSoFar % state.checkEvery === 0;
}

/**
 * @param {MovesAccumulator} acc
 * @param {string} code
 * @param {{ record: PlacementRecord, dir: Direction, cls: string }} move
 * @param {RoomContext} context
 */
function recordRefusal(acc, code, move, context) {
  tally(acc.refusedByClassAndCode, `${move.cls} | ${code}`);
  const examples = (acc.refusalExamples[code] ??= []);
  if (examples.length < EXAMPLE_LIMIT) {
    examples.push(
      `${context.roomKey} @${String(context.depthMm)} ${move.record.id} ${move.dir} (${move.cls})`,
    );
  }
}

/**
 * The sampled checks on one accepted move's result.
 * @param {DesignView} view
 * @param {CommandSuccess} result
 * @param {Set<string>} pairsBefore
 * @param {MovesAccumulator} acc
 * @param {RoomContext & { label: string }} context
 */
function checkAcceptedMove(view, result, pairsBefore, acc, context) {
  acc.checked += 1;
  const after = derivePlacementRecords(result.design, view.catalog);
  const newPairs = [...overlappingFramePairs(after)].filter(
    (pair) => !pairsBefore.has(pair),
  );
  const newIssues = newFatalIssueCount(view, result);
  if (newPairs.length > 0) acc.checkedWithNewPair += 1;
  if (newIssues > 0) acc.checkedWithNewFatalIssue += 1;
  const isFailure = newPairs.length > 0 || newIssues > 0;
  if (isFailure && acc.checkExamples.length < EXAMPLE_LIMIT) {
    acc.checkExamples.push(
      `${context.roomKey} @${String(context.depthMm)} ${context.label}: ${String(newPairs.length)} new pairs (${newPairs.join(", ")}), ${String(newIssues)} new fatal issues`,
    );
  }
}
