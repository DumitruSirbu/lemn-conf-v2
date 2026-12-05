// ADR 0192: no accepted growth, of any width, puts a cabinet into another that was not in it. Swept two ways: every
// placement of a fixed sample of generated rooms, and random editor sessions (delete, clear a column, insert,
// setWidth, move) that reach the cleared columns a generated room never holds. The oracle restates the overlap from
// the frames alone (`frame-overlap-pairs.ts`), not through the guard.
//
// Outside the claim: a request below the column's extent that widens a narrow member of a mixed-width column. It is
// not a growth of the column (the guard does not run), yet it can widen that member into a neighbour (backlog 322).
// Every request here is the selected body's own width plus a step, so a mixed-width column's narrow members are not
// the ones asked.
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { setWidth } from "../../src/commands/set-width.js";
import { createFakeProbe } from "../support/fake-probe.js";
import { pairsAddedBy } from "../support/frame-overlap-pairs.js";
import {
  applyEditorStep,
  chosen,
  editorStepArb,
  SAMPLE_KITCHENS,
} from "../support/move-sequences.js";
import {
  generatedWorld,
  MOVE_OCCURRED_AT,
  type MoveWorld,
} from "../support/move-world.js";
import { derivePlacementRecords } from "../../src/void-engine.js";

/** The growths asked of each body: the stepper's +50, a few more, and the widest the catalogue builds. */
const GROWTH_STEPS_MM = [50, 100, 150, 200, 300, 450] as const;
const SEQUENCE_SEED = 20_261_205;
const SEQUENCE_RUNS = 150;
const SEQUENCE_LENGTH = 16;
const GROWTHS_PER_STATE = 6;

interface GrowthTally {
  attempted: number;
  accepted: number;
  /** Growths refused because no side could fund them: where a colliding growth, if accepted, would be found. */
  refusedForWantOfSpace: number;
}

/** U rooms generated with a wall-row-only strip over a wall-A base: each accepts a colliding +50 on a body of wall A
 *  when the guard is absent, and none accepts anything with it (measured with the guard bypassed). */
const COLLIDING_U_ROOMS = [
  { shape: "U", widthMm: 2700, depthMm: 1600, wallCMm: 5700, heightMm: 2600 },
  { shape: "U", widthMm: 3600, depthMm: 1600, wallCMm: 4800, heightMm: 2600 },
  { shape: "U", widthMm: 5100, depthMm: 2200, wallCMm: 3000, heightMm: 2600 },
] as const;

const SWEPT_KITCHENS = [
  ...SAMPLE_KITCHENS,
  ...COLLIDING_U_ROOMS.map((room) => ({
    label: JSON.stringify(room),
    world: generatedWorld(room, 600),
  })),
];

/** Every growth the world accepts for `placementId` among `GROWTH_STEPS_MM`, each judged by the oracle. */
function expectNoAcceptedGrowthCollides(
  world: MoveWorld,
  placementId: string,
  label: string,
  tally: GrowthTally,
): void {
  const placement = world.design.placements.find(
    ({ id }) => id === placementId,
  );
  if (!placement) return;
  for (const stepMm of GROWTH_STEPS_MM) {
    const widthMm = placement.body.widthMm + stepMm;
    tally.attempted += 1;
    const result = setWidth({
      design: world.design,
      catalog: world.catalog,
      columns: world.recordedColumns,
      target: { kind: "placement", id: placementId },
      widthMm,
      probe: createFakeProbe({ catalog: world.catalog }),
      occurredAt: MOVE_OCCURRED_AT,
    });
    if (!result.ok) {
      if (result.reason.code === "NO_EMPTY_SPACE") {
        tally.refusedForWantOfSpace += 1;
      }
      continue;
    }
    tally.accepted += 1;
    const added = pairsAddedBy(
      world.records,
      derivePlacementRecords(result.design, world.catalog),
    );
    expect(added, `${label}: ${placementId} to ${String(widthMm)}`).toEqual([]);
  }
}

describe("over a fixed sample of generated rooms, every placement and every growth", () => {
  it("accepts no growth that adds an overlapping pair of frames", () => {
    const tally: GrowthTally = {
      attempted: 0,
      accepted: 0,
      refusedForWantOfSpace: 0,
    };

    for (const { label, world } of SWEPT_KITCHENS) {
      for (const record of world.records) {
        expectNoAcceptedGrowthCollides(world, record.id, label, tally);
      }
    }

    expect(tally.refusedForWantOfSpace, JSON.stringify(tally)).toBeGreaterThan(
      100,
    );
  });
});

describe("over random editor sessions from those rooms", () => {
  it("accepts no growth, in any state a session reaches, that adds an overlapping pair of frames", () => {
    const tally: GrowthTally = {
      attempted: 0,
      accepted: 0,
      refusedForWantOfSpace: 0,
    };

    fc.assert(
      fc.property(
        fc.constantFrom(...SAMPLE_KITCHENS),
        fc.array(editorStepArb, { maxLength: SEQUENCE_LENGTH }),
        fc.array(fc.nat(10_000), {
          minLength: 1,
          maxLength: GROWTHS_PER_STATE,
        }),
        (kitchen, steps, picks) => {
          let world = kitchen.world;
          for (const step of steps) {
            world = applyEditorStep(world, step);
            for (const pick of picks) {
              const record = chosen(world.records, pick);
              if (!record) continue;
              expectNoAcceptedGrowthCollides(
                world,
                record.id,
                kitchen.label,
                tally,
              );
            }
          }
        },
      ),
      { seed: SEQUENCE_SEED, numRuns: SEQUENCE_RUNS },
    );

    expect(tally.accepted, JSON.stringify(tally)).toBeGreaterThan(100);
  });
});
