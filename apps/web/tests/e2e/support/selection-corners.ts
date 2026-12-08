// How a spec asks "is this body selected?" of the canvas, without naming the selection's colour or its shape.
//
// The selection is told by difference: the same rectangle of the same canvas, captured while the body is selected and
// while another body is. The customer's finish is in both captures, so it cancels. The rectangles are the four
// windows that straddle the front face's projected corners, derived from the document's own frame (never from the
// mounted mesh) through the camera the scene published. Whatever the selection is drawn as, it passes through its
// own body's corners: a line traced along every edge crosses them, and four corner marks stand on them.
//
// The other body of a difference is the reference, and a window moves by the body's own selection only if the
// reference's draws nothing in it: `expectReferenceClearOfEveryWindow` asserts that from the geometry. Deselecting
// would not do as the reference on desktop, since closing the rail resizes the canvas and the camera with it.
//
// Every capture shows the canvas alone (`withOnlyTheCanvasVisible`), so a handle, the camera card or a width label
// stands in neither side of a difference.
import type { Design } from "@lemnaria/configurator-domain";
import { expect, type Page } from "@playwright/test";

import {
  alongOf,
  pageBoxOf,
  pagePointOfWorld,
  recordIn,
  recordsOf,
  worldPointOnWall,
  type FrameAnchor,
  type PagePoint,
} from "./canvas-handles";
import {
  CORNER_WINDOW_HALF_PX,
  paddedBoundsOf,
  rectsOverlap,
  windowAround,
} from "./corner-window";
import {
  CAPTURE_NOISE_FLOOR,
  captureCanvasOnlyEach,
  countChangedPixels,
  type CapturedPatch,
  type PixelRect,
} from "./pixels";

/** Slack over a measured 0 for two captures that both leave the measured body unselected. */
export const MAX_UNCHANGED_PIXELS = 10;

/**
 * What one corner window must change by when its body is selected against when it is not. Calibrated at the current
 * outline (`editor-rail.desktop.e2e.spec.ts` prints each window's measured count) and set far below it, at a figure
 * that four marks can reach: a 3 px mark leg a few pixels long already changes more, and two captures with nothing
 * changed differ by 0, so the margin over noise is the whole of it.
 */
export const MIN_CHANGED_PIXELS_PER_CORNER_WINDOW = 20;

/** The frame of a body or an opening: where it stands and how big it is, in the room's metres. */
export interface FrameBox extends FrameAnchor {
  readonly frame: FrameAnchor["frame"] & {
    readonly w: number;
    readonly h: number;
    readonly y0: number;
  };
}

export interface CornerWindow {
  readonly name: "lower-bottom" | "lower-top" | "higher-bottom" | "higher-top";
  readonly corner: PagePoint;
  readonly window: PixelRect;
}

const CORNER_ORDER = [
  ["lower-bottom", -1, 0],
  ["lower-top", -1, 1],
  ["higher-bottom", 1, 0],
  ["higher-top", 1, 1],
] as const;

/** A front face has four corners, and a spec that needs a whole body on the canvas asks for this many windows. */
export const CORNERS_PER_FRONT = CORNER_ORDER.length;

/**
 * The corner windows of `box`'s front face that lie on the canvas, through the camera the scene has published (so the
 * canvas must be at the width it has now, see `standFreshlyAt`). A corner whose window the canvas edge removes is
 * left out, and the caller says how many it requires.
 */
export async function cornerWindowsOf(
  page: Page,
  design: Design,
  box: FrameBox,
): Promise<CornerWindow[]> {
  const canvas = await pageBoxOf(page.locator("canvas"));
  const windows: CornerWindow[] = [];
  for (const [name, side, level] of CORNER_ORDER) {
    const corner = await pagePointOfWorld(
      page,
      worldPointOnWall({
        design,
        record: box,
        alongM: alongOf(box) + (side * box.frame.w) / 2,
        yM: box.frame.y0 + level * box.frame.h,
        depthM: box.frame.d,
      }),
    );
    const window = windowAround(corner, canvas);
    if (window !== undefined) windows.push({ name, corner, window });
  }
  return windows;
}

/** The frame the document derives for a placed body. */
export function frameBoxOfBody(design: Design, id: string): FrameBox {
  return recordIn(recordsOf(design), id);
}

/** One capture per window, all of one frame of the canvas. */
export async function captureCorners(
  page: Page,
  windows: readonly CornerWindow[],
): Promise<CapturedPatch[]> {
  return captureCanvasOnlyEach(
    page,
    windows.map(({ window }) => window),
  );
}

/** How many pixels each window moved by between `before` and `after`, in the order of `windows`. */
export async function changedPixelsPerCorner(
  page: Page,
  before: readonly CapturedPatch[],
  after: readonly CapturedPatch[],
): Promise<number[]> {
  const counts: number[] = [];
  for (const [index, patch] of before.entries()) {
    const counterpart = after[index];
    if (counterpart === undefined) throw new Error("a corner has no capture");
    counts.push(
      await countChangedPixels(page, patch, counterpart, CAPTURE_NOISE_FLOOR),
    );
  }
  return counts;
}

/**
 * Every window of the body moved when it was selected against when another body was: the selection reaches every
 * corner it is drawn on, and at least `minimumWindows` of them are on the canvas, so a selection drawn nowhere cannot
 * pass by having no window to fail. The measured counts are returned for the caller to print.
 */
export async function expectEveryCornerPaints(
  page: Page,
  input: {
    readonly label: string;
    readonly windows: readonly CornerWindow[];
    readonly whileSelected: readonly CapturedPatch[];
    readonly whileAnotherIsSelected: readonly CapturedPatch[];
    readonly minimumWindows: number;
  },
): Promise<number[]> {
  const counts = await changedPixelsPerCorner(
    page,
    input.whileAnotherIsSelected,
    input.whileSelected,
  );
  console.info(
    `[measured] ${input.label}: ${input.windows
      .map(({ name }, index) => `${name} ${String(counts[index])}`)
      .join(" / ")}`,
  );
  expect(
    input.windows.length,
    `${input.label}: corner windows on the canvas`,
  ).toBeGreaterThanOrEqual(input.minimumWindows);
  for (const [index, count] of counts.entries()) {
    const name = input.windows[index]?.name ?? "?";
    expect(
      count,
      `${input.label}: pixels the selection changed at the ${name} corner`,
    ).toBeGreaterThanOrEqual(MIN_CHANGED_PIXELS_PER_CORNER_WINDOW);
  }
  return counts;
}

/**
 * The reference body of a difference stands clear of every window it is differenced in. A window is differenced
 * between "the body is selected" and "another body is selected", and moves by the first body's selection only if the
 * second body's selection draws nothing there: when it does, the window passes on the reference's drawing and the body
 * is not shown to paint its own corner. The reference's selection reaches as far from its frame as a window of its own
 * corner does (the windows are sized to hold it), so every window must lie outside the reference's whole frame, front
 * and back, grown by that reach.
 */
export async function expectReferenceClearOfEveryWindow(
  page: Page,
  input: {
    readonly label: string;
    readonly design: Design;
    readonly reference: FrameBox;
    readonly windows: readonly CornerWindow[];
  },
): Promise<void> {
  const reachOfTheReference = paddedBoundsOf(
    await frameCornersOnThePage(page, input.design, input.reference),
    CORNER_WINDOW_HALF_PX,
  );
  for (const { name, window } of input.windows)
    expect(
      rectsOverlap(reachOfTheReference, window),
      `${input.label}: the ${name} window ${JSON.stringify(window)} against the reference's reach ${JSON.stringify(reachOfTheReference)}`,
    ).toBe(false);
}

/** All eight corners of a frame, back face and front, as page points. */
async function frameCornersOnThePage(
  page: Page,
  design: Design,
  box: FrameBox,
): Promise<PagePoint[]> {
  const corners: PagePoint[] = [];
  for (const side of [-1, 1])
    for (const yM of [box.frame.y0, box.frame.y0 + box.frame.h])
      for (const depthM of [0, box.frame.d])
        corners.push(
          await pagePointOfWorld(
            page,
            worldPointOnWall({
              design,
              record: box,
              alongM: alongOf(box) + (side * box.frame.w) / 2,
              yM,
              depthM,
            }),
          ),
        );
  return corners;
}

/** The whole canvas and, of the same frame, each corner window: what `pixelsChangedOutsideTheCorners` differences. */
export interface SceneAndCorners {
  readonly scene: CapturedPatch;
  readonly corners: readonly CapturedPatch[];
}

export async function captureSceneAndCorners(
  page: Page,
  windows: readonly CornerWindow[],
): Promise<SceneAndCorners> {
  const canvas = await pageBoxOf(page.locator("canvas"));
  const [scene, ...corners] = await captureCanvasOnlyEach(page, [
    canvas,
    ...windows.map(({ window }) => window),
  ]);
  if (scene === undefined) throw new Error("the canvas has no capture");
  return { scene, corners };
}

/**
 * How many pixels of the canvas moved between two captures, leaving out what moved inside the body's corner windows.
 * Whatever the selection is drawn as, it stands in those windows, so this count cannot be made by the selection
 * appearing, vanishing or flickering: it is the count of a preview, which paints along the edges between the corners.
 * A window that overlaps another is left out twice, so the count can only be low, never high.
 */
export async function pixelsChangedOutsideTheCorners(
  page: Page,
  before: SceneAndCorners,
  after: SceneAndCorners,
): Promise<number> {
  const total = await countChangedPixels(
    page,
    before.scene,
    after.scene,
    CAPTURE_NOISE_FLOOR,
  );
  const inTheCorners = (
    await changedPixelsPerCorner(page, before.corners, after.corners)
  ).reduce((sum, count) => sum + count, 0);
  return Math.max(0, total - inTheCorners);
}
