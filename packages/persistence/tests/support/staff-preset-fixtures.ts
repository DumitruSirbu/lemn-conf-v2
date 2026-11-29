import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import type { Design, Finish } from "@lemnaria/configurator-domain";

import type { PresetShape, PresetWalls } from "../../src/preset-repository.js";

/** The argon2id shape the accounts table checks, with filler where the digest goes. */
export const PASSWORD_HASH = `$argon2id$v=19$m=19456,t=2,p=1$${"A".repeat(22)}$${"B".repeat(43)}`;

export const IDLE_LIFETIMES = {
  client: 2_592_000,
  operator: 43_200,
  administrator: 43_200,
};

export const ONE_MINUTE_MS = 60_000;
export const ONE_HOUR_MS = 3_600_000;
export const SESSION_LIFETIME_MS = 30 * 24 * ONE_HOUR_MS;
export const IDLE_PAST_THE_OPERATOR_LIFETIME_MS = 13 * ONE_HOUR_MS;
export const FIRST_CREATED_AT_MS = Date.UTC(2026, 0, 1);

/** The clock the fake session store and the fake preset store read. */
export const FAKE_CLOCK_MS = Date.parse("2026-11-15T09:00:00.000Z");

export const DIVISION_BY_ZERO = "22012";
export const UNIQUE_VIOLATION = "23505";

export const A_PNG = Uint8Array.of(1, 2, 3);
export const A_PNG_HEX = "010203";

export const WALLS_OF: Readonly<Record<PresetShape, PresetWalls>> = {
  linear: { aMm: 3200 },
  L: { aMm: 3200, bMm: 2400 },
  U: { aMm: 3200, bMm: 2400, cMm: 2800 },
};

/** The three wall columns of a shape, null where it has no such wall. */
export function wallColumnsOf(
  shape: PresetShape,
): readonly [number, number | null, number | null] {
  const { aMm, bMm, cMm } = WALLS_OF[shape];
  return [aMm, bMm ?? null, cMm ?? null];
}

/** Oldest is rank 0: a larger rank is a later `created_at`. */
export function createdAtOfRank(ageRank: number): Date {
  return new Date(FIRST_CREATED_AT_MS + ageRank * ONE_MINUTE_MS);
}

/** The height every planted preset has, in the fake and in the database. */
export const PLANTED_HEIGHT_MM = 2600;

const LINEAR_FLOOR_DEPTH_MM = 2400;

export interface DesignRoomChange {
  readonly aMm?: number;
  readonly heightMm?: number;
  readonly finish?: Finish;
}

/**
 * A design whose own room is the room of a planted preset of `shape` (`WALLS_OF`, `PLANTED_HEIGHT_MM`), unless `change`
 * moves wall A or the height off it. The store does not judge placements, only the room, the finish and the sizes, so the
 * reference kitchen's placements stand for any content. A straight room's depth is the drawn floor's and no wall.
 */
export function designInRoomOf(
  shape: PresetShape,
  change: DesignRoomChange = {},
): Design {
  const { aMm, bMm, cMm } = WALLS_OF[shape];
  const room: Design["room"] = {
    shape,
    widthMm: change.aMm ?? aMm,
    depthMm: bMm ?? LINEAR_FLOOR_DEPTH_MM,
    heightMm: change.heightMm ?? PLANTED_HEIGHT_MM,
    ...(cMm === undefined ? {} : { wallCMm: cMm }),
  };
  const settings =
    change.finish === undefined
      ? KITCHEN_L_DESIGN.settings
      : { ...KITCHEN_L_DESIGN.settings, finish: change.finish };
  return { ...KITCHEN_L_DESIGN, room, settings };
}
