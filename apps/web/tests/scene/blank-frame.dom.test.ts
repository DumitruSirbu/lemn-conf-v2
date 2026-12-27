// @vitest-environment happy-dom
//
// C-9's uniform frame: a copy in which every sampled point is the stage's background is a picture of nothing, and is never
// printed. The sampling canvas is a stub that answers what a scaled copy would read back.
import { STAGE_BACKGROUND } from "@lemnaria/three-adapter";
import { describe, expect, it, vi } from "vitest";

import { isBlankFrame } from "@/scene/blank-frame";

const PROBE_PIXELS = 32 * 24;
/** The colour the copy is filled with before the frame is drawn on it, read from the scene's own constant. */
const BACKGROUND = [1, 3, 5].map((at) =>
  Number.parseInt(STAGE_BACKGROUND.slice(at, at + 2), 16),
);

function probeOf(pixels: Uint8ClampedArray | null) {
  const drawImage = vi.fn();
  const canvas = {
    width: 0,
    height: 0,
    getContext: () =>
      pixels === null
        ? null
        : { drawImage, getImageData: () => ({ data: pixels }) },
  };
  return {
    canvas: canvas as unknown as HTMLCanvasElement,
    drawImage,
    raw: canvas,
  };
}

function pixelsOf(
  rgb: readonly number[],
  overrides: ReadonlyMap<number, readonly number[]> = new Map(),
): Uint8ClampedArray {
  const data = new Uint8ClampedArray(PROBE_PIXELS * 4);
  for (let pixel = 0; pixel < PROBE_PIXELS; pixel += 1) {
    const [r = 0, g = 0, b = 0] = overrides.get(pixel) ?? rgb;
    data.set([r, g, b, 255], pixel * 4);
  }
  return data;
}

const FRAME = {} as HTMLCanvasElement;

describe("isBlankFrame", () => {
  it("is blank when every sample is the background", () => {
    const { canvas } = probeOf(pixelsOf(BACKGROUND));

    expect(isBlankFrame(FRAME, () => canvas)).toBe(true);
  });

  it("is blank when every sample is within the scaling's tolerance of the background", () => {
    const { canvas } = probeOf(
      pixelsOf(BACKGROUND.map((channel, at) => channel + (at === 0 ? -6 : 6))),
    );

    expect(isBlankFrame(FRAME, () => canvas)).toBe(true);
  });

  it("is not blank when one sample is further than the tolerance, wherever it is", () => {
    for (const pixel of [0, 100, PROBE_PIXELS - 1]) {
      const { canvas } = probeOf(
        pixelsOf(
          BACKGROUND,
          new Map([
            [
              pixel,
              BACKGROUND.map((channel, at) =>
                at === 0 ? channel - 7 : channel,
              ),
            ],
          ]),
        ),
      );

      expect(
        isBlankFrame(FRAME, () => canvas),
        `pixel ${String(pixel)}`,
      ).toBe(false);
    }
  });

  it("is blank when the frame cannot be sampled, since nobody could say it holds a picture", () => {
    const { canvas } = probeOf(null);

    expect(isBlankFrame(FRAME, () => canvas)).toBe(true);
  });

  it("scales the whole frame onto the probe and releases the probe", () => {
    const { canvas, drawImage, raw } = probeOf(pixelsOf([10, 20, 30]));

    isBlankFrame(FRAME, () => canvas);

    expect(drawImage).toHaveBeenCalledWith(FRAME, 0, 0, 32, 24);
    expect([raw.width, raw.height]).toEqual([0, 0]);
  });
});
