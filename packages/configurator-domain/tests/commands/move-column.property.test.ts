// M15 §9's properties for the move (AC-M1 to AC-M5, AC-M8, AC-M9, AC-M14, AC-M15), swept two ways: over every
// placement and both sides of a fixed sample of generated rooms, and over random editor sessions started from
// those rooms. A generated room alone never holds an offset member, a hood over a neighbour or a gap on both
// sides (M15 §11), so the sessions are what can falsify the claims that need them.
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { priceDesign } from "../../src/pricing/price-design.js";
import { SAMPLE_PRICE_BOOK } from "../../src/pricing/sample-price-book.js";
import { NOTHING_DISABLED } from "../support/availability.js";
import { MEASURED_DEEPENING_ROWS } from "../support/deepening-rows.js";
import { classifyMove, REFUSAL_OF_CLASS } from "../support/move-oracle.js";
import {
  expectAcceptedMoveSound,
  moveOf,
  Tally,
} from "../support/move-properties.js";
import {
  applyEditorStep,
  chosen,
  editorStepArb,
  SAMPLE_KITCHENS,
} from "../support/move-sequences.js";
import { advancedBy, type MoveWorld } from "../support/move-world.js";
import type { PlacementRecord } from "../../src/void-engine.js";

const SIDES = ["lower", "higher"] as const;
const SEQUENCE_SEED = 20_261_204;
const SEQUENCE_RUNS = 150;
const SEQUENCE_LENGTH = 16;
const CHECKS_PER_STATE = 6;

describe("over a fixed sample of generated rooms, every placement and both sides", () => {
  const tally = new Tally();
  const unexpected: string[] = [];

  it("accepts every ordinary move and refuses every other for the reason the document gives (AC-M14, AC-M5, AC-M6)", () => {
    for (const { label, world } of SAMPLE_KITCHENS) {
      for (const record of world.records) {
        for (const towards of SIDES) {
          const result = moveOf(world, record.id, towards);
          const verdict = classifyMove(world, record, towards);
          const expectedRefusal = REFUSAL_OF_CLASS[verdict.kind];
          const name = `${label}: ${record.id} ${towards} (${verdict.kind})`;
          if (result.ok) {
            expect(expectedRefusal, name).toBeUndefined();
            expectAcceptedMoveSound(world, record, towards, result, tally);
            continue;
          }
          expect(result.design, name).toBe(world.design);
          if (expectedRefusal !== undefined) {
            expect(result.reason.code, name).toBe(expectedRefusal);
            tally.hit(result.reason.code);
          } else {
            unexpected.push(`${name} -> ${result.reason.code}`);
          }
        }
      }
    }

    expect(unexpected, "refusals of an ordinary move, by code").toEqual([]);
  });

  it("reaches every arm it claims to sweep, with a floor per arm", () => {
    const floors: Readonly<Record<string, number>> = {
      "occupied-neighbour": 100,
      "gap-neighbour": 20,
      "gap-facts-checked": 10,
      "equal-widths": 100,
      "unequal-widths": 100,
      "hood-travelled": 50,
      "no-merge": 100,
      "moved-back": 100,
      MOVE_NO_NEIGHBOUR: 20,
      MOVE_TOWARD_CORNER: 50,
      MOVE_CORNER_IS_STRUCTURAL: 100,
      ...Object.fromEntries(
        ["A", "B", "C"].flatMap((wall) =>
          ["600", "700"].map((depth) => [`wall-${wall}@${depth}`, 20]),
        ),
      ),
    };
    for (const [arm, floor] of Object.entries(floors)) {
      expect(
        tally.count(arm),
        `${arm}: ${tally.report()}`,
      ).toBeGreaterThanOrEqual(floor);
    }
  });

  it("changes no price line, by placement, on any accepted move (AC-M4)", () => {
    let priced = 0;
    for (const { world } of SAMPLE_KITCHENS) {
      const before = pricesOf(world);
      for (const record of world.records) {
        for (const towards of SIDES) {
          const result = moveOf(world, record.id, towards);
          if (!result.ok || before === undefined) continue;
          expect(
            pricesOf(advancedBy(world, result)),
            `${record.id} ${towards}`,
          ).toEqual(before);
          priced += 1;
        }
      }
    }
    expect(priced).toBeGreaterThan(100);
  });
});

/** Cabinet lines by placement (display order follows position, which a move changes), the rest in order, and the
 *  total; `undefined` where the sample book cannot price the kitchen. */
function pricesOf(world: MoveWorld) {
  const result = priceDesign({
    deepeningRows: MEASURED_DEEPENING_ROWS,
    availability: NOTHING_DISABLED,
    design: world.design,
    catalog: world.catalog,
    book: SAMPLE_PRICE_BOOK,
    pricingVersion: SAMPLE_PRICE_BOOK.version,
  });
  if (!result.ok) return undefined;
  const lines = result.priced.lines;
  return {
    totalMinor: result.priced.totalMinor,
    cabinet: Object.fromEntries(
      lines.flatMap((line) =>
        line.kind === "cabinet" ? [[line.placementId, line]] : [],
      ),
    ),
    rest: lines.filter((line) => line.kind !== "cabinet"),
  };
}

describe("over random editor sessions from those rooms", () => {
  it("keeps every claim true of every accepted move, in any state a session reaches (AC-M1 to AC-M9, AC-M15)", () => {
    const tally = new Tally();
    fc.assert(
      fc.property(
        fc.constantFrom(...SAMPLE_KITCHENS),
        fc.array(editorStepArb, { maxLength: SEQUENCE_LENGTH }),
        fc.array(fc.tuple(fc.nat(10_000), fc.boolean()), {
          minLength: 1,
          maxLength: CHECKS_PER_STATE,
        }),
        (kitchen, steps, probes) => {
          let world = kitchen.world;
          for (const step of steps) {
            world = applyEditorStep(world, step);
            checkSomeMoves(world, probes, tally);
          }
        },
      ),
      { seed: SEQUENCE_SEED, numRuns: SEQUENCE_RUNS },
    );

    for (const arm of [
      "gap-neighbour",
      "gap-facts-checked",
      "occupied-neighbour",
      "equal-widths",
      "unequal-widths",
      "merge-fired",
      "no-merge",
      "moved-back",
      "hood-travelled",
    ]) {
      expect(tally.count(arm), `${arm}: ${tally.report()}`).toBeGreaterThan(0);
    }
  });
});

function checkSomeMoves(
  world: MoveWorld,
  probes: readonly (readonly [number, boolean])[],
  tally: Tally,
): void {
  for (const [pick, isHigher] of probes) {
    const record = chosen(world.records, pick);
    if (!record) continue;
    const towards = isHigher ? "higher" : "lower";
    const result = moveOf(world, record.id, towards);
    if (result.ok) {
      expectAcceptedMoveSound(world, record, towards, result, tally);
    } else {
      expect(result.design).toBe(world.design);
      expectRefusalIsTheDocumentsReason(
        world,
        record,
        towards,
        result.reason.code,
      );
      tally.hit(result.reason.code);
    }
  }
}

/** What a session may refuse that a document's geometry alone does not: a hood the move would carry over a
 *  frame, a half millimetre, a key that is taken. Anything else refused is a classed refusal and must name it. */
const REFUSALS_BEYOND_THE_DOCUMENTS_CLASS = [
  "MOVE_HOOD_OVERLAPS",
  "NON_INTEGER_MILLIMETRES",
  "MOVE_KEY_COLLISION",
];

function expectRefusalIsTheDocumentsReason(
  world: MoveWorld,
  record: PlacementRecord,
  towards: "lower" | "higher",
  code: string,
): void {
  const expected = REFUSAL_OF_CLASS[classifyMove(world, record, towards).kind];
  const name = `${record.id} ${towards} refused ${code}`;
  if (expected === undefined) {
    expect(REFUSALS_BEYOND_THE_DOCUMENTS_CLASS, name).toContain(code);
  } else {
    expect(code, name).toBe(expected);
  }
}
