// ADR 0191 decision 6: `fundFrom` narrows which empty column may fund a growth and changes nothing
// when absent. The absent case is held against the explicit sides over the sample rooms, so a default that quietly
// preferred the left (the sabotage ADR 0191 decision 6 rules out) turns this red as well as the width-chip suite.
import { describe, expect, it } from "vitest";

import {
  extendWorldOf,
  growTo,
  runBesideAGap,
} from "../support/extend-offers.js";
import {
  SAMPLE_KITCHENS,
  applyEditorStep,
  editorStepArb,
} from "../support/move-sequences.js";
import fc from "fast-check";

const GROWTH_STEPS_MM = [50, 100, 200, 300, 600];

describe("fundFrom absent is today's order: the right side first, then the left", () => {
  it("equals the right-funded growth where that is accepted, else the left-funded one, over editor states", () => {
    let growths = 0;
    let acceptedFromTheLeft = 0;
    fc.assert(
      fc.property(
        fc.constantFrom(...SAMPLE_KITCHENS),
        fc.array(editorStepArb, { minLength: 6, maxLength: 14 }),
        (kitchen, steps) => {
          let world = kitchen.world;
          for (const step of steps) world = applyEditorStep(world, step);
          const extendWorld = extendWorldOf(world);
          for (const record of world.records) {
            for (const deltaMm of GROWTH_STEPS_MM) {
              const widthMm = record.widthMm + deltaMm;
              const byDefault = growTo(extendWorld, record.id, widthMm);
              if (!byDefault.ok) continue;
              growths += 1;
              const fromRight = growTo(
                extendWorld,
                record.id,
                widthMm,
                "right",
              );
              const expected = fromRight.ok
                ? fromRight
                : growTo(extendWorld, record.id, widthMm, "left");
              if (!fromRight.ok) acceptedFromTheLeft += 1;
              expect(byDefault, `${record.id} to ${String(widthMm)}`).toEqual(
                expected,
              );
            }
          }
        },
      ),
      { seed: 20_261_204, numRuns: 40 },
    );

    expect(growths).toBeGreaterThan(50);
    expect(acceptedFromTheLeft).toBeGreaterThan(0);
  });
});

describe("fundFrom names the side of a growth only", () => {
  it("leaves a shrink as it was: a left side with no gap does not make the shrink create its strip on the right", () => {
    // `G` abuts on the right. Narrowed in the usual order, the shrink returns 50 mm to that gap; scanning only the
    // absent left side would instead create a fresh strip and leave `G` as it was.
    const world = runBesideAGap(600, 200);

    const withTheSide = growTo(world, "X-base", 550, "left");

    expect(withTheSide).toEqual(growTo(world, "X-base", 550));
    expect(withTheSide.ok && withTheSide.effect).toMatchObject({
      emptyColumnWidthMm: 250,
    });
  });
});
