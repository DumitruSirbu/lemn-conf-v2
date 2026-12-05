// The rows a widened refill tile carries and the shapes it stands in. A large U's wall A is base-only (ADR 0110
// Amendment N, N3 revised 11), so a tile widened there carries nothing above its base; a small U's carries its wall
// cabinet and top, widened to the same millimetre; the corner direction is presentation and changes no width; and a
// room across the 10 m line is not offered a preset from the other side of it, absorb or no absorb.
import { fc } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";

import type { Design, DesignPlacement, DesignRoom } from "../../src/index.js";
import { isBackWallBaseOnly } from "../../src/generation/run-layout.js";
import {
  adaptedBothWays,
  generatedKitchen,
  generatedKitchenOrUndefined,
} from "../support/adapted-preset-kitchens.js";
import { lRoomsAtDepth } from "../support/approved-room-arbitraries.js";

vi.mock("../../src/preset/refill-tile-absorb.js", async (importOriginal) => {
  const { withTheRefillTileAbsorbSwitchable } = await import(
    "../support/preset-refill-absorb-switch.js"
  );
  return withTheRefillTileAbsorbSwitchable(await importOriginal());
});

const SMALL_U: DesignRoom = {
  shape: "U",
  widthMm: 5200,
  depthMm: 2200,
  wallCMm: 2200,
  heightMm: 2600,
};
const LARGE_U: DesignRoom = {
  shape: "U",
  widthMm: 4900,
  depthMm: 3200,
  wallCMm: 3200,
  heightMm: 2600,
};
const GROWTHS_MM = Array.from({ length: 1201 }, (_, step) => step - 600);

/** The members the absorb widened: those whose width is not the absorb-off adaptation's, by position in the design. */
function widenedMembers(live: Design, off: Design): readonly DesignPlacement[] {
  return live.placements.filter(
    (member, index) =>
      member.body.widthMm !== off.placements[index]?.body.widthMm,
  );
}

function rowsOf(members: readonly DesignPlacement[]): readonly number[] {
  return [...new Set(members.map(({ y0Mm }) => y0Mm))].sort((a, b) => a - b);
}

describe("the rows over a widened tile on a U's wall A", () => {
  it.each([
    ["a small U", SMALL_U, true],
    ["a large U", LARGE_U, false],
  ])(
    "%s: in every room across wall A's window, a widened tile carries the wall row at its own width exactly when the room is not base-only",
    (_name, presetRoom, hasUppers) => {
      expect(isBackWallBaseOnly(presetRoom)).toBe(!hasUppers);
      const preset = generatedKitchen(presetRoom);
      let widenedRooms = 0;

      for (const growthMm of GROWTHS_MM) {
        const room = { ...presetRoom, widthMm: presetRoom.widthMm + growthMm };
        const { live, off } = adaptedBothWays(preset, room);
        if (!live.ok || !off.ok) continue;
        const widened = widenedMembers(live.design, off.design);
        if (widened.length === 0) continue;
        widenedRooms += 1;

        const rows = rowsOf(widened);
        expect(rows[0], `A ${String(growthMm)}`).toBe(0);
        expect(
          rows.includes(1500),
          `A ${String(growthMm)} rows ${rows.join()}`,
        ).toBe(hasUppers);
        const floorWidthMm = widened.find(({ y0Mm }) => y0Mm === 0)?.body
          .widthMm;
        for (const member of widened) {
          expect(member.body.widthMm, `A ${String(growthMm)}`).toBe(
            floorWidthMm,
          );
        }
      }

      expect(widenedRooms).toBeGreaterThan(50);
    },
  );

  it("a room across the 10 m line from the preset is refused the same way with the absorb and without it", () => {
    const acrossFromLarge = {
      ...LARGE_U,
      widthMm: 4599,
      depthMm: 2700,
      wallCMm: 2700,
    };
    const onTheLargeSide = { ...acrossFromLarge, widthMm: 4600 };
    const acrossFromSmall = { ...SMALL_U, widthMm: 5600 };
    expect(isBackWallBaseOnly(acrossFromLarge)).toBe(false);
    expect(isBackWallBaseOnly(acrossFromSmall)).toBe(true);
    expect(isBackWallBaseOnly(onTheLargeSide)).toBe(true);
    const sibling = adaptedBothWays(generatedKitchen(LARGE_U), onTheLargeSide);
    expect(sibling.live.ok).toBe(true);
    expect(sibling.off.ok).toBe(true);

    for (const [presetRoom, room] of [
      [LARGE_U, acrossFromLarge],
      [SMALL_U, acrossFromSmall],
    ] as const) {
      const { live, off } = adaptedBothWays(generatedKitchen(presetRoom), room);

      expect(live).toStrictEqual({
        ok: false,
        reason: { code: "CORNER_SIZED_DIFFERENTLY" },
      });
      expect(off).toStrictEqual(live);
    }
  });
});

function withoutTheCornerDirection(design: Design): Design {
  const room = { ...design.room };
  delete room.cornerDirection;
  return { ...design, room };
}

describe("an L's corner direction", () => {
  it("changes nothing the absorb decides: the adapted design is the same in a left and a right room, apart from the room's own direction", () => {
    let takenRooms = 0;

    fc.assert(
      fc.property(
        lRoomsAtDepth,
        fc.integer({ min: -600, max: 600 }),
        fc.integer({ min: -600, max: 600 }),
        ({ room: presetRoom, cabinetDepthMm }, growthAMm, growthBMm) => {
          const preset = generatedKitchenOrUndefined(
            presetRoom,
            cabinetDepthMm,
          );
          fc.pre(preset !== undefined);
          const room: DesignRoom = {
            ...presetRoom,
            widthMm: Math.min(
              6000,
              Math.max(900, presetRoom.widthMm + growthAMm),
            ),
            depthMm: Math.min(
              6000,
              Math.max(1000, presetRoom.depthMm + growthBMm),
            ),
          };
          const left = adaptedBothWays(preset, {
            ...room,
            cornerDirection: "left",
          });
          const right = adaptedBothWays(preset, {
            ...room,
            cornerDirection: "right",
          });

          expect(right.live.ok).toBe(left.live.ok);
          if (!left.live.ok || !right.live.ok) return;
          expect(withoutTheCornerDirection(right.live.design)).toStrictEqual(
            withoutTheCornerDirection(left.live.design),
          );
          expect(right.live.changes).toStrictEqual(left.live.changes);
          if (!left.off.ok) return;
          if (widenedMembers(left.live.design, left.off.design).length > 0) {
            takenRooms += 1;
          }
        },
      ),
      { seed: 20_261_209, numRuns: 250 },
    );

    expect(takenRooms).toBeGreaterThan(5);
  });
});
