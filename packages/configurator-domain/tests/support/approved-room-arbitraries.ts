// Arbitrary whole-millimetre rooms of each shape, over every dimension the approved room policy accepts, each at
// either declared cabinet depth. Shared by the property tests that sweep generated kitchens.
import { fc } from "@fast-check/vitest";

import { APPROVED_ROOM_POLICY } from "../../src/room/approved-room-policy.js";
import type { RoomAtDepth } from "./run-end-absorb-kitchens.js";
import {
  linearWallBoundsOf,
  lWallBoundsOf,
  uWallBoundsOf,
} from "./room-input.js";

const heightMm = fc.integer({
  min: APPROVED_ROOM_POLICY.heightBounds.minMm,
  max: APPROVED_ROOM_POLICY.heightBounds.maxMm,
});
const cabinetDepthMm = fc.constantFrom(600, 700);
const cornerDirection = fc.constantFrom("left" as const, "right" as const);

function between(bounds: { minMm: number; maxMm: number }) {
  return fc.integer({ min: bounds.minMm, max: bounds.maxMm });
}

export const lRoomsAtDepth: fc.Arbitrary<RoomAtDepth> = fc.record({
  room: fc.record({
    shape: fc.constant("L" as const),
    widthMm: between(lWallBoundsOf(APPROVED_ROOM_POLICY).wallA),
    depthMm: between(lWallBoundsOf(APPROVED_ROOM_POLICY).wallB),
    heightMm,
    cornerDirection,
  }),
  cabinetDepthMm,
});

export const linearRoomsAtDepth: fc.Arbitrary<RoomAtDepth> = fc.record({
  room: fc.record({
    shape: fc.constant("linear" as const),
    widthMm: between(linearWallBoundsOf(APPROVED_ROOM_POLICY).wallA),
    depthMm: fc.constant(linearWallBoundsOf(APPROVED_ROOM_POLICY).depthMm),
    heightMm,
  }),
  cabinetDepthMm,
});

export const uRoomsAtDepth: fc.Arbitrary<RoomAtDepth> = fc.record({
  room: fc.record({
    shape: fc.constant("U" as const),
    widthMm: between(uWallBoundsOf(APPROVED_ROOM_POLICY).wallA),
    depthMm: between(uWallBoundsOf(APPROVED_ROOM_POLICY).wallB),
    wallCMm: between(uWallBoundsOf(APPROVED_ROOM_POLICY).wallC),
    heightMm,
  }),
  cabinetDepthMm,
});

export const ROOM_SHAPES_AT_DEPTH: readonly (readonly [
  string,
  fc.Arbitrary<RoomAtDepth>,
])[] = [
  ["an L", lRoomsAtDepth],
  ["a straight run", linearRoomsAtDepth],
  ["a U", uRoomsAtDepth],
];
