// What a slice of the corner census writes and the aggregate sums. Domain-free, so the aggregate can import it.
// The unit of every count below is one *side*: a room's corner seen from one of its two walls (`<corner> <wall>`).

/** @typedef {import("./spans.mjs").Tally} Tally */

/** How many examples of one kind a slice keeps, and the aggregate prints. */
export const EXAMPLE_LIMIT = 4;

/**
 * @typedef {object} CornerAccumulator
 * @property {number} rooms
 * @property {number} composed
 * @property {Tally} roomsWithCorner `<corner>`: composed rooms holding that corner
 * @property {Tally} roomsSameWidth `<corner>`: rooms where a side's selected column and its partner have the same width
 * @property {Tally} roomsOffered `<corner>`: rooms where a jump would be offered from at least one wall
 * @property {Tally} sides `<corner> <wall>`: sides seen
 * @property {Tally} firstColumn `<corner> <wall> | <occupied | gap | none | other corner's piece>`
 * @property {Tally} classes `<corner> <wall> | <abuts, separated, via-gap, blocked, joined by +>`: an occupied first column
 * @property {Tally} verdicts `<corner> <wall> | <class> | <today's moveColumn code>`
 * @property {Tally} separationMm `<corner> <wall> | <mm>`: the occupied first column's distance to the nearest corner piece
 * @property {Tally} partner `<corner> <wall> | <occupied | gap | none | other corner's piece>`
 * @property {Tally} widths `<corner> <wall> | <partner class> | <same | different>`
 * @property {Tally} widthDelta `<corner> <wall> | <partner class> | <bucket of the difference>`
 * @property {Tally} alignment `<corner> <wall> | <aligned, or what is not>`, over same-width pairs
 * @property {Tally} hood `<corner> <wall> | <which column carries a hood> | <predicted outcome>`, over same-width aligned pairs
 * @property {Tally} hoodWiderThanColumn `<corner> <wall>`: same-width aligned pairs with a hood wider than its column
 * @property {Tally} offered `<corner> <wall>`: sides where a jump would be offered
 * @property {Tally} farEdge `<corner> <wall> | <approved | outside> | <mm from the corner>`: the assembly's far edge
 * @property {Record<string, string>} farEdgeRoom the first room holding each `farEdge` key
 * @property {Record<string, number>} reachMm `<buildId>`: the largest off-wall reach of any placement of it, in mm
 * @property {Tally} anomalies
 * @property {Record<string, string[]>} examples
 * @property {Record<string, unknown>[]} details one entry per side, kept only for the named witness rooms
 * @property {Record<string, unknown>[]} [catalogueReach] the witness slice only
 * @property {number} [seconds]
 */

/** @returns {CornerAccumulator} */
export function newCornerAccumulator() {
  return {
    rooms: 0,
    composed: 0,
    roomsWithCorner: {},
    roomsSameWidth: {},
    roomsOffered: {},
    sides: {},
    firstColumn: {},
    classes: {},
    verdicts: {},
    separationMm: {},
    partner: {},
    widths: {},
    widthDelta: {},
    alignment: {},
    hood: {},
    hoodWiderThanColumn: {},
    offered: {},
    farEdge: {},
    farEdgeRoom: {},
    reachMm: {},
    anomalies: {},
    examples: {},
    details: [],
  };
}

/**
 * @param {CornerAccumulator} acc
 * @param {string} tag
 * @param {string} text
 */
export function addExample(acc, tag, text) {
  const examples = (acc.examples[tag] ??= []);
  if (examples.length < EXAMPLE_LIMIT) examples.push(text);
}
