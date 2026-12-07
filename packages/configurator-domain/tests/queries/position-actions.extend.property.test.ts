// ADR 0191 decision 5 as a property: an *Extinde* offer exists on a side if and only if the command accepts it. The
// oracle is the command itself, asked across the 50 mm ladder with the funding side the offer names, and the rest of
// the rule restated from the world (a gap abuts, the column steps, the selection is not a hood: ADR 0035 decision 6).
// Nothing here calls the query's own selection of a target.
// Swept over the sample rooms as generated and over random editor sessions, so a state the editor reaches (a cleared
// column, a grown run, a moved neighbour) is judged too.
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { columnWidthChoices } from "../../src/commands/set-width.js";
import { derivePlacementRecords } from "../../src/void-engine.js";
import {
  positionActionsFor,
  type ExtendOffer,
} from "../../src/queries/position-actions.js";
import {
  columnExtentMm,
  extendWorldOf,
  FUND_FROM,
  gapBeside,
  growTo,
  MOVE_SIDES,
} from "../support/extend-offers.js";
import { createFakeProbe } from "../support/fake-probe.js";
import {
  applyEditorStep,
  editorStepArb,
  SAMPLE_KITCHENS,
} from "../support/move-sequences.js";
import { pairsAddedBy } from "../support/frame-overlap-pairs.js";
import type { MoveWorld } from "../support/move-world.js";

const LADDER_MM = Array.from(
  { length: 13 },
  (_unused, index) => 200 + 50 * index,
);
const MM_PER_M = 1000;
const HOOD_KIND = "extractor_hood";

interface Tally {
  offered: number;
  noGap: number;
  discreteBesideAGap: number;
  everyWidthRefused: number;
  selectedHoods: number;
}

function newTally(): Tally {
  return {
    offered: 0,
    noGap: 0,
    discreteBesideAGap: 0,
    everyWidthRefused: 0,
    selectedHoods: 0,
  };
}

/** Judges every side of every placement of `world` against the command; returns what it saw. */
function expectOffersAreAcceptances(world: MoveWorld, tally: Tally): void {
  const extendWorld = extendWorldOf(world);
  for (const record of world.records) {
    const target = { kind: "placement", id: record.id } as const;
    const actions = positionActionsFor({
      ...extendWorld,
      target,
      probe: createFakeProbe({ catalog: world.catalog }),
    });
    if (record.kind === HOOD_KIND) {
      // A hood is outside its column's width membership: nothing is offered from it, on either side.
      expect(actions?.extend, record.id).toStrictEqual({});
      tally.selectedHoods += 1;
      continue;
    }
    const choices = columnWidthChoices({ ...extendWorld, target });
    const isStepped =
      choices !== undefined &&
      choices.notResizable === undefined &&
      choices.widthRangesMm.some((range) => range.minMm < range.maxMm);
    for (const side of MOVE_SIDES) {
      judgeSide(
        {
          world,
          id: record.id,
          side,
          isStepped,
          offer: actions?.extend?.[side],
        },
        tally,
      );
    }
  }
}

interface SideCase {
  readonly world: MoveWorld;
  readonly id: string;
  readonly side: (typeof MOVE_SIDES)[number];
  readonly isStepped: boolean;
  readonly offer: ExtendOffer | undefined;
}

function judgeSide(
  { world, id, side, isStepped, offer }: SideCase,
  tally: Tally,
): void {
  const extendWorld = extendWorldOf(world);
  const gap = gapBeside(extendWorld, id, side);
  const label = `${id} ${side}`;
  if (!gap) {
    expect(offer, label).toBeUndefined();
    tally.noGap += 1;
    return;
  }
  if (!isStepped) {
    expect(offer, label).toBeUndefined();
    tally.discreteBesideAGap += 1;
    return;
  }
  const fromMm = columnExtentMm(extendWorld, id);
  const gapMm = Math.round(gap.w * MM_PER_M);
  const acceptedMm = LADDER_MM.filter(
    (widthMm) =>
      widthMm > fromMm &&
      widthMm <= fromMm + gapMm &&
      growTo(extendWorld, id, widthMm, FUND_FROM[side]).ok,
  );
  if (acceptedMm.length === 0) {
    expect(offer, label).toBeUndefined();
    tally.everyWidthRefused += 1;
    return;
  }
  expect(offer, label).toEqual({
    fundFrom: FUND_FROM[side],
    fromMm,
    toMm: Math.max(...acceptedMm),
    gapMm,
  });
  expectTheOfferedGrowthIsClean(world, id, offer);
  tally.offered += 1;
}

/** The outcome, read off the applied design and not off the command's guard: no pair of frames overlaps that did not
 *  before (ADR 0192 decision 1), and every placement stands on a whole millimetre (never a fractional centre). */
function expectTheOfferedGrowthIsClean(
  world: MoveWorld,
  id: string,
  offer: ExtendOffer | undefined,
): void {
  if (!offer) throw new Error(`${id}: an offer was expected`);
  const result = growTo(extendWorldOf(world), id, offer.toMm, offer.fundFrom);
  if (!result.ok) throw new Error(`${id}: the offered growth was refused`);
  const after = derivePlacementRecords(result.design, world.catalog);
  expect(pairsAddedBy(world.records, after), id).toEqual([]);
  for (const placement of result.design.placements) {
    expect(Number.isInteger(placement.alongMm), `${placement.id} alongMm`).toBe(
      true,
    );
  }
}

describe("offered if and only if setWidth, funded from that side, accepts", () => {
  it("holds for every placement of the sample rooms as generated, and the sweep reaches every answer", () => {
    const tally = newTally();
    for (const { world } of SAMPLE_KITCHENS)
      expectOffersAreAcceptances(world, tally);

    // Generated rooms keep their gaps few: since ADR 0167 Amendment C a gap under the fill floor is taken by the nearest
    // body that can widen by it, so the gaps left stand beside bodies that cannot (discrete, counted, or at their
    // ceiling, which can widen but not by that much). Measured over the sample: 0 offered, where it was 2 before. The
    // editor sequences below reach the offered answer, and the others, in numbers.
    expect(tally.noGap).toBeGreaterThan(1_000);
    expect(tally.offered).toBe(0);
    expect(tally.selectedHoods).toBeGreaterThanOrEqual(10);
    expect(tally.discreteBesideAGap).toBeGreaterThanOrEqual(5);
    expect(tally.everyWidthRefused).toBeGreaterThanOrEqual(10);
  });

  it("holds in any state an editor session reaches: delete, clear, insert, resize and move in any order", () => {
    const tally = newTally();
    fc.assert(
      fc.property(
        fc.constantFrom(...SAMPLE_KITCHENS),
        fc.array(editorStepArb, { minLength: 4, maxLength: 14 }),
        (kitchen, steps) => {
          let world = kitchen.world;
          for (const step of steps) world = applyEditorStep(world, step);
          expectOffersAreAcceptances(world, tally);
        },
      ),
      { seed: 20_261_204, numRuns: 60 },
    );

    // Floors keep the property from passing by offering, or refusing, nothing. Measured at this seed: 194 offered, 161
    // discrete beside a gap, 50 refused at every width, 2 491 with no gap, 43 selected hoods.
    expect(tally.offered).toBeGreaterThan(100);
    expect(tally.discreteBesideAGap).toBeGreaterThan(70);
    expect(tally.everyWidthRefused).toBeGreaterThan(30);
    expect(tally.selectedHoods).toBeGreaterThan(20);
    expect(tally.noGap).toBeGreaterThan(1_000);
  });
});
