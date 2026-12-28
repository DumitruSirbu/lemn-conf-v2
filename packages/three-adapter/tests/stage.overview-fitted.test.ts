// `overviewFittedToFrame` pinned as numbers, one room per shape and both hands of the L, at 4:3. The expected values
// are what the function answered before M21 W7 S2b extracted its fitting step for the wall views (checked equal over
// 2000 seeded rooms at three aspects at the time), so a change to the shared step moves them and fails here.
import type { DesignRoom } from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import { overviewFittedToFrame, type Vector3Tuple } from "../src/stage.js";

const FOUR_BY_THREE = 4 / 3;
const DIGITS = 9;

interface PinnedOverview {
  readonly name: string;
  readonly room: DesignRoom;
  readonly position: Vector3Tuple;
  readonly target: Vector3Tuple;
}

const PINNED: readonly PinnedOverview[] = [
  {
    name: "a straight room",
    room: { shape: "linear", widthMm: 3000, depthMm: 3400, heightMm: 2600 },
    position: [4.7875140176497855, 3.40070301078598, 7.2155323624227945],
    target: [1.35, 1.3, 1.55],
  },
  {
    name: "a left-hand L",
    room: { shape: "L", widthMm: 3560, depthMm: 2920, heightMm: 2600 },
    position: [5.01649858986826, 3.369526916030604, 6.891451379597688],
    target: [1.63, 1.3, 1.31],
  },
  {
    name: "a right-hand L",
    room: {
      shape: "L",
      widthMm: 3560,
      depthMm: 2920,
      heightMm: 2600,
      cornerDirection: "right",
    },
    position: [-5.01649858986826, 3.369526916030604, 6.891451379597688],
    target: [-1.63, 1.3, 1.31],
  },
  {
    name: "a U",
    room: {
      shape: "U",
      widthMm: 4500,
      depthMm: 3000,
      wallCMm: 3600,
      heightMm: 2600,
    },
    position: [2.1, 3.362676416376596, 8.156863554610869],
    target: [2.1, 1.3, 1.65],
  },
];

describe("overviewFittedToFrame, pinned", () => {
  it.each(PINNED)("$name", ({ room, position, target }) => {
    const shot = overviewFittedToFrame(room, FOUR_BY_THREE);

    expect(shot.id).toBe("overview");
    position.forEach((value, axis) => {
      expect(shot.position[axis]).toBeCloseTo(value, DIGITS);
    });
    target.forEach((value, axis) => {
      expect(shot.target[axis]).toBeCloseTo(value, DIGITS);
    });
  });
});
