// Over whole-millimetre rooms of every shape, each room is generated with the run-end absorb and without it, and the
// two are compared: every remainder under the floor is logged, the walls the absorb took move as it says, and a
// kitchen it took nothing from is the absorb-off kitchen (ADR 0167 Amendment C).
import { fc } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";

import { type DesignRoom } from "../../src/index.js";
import {
  linearRoomsAtDepth,
  lRoomsAtDepth,
  ROOM_SHAPES_AT_DEPTH,
  uRoomsAtDepth,
} from "../support/approved-room-arbitraries.js";
import { withoutTheRunEndAbsorb } from "../support/before-adr-0167-free-end-fill.js";
import {
  absorbedEndsOf,
  bareEndsOf,
  endsOf,
  generateAt,
  lastEndMm,
  plannedOn,
  remainderOn,
  WALLS,
  type AbsorbedEnd,
  type BareEnd,
  type Kitchen,
  type RoomAtDepth,
  type Wall,
} from "../support/run-end-absorb-kitchens.js";
import { FILL_FLOOR_MM } from "../support/u-plan-fixtures.js";

vi.mock("../../src/generation/free-end-fill.js", async (importOriginal) => {
  const { withTheFreeEndFillSwitchable } = await import(
    "../support/before-adr-0167-free-end-fill.js"
  );
  return withTheFreeEndFillSwitchable(await importOriginal());
});
vi.mock("../../src/generation/run-end-absorb.js", async (importOriginal) => {
  const { withTheRunEndAbsorbSwitchable } = await import(
    "../support/before-adr-0167-free-end-fill.js"
  );
  return withTheRunEndAbsorbSwitchable(await importOriginal());
});

const NUM_RUNS = 150;
/** A straight run has no counted body, so a sample of it need not meet a bare end; an L and a U must. */
const SHAPES_THAT_MEET_A_BARE_END = new Set(["an L", "a U"]);

describe("a run end under the fill floor, over every whole-millimetre room of each shape", () => {
  it.each(ROOM_SHAPES_AT_DEPTH)(
    "%s: every end is absorbed or logged bare, and a kitchen with no absorbed end equals the absorb-off one",
    (shape, rooms) => {
      const tally = { absorbed: 0, bare: 0, untouched: 0 };

      fc.assert(
        fc.property(rooms, (at) => {
          const live = generateAt(at);
          const baseline = withoutTheRunEndAbsorb(() => generateAt(at));

          expect(live.ok).toBe(baseline.ok);
          if (!live.ok || !baseline.ok) return;
          expectEveryEndAccountedFor(live, baseline);
          expectIdenticalWhereNothingWasAbsorbed(live, baseline);
          countOutcomes(live, tally);
        }),
        { numRuns: NUM_RUNS },
      );

      // A property over a rule that never fires proves nothing: the sweep must have met each outcome.
      expect(tally.absorbed).toBeGreaterThan(0);
      expect(tally.untouched).toBeGreaterThan(0);
      if (SHAPES_THAT_MEET_A_BARE_END.has(shape)) {
        expect(tally.bare).toBeGreaterThan(0);
      }
    },
  );

  it("never absorbs a remainder at or above the floor, and never leaves one under it unlogged", () => {
    fc.assert(
      fc.property(
        uRoomsAtDepth,
        lRoomsAtDepth,
        linearRoomsAtDepth,
        (u, l, linear) => {
          for (const at of [u, l, linear]) {
            const baseline = withoutTheRunEndAbsorb(() => generateAt(at));
            const live = generateAt(at);
            if (!live.ok || !baseline.ok) continue;

            const underTheFloor = WALLS.filter((wall) =>
              isUnderTheFloor(remainderOn(baseline, wall)),
            );
            expect(loggedWalls(live)).toStrictEqual(underTheFloor);
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});

interface TakenByAnEarlierRule {
  readonly name: string;
  readonly at: RoomAtDepth;
  readonly wall: Wall;
  /** The planned spans that show E6 or O10 took the remainder, as the composer made them. */
  readonly spans: Readonly<Record<string, readonly [number, number]>>;
}

function at600(room: DesignRoom): RoomAtDepth {
  return { room, cabinetDepthMm: 600 };
}

const TAKEN_BY_AN_EARLIER_RULE: readonly TakenByAnEarlierRule[] = [
  {
    name: "E6: a straight run whose last pantry grows by 6 mm to the end",
    at: at600({
      shape: "linear",
      widthMm: 4007,
      depthMm: 3400,
      heightMm: 2600,
    }),
    wall: "A",
    spans: { "column:A:1": [3400, 4006] },
  },
  {
    name: "E6: a straight run whose last pantry grows by 100 mm to the end",
    at: at600({
      shape: "linear",
      widthMm: 4700,
      depthMm: 3400,
      heightMm: 2600,
    }),
    wall: "A",
    spans: { "column:A:0": [3400, 4000], "column:A:1": [4000, 4700] },
  },
  {
    // The door base inboard of the fridge is left out of the spans: its id is the convention
    // `body-choice.test.ts` allows two tests to name.
    name: "O10: a U whose end fridge stands 100 mm out, the gap taken by the door base inboard of it",
    at: at600({
      shape: "U",
      widthMm: 3600,
      depthMm: 2400,
      wallCMm: 2000,
      heightMm: 2600,
    }),
    wall: "B",
    spans: { fridge: [1600, 2300] },
  },
];

describe("a remainder that E6 or O10 already took is not the absorb's (ADR 0110 E6, O10; ADR 0167 D4)", () => {
  it.each(TAKEN_BY_AN_EARLIER_RULE)(
    "$name: no absorb is logged on its wall, and the design, steps and commands equal the generator without the absorb",
    ({ at, wall, spans }) => {
      const live = generateAt(at);
      const baseline = withoutTheRunEndAbsorb(() => generateAt(at));

      if (!live.ok || !baseline.ok) {
        throw new Error("the witness did not compose");
      }
      const planned = Object.fromEntries(
        plannedOn(live, wall).map((base) => [
          base.id,
          [base.startMm, base.endMm],
        ]),
      );
      expect(planned).toMatchObject(spans);
      expect(remainderOn(baseline, wall)).toBe(0);
      expect(loggedWalls(live)).not.toContain(wall);
      expect(live.design).toStrictEqual(baseline.design);
      expect(live.log.steps).toStrictEqual(baseline.log.steps);
      expect(live.log.commands).toStrictEqual(baseline.log.commands);
    },
  );
});

// Helpers

function expectEveryEndAccountedFor(live: Kitchen, baseline: Kitchen): void {
  const underTheFloor = WALLS.filter((wall) =>
    isUnderTheFloor(remainderOn(baseline, wall)),
  );
  expect(loggedWalls(live)).toStrictEqual(underTheFloor);
  expect(baseline.log.runEndAbsorbs).toBeUndefined();

  for (const entry of endsOf(live)) {
    expect(entry.remainderMm).toBe(remainderOn(baseline, entry.wall));
  }
  for (const entry of absorbedEndsOf(live)) {
    expectTheWidthTakenByTheNearest(live, baseline, entry);
  }
  for (const entry of bareEndsOf(live)) {
    expectTheBareEndLeftAsItWas(live, baseline, entry);
  }
}

function expectTheWidthTakenByTheNearest(
  live: Kitchen,
  baseline: Kitchen,
  entry: AbsorbedEnd,
): void {
  const before = plannedOn(baseline, entry.wall);
  const after = plannedOn(live, entry.wall);
  const absorbingIndex = before.findIndex(
    (base) => base.id === entry.absorbedBy,
  );
  const outward = before.slice(absorbingIndex + 1);

  expect(absorbingIndex).toBeGreaterThanOrEqual(0);
  expect(after.map((base) => base.id)).toStrictEqual(
    before.map((base) => base.id),
  );
  expect(remainderOn(live, entry.wall)).toBe(0);
  expect(entry.movedOutward).toStrictEqual(outward.map((base) => base.id));
  expectSpans(after.slice(0, absorbingIndex), before.slice(0, absorbingIndex));
  expect(after[absorbingIndex]).toMatchObject({
    startMm: before[absorbingIndex]?.startMm,
    widthMm: (before[absorbingIndex]?.widthMm ?? 0) + entry.remainderMm,
  });
  expectSpans(
    after.slice(absorbingIndex + 1),
    outward.map((base) => ({
      ...base,
      startMm: base.startMm + entry.remainderMm,
      endMm: base.endMm + entry.remainderMm,
    })),
  );
  // The run ends flush: the free end moved out by exactly what was left.
  expect(lastEndMm(after)).toBe(lastEndMm(before) + entry.remainderMm);
}

function expectTheBareEndLeftAsItWas(
  live: Kitchen,
  baseline: Kitchen,
  entry: BareEnd,
): void {
  expect(plannedOn(live, entry.wall)).toStrictEqual(
    plannedOn(baseline, entry.wall),
  );
  expect(remainderOn(live, entry.wall)).toBe(entry.remainderMm);
}

function expectIdenticalWhereNothingWasAbsorbed(
  live: Kitchen,
  baseline: Kitchen,
): void {
  if (absorbedEndsOf(live).length > 0) return;
  expect(live.design).toStrictEqual(baseline.design);
  expect(live.log.steps).toStrictEqual(baseline.log.steps);
  expect(live.log.commands).toStrictEqual(baseline.log.commands);
}

function countOutcomes(
  live: Kitchen,
  tally: { absorbed: number; bare: number; untouched: number },
): void {
  if (endsOf(live).length === 0) tally.untouched += 1;
  if (absorbedEndsOf(live).length > 0) tally.absorbed += 1;
  if (bareEndsOf(live).length > 0) tally.bare += 1;
}

function expectSpans(
  actual: readonly { id: string; startMm: number; endMm: number }[],
  expected: readonly { id: string; startMm: number; endMm: number }[],
): void {
  expect(
    actual.map(({ id, startMm, endMm }) => [id, startMm, endMm]),
  ).toStrictEqual(
    expected.map(({ id, startMm, endMm }) => [id, startMm, endMm]),
  );
}

function loggedWalls(kitchen: Kitchen): readonly Wall[] {
  return endsOf(kitchen).map((entry) => entry.wall);
}

function isUnderTheFloor(remainderMm: number): boolean {
  return remainderMm > 0 && remainderMm < FILL_FLOOR_MM;
}
