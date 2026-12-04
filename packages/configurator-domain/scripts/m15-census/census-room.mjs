// One composed room's measurements: what a move meets (item 1), whether a column's members share one extent
// (item 2), and what *Extinde* would offer (item 3), plus the M15 plan §13 additions.
import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  toMetres,
} from "../../src/index.ts";
import {
  deriveColumns,
  derivePlacementRecords,
  deriveRecordedColumns,
} from "../../src/void-engine.ts";
import { extindeFor, tallyOfferUnderside } from "./extinde.mjs";
import {
  DIRECTIONS,
  moveClass,
  spansOf,
  tally,
  worldAlongMm,
} from "./spans.mjs";
import { overlappingFramePairs } from "./frame-overlap.mjs";
import { measureWidthGrowth, recordExtindeTargets } from "./width-growth.mjs";

/** @typedef {import("../../src/design.js").Design} Design */
/** @typedef {import("../../src/void-engine.js").PlacementRecord} PlacementRecord */
/** @typedef {import("./census-acc.mjs").CensusAccumulator} CensusAccumulator */
/** @typedef {import("./extinde.mjs").DesignView} DesignView */
/** @typedef {import("./spans.mjs").Span} Span */
/** @typedef {{ roomKey: string, depthMm: number }} RoomContext */

const EXAMPLE_LIMIT = 8;

/**
 * @param {Design} design
 * @returns {DesignView}
 */
export function viewOf(design) {
  const depthMm = cabinetDepthMmOf(design);
  const catalog = buildKitchenLBodyCatalog(depthMm);
  const records = derivePlacementRecords(design, catalog);
  return {
    design,
    catalog,
    records,
    columns: deriveColumns(records, design, design.room),
    recorded: deriveRecordedColumns(
      records,
      design,
      toMetres(design.room.widthMm),
    ),
    depthMm,
  };
}

/**
 * @param {DesignView} view
 * @param {CensusAccumulator} acc
 * @param {RoomContext} context
 * @returns {Map<string, Span>} the room's columns by key
 */
export function censusRoom(view, acc, context) {
  tallyCoordinateSanity(view, acc);
  const spans = spansOf(view.records, view.columns, view.catalog);
  tallyColumnAlignment(spans, acc, context);
  // The published map is what the editor uses; note if it disagrees with the recorded one in key set.
  if (view.recorded.size !== view.columns.size)
    acc.recordedPublishedSizeDiffers += 1;
  const spansByWall = groupByWall(spans.values());
  const pairsBefore = overlappingFramePairs(view.records);
  acc.pairsOverlappingBeforeAnyGrowth += pairsBefore.size;
  for (const record of view.records) {
    const self = spans.get(record.col);
    if (self === undefined) {
      acc.placementWithoutColumn += 1;
      continue;
    }
    const wallSpans = spansByWall.get(record.wall) ?? [];
    acc.placements += 1;
    tally(acc.placementsByWall, record.wall);
    tallyMoves(record, self, wallSpans, acc, context);
    const extinde = extindeFor(view, record, self, wallSpans);
    tallyExtinde(extinde, record, acc, context);
    recordExtindeTargets(
      view,
      record,
      extinde.candidates,
      pairsBefore,
      context,
    );
    measureWidthGrowth(view, record, pairsBefore, acc, context);
  }
  return spans;
}

/**
 * @param {Iterable<Span>} spans
 * @returns {Map<string, Span[]>}
 */
function groupByWall(spans) {
  /** @type {Map<string, Span[]>} */
  const byWall = new Map();
  for (const span of spans) {
    const onWall = byWall.get(span.wall) ?? [];
    onWall.push(span);
    byWall.set(span.wall, onWall);
  }
  return byWall;
}

/**
 * The frame's along coordinate should equal the stored `alongMm`.
 * @param {DesignView} view
 * @param {CensusAccumulator} acc
 */
function tallyCoordinateSanity(view, acc) {
  view.design.placements.forEach((placement, index) => {
    const record = view.records[index];
    if (record === undefined) return;
    if (
      Math.abs(worldAlongMm(record.wall, record.frame) - placement.alongMm) >
      1e-3
    ) {
      tally(acc.coordinateMismatch, record.wall);
    }
  });
}

/**
 * Item 2: columns whose members do not share one extent, per wall.
 * @param {ReadonlyMap<string, Span>} spans
 * @param {CensusAccumulator} acc
 * @param {RoomContext} context
 */
function tallyColumnAlignment(spans, acc, context) {
  for (const span of spans.values()) {
    if (!span.occupied) continue;
    tally(acc.occupiedColumns, span.wall);
    if (span.memberMisaligned) {
      tally(acc.misalignedColumns, span.wall);
      if (acc.misalignedExamples.length < EXAMPLE_LIMIT)
        acc.misalignedExamples.push(describeMisaligned(span, context));
    }
    if (span.hoodOnlyMisaligned) tally(acc.hoodOnlyMisaligned, span.wall);
  }
}

/**
 * @param {Span} span
 * @param {RoomContext} context
 * @returns {string}
 */
function describeMisaligned(span, context) {
  const members = span.members
    .map(
      (member) =>
        `${member.buildId}@${member.frame.x.toFixed(3)},${member.frame.z.toFixed(3)} w${String(member.widthMm)}`,
    )
    .join(" ");
  return `${context.roomKey} ${span.key}: ${members}`;
}

/**
 * Item 1: the neighbour class of a move in each direction.
 * @param {PlacementRecord} record
 * @param {Span} self
 * @param {readonly Span[]} wallSpans
 * @param {CensusAccumulator} acc
 * @param {RoomContext} context
 */
function tallyMoves(record, self, wallSpans, acc, context) {
  for (const dir of DIRECTIONS) {
    const verdict = moveClass(self, dir, wallSpans);
    tally(acc.moveClass, verdict.cls);
    tally(acc.moveClassByDir, `${dir}: ${verdict.cls}`);
    if (verdict.sub !== undefined) tally(acc.blockedSub, verdict.sub);
    if (verdict.overlapAlso === true)
      tally(acc.overlapMaskedByCorner, verdict.cls);
    if (
      verdict.cls === "blocked by overlap" &&
      acc.blockedExamples.length < EXAMPLE_LIMIT
    ) {
      acc.blockedExamples.push(
        `${context.roomKey} ${record.buildId} ${self.key} ${dir} -> ${verdict.neighbour?.key ?? "-"} (${verdict.sub ?? ""})`,
      );
    }
    if (
      verdict.cls === "hole (unmapped gap)" &&
      acc.holeExamples.length < EXAMPLE_LIMIT
    ) {
      acc.holeExamples.push(
        `${context.roomKey} ${record.buildId} ${self.key} ${dir}`,
      );
    }
  }
}

/**
 * Item 3: *Extinde*, as ADR 0191 d5 gates it.
 * @param {ReturnType<typeof extindeFor>} extinde
 * @param {PlacementRecord} record
 * @param {CensusAccumulator} acc
 * @param {RoomContext} context
 */
function tallyExtinde(extinde, record, acc, context) {
  tally(acc.extindeGate, extinde.gated);
  tally(acc.extindeGateByKind, `${record.kind} | ${extinde.gated}`);
  tally(acc.extindeGateByBuildId, `${record.buildId} | ${extinde.gated}`);
  tally(acc.kindCount, record.kind);
  if (extinde.offers.length > 0)
    tally(acc.touchingGapByBuildId, record.buildId);
  for (const offer of extinde.offers) {
    if (offer.addedMm === 0)
      tally(acc.touchingGapNoStep, `${record.buildId} | ${offer.reason ?? ""}`);
  }
  const real = extinde.offers.filter((offer) => offer.addedMm > 0);
  if (real.length === 0) {
    if (extinde.gated === "may extend")
      tally(acc.mayExtendNoOfferByKind, record.kind);
    return;
  }
  acc.withOffer += 1;
  tally(acc.offerByKind, record.kind);
  tally(acc.offerByBuildId, record.buildId);
  tally(acc.offerCount, String(real.length));
  const where = `${context.roomKey} @${String(context.depthMm)}`;
  for (const offer of real) {
    tally(acc.addedMm, String(offer.addedMm));
    if (offer.capped === true) acc.cappedOffers += 1;
    if (offer.steppedDown === true) acc.steppedDownOffers += 1;
    if (offer.bothSidesHaveGaps === true) acc.offersWithGapsBothSides += 1;
    tallyOfferUnderside(
      offer,
      record,
      acc.extindeGapRegions,
      acc.extindeUnderStrip,
      acc.floorGapExamples,
      where,
    );
  }
}
