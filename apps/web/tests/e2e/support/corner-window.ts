// Where a corner window stands on the page. Pure, so its edges (a corner at the canvas's edge, a corner off it) are
// asserted without a browser.
import type { PagePoint } from "./canvas-handles";
import type { PixelRect } from "./pixels";

/**
 * Half the side of a corner window. It is wide enough to take in the leg of a corner mark and the gap between the
 * mounted mesh, which a line traces, and the frame, which a mark follows (a proud front or a handle moves the mesh,
 * never the frame), and to hold several periods of a void's dashes (20 mm dash, 12 mm gap, about 9 px at the
 * overview), so a window cannot land wholly in one gap.
 */
export const CORNER_WINDOW_HALF_PX = 20;

/** The smallest rectangle that holds every point, grown by `padPx` on all four sides. */
export function paddedBoundsOf(
  points: readonly PagePoint[],
  padPx: number,
): PixelRect {
  if (points.length === 0) throw new Error("no points to bound");
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  const left = Math.min(...xs) - padPx;
  const top = Math.min(...ys) - padPx;
  return {
    x: left,
    y: top,
    width: Math.max(...xs) + padPx - left,
    height: Math.max(...ys) + padPx - top,
  };
}

/** Whether the two rectangles share any area. Rectangles that only touch along an edge share none. */
export function rectsOverlap(first: PixelRect, second: PixelRect): boolean {
  return (
    first.x < second.x + second.width &&
    second.x < first.x + first.width &&
    first.y < second.y + second.height &&
    second.y < first.y + first.height
  );
}

/** The square of `CORNER_WINDOW_HALF_PX` around `corner`, cut at the canvas's edge; none when nothing of it is left. */
export function windowAround(
  corner: PagePoint,
  canvas: PixelRect,
): PixelRect | undefined {
  const left = Math.max(
    Math.round(corner.x - CORNER_WINDOW_HALF_PX),
    Math.ceil(canvas.x),
  );
  const top = Math.max(
    Math.round(corner.y - CORNER_WINDOW_HALF_PX),
    Math.ceil(canvas.y),
  );
  const right = Math.min(
    Math.round(corner.x + CORNER_WINDOW_HALF_PX),
    Math.floor(canvas.x + canvas.width),
  );
  const bottom = Math.min(
    Math.round(corner.y + CORNER_WINDOW_HALF_PX),
    Math.floor(canvas.y + canvas.height),
  );
  if (right <= left || bottom <= top) return undefined;
  return { x: left, y: top, width: right - left, height: bottom - top };
}
