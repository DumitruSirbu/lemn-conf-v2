import { STAGE_BACKGROUND } from "@lemnaria/three-adapter";

/** The probe is this many pixels on a side per axis: a sample grid over the whole frame, read in one call. */
const PROBE_WIDTH_PX = 32;
const PROBE_HEIGHT_PX = 24;

/** How far a channel may sit from the background and still be the background: a JPEG-free copy is exact, so this only
 *  absorbs the scaling that makes the probe. */
const CHANNEL_TOLERANCE = 6;

export type ProbeCanvasFactory = () => HTMLCanvasElement;

const createProbeCanvas: ProbeCanvasFactory = () =>
  document.createElement("canvas");

/**
 * Whether every sample of `frame` is the stage's background: a frame in which nothing was drawn (a lost context, a scene
 * that never mounted) reads back as the colour it was filled with. The frame is scaled onto a small canvas of its own and
 * read once, so the 1280 by 960 copy is never read back pixel by pixel. A frame that cannot be sampled is reported
 * blank: a picture nobody could check is not one to print.
 */
export function isBlankFrame(
  frame: HTMLCanvasElement,
  makeProbe: ProbeCanvasFactory = createProbeCanvas,
): boolean {
  const probe = makeProbe();
  try {
    probe.width = PROBE_WIDTH_PX;
    probe.height = PROBE_HEIGHT_PX;
    const context = probe.getContext("2d");
    if (context === null) return true;
    context.drawImage(frame, 0, 0, PROBE_WIDTH_PX, PROBE_HEIGHT_PX);
    const { data } = context.getImageData(
      0,
      0,
      PROBE_WIDTH_PX,
      PROBE_HEIGHT_PX,
    );
    return everyPixelIsBackground(data);
  } finally {
    probe.width = 0;
    probe.height = 0;
  }
}

const BACKGROUND_RGB = rgbOf(STAGE_BACKGROUND);

function everyPixelIsBackground(data: Uint8ClampedArray): boolean {
  for (let at = 0; at < data.length; at += 4) {
    const isBackground = BACKGROUND_RGB.every(
      (channel, offset) =>
        Math.abs((data[at + offset] ?? 0) - channel) <= CHANNEL_TOLERANCE,
    );
    if (!isBackground) return false;
  }
  return true;
}

function rgbOf(hex: string): readonly number[] {
  return [1, 3, 5].map((start) =>
    Number.parseInt(hex.slice(start, start + 2), 16),
  );
}
