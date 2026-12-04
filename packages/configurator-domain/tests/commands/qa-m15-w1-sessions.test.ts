// After any editor session (delete, insert, setWidth, move in any order), an accepted move creates no frame overlap and
// no opening over a body that the state before it did not already have (ADR 0191 d3, ADR 0166).
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { EXTRACTOR_HOOD_KIND } from "../../src/catalog.js";
import { moveOf } from "../support/move-properties.js";
import {
  applyEditorStep,
  editorStepArb,
  SAMPLE_KITCHENS,
} from "../support/move-sequences.js";
import { advancedBy, type MoveWorld } from "../support/move-world.js";
import { openingsOverBodies } from "../support/move-room-worlds.js";

function overlappingFramePairs(world: MoveWorld): string[] {
  const pairs: string[] = [];
  for (const [index, left] of world.records.entries()) {
    for (const right of world.records.slice(index + 1)) {
      if (left.wall !== right.wall) continue;
      const alongOf = (box: { x: number; z: number }) =>
        left.wall === "A" ? box.x : box.z;
      const along =
        Math.min(
          alongOf(left.frame) + left.frame.w / 2,
          alongOf(right.frame) + right.frame.w / 2,
        ) -
        Math.max(
          alongOf(left.frame) - left.frame.w / 2,
          alongOf(right.frame) - right.frame.w / 2,
        );
      const height =
        Math.min(left.frame.y0 + left.frame.h, right.frame.y0 + right.frame.h) -
        Math.max(left.frame.y0, right.frame.y0);
      if (along > 1e-6 && height > 1e-6)
        pairs.push([left.id, right.id].sort().join("|"));
    }
  }
  return pairs;
}

const withoutHoods = (
  world: MoveWorld,
  issues: readonly string[],
): string[] => {
  const hoods = world.records
    .filter((record) => record.kind === EXTRACTOR_HOOD_KIND)
    .map((record) => record.id);
  return issues.filter((issue) => !hoods.some((id) => issue.includes(id)));
};

function expectNoNewDefect(
  before: MoveWorld,
  after: MoveWorld,
  label: string,
): void {
  const overlapsBefore = new Set(overlappingFramePairs(before));
  for (const pair of overlappingFramePairs(after)) {
    expect(
      overlapsBefore.has(pair),
      `${label}: ${pair} overlaps and did not before`,
    ).toBe(true);
  }
  const openingsBefore = withoutHoods(before, openingsOverBodies(before)).map(
    (issue) => issue.replace(/^.* over /, ""),
  );
  for (const issue of withoutHoods(after, openingsOverBodies(after))) {
    expect(openingsBefore, `${label}: ${issue}`).toContain(
      issue.replace(/^.* over /, ""),
    );
  }
}

describe("over random sessions, an accepted move adds no overlap and no opening over a body that a session could not have had", () => {
  it("holds for all sides of all bodies at every step", () => {
    const starts = [0, 5, 9, 14, 17, 20, 23].map(
      (index) => SAMPLE_KITCHENS[index]?.world,
    );
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: starts.length - 1 }),
        fc.array(editorStepArb, { minLength: 6, maxLength: 18 }),
        (startIndex, steps) => {
          let world = starts[startIndex];
          if (!world) return;
          for (const step of steps) {
            world = applyEditorStep(world, step);
            for (const record of world.records) {
              for (const towards of ["lower", "higher"] as const) {
                const result = moveOf(world, record.id, towards);
                if (!result.ok) continue;
                expectNoNewDefect(
                  world,
                  advancedBy(world, result),
                  `${record.id} ${towards}`,
                );
              }
            }
          }
        },
      ),
      { seed: 20_261_207, numRuns: 25 },
    );
  });
});
