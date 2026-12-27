// The L's still never leaves the eye inside the other wall's body zone with that wall drawn (ADR 0132 A8.1's lesson for
// a still): over every L size the owner approved, both hands, both cabinet depths the product offers, and the eye of each
// wall's fitted view, the other wall is cut or the eye is outside its zone.
//
// The zone is restated from the catalogue's deepest floor-standing body (742 mm at a cabinet depth of 600, the freestanding
// fridge's door bars, and 748 mm at 700, the hob-and-oven base's bar, ADR 0108) plus the eye's clearance, so a change to
// the rule is measured against the number it is meant to hold.
import { fc, test as propertyTest } from "@fast-check/vitest";
import {
  APPROVED_ROOM_POLICY,
  type DesignRoom,
  type DesignWall,
} from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import { cutawayWallsForShot, EYE_CLEARANCE_M } from "../src/cutaway.js";
import { wallViewFittedToFrame, type WallViewId } from "../src/stage.js";
import { required } from "./support/required.js";

const L_POLICY = required(APPROVED_ROOM_POLICY.buildableShapes.L, "L policy");
const HEIGHTS = APPROVED_ROOM_POLICY.heightBounds;
const ZONE_M_BY_CABINET_DEPTH_MM: Readonly<Record<number, number>> = {
  600: 0.742 + EYE_CLEARANCE_M,
  700: 0.748 + EYE_CLEARANCE_M,
};
const PROPERTY_SEED = 20_261_229;

const OTHER_WALL: Readonly<Record<WallViewId, DesignWall>> = {
  wallA: "B",
  wallB: "A",
  wallC: "C",
};

/** How far in front of the other wall's plane the eye stands, in the room's own (canonical) frame. */
function distanceFromOtherWallM(
  id: WallViewId,
  eye: readonly number[],
  room: DesignRoom,
): number {
  const x = (room.cornerDirection === "right" ? -1 : 1) * (eye[0] ?? 0);
  return id === "wallA" ? x : (eye[2] ?? 0);
}

interface Outcome {
  readonly isInsideZone: boolean;
  readonly isBeyondRun: boolean;
  readonly isCut: boolean;
}

function outcomeOf(
  room: DesignRoom,
  id: "wallA" | "wallB",
  cabinetDepthMm: number,
): Outcome {
  const shot = wallViewFittedToFrame({
    id,
    room,
    records: [],
    aspect: 4 / 3,
  });
  const cut = cutawayWallsForShot({
    eye: shot.position,
    room,
    cabinetDepthMm,
    ownWall: id === "wallA" ? "A" : "B",
  });
  const zoneM = required(ZONE_M_BY_CABINET_DEPTH_MM[cabinetDepthMm], "zone");
  const canonicalEye: readonly number[] = [
    (room.cornerDirection === "right" ? -1 : 1) * shot.position[0],
    shot.position[1],
    shot.position[2],
  ];
  const alongM =
    id === "wallA" ? (canonicalEye[2] ?? 0) : (canonicalEye[0] ?? 0);
  const otherRunM = (id === "wallA" ? room.depthMm : room.widthMm) / 1000;
  return {
    isInsideZone: distanceFromOtherWallM(id, shot.position, room) < zoneM,
    isBeyondRun: alongM > otherRunM + EYE_CLEARANCE_M,
    isCut: cut.includes(OTHER_WALL[id]),
  };
}

const lRooms = (maxWallMm: number): fc.Arbitrary<DesignRoom> =>
  fc.record({
    shape: fc.constant("L" as const),
    widthMm: fc.integer({ min: L_POLICY.wallA.minMm, max: maxWallMm }),
    depthMm: fc.integer({ min: L_POLICY.wallB.minMm, max: maxWallMm }),
    heightMm: fc.integer({ min: HEIGHTS.minMm, max: HEIGHTS.maxMm }),
    cornerDirection: fc.constantFrom("left" as const, "right" as const),
  });

describe("an L's still: the other wall is cut, or the eye is outside its zone", () => {
  propertyTest.prop(
    [
      lRooms(L_POLICY.wallA.maxMm),
      fc.constantFrom(600, 700),
      fc.constantFrom("wallA" as const, "wallB" as const),
    ],
    { seed: PROPERTY_SEED, numRuns: 400 },
  )("over the approved L sizes", (room, cabinetDepthMm, id) => {
    const { isInsideZone, isCut } = outcomeOf(room, id, cabinetDepthMm);

    expect(isCut || !isInsideZone).toBe(true);
  });

  it("reaches the case the run bound lost: an eye inside the zone and past the other wall's end", () => {
    let reached = 0;
    let cutAtAll = 0;
    for (const widthMm of [L_POLICY.wallA.minMm, 1000, 1200, 1350]) {
      for (const depthMm of [1000, 2500, 3000, 3500, 3800]) {
        for (const cabinetDepthMm of [600, 700]) {
          const room: DesignRoom = {
            shape: "L",
            widthMm,
            depthMm,
            heightMm: 2600,
          };
          const outcome = outcomeOf(room, "wallA", cabinetDepthMm);
          if (outcome.isInsideZone && outcome.isBeyondRun) {
            reached += 1;
            if (outcome.isCut) cutAtAll += 1;
          }
        }
      }
    }

    expect(
      reached,
      "the sweep reaches rooms where wall A's eye is past B's end",
    ).toBeGreaterThan(0);
    expect(cutAtAll).toBe(reached);
  });
});
