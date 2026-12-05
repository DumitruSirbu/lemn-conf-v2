// ADR 0167 Amendment C, judged by an oracle that does not share the absorb's code: from the plan the generator made
// without the absorb (the composer's, then the fill) and the catalogue's own width data, work out which body should
// take each remainder under the floor, or why none can, and compare with what the live generator logged. Named rooms
// pin each way an end stays bare and the pass-over of a body at its ceiling; a seeded sweep over every shape checks
// the rest. What moves once the body is chosen is `generate-kitchen.run-end-absorb.what-moves.test.ts`'s.
import { fc } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";

import { CABINETRY_MAX_WIDTH_MM } from "../../src/catalog.js";
import { withoutTheRunEndAbsorb } from "../support/before-adr-0167-free-end-fill.js";
import { ROOM_SHAPES_AT_DEPTH } from "../support/approved-room-arbitraries.js";
import { expectedVerdictOf } from "../support/run-end-absorb-oracle.js";
import { FILL_FLOOR_MM, uRoom } from "../support/u-plan-fixtures.js";
import {
  bareEndsOf,
  absorbedEndsOf,
  catalogAt,
  endsOf,
  generateAt,
  kitchenAt,
  lRoom,
  plannedOn,
  remainderOn,
  WALLS,
  type RoomAtDepth,
  type Wall,
} from "../support/run-end-absorb-kitchens.js";

vi.mock("../../src/generation/run-end-absorb.js", async (importOriginal) => {
  const { withTheRunEndAbsorbSwitchable } = await import(
    "../support/before-adr-0167-free-end-fill.js"
  );
  return withTheRunEndAbsorbSwitchable(await importOriginal());
});

function expectLiveMatchesTheOracle(at: RoomAtDepth): void {
  const live = generateAt(at);
  const baseline = withoutTheRunEndAbsorb(() => generateAt(at));
  if (!live.ok || !baseline.ok) {
    expect(live.ok).toBe(baseline.ok);
    return;
  }
  const catalog = catalogAt(at.cabinetDepthMm);
  const label = JSON.stringify(at);

  for (const wall of WALLS) {
    const remainderMm = remainderOn(baseline, wall);
    const entry = endsOf(live).find((candidate) => candidate.wall === wall);
    if (remainderMm <= 0 || remainderMm >= FILL_FLOOR_MM) {
      expect(entry, `${label} wall ${wall}`).toBeUndefined();
      continue;
    }
    const verdict = expectedVerdictOf({
      bodies: plannedOn(baseline, wall),
      remainderMm,
      plan: baseline.log.plan,
      definitionOf: (id) => catalog.get(id),
    });
    expect(entry?.remainderMm, `${label} wall ${wall}`).toBe(remainderMm);
    if (verdict.kind === "absorbed") {
      expect(entry, `${label} wall ${wall}`).toMatchObject({
        status: "absorbed",
        absorbedBy: verdict.bodyId,
      });
    } else {
      expect(entry, `${label} wall ${wall}`).toMatchObject({
        status: "bare",
        cause: verdict.cause,
      });
    }
  }
}

describe("a remainder under the fill floor goes to the nearest body that can take it, by an oracle read from the catalogue", () => {
  it.each(ROOM_SHAPES_AT_DEPTH)(
    "%s, over seeded whole-millimetre rooms of the approved policy",
    (_shape, rooms) => {
      fc.assert(fc.property(rooms, expectLiveMatchesTheOracle), {
        seed: 20_261_205,
        numRuns: 400,
      });
    },
  );
});

interface NamedEnd {
  readonly name: string;
  readonly at: RoomAtDepth;
  readonly wall: Wall;
}

const BARE_ENDS: readonly (NamedEnd & { readonly cause: string })[] = [
  {
    name: "every body that could widen is at its ceiling",
    at: { room: lRoom(3079, 4670, 3055), cabinetDepthMm: 700 },
    wall: "A",
    cause: "EVERY_CANDIDATE_AT_ITS_CEILING",
  },
  {
    name: "a counted fridge stands between the free end and the body that could widen",
    at: { room: uRoom(3354, 3762, 3858, 2479), cabinetDepthMm: 700 },
    wall: "B",
    cause: "BLOCKED_BY_A_COUNTED_BODY",
  },
  {
    name: "nothing on the run can widen",
    at: { room: uRoom(4224, 1605, 3235, 2827), cabinetDepthMm: 600 },
    wall: "B",
    cause: "NO_EXTENDABLE_BODY",
  },
  {
    name: "no body stands on the wall at all",
    at: { room: lRoom(963, 5395, 3274), cabinetDepthMm: 700 },
    wall: "A",
    cause: "NO_BODY_ON_THE_WALL",
  },
];

describe("an end no body can take is logged with the reason the oracle names", () => {
  it.each(BARE_ENDS)("$name", ({ at, wall, cause }) => {
    expect(
      bareEndsOf(kitchenAt(at)).find((end) => end.wall === wall)?.cause,
    ).toBe(cause);
  });
});

describe("a body with no headroom is passed over and moved outward, never widened (ADR 0191 d5)", () => {
  const at: RoomAtDepth = {
    room: lRoom(5953, 5530, 2607),
    cabinetDepthMm: 700,
  };

  it("an 800 mm door base outboard of the body that takes the 30 mm is moved outward and is not the absorbing body", () => {
    const live = kitchenAt(at);
    const baseline = withoutTheRunEndAbsorb(() => kitchenAt(at));
    const [end] = absorbedEndsOf(live);
    const atItsCeiling = plannedOn(baseline, "B").find(
      (body) => body.widthMm === CABINETRY_MAX_WIDTH_MM,
    );

    expect(end?.remainderMm).toBe(30);
    expect(atItsCeiling).toBeDefined();
    expect(end?.movedOutward).toContain(atItsCeiling?.id);
    expect(end?.absorbedBy).not.toBe(atItsCeiling?.id);
  });
});
