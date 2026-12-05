// ADR 0167 D9 with Amendment C: a side wall's run ends where the shell's own arithmetic says (the wall less the slide
// reserve its source declares), and an absorb fills the run up to that end and never past it, so the reserve a depth
// change slides the body into is never spent. At the shallow depth the reserve is the 100 mm of the wall; at the deeper
// one the shell declares none, and the end is the wall's. Read off the built design, not the plan.
import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import type { DesignRoom } from "../../src/index.js";
import {
  lShellFloorRuns,
  uShellFloorRuns,
} from "../../src/generation/shell-design.js";
import {
  lRoomsAtDepth,
  uRoomsAtDepth,
} from "../support/approved-room-arbitraries.js";
import {
  generateAt,
  placementOfStep,
  plannedOn,
  slideReserveMm,
  type Kitchen,
  type RoomAtDepth,
  type Wall,
} from "../support/run-end-absorb-kitchens.js";

const SIDE_WALLS = ["B", "C"] as const;

function wallLengthMm(room: DesignRoom, wall: Wall): number {
  if (wall === "B") return room.depthMm;
  return room.wallCMm ?? 0;
}

/** The shell's free run end for a side wall of an L or a U, from its own arithmetic. */
function shellRunEndMm(at: RoomAtDepth, wall: "B" | "C"): number | undefined {
  const { room, cabinetDepthMm } = at;
  if (room.shape === "U")
    return uShellFloorRuns(room, cabinetDepthMm)[wall].endMm;
  if (room.shape === "L" && wall === "B") {
    return lShellFloorRuns(room, cabinetDepthMm).B.endMm;
  }
  return undefined;
}

/** The built end of every planned floor body on `wall`, read from the placement the design holds. */
function builtEndsMm(kitchen: Kitchen, wall: Wall): readonly number[] {
  return plannedOn(kitchen, wall).flatMap((planned) => {
    const placement = placementOfStep(kitchen, planned.id);
    return placement === undefined
      ? []
      : [placement.alongMm + placement.body.widthMm / 2];
  });
}

function expectNoBodyPastTheRunEnd(at: RoomAtDepth): number {
  const live = generateAt(at);
  if (!live.ok) return 0;
  let checkedWalls = 0;

  for (const wall of SIDE_WALLS) {
    const runEndMm = shellRunEndMm(at, wall);
    const ends = builtEndsMm(live, wall);
    if (runEndMm === undefined || ends.length === 0) continue;
    const label = `${JSON.stringify(at)} wall ${wall}`;
    checkedWalls += 1;

    expect(Math.max(...ends), label).toBeLessThanOrEqual(runEndMm);
    expect(Math.max(...ends), label).toBeLessThanOrEqual(
      wallLengthMm(at.room, wall) - slideReserveMm(at.cabinetDepthMm),
    );
  }
  return checkedWalls;
}

describe("a side wall's run end, with the reserve a depth change slides into left alone", () => {
  it("the shell keeps 100 mm of a side wall's end free at the shallow depth and none at the deeper one", () => {
    expect([slideReserveMm(600), slideReserveMm(700)]).toStrictEqual([100, 0]);
  });

  it.each([
    ["an L", lRoomsAtDepth],
    ["a U", uRoomsAtDepth],
  ] as const)(
    "%s: no floor body is built past the shell's own run end, over seeded whole-millimetre rooms",
    (_shape, rooms) => {
      let checkedWalls = 0;
      fc.assert(
        fc.property(rooms, (at) => {
          checkedWalls += expectNoBodyPastTheRunEnd(at);
        }),
        { seed: 20_261_207, numRuns: 400 },
      );

      expect(checkedWalls).toBeGreaterThan(200);
    },
  );
});
