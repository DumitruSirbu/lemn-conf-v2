import { describe, expect, it } from "vitest";

import { CORNER_WINDOW_HALF_PX, windowAround } from "./corner-window";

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
