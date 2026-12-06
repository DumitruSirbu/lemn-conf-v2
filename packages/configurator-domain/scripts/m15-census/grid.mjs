// The M15 census grid: 8U S0's L and U sweeps, with the linear and right-hand L derived from them.
import { ENGINE_ROOM_LIMITS } from "../../src/room/room-policy.ts";
import { ceilingMm } from "./ceiling.mjs";

/** @typedef {import("../../src/generation/generate-kitchen.js").GenerateKitchenInput["room"]} RoomInput */

export const CABINET_DEPTHS_MM = [600, 700];

/** The height every room is generated at: 2600 unless `CEILING_MM` names another (`ceiling.mjs`). */
export const ROOM_HEIGHT_MM = checkedCeilingMm();
const LINEAR_DEPTH_MM = 3400;
const L_WALLS_MM = [
  870,
  ...Array.from({ length: 55 }, (_, index) => 900 + index * 100),
];
const U_WALL_FROM_MM = 1000;
const U_WALL_TO_MM = 6000;
const U_WALL_STEP_MM = 100;

/** @returns {number} */
function checkedCeilingMm() {
  const ceiling = ceilingMm();
  const { minMm, maxMm } = ENGINE_ROOM_LIMITS.heightBounds;
  if (ceiling < minMm || ceiling > maxMm) {
    throw new Error(
      `m15-census: CEILING_MM ${String(ceiling)} is outside the room policy's height bounds ${String(minMm)} to ${String(maxMm)}`,
    );
  }
  return ceiling;
}

/** The slice names `run-all.sh` runs: the U's wall A sweep is cut into six so the slices run in parallel. */
export const SLICES = [
  "L-left",
  "L-right",
  "linear",
  "U2700-3200",
  "U3300-3800",
  "U3900-4400",
  "U4500-5000",
  "U5100-5600",
  "U5700-6000",
];

/**
 * @param {"left" | "right"} direction
 * @returns {Generator<RoomInput>}
 */
function* lRooms(direction) {
  for (const widthMm of L_WALLS_MM) {
    for (const depthMm of L_WALLS_MM) {
      yield {
        shape: "L",
        widthMm,
        depthMm,
        heightMm: ROOM_HEIGHT_MM,
        ...(direction === "right" ? { cornerDirection: "right" } : {}),
      };
    }
  }
}

/** @returns {Generator<RoomInput>} */
function* linearRooms() {
  const bounds = ENGINE_ROOM_LIMITS.buildableShapes.linear?.wallA;
  if (bounds === undefined)
    throw new Error(
      "m15-census: the room policy declares no bounds for a linear room",
    );
  for (const widthMm of L_WALLS_MM) {
    if (widthMm >= bounds.minMm && widthMm <= bounds.maxMm) {
      yield {
        shape: "linear",
        widthMm,
        depthMm: LINEAR_DEPTH_MM,
        heightMm: ROOM_HEIGHT_MM,
      };
    }
  }
}

/**
 * @param {number} fromWallAMm
 * @param {number} toWallAMm
 * @returns {Generator<RoomInput>}
 */
function* uRooms(fromWallAMm, toWallAMm) {
  for (
    let widthMm = fromWallAMm;
    widthMm <= toWallAMm;
    widthMm += U_WALL_STEP_MM
  ) {
    for (
      let depthMm = U_WALL_FROM_MM;
      depthMm <= U_WALL_TO_MM;
      depthMm += U_WALL_STEP_MM
    ) {
      for (
        let wallCMm = U_WALL_FROM_MM;
        wallCMm <= U_WALL_TO_MM;
        wallCMm += U_WALL_STEP_MM
      ) {
        yield {
          shape: "U",
          widthMm,
          depthMm,
          wallCMm,
          heightMm: ROOM_HEIGHT_MM,
        };
      }
    }
  }
}

/**
 * @param {string} slice one of `SLICES`
 * @returns {Iterable<RoomInput>}
 */
export function roomsOfSlice(slice) {
  if (slice === "L-left") return lRooms("left");
  if (slice === "L-right") return lRooms("right");
  if (slice === "linear") return linearRooms();
  const uSlice = /^U(\d+)-(\d+)$/.exec(slice);
  if (uSlice?.[1] !== undefined && uSlice[2] !== undefined) {
    return uRooms(Number(uSlice[1]), Number(uSlice[2]));
  }
  throw new Error(
    `m15-census: unknown slice "${slice}"; expected one of ${SLICES.join(", ")}`,
  );
}

/**
 * @param {RoomInput} room
 * @returns {string}
 */
export function roomKey(room) {
  if (room.shape === "U")
    return `U ${String(room.widthMm)}/${String(room.depthMm)}/${String(room.wallCMm)}`;
  const side = room.cornerDirection === "right" ? "-right" : "";
  return `${room.shape}${side} ${String(room.widthMm)}/${String(room.depthMm)}`;
}
