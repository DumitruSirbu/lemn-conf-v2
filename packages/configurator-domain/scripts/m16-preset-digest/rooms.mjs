// The rooms the presets are adapted to: for each shape a grid of wall lengths spread across the union of the presets'
// 600 mm windows (so the lengths are not all whole hundreds: the remainders a refill meets are the point), and each
// preset's own room, at every ceiling of `axes.mjs`. An L is entered with both corner directions. A grid room no preset's window
// holds is left out of the digest and only counted (`meta.roomsInNoWindow`): nothing can be offered there.
import { PRESET_WINDOW_MM } from "../../src/index.ts";
import { CEILINGS_MM } from "./axes.mjs";

/** @typedef {import("../../src/index.ts").DesignRoom} DesignRoom */

/** How many lengths each wall of each shape is given across the union of the windows. */
const LENGTHS_PER_WALL = {
  linear: { A: 60 },
  L: { A: 22, B: 22 },
  U: { A: 10, B: 10, C: 12 },
};
const WALL_BOUNDS_MM = { minMm: 1000, maxMm: 6000 };
const LINEAR_WALL_BOUNDS_MM = { minMm: 900, maxMm: 6000 };
const LINEAR_DEPTH_MM = 3400;
const WALL_FIELD = { A: "widthMm", B: "depthMm", C: "wallCMm" };

/**
 * @param {readonly { baseRoom: DesignRoom }[]} presets
 * @returns {DesignRoom[]} the rooms in key order, none twice
 */
export function roomsAcross(presets) {
  const own = presets.flatMap(({ baseRoom }) => entriesOfRoom(baseRoom));
  const grid = ["linear", "L", "U"].flatMap((shape) =>
    gridOf(
      shape,
      presets.filter(({ baseRoom }) => baseRoom.shape === shape),
    ),
  );
  const byKey = new Map();
  for (const room of [...own, ...grid]) byKey.set(roomKey(room), room);
  return [...byKey.entries()]
    .sort(([left], [right]) => (left < right ? -1 : 1))
    .map(([, room]) => room);
}

/**
 * @param {DesignRoom} room
 * @returns {string}
 */
export function roomKey(room) {
  const walls = [room.widthMm, room.depthMm, room.wallCMm]
    .filter((wall) => wall !== undefined)
    .join("x");
  return `${room.shape}${room.cornerDirection === "right" ? "R" : ""} ${walls} h${String(room.heightMm)}`;
}

/** The preset's own room at every ceiling, and (for an L) both ways round, so "the room it was saved in" is swept. */
function entriesOfRoom(room) {
  return CEILINGS_MM.flatMap((heightMm) =>
    cornersOf(room.shape).map((cornerDirection) =>
      roomOf(room.shape, { ...wallsOfRoom(room), heightMm, cornerDirection }),
    ),
  );
}

function wallsOfRoom(room) {
  return { A: room.widthMm, B: room.depthMm, C: room.wallCMm };
}

function cornersOf(shape) {
  return shape === "L" ? ["left", "right"] : [undefined];
}

function gridOf(shape, presets) {
  if (presets.length === 0) return [];
  const lengths = Object.entries(LENGTHS_PER_WALL[shape]).map(
    ([wall, count]) => ({
      wall,
      values: spread(windowUnionOf(presets, wall, shape), count),
    }),
  );
  return combinations(lengths).flatMap((walls) =>
    CEILINGS_MM.flatMap((heightMm) =>
      cornersOf(shape).map((cornerDirection) =>
        roomOf(shape, { ...walls, heightMm, cornerDirection }),
      ),
    ),
  );
}

/** @returns {{ fromMm: number, toMm: number }} the union of the presets' windows on one wall, kept inside the room policy. */
function windowUnionOf(presets, wall, shape) {
  const saved = presets.map(({ baseRoom }) => wallsOfRoom(baseRoom)[wall]);
  const bounds = shape === "linear" ? LINEAR_WALL_BOUNDS_MM : WALL_BOUNDS_MM;
  return {
    fromMm: Math.max(bounds.minMm, Math.min(...saved) - PRESET_WINDOW_MM),
    toMm: Math.min(bounds.maxMm, Math.max(...saved) + PRESET_WINDOW_MM),
  };
}

/** `count` whole-millimetre lengths from one end of the span to the other. */
function spread({ fromMm, toMm }, count) {
  return Array.from(
    { length: count },
    (_, index) => fromMm + Math.round(((toMm - fromMm) * index) / (count - 1)),
  );
}

/** Every choice of one length per wall, as `{ A, B, C }` records. */
function combinations(lengths) {
  return lengths.reduce(
    (partial, { wall, values }) =>
      partial.flatMap((walls) =>
        values.map((value) => ({ ...walls, [wall]: value })),
      ),
    [{}],
  );
}

function roomOf(shape, { A, B, C, heightMm, cornerDirection }) {
  const walls = Object.fromEntries(
    Object.entries({ A, B, C })
      .filter(
        ([wall, length]) =>
          length !== undefined && wall in LENGTHS_PER_WALL[shape],
      )
      .map(([wall, length]) => [WALL_FIELD[wall], length]),
  );
  return {
    shape,
    ...walls,
    ...(shape === "linear" ? { depthMm: LINEAR_DEPTH_MM } : {}),
    heightMm,
    ...(cornerDirection === undefined ? {} : { cornerDirection }),
  };
}
