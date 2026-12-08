// ADR 0167 Amendment C, placement by placement: against the kitchen made without the absorb, an absorbed end changes
// three things and nothing else. The body that took the remainder, with the wall and top cabinets over it, is `r`
// wider and its centre `r / 2` further out. Each body between it and the free end, with everything over it, keeps its
// width and its centre moves `r` out; a hood keeps its width and follows its hob (ADR 0035 d6). Every other
// placement, corners and other walls included, is untouched. The expectation comes from the absorb-off plan and the
// logged entry, never from the live design.
import { fc } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";

import type { DesignPlacement } from "../../src/index.js";
import { withoutTheRunEndAbsorb } from "../support/before-adr-0167-free-end-fill.js";
import { ROOM_SHAPES_AT_DEPTH } from "../support/approved-room-arbitraries.js";
import {
  absorbedEndsOf,
  generateAt,
  kitchenAt,
  LARGE_U_AT,
  lRoom,
  placementOfStep,
  placementsById,
  plannedOn,
  SMALL_U_AT,
  type AbsorbedEnd,
  type Kitchen,
  type RoomAtDepth,
} from "../support/run-end-absorb-kitchens.js";
import { uRoom } from "../support/u-plan-fixtures.js";

vi.mock("../../src/generation/run-end-absorb.js", async (importOriginal) => {
  const { withTheRunEndAbsorbSwitchable } = await import(
    "../support/before-adr-0167-free-end-fill.js"
  );
  return withTheRunEndAbsorbSwitchable(await importOriginal());
});

/** The design `baseline` becomes when each of `live`'s absorbed ends is applied, by the rule alone. */
function placementsAfterTheAbsorb(
  baseline: Kitchen,
  live: Kitchen,
): ReadonlyMap<string, DesignPlacement> {
  const expected = new Map(placementsById(baseline));
  for (const end of absorbedEndsOf(live)) {
    const bodies = plannedOn(baseline, end.wall);
    const absorbing = bodies.find((body) => body.id === end.absorbedBy);
    const outboard = bodies.filter((body) =>
      end.movedOutward.includes(body.id),
    );
    for (const placement of baseline.design.placements) {
      if (placement.wall !== end.wall) continue;
      const moved = movedPlacement(placement, end, {
        absorbingCentreMm: centreOf(absorbing),
        outboardCentresMm: outboard.map(centreOf),
      });
      if (moved !== placement) expected.set(placement.id, moved);
    }
  }
  return expected;
}

function insertedBuildIdsOf(kitchen: Kitchen): readonly string[] {
  return kitchen.log.commands.flatMap((command) =>
    command.type === "insert_body" ? [command.buildId] : [],
  );
}

function centreOf(
  body: { readonly startMm: number; readonly widthMm: number } | undefined,
): number {
  return body === undefined ? Number.NaN : body.startMm + body.widthMm / 2;
}

function movedPlacement(
  placement: DesignPlacement,
  end: AbsorbedEnd,
  centres: {
    readonly absorbingCentreMm: number;
    readonly outboardCentresMm: readonly number[];
  },
): DesignPlacement {
  if (placement.alongMm === centres.absorbingCentreMm) {
    return {
      ...placement,
      alongMm: placement.alongMm + end.remainderMm / 2,
      body: {
        ...placement.body,
        widthMm: placement.body.widthMm + end.remainderMm,
      },
    };
  }
  if (centres.outboardCentresMm.includes(placement.alongMm)) {
    return { ...placement, alongMm: placement.alongMm + end.remainderMm };
  }
  return placement;
}

function expectOnlyTheAbsorbedChainMoved(at: RoomAtDepth): number {
  const live = generateAt(at);
  const baseline = withoutTheRunEndAbsorb(() => generateAt(at));
  if (!live.ok || !baseline.ok) return 0;
  const label = JSON.stringify(at);
  const expected = placementsAfterTheAbsorb(baseline, live);
  const actual = placementsById(live);

  expect([...actual.keys()].sort(), label).toStrictEqual(
    [...expected.keys()].sort(),
  );
  for (const [id, placement] of expected) {
    expect(actual.get(id), `${label} ${id}`).toStrictEqual(placement);
  }
  expect(live.design.room, label).toStrictEqual(baseline.design.room);
  expect(live.design.settings, label).toStrictEqual(baseline.design.settings);
  // The absorb adds no insert of its own and removes none.
  expect(insertedBuildIdsOf(live), label).toStrictEqual(
    insertedBuildIdsOf(baseline),
  );
  return absorbedEndsOf(live).length;
}

describe("an absorbed end moves the absorbing column, the columns beyond it, and nothing else", () => {
  it.each(ROOM_SHAPES_AT_DEPTH)(
    "%s, over seeded whole-millimetre rooms of the approved policy",
    (_shape, rooms) => {
      let absorbedEnds = 0;

      fc.assert(
        fc.property(rooms, (at) => {
          absorbedEnds += expectOnlyTheAbsorbedChainMoved(at);
        }),
        { seed: 20_261_206, numRuns: 400 },
      );

      expect(absorbedEnds).toBeGreaterThan(20);
    },
  );
});

interface MovedBodyWitness {
  readonly name: string;
  readonly at: RoomAtDepth;
  /** The planned id that must be among the bodies moved outward. */
  readonly moves: string;
  /** Whether the moved body carries something over it that must move with it. */
  readonly hasSomethingOver: boolean;
}

const WITNESSES: readonly MovedBodyWitness[] = [
  {
    name: "an L's wall A: the hob and the hood over it, 166 mm out",
    at: { room: lRoom(3767, 2806, 3029), cabinetDepthMm: 700 },
    moves: "hob",
    hasSomethingOver: true,
  },
  {
    name: "a small U's wall A, hob and hood, the corners beside the run untouched",
    at: SMALL_U_AT,
    moves: "hob",
    hasSomethingOver: true,
  },
  {
    name: "a large U's wall A, the hood over the hob keeping its own width",
    at: LARGE_U_AT,
    moves: "hob",
    hasSomethingOver: true,
  },
  {
    name: "a U's wall C, with the oven tower beyond the hob and the cabinet over it (ADR 0193)",
    at: { room: uRoom(3440, 5374, 2924, 3536), cabinetDepthMm: 700 },
    moves: "column:C:0",
    hasSomethingOver: true,
  },
  {
    name: "an L's wall B, a fridge keeping its 700 mm with the cabinet over it (ADR 0183)",
    at: { room: lRoom(4979, 4805, 3766), cabinetDepthMm: 600 },
    moves: "fridge",
    hasSomethingOver: true,
  },
];

describe("the bodies the absorb moves outward are reached, with what stands over them", () => {
  it.each(WITNESSES)("$name", ({ at, moves, hasSomethingOver }) => {
    const live = kitchenAt(at);
    const [end] = absorbedEndsOf(live);
    const moved = placementOfStep(live, moves);

    expect(end?.movedOutward).toContain(moves);
    expect(
      live.design.placements.some(
        (placement) =>
          placement.wall === moved?.wall &&
          placement.alongMm === moved.alongMm &&
          placement.y0Mm > 0,
      ),
    ).toBe(hasSomethingOver);
    expect(expectOnlyTheAbsorbedChainMoved(at)).toBeGreaterThan(0);
  });
});
