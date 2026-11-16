import { describe, expect, it } from "vitest";

import {
  PRESET_SHAPES,
  arePresetWallsOfShape,
  presetWallCountOf,
} from "../../src/preset/preset-limits.js";

const WALL_COUNT = { linear: 1, L: 2, U: 3 } as const;
const WALL_MM = 3200;

function wallsOfCount(count: number): number[] {
  return Array.from({ length: count }, () => WALL_MM);
}

describe("presetWallCountOf", () => {
  it.each(PRESET_SHAPES)("is the walls a %s room has", (shape) => {
    expect(presetWallCountOf(shape)).toBe(WALL_COUNT[shape]);
  });
});

describe("arePresetWallsOfShape", () => {
  describe.each(PRESET_SHAPES)("for a %s room", (shape) => {
    const count = WALL_COUNT[shape];

    it("accepts exactly its number of walls", () => {
      expect(arePresetWallsOfShape(shape, wallsOfCount(count))).toBe(true);
    });

    it.each([
      ["none", 0],
      ["one too few", count - 1],
      ["one too many", count + 1],
    ])("refuses %s", (_title, length) => {
      expect(arePresetWallsOfShape(shape, wallsOfCount(length))).toBe(false);
    });

    it("refuses a list with a hole in it, which `every` alone would pass", () => {
      const walls = wallsOfCount(count - 1);
      walls.length = count;

      expect(walls).toHaveLength(count);
      expect(arePresetWallsOfShape(shape, walls)).toBe(false);
    });

    it.each([
      ["zero", 0],
      ["a negative", -1],
      ["a non-integer", 2400.5],
      ["past the safe integers", Number.MAX_SAFE_INTEGER + 1],
      ["not a number", "3200"],
      ["null", null],
      ["NaN", Number.NaN],
      ["infinite", Number.POSITIVE_INFINITY],
    ])("refuses a wall that is %s", (_title, wall) => {
      const walls: unknown[] = wallsOfCount(count);
      walls[count - 1] = wall;

      expect(arePresetWallsOfShape(shape, walls)).toBe(false);
    });

    it.each([
      ["a number", WALL_MM],
      ["text", "3200"],
      ["null", null],
      ["undefined", undefined],
      ["an object", { 0: WALL_MM, length: count }],
    ])("refuses walls that are %s, not a list", (_title, walls) => {
      expect(arePresetWallsOfShape(shape, walls)).toBe(false);
    });

    it("accepts the largest wall the safe integers hold", () => {
      const walls = wallsOfCount(count).fill(Number.MAX_SAFE_INTEGER);

      expect(arePresetWallsOfShape(shape, walls)).toBe(true);
    });
  });
});
