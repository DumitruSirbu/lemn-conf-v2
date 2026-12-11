// What the move's three hood checks would say about a jump (M17 W0, item 3e). There is no jump command until W1b, so
// this is a PREDICTION, not a refusal rate: the two columns are re-sited as ADR 0196 decision 7 writes them (`wall` and
// `alongMm` only), and `move-column.ts`'s own predicates are asked about the result. Whether the real command would
// agree is W1b's to show.
import { EXTRACTOR_HOOD_KIND } from "../../src/body-kinds.ts";
import {
  carriesAHoodOffTheWall,
  createsAHoodOverGap,
  createsAHoodOverlap,
} from "../../src/commands/move-hood-overlap.ts";
import { looseCentreMm } from "../../src/commands/plan-width-funding.ts";
import { toMetres } from "../../src/millimetres.ts";
import { alongWallPosition, deriveColumnKeyAt } from "../../src/module-grid.ts";
import { derivePlacementRecords } from "../../src/void-engine.ts";

/** @typedef {import("./extinde.mjs").DesignView} DesignView */
/** @typedef {import("./spans.mjs").Span} Span */
/** @typedef {import("../../src/void-engine.js").Column} Column */
/** @typedef {import("../../src/design.js").DesignWall} DesignWall */

/**
 * @param {Span} span
 * @returns {boolean} whether the column holds a hood
 */
export function holdsAHood(span) {
  return span.members.some((member) => member.kind === EXTRACTOR_HOOD_KIND);
}

/**
 * @param {Span} span
 * @returns {boolean} whether a hood in the column is wider than the column's own extent
 */
export function hasAHoodWiderThanItself(span) {
  const widthMm = span.right - span.left;
  return span.members.some(
    (member) =>
      member.kind === EXTRACTOR_HOOD_KIND && member.widthMm > widthMm + 0.5,
  );
}

/**
 * The first hood check the re-sited pair fails, in the order `refuseAHoodOverlap` asks them.
 * @param {DesignView} view
 * @param {{ selected: Span, partner: Span }} pair
 * @returns {"overlap" | "over a gap" | "off the wall" | "clear" | "no recorded column"}
 */
export function predictedHoodOutcome(view, pair) {
  const { selected, partner } = pair;
  const deltaMm = partner.left - selected.left;
  /** @type {Map<string, { wall: DesignWall, shiftMm: number }>} */
  const moves = new Map();
  for (const member of selected.members)
    moves.set(member.id, { wall: partner.wall, shiftMm: deltaMm });
  for (const member of partner.members)
    moves.set(member.id, { wall: selected.wall, shiftMm: -deltaMm });
  const design = {
    ...view.design,
    placements: view.design.placements.map((placement) => {
      const move = moves.get(placement.id);
      if (move === undefined) return placement;
      return {
        ...placement,
        wall: move.wall,
        alongMm: placement.alongMm + move.shiftMm,
      };
    }),
  };
  const after = derivePlacementRecords(design, view.catalog);
  if (createsAHoodOverlap(view.records, after)) return "overlap";
  const columns = columnsAfter(view, pair, deltaMm);
  if (columns === undefined) return "no recorded column";
  if (
    createsAHoodOverGap(
      { records: view.records, columns: view.recorded },
      { records: after, columns },
    )
  ) {
    return "over a gap";
  }
  return carriesAHoodOffTheWall({ before: view.design, after: design }, after)
    ? "off the wall"
    : "clear";
}

/**
 * The frozen map with both old keys vacated and each entry under its new wall and centre (decision 7).
 * @param {DesignView} view
 * @param {{ selected: Span, partner: Span }} pair
 * @param {number} deltaMm
 * @returns {Map<string, Column> | undefined} `undefined` where the map holds neither entry
 */
function columnsAfter(view, pair, deltaMm) {
  const moved = [
    { span: pair.selected, toWall: pair.partner.wall, shiftMm: deltaMm },
    { span: pair.partner, toWall: pair.selected.wall, shiftMm: -deltaMm },
  ];
  const entries = moved.map(({ span }) => view.recorded.get(span.key));
  if (entries.some((entry) => entry === undefined)) return undefined;
  const columns = new Map(view.recorded);
  for (const { span } of moved) columns.delete(span.key);
  moved.forEach(({ toWall, shiftMm }, index) => {
    const column = entries[index];
    if (column === undefined) return;
    const centreMm = looseCentreMm(column) + shiftMm;
    const key = deriveColumnKeyAt(toWall, toMetres(centreMm));
    columns.set(key, {
      ...column,
      key,
      wall: toWall,
      ...alongWallPosition(toWall, toMetres(centreMm)),
    });
  });
  return columns;
}
