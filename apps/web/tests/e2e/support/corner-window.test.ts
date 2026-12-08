import { describe, expect, it } from "vitest";

import {
  CORNER_WINDOW_HALF_PX,
  paddedBoundsOf,
  rectsOverlap,
  windowAround,
} from "./corner-window";

const CANVAS = { x: 0, y: 76, width: 1020, height: 824 };

describe("windowAround", () => {
  it("is a square of twice the half-side, centred on a corner inside the canvas", () => {
    const window = windowAround({ x: 500, y: 400 }, CANVAS);

    expect(window).toEqual({
      x: 500 - CORNER_WINDOW_HALF_PX,
      y: 400 - CORNER_WINDOW_HALF_PX,
      width: 2 * CORNER_WINDOW_HALF_PX,
      height: 2 * CORNER_WINDOW_HALF_PX,
    });
  });

  it("is cut at the canvas's left and top edges, keeping the part that is on the canvas", () => {
    const window = windowAround({ x: 5, y: 80 }, CANVAS);

    expect(window).toEqual({
      x: 0,
      y: 76,
      width: 5 + CORNER_WINDOW_HALF_PX,
      height: 80 + CORNER_WINDOW_HALF_PX - 76,
    });
  });

  it("is cut at the canvas's right and bottom edges", () => {
    const window = windowAround({ x: 1015, y: 895 }, CANVAS);

    expect(window).toEqual({
      x: 1015 - CORNER_WINDOW_HALF_PX,
      y: 895 - CORNER_WINDOW_HALF_PX,
      width: 1020 - (1015 - CORNER_WINDOW_HALF_PX),
      height: 900 - (895 - CORNER_WINDOW_HALF_PX),
    });
  });

  it("keeps a window whose corner is just off the canvas but whose square still reaches it", () => {
    const window = windowAround(
      { x: -CORNER_WINDOW_HALF_PX + 3, y: 400 },
      CANVAS,
    );

    expect(window?.width).toBe(3);
  });

  it("is none once the corner is a whole half-side off the canvas, so a corner nobody can see has no window", () => {
    expect(
      windowAround({ x: -CORNER_WINDOW_HALF_PX, y: 400 }, CANVAS),
    ).toBeUndefined();
    expect(
      windowAround({ x: 500, y: 76 - CORNER_WINDOW_HALF_PX }, CANVAS),
    ).toBeUndefined();
    expect(
      windowAround({ x: 1020 + CORNER_WINDOW_HALF_PX, y: 400 }, CANVAS),
    ).toBeUndefined();
    expect(
      windowAround({ x: 500, y: 900 + CORNER_WINDOW_HALF_PX }, CANVAS),
    ).toBeUndefined();
  });
});

describe("paddedBoundsOf", () => {
  it("holds every point and is grown by the padding on each side", () => {
    const bounds = paddedBoundsOf(
      [
        { x: 100, y: 200 },
        { x: 160, y: 150 },
        { x: 130, y: 260 },
      ],
      10,
    );

    expect(bounds).toEqual({ x: 90, y: 140, width: 80, height: 130 });
  });

  it("is the padding's square around a single point", () => {
    expect(paddedBoundsOf([{ x: 50, y: 60 }], 5)).toEqual({
      x: 45,
      y: 55,
      width: 10,
      height: 10,
    });
  });

  it("is the bare bounds when the padding is zero", () => {
    expect(
      paddedBoundsOf(
        [
          { x: 1, y: 2 },
          { x: 4, y: 8 },
        ],
        0,
      ),
    ).toEqual({ x: 1, y: 2, width: 3, height: 6 });
  });

  it("refuses an empty list rather than bounding nothing", () => {
    expect(() => paddedBoundsOf([], 10)).toThrow("no points to bound");
  });
});

describe("rectsOverlap", () => {
  const RECT = { x: 100, y: 100, width: 50, height: 50 };

  it("is true for rectangles that share area, whichever is asked first", () => {
    const crossing = { x: 140, y: 140, width: 50, height: 50 };

    expect(rectsOverlap(RECT, crossing)).toBe(true);
    expect(rectsOverlap(crossing, RECT)).toBe(true);
  });

  it("is true when one holds the other", () => {
    const inner = { x: 110, y: 110, width: 5, height: 5 };

    expect(rectsOverlap(RECT, inner)).toBe(true);
    expect(rectsOverlap(inner, RECT)).toBe(true);
  });

  it("is false for rectangles that only touch along an edge or at a corner", () => {
    expect(rectsOverlap(RECT, { x: 150, y: 100, width: 20, height: 50 })).toBe(
      false,
    );
    expect(rectsOverlap(RECT, { x: 100, y: 150, width: 50, height: 20 })).toBe(
      false,
    );
    expect(rectsOverlap(RECT, { x: 150, y: 150, width: 20, height: 20 })).toBe(
      false,
    );
  });

  it("is false for rectangles apart on one axis even when they align on the other", () => {
    expect(rectsOverlap(RECT, { x: 200, y: 100, width: 50, height: 50 })).toBe(
      false,
    );
    expect(rectsOverlap(RECT, { x: 100, y: 0, width: 50, height: 50 })).toBe(
      false,
    );
  });

  it("is true for a rectangle one pixel inside the other's edge", () => {
    expect(rectsOverlap(RECT, { x: 149, y: 100, width: 20, height: 50 })).toBe(
      true,
    );
  });
});
