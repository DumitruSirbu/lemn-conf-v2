// Preset rooms for the adaptation sweeps: a preset generated for a room of each shape, and a target room inside its 600 mm
// window on every wall, longer or shorter on each independently, at either corner direction and several ceilings.
import { fc } from "@fast-check/vitest";

import type { DesignRoom, DesignWall } from "../../src/index.js";
import {
  linearRoomsAtDepth,
  lRoomsAtDepth,
  uRoomsAtDepth,
} from "./approved-room-arbitraries.js";
import type { RoomAtDepth } from "./run-end-absorb-kitchens.js";

const WINDOW_MM = 600;
const CEILINGS_MM = [2200, 2400, 2600, 3000, 3900] as const;

export interface Adaptation {
  readonly presetAt: RoomAtDepth;
  readonly room: DesignRoom;
}

/** The adaptation as a failure message names it: the preset's room and depth, and the room it was adapted to. */
export function describeAdaptation({ presetAt, room }: Adaptation): string {
  return `${JSON.stringify(presetAt.room)} at ${String(presetAt.cabinetDepthMm)} mm into ${JSON.stringify(room)}`;
}

function within(mm: number, bounds: { minMm: number; maxMm: number }): number {
  return Math.min(bounds.maxMm, Math.max(bounds.minMm, mm));
}

/** A room inside the preset room's 600 mm window on every wall, longer or shorter on each independently. */
function roomsAround(presetAt: RoomAtDepth): fc.Arbitrary<Adaptation> {
  const { room } = presetAt;
  const offset = fc.integer({ min: -WINDOW_MM, max: WINDOW_MM });
  return fc
    .record({
      a: offset,
      b: offset,
      c: offset,
      heightMm: fc.constantFrom(room.heightMm, ...CEILINGS_MM),
      cornerDirection: fc.constantFrom("left" as const, "right" as const),
    })
    .map(({ a, b, c, heightMm, cornerDirection }): Adaptation => {
      const wide = { minMm: 900, maxMm: 6000 };
      const target: DesignRoom = {
        ...room,
        widthMm: within(room.widthMm + a, wide),
        depthMm:
          room.shape === "linear"
            ? room.depthMm
            : within(room.depthMm + b, { minMm: 1000, maxMm: 6000 }),
        heightMm,
        ...(room.shape === "U"
          ? {
              wallCMm: within((room.wallCMm ?? 0) + c, {
                minMm: 1000,
                maxMm: 6000,
              }),
            }
          : {}),
        ...(room.shape === "L" ? { cornerDirection } : {}),
      };
      return { presetAt, room: target };
    });
}

export const adaptationsOf = (
  presets: fc.Arbitrary<RoomAtDepth>,
): fc.Arbitrary<Adaptation> => presets.chain(roomsAround);

export const WALLS_OF = {
  linear: ["A"],
  L: ["A", "B"],
  U: ["A", "B", "C"],
} as const satisfies Record<string, readonly DesignWall[]>;

export const ADAPTATIONS_BY_SHAPE = [
  ["linear", adaptationsOf(linearRoomsAtDepth)],
  ["L", adaptationsOf(lRoomsAtDepth)],
  ["U", adaptationsOf(uRoomsAtDepth)],
] as const;
