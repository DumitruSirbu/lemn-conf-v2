// ADR 0167 Amendment C against ADR 0191 decision 5: a gap the editor would offer to *Extinde* a body into is a gap the
// generator has just spent. The oracle is the editor's own query, run over every placement of a generated kitchen: it
// offers nothing where the generator absorbed, while the kitchen the generator made without the absorb leaves
// offerable gaps, which is what lets this test fail. Where an end stays bare the body beside it cannot take it
// (fixed, counted away, or at its ceiling), so no offer stands there either.
import { fc } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";

import { positionActionsFor } from "../../src/queries/position-actions.js";
import { withoutTheRunEndAbsorb } from "../support/before-adr-0167-free-end-fill.js";
import { ROOM_SHAPES_AT_DEPTH } from "../support/approved-room-arbitraries.js";
import { extendWorldOf } from "../support/extend-offers.js";
import { createFakeProbe } from "../support/fake-probe.js";
import { loadedWorld } from "../support/move-world.js";
import {
  catalogAt,
  generateAt,
  lRoom,
  type Kitchen,
  type RoomAtDepth,
} from "../support/run-end-absorb-kitchens.js";

vi.mock("../../src/generation/run-end-absorb.js", async (importOriginal) => {
  const { withTheRunEndAbsorbSwitchable } = await import(
    "../support/before-adr-0167-free-end-fill.js"
  );
  return withTheRunEndAbsorbSwitchable(await importOriginal());
});

/** The placements of `kitchen` that the editor would offer *Extinde* on, on either side. */
function placementsOfferedAnExtend(
  kitchen: Kitchen,
  cabinetDepthMm: number,
): readonly string[] {
  const catalog = catalogAt(cabinetDepthMm);
  const world = extendWorldOf(loadedWorld(kitchen.design, catalog));
  return kitchen.design.placements
    .filter((placement) => {
      const extend = positionActionsFor({
        ...world,
        target: { kind: "placement", id: placement.id },
        probe: createFakeProbe({ catalog }),
      })?.extend;
      return extend?.lower !== undefined || extend?.higher !== undefined;
    })
    .map((placement) => placement.id);
}

describe("a generated kitchen offers no Extinde, because the gap beside a body that could take it was spent", () => {
  it("over an L's wall A walked a millimetre at a time, the kitchen without the absorb offers some and the shipped one none", () => {
    let offeredBefore = 0;

    for (let widthMm = 2000; widthMm < 2200; widthMm += 1) {
      const at: RoomAtDepth = {
        room: lRoom(widthMm, 2400),
        cabinetDepthMm: 600,
      };
      const live = generateAt(at);
      const baseline = withoutTheRunEndAbsorb(() => generateAt(at));
      if (!live.ok || !baseline.ok) continue;

      expect(
        placementsOfferedAnExtend(live, at.cabinetDepthMm),
        JSON.stringify(at.room),
      ).toStrictEqual([]);
      if (placementsOfferedAnExtend(baseline, at.cabinetDepthMm).length > 0) {
        offeredBefore += 1;
      }
    }

    expect(offeredBefore).toBeGreaterThan(20);
  });

  it.each(ROOM_SHAPES_AT_DEPTH)(
    "%s: over seeded whole-millimetre rooms, no placement is offered one",
    (_shape, rooms) => {
      fc.assert(
        fc.property(rooms, (at) => {
          const live = generateAt(at);
          if (!live.ok) return;

          expect(
            placementsOfferedAnExtend(live, at.cabinetDepthMm),
            JSON.stringify(at),
          ).toStrictEqual([]);
        }),
        { seed: 20_261_214, numRuns: 120 },
      );
    },
  );
});
