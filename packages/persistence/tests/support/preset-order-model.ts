import { fc } from "@fast-check/vitest";
import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import type { Design } from "@lemnaria/configurator-domain";

import type {
  PresetNeighbourhood,
  PresetShape,
  PresetToRecord,
  PresetWalls,
} from "../../src/preset-repository.js";

/**
 * What the fake repository's order test and the live one (M13 wave W1a, A1-2) share: arbitrary libraries and rooms, and
 * `PRESET_ORDER_SQL` applied by hand, written apart from both repositories so neither is checked against itself.
 */
export const STEP_ONE_LIMIT = 8;
export const MAX_PRESETS = 30;
const MAX_POSITION = 40;
export const ROOM_HEIGHT_MM = 2600;
const A_THUMBNAIL = Uint8Array.of(1, 2, 3);

export interface Room {
  readonly shape: PresetShape;
  readonly walls: PresetWalls;
}

export interface HeldPresetSpec {
  readonly room: Room;
  readonly isHidden: boolean;
  /** A position to claim, dropped when an older preset already took it, as the table's unique index would refuse it. */
  readonly wantedPosition: number | null;
}

/** What a model of the library knows about a preset it recorded: oldest first by `ageRank`, as `created_at` runs. */
export interface ModelledPreset {
  readonly id: string;
  readonly room: Room;
  readonly isPublished: boolean;
  readonly position: number | null;
  readonly ageRank: number;
}

/** Rooms of every shape whose walls come from `wallLengthsMm`, so a window can be wide or narrow over a few lengths. */
export function anyRoomOf(
  wallLengthsMm: readonly number[],
): fc.Arbitrary<Room> {
  const wall = fc.constantFrom(...wallLengthsMm);
  return fc.oneof(
    fc.record({
      shape: fc.constant<PresetShape>("linear"),
      walls: fc.record({ aMm: wall }),
    }),
    fc.record({
      shape: fc.constant<PresetShape>("L"),
      walls: fc.record({ aMm: wall, bMm: wall }),
    }),
    fc.record({
      shape: fc.constant<PresetShape>("U"),
      walls: fc.record({ aMm: wall, bMm: wall, cMm: wall }),
    }),
  );
}

export function anyHeldPresetOf(
  rooms: fc.Arbitrary<Room>,
): fc.Arbitrary<HeldPresetSpec> {
  return fc.record({
    room: rooms,
    isHidden: fc.boolean(),
    wantedPosition: fc.option(fc.integer({ min: 1, max: MAX_POSITION }), {
      nil: null,
    }),
  });
}

export function aPresetIn(room: Room): PresetToRecord {
  return {
    shape: room.shape,
    walls: room.walls,
    heightMm: ROOM_HEIGHT_MM,
    design: designIn(room),
    thumbnail: A_THUMBNAIL,
    thumbnailType: "image/png",
  };
}

/** The fixture kitchen in the room asked for: only the room differs, which is all a listing reads. */
function designIn(room: Room): Design {
  return {
    ...KITCHEN_L_DESIGN,
    room: {
      shape: room.shape,
      widthMm: room.walls.aMm,
      depthMm: room.walls.bMm ?? KITCHEN_L_DESIGN.room.depthMm,
      heightMm: ROOM_HEIGHT_MM,
      ...(room.walls.cMm === undefined ? {} : { wallCMm: room.walls.cMm }),
    },
  };
}

export function neighbourhoodOf(
  room: Room,
  windowMm: number,
  limit: number,
): PresetNeighbourhood {
  return { shape: room.shape, walls: room.walls, windowMm, limit };
}

/** Gives each spec the position it wanted unless an older one took it first, as a unique index would decide. */
export function positionsGranted(
  specs: readonly HeldPresetSpec[],
): (number | null)[] {
  const taken = new Set<number>();
  return specs.map(({ wantedPosition }) => {
    if (wantedPosition === null || taken.has(wantedPosition)) return null;
    taken.add(wantedPosition);
    return wantedPosition;
  });
}

/** `PRESET_ORDER_SQL` applied by hand: filter, order, then take the first `limit`. */
export function expectedListing(
  library: readonly ModelledPreset[],
  asked: Room,
  windowMm: number,
  limit: number,
): string[] {
  return library
    .filter(
      (preset) =>
        preset.isPublished && isInWindow(preset.room, asked, windowMm),
    )
    .sort(byOrderFragment)
    .slice(0, limit)
    .map((preset) => preset.id);
}

/** `sort_position asc nulls last, created_at desc`; `id` cannot decide, as no two modelled presets share a time. */
function byOrderFragment(left: ModelledPreset, right: ModelledPreset): number {
  const leftPosition = left.position ?? Number.POSITIVE_INFINITY;
  const rightPosition = right.position ?? Number.POSITIVE_INFINITY;
  if (leftPosition !== rightPosition) return leftPosition - rightPosition;
  return right.ageRank - left.ageRank;
}

function isInWindow(saved: Room, asked: Room, windowMm: number): boolean {
  if (saved.shape !== asked.shape) return false;
  return (["aMm", "bMm", "cMm"] as const).every((wall) => {
    const savedMm = saved.walls[wall];
    const askedMm = asked.walls[wall];
    if (savedMm === undefined || askedMm === undefined) {
      return savedMm === askedMm;
    }
    return Math.abs(savedMm - askedMm) <= windowMm;
  });
}
