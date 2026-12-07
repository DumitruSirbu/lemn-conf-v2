// An accepted move's document must survive a save (ADR 0044, ADR 0053, ADR 0191 d2): serialised, accepted by the load seam
// (`migrateDesign`) and loaded back to the very records, voids and column maps the store holds after the move, with the
// schema version and every non-placement field untouched.
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { validateDesignForCatalog } from "../../src/validate-design.js";
import { moveOf } from "../support/move-properties.js";
import {
  applyEditorStep,
  editorStepArb,
  SAMPLE_KITCHENS,
} from "../support/move-sequences.js";
import { advancedBy } from "../support/move-world.js";
import { expectReloadEqualsHeld } from "../support/move-room-worlds.js";

const SIDES = ["lower", "higher"] as const;

describe("a save round trip: an accepted move's saved document reloads to exactly what the store holds", () => {
  it("round-trips every accepted move of every generated sample room, both sides", () => {
    let accepted = 0;
    for (const { label, world } of SAMPLE_KITCHENS) {
      for (const record of world.records) {
        for (const towards of SIDES) {
          const result = moveOf(world, record.id, towards);
          if (!result.ok) continue;
          const after = advancedBy(world, result);
          expectReloadEqualsHeld(after, `${label}: ${record.id} ${towards}`);
          accepted += 1;
        }
      }
    }
    expect(accepted).toBeGreaterThan(300);
  });

  it("leaves the schema version and every non-placement field of the document as it was ", () => {
    for (const { label, world } of SAMPLE_KITCHENS) {
      for (const record of world.records.slice(0, 12)) {
        for (const towards of SIDES) {
          const result = moveOf(world, record.id, towards);
          if (!result.ok) continue;
          const after = advancedBy(world, result).design;
          const unchanged = (design: typeof after) => ({
            ...design,
            placements: undefined,
            emptyColumns: undefined,
            columnExtents: undefined,
            updatedAt: undefined,
          });
          expect(unchanged(after), `${label}: ${record.id} ${towards}`).toEqual(
            unchanged(world.design),
          );
          expect(
            validateDesignForCatalog(after, world.catalog),
            `${label}: ${record.id} ${towards}`,
          ).toEqual(validateDesignForCatalog(world.design, world.catalog));
        }
      }
    }
  });

  it("round-trips every accepted move in states reached by random editor sessions", () => {
    const starts = [4, 17, 20].flatMap(
      (index) => SAMPLE_KITCHENS[index]?.world ?? [],
    );
    expect(starts).toHaveLength(3);
    fc.assert(
      fc.property(
        fc.constantFrom(...starts),
        fc.array(editorStepArb, { minLength: 4, maxLength: 14 }),
        (start, steps) => {
          let world = start;
          for (const step of steps) {
            world = applyEditorStep(world, step);
            for (const record of world.records.slice(0, 40)) {
              for (const towards of SIDES) {
                const result = moveOf(world, record.id, towards);
                if (!result.ok) continue;
                expectReloadEqualsHeld(
                  advancedBy(world, result),
                  `${record.id} ${towards}`,
                );
              }
            }
          }
        },
      ),
      { seed: 20_261_205, numRuns: 25 },
    );
  });
});
