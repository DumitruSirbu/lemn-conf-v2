// After any editor session (delete, insert, setWidth, move in any order), an accepted move creates no frame overlap and
// no opening over a body that the state before it did not already have (ADR 0191 d3, ADR 0166).
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { EXTRACTOR_HOOD_KIND } from "../../src/catalog.js";
import { validateDesignForCatalog } from "../../src/validate-design.js";
import {
  clearing,
  fixtureWorld,
  hoodBesideBareBases,
} from "../support/move-fixtures.js";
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

interface ShapeStart {
  readonly label: string;
  readonly world: MoveWorld;
  /** The answer to every placement moved towards each side, counted by outcome. */
  readonly outcomes: Readonly<Record<string, number>>;
}

/** Backlog 4: an 800 mm base under two 400 mm uppers, so a third column stands across any pair that includes it. */
function aBaseUnderTwoNarrowerUppers(): MoveWorld {
  return fixtureWorld([
    { id: "N", alongMm: 500, widthMm: 600 },
    { id: "A800", alongMm: 1200, widthMm: 800, levels: { wall: undefined } },
    { id: "U1", alongMm: 1000, widthMm: 400, levels: { base: undefined } },
    { id: "U2", alongMm: 1400, widthMm: 400, levels: { base: undefined } },
    { id: "M", alongMm: 1900, widthMm: 600 },
  ]);
}

/** X keeps a wall-row opening and its frozen footprint is 1.2 m against 0.6 m of members. The validator refuses
 *  such a map in a saved document (it overlaps its neighbours' extents), so it is built through the command's
 *  `columns` input and no session reaches it. */
function aFootprintWiderThanItsMembers(): MoveWorld {
  const world = clearing(
    fixtureWorld([
      { id: "O", alongMm: 300, widthMm: 600 },
      { id: "X", alongMm: 1200, widthMm: 600 },
      { id: "Y", alongMm: 1800, widthMm: 600 },
      { id: "Z", alongMm: 2400, widthMm: 600 },
    ]),
    ["X-wall"],
  );
  const keyX = world.records.find((record) => record.id === "X-base")?.col;
  const footprint = keyX && world.recordedColumns.get(keyX);
  if (!keyX || !footprint) throw new Error("fixture: X holds no frozen extent");
  const recordedColumns = new Map(world.recordedColumns).set(keyX, {
    ...footprint,
    w: 1.2,
  });
  return { ...world, recordedColumns };
}

/** The runs whose answers a generated room never decides: a hood carried over a frame or a gap, a third column
 *  across the pair, an opening a wider footprint would carry over a body. Each is swept whole before any step. */
const SESSION_SHAPE_STARTS: readonly ShapeStart[] = [
  {
    label: "a hood between bare bases, beside a cabinet and a gap",
    world: hoodBesideBareBases(),
    outcomes: { MOVE_NO_NEIGHBOUR: 2, MOVE_HOOD_OVERLAPS: 10 },
  },
  {
    label: "an 800 mm base under two 400 mm uppers",
    world: aBaseUnderTwoNarrowerUppers(),
    outcomes: { MOVE_NO_NEIGHBOUR: 4, MOVE_COLUMNS_NOT_ALIGNED: 10 },
  },
];

const CRAFTED_SHAPE_START: ShapeStart = {
  label: "a frozen footprint wider than its members",
  world: aFootprintWiderThanItsMembers(),
  outcomes: { MOVE_NO_NEIGHBOUR: 7, MOVE_COLUMNS_NOT_ALIGNED: 7 },
};

/** Every placement towards each side: an accepted move owes no new defect, and the refusals are exactly the ones
 *  the run was built to decide, so a refusal switched off turns an outcome count red. */
function sweepEveryMove(start: ShapeStart): void {
  const outcomes: Record<string, number> = {};
  for (const record of start.world.records) {
    for (const towards of ["lower", "higher"] as const) {
      const result = moveOf(start.world, record.id, towards);
      const outcome = result.ok ? "accepted" : result.reason.code;
      outcomes[outcome] = (outcomes[outcome] ?? 0) + 1;
      if (result.ok) {
        expectNoNewDefect(
          start.world,
          advancedBy(start.world, result),
          `${start.label}: ${record.id} ${towards}`,
        );
      }
    }
  }
  expect(outcomes, start.label).toEqual(start.outcomes);
}

describe("over random sessions, an accepted move adds no overlap and no opening over a body that a session could not have had", () => {
  it("holds for all sides of all bodies at every step", () => {
    for (const { label, world } of SESSION_SHAPE_STARTS) {
      expect(
        validateDesignForCatalog(world.design, world.catalog),
        label,
      ).toEqual([]);
    }
    for (const start of [...SESSION_SHAPE_STARTS, CRAFTED_SHAPE_START]) {
      sweepEveryMove(start);
    }
    const starts = [
      ...[0, 5, 9, 14, 17, 20, 23].map(
        (index) => SAMPLE_KITCHENS[index]?.world,
      ),
      ...SESSION_SHAPE_STARTS.map((start) => start.world),
    ];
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
