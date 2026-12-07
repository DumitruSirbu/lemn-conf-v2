// ADR 0191 d5's *Extinde* offer, as the real `setWidth` judges it, plus (M15 plan §13) what lies under each offer.
import { FLOOR_SLOT_MAX_Y0_M } from "../../src/bands.ts";
import { columnWidthChoices, setWidth } from "../../src/commands/set-width.ts";
import { OCCURRED_AT, probeAt } from "./harness-context.mjs";
import { DIRECTIONS, TOL_MM, tally, worldAlongMm } from "./spans.mjs";

/** @typedef {import("../../src/design.js").Design} Design */
/** @typedef {import("../../src/void-engine.js").PlacementRecord} PlacementRecord */
/** @typedef {import("../../src/void-engine.js").Column} Column */
/** @typedef {import("../../src/void-engine.js").BodyCatalog} BodyCatalog */
/** @typedef {import("./spans.mjs").Span} Span */
/** @typedef {import("./spans.mjs").Direction} Direction */
/** @typedef {import("./spans.mjs").Tally} Tally */
/** @typedef {{ fromMm: number, widthsMm: readonly number[] }} Candidates every width the offer rule weighs for a body */

/**
 * What a measurement reads about one design.
 * @typedef {object} DesignView
 * @property {Design} design
 * @property {BodyCatalog} catalog
 * @property {readonly PlacementRecord[]} records
 * @property {ReadonlyMap<string, Column>} columns the published map
 * @property {ReadonlyMap<string, Column>} recorded the map `setWidth` is handed
 * @property {number} depthMm the kitchen's cabinet depth
 */

/**
 * An accepted growth into the empty column beside the body, with what that column and the strip it gives up cover.
 * @typedef {object} Offer
 * @property {Direction} dir
 * @property {number} gapMm
 * @property {number} addedMm 0 where the gap touches the body but no step fits
 * @property {string} [reason] why `addedMm` is 0
 * @property {boolean} [capped]
 * @property {boolean} [steppedDown]
 * @property {boolean} [bothSidesHaveGaps]
 * @property {readonly (readonly [number, number])[]} [gapRegionsMm] the funded column's `regions`, millimetres
 * @property {boolean} [gapReachesFloor] a region starts below `FLOOR_SLOT_MAX_Y0_M`
 * @property {boolean} [floorFrameUnderStrip] a base-level frame of another column lies under the grown strip
 * @property {boolean} [sameBandFrameUnderStrip] a frame of another column lies under the strip in the body's own heights
 */

/** The funding order `setWidth` uses among empty columns abutting one edge: the widest, then the key. */
const byFundingCapacity = (
  /** @type {Span} */ left,
  /** @type {Span} */ right,
) =>
  right.right - right.left - (left.right - left.left) ||
  left.key.localeCompare(right.key);

/**
 * @param {DesignView} view
 * @param {PlacementRecord} record
 * @param {Span} self
 * @param {readonly Span[]} wallSpans
 * @returns {{ gated: string, offers: Offer[], candidates: Candidates }}
 */
export function extindeFor(view, record, self, wallSpans) {
  if (self.structural) return withoutOffers("corner");
  const choices = columnWidthChoices({
    design: view.design,
    catalog: view.catalog,
    target: { kind: "placement", id: record.id },
  });
  if (!choices) return withoutOffers("no width section");
  if (choices.notResizable) return withoutOffers("not resizable");
  if (choices.widthRangesMm.every((range) => range.minMm === range.maxMm))
    return withoutOffers("discrete");

  const currentMm = Math.round(self.right - self.left);
  const ceilingMm = Math.max(
    ...choices.widthRangesMm.map((range) => range.maxMm),
  );
  const gapColumns = abuttingEmptyColumns(self, wallSpans);
  /** @type {Offer[]} */
  const offers = [];
  /** @type {Set<number>} */
  const candidateWidths = new Set();
  for (const dir of DIRECTIONS) {
    const gapColumn = gapColumns[dir];
    if (gapColumn === undefined) continue;
    const gapMm = Math.round(gapColumn.right - gapColumn.left);
    const limitMm = Math.min(ceilingMm, currentMm + gapMm);
    // Candidates are the column's intersected chips (what `refuseIllegalWidth` accepts), largest first; the offer is
    // the widest one `setWidth` accepts (ADR 0191 d5: offered iff the command accepts it).
    const fits = choices.sizesMm
      .filter((size) => size > currentMm && size <= limitMm)
      .sort((a, b) => b - a);
    for (const width of fits) candidateWidths.add(width);
    const widest = fits[0];
    if (widest === undefined) {
      offers.push({
        dir,
        gapMm,
        addedMm: 0,
        reason: currentMm >= ceilingMm ? "at ceiling" : "no step fits",
      });
      continue;
    }
    const verdict = widestAcceptedGrowth(view, record, fits);
    if (verdict.accepted === undefined) {
      offers.push({
        dir,
        gapMm,
        addedMm: 0,
        reason: `setWidth refused every step (${verdict.firstRefusal})`,
      });
      continue;
    }
    const addedMm = verdict.accepted - currentMm;
    offers.push({
      dir,
      gapMm,
      addedMm,
      capped: currentMm + gapMm > ceilingMm,
      steppedDown: verdict.accepted !== widest,
      bothSidesHaveGaps:
        gapColumns[dir === "lower" ? "higher" : "lower"] !== undefined,
      ...underTheStrip(view, record, self, gapColumn, dir, addedMm),
    });
  }
  return {
    gated: "may extend",
    offers,
    candidates: {
      fromMm: currentMm,
      widthsMm: [...candidateWidths].sort((a, b) => a - b),
    },
  };
}

/**
 * @param {string} gated
 * @returns {{ gated: string, offers: Offer[], candidates: Candidates }}
 */
function withoutOffers(gated) {
  return { gated, offers: [], candidates: { fromMm: 0, widthsMm: [] } };
}

/**
 * The empty column `setWidth` would spend on each side, by its own funding order.
 * @param {Span} self
 * @param {readonly Span[]} wallSpans
 * @returns {Partial<Record<Direction, Span>>}
 */
function abuttingEmptyColumns(self, wallSpans) {
  /** @type {Partial<Record<Direction, Span>>} */
  const found = {};
  for (const dir of DIRECTIONS) {
    const edge = dir === "higher" ? self.right : self.left;
    const [funding] = wallSpans
      .filter(
        (span) =>
          span.key !== self.key &&
          !span.occupied &&
          Math.abs((dir === "higher" ? span.left : span.right) - edge) <=
            TOL_MM,
      )
      .sort(byFundingCapacity);
    if (funding !== undefined) found[dir] = funding;
  }
  return found;
}

/**
 * @param {DesignView} view
 * @param {PlacementRecord} record
 * @param {readonly number[]} fitsLargestFirst
 * @returns {{ accepted: number | undefined, firstRefusal: string }}
 */
function widestAcceptedGrowth(view, record, fitsLargestFirst) {
  let firstRefusal = "";
  for (const widthMm of fitsLargestFirst) {
    const result = probeAt(view.depthMm).use((probe) =>
      setWidth({
        design: view.design,
        catalog: view.catalog,
        columns: view.recorded,
        probe,
        target: { kind: "placement", id: record.id },
        widthMm,
        occurredAt: OCCURRED_AT,
      }),
    );
    if (result.ok) return { accepted: widthMm, firstRefusal };
    if (firstRefusal === "") firstRefusal = result.reason.code;
  }
  return { accepted: undefined, firstRefusal };
}

/**
 * What the funded column covers vertically, and whether another column's frame stands in the strip the growth takes.
 * @param {DesignView} view
 * @param {PlacementRecord} record
 * @param {Span} self
 * @param {Span} gapColumn
 * @param {Direction} dir
 * @param {number} addedMm
 */
function underTheStrip(view, record, self, gapColumn, dir, addedMm) {
  const funded =
    view.recorded.get(gapColumn.key) ?? view.columns.get(gapColumn.key);
  const regionsMm = (funded?.regions ?? []).map(
    (/** @type {readonly [number, number]} */ [start, end]) =>
      /** @type {[number, number]} */ ([
        Math.round(start * 1000),
        Math.round(end * 1000),
      ]),
  );
  const strip =
    dir === "higher"
      ? [self.right, self.right + addedMm]
      : [self.left - addedMm, self.left];
  const selfBottomM = record.frame.y0;
  const selfTopM = record.frame.y0 + record.frame.h;
  const framesUnderStrip = view.records.filter(
    (other) =>
      other.wall === record.wall &&
      other.col !== self.key &&
      stripOverlapMm(
        strip,
        worldAlongMm(other.wall, other.frame),
        other.widthMm,
      ) > TOL_MM,
  );
  return {
    gapRegionsMm: regionsMm,
    gapReachesFloor: regionsMm.some(
      ([start]) => start < FLOOR_SLOT_MAX_Y0_M * 1000,
    ),
    floorFrameUnderStrip: framesUnderStrip.some(
      (other) => other.frame.y0 < FLOOR_SLOT_MAX_Y0_M,
    ),
    sameBandFrameUnderStrip: framesUnderStrip.some(
      (other) =>
        Math.min(selfTopM, other.frame.y0 + other.frame.h) -
          Math.max(selfBottomM, other.frame.y0) >
        0,
    ),
  };
}

/**
 * @param {readonly number[]} strip
 * @param {number} centreMm
 * @param {number} widthMm
 * @returns {number}
 */
function stripOverlapMm(strip, centreMm, widthMm) {
  const [stripStart = 0, stripEnd = 0] = strip;
  return (
    Math.min(stripEnd, centreMm + widthMm / 2) -
    Math.max(stripStart, centreMm - widthMm / 2)
  );
}

/**
 * Tallies the regions of every accepted offer's funded column (M15 plan §13, addition 1).
 * @param {Offer} offer
 * @param {PlacementRecord} record
 * @param {Tally} regionsTally
 * @param {Tally} underStripTally
 * @param {string[]} floorGapExamples
 * @param {string} where
 */
export function tallyOfferUnderside(
  offer,
  record,
  regionsTally,
  underStripTally,
  floorGapExamples,
  where,
) {
  const regions = (offer.gapRegionsMm ?? [])
    .map(([start, end]) => `${String(start)}-${String(end)}`)
    .join("+");
  tally(regionsTally, regions === "" ? "(no regions)" : regions);
  const floor =
    offer.gapReachesFloor === true
      ? "gap reaches the floor"
      : "gap is wall-row only";
  const under =
    offer.floorFrameUnderStrip === true
      ? "base frame under strip"
      : "no base frame under strip";
  const sameBand =
    offer.sameBandFrameUnderStrip === true
      ? "same-band frame under strip"
      : "no same-band frame";
  tally(underStripTally, `${record.band} | ${floor} | ${under} | ${sameBand}`);
  if (
    offer.gapReachesFloor === true &&
    offer.addedMm >= 200 &&
    floorGapExamples.length < 8
  ) {
    floorGapExamples.push(
      `${where} ${record.buildId} ${offer.dir} +${String(offer.addedMm)} gap ${String(offer.gapMm)} regions ${regions}`,
    );
  }
}
