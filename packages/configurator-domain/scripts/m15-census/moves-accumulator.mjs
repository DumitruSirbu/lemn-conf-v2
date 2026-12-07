// What a slice of the moves census writes and the aggregate sums. Domain-free, so the aggregate can import it.

/** @typedef {import("./spans.mjs").Tally} Tally */

/** How many examples of a refusal code, or of a failed check, a slice and the aggregate keep. */
export const EXAMPLE_LIMIT = 10;

/**
 * Flat numbers and tallies, plus example lists keyed by refusal code, which the aggregate merges by hand.
 * @typedef {object} MovesAccumulator
 * @property {number} rooms
 * @property {number} composed
 * @property {Tally} attemptedByClass
 * @property {Tally} acceptedByClass
 * @property {Tally} refusedByClassAndCode `<class> | <code>`
 * @property {Record<string, string[]>} refusalExamples per code: room, depth, placement, direction
 * @property {number} checked accepted moves sampled and checked
 * @property {number} checkedWithNewPair of those, results holding a frame-overlap pair the start did not
 * @property {number} checkedWithNewFatalIssue of those, results holding a refusal-severity issue the start did not
 * @property {string[]} checkExamples
 * @property {number} [seconds]
 */

/** @returns {MovesAccumulator} */
export function newMovesAccumulator() {
  return {
    rooms: 0,
    composed: 0,
    attemptedByClass: {},
    acceptedByClass: {},
    refusedByClassAndCode: {},
    refusalExamples: {},
    checked: 0,
    checkedWithNewPair: 0,
    checkedWithNewFatalIssue: 0,
    checkExamples: [],
  };
}
