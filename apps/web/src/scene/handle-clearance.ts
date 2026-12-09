import type { CanvasPoint } from "./scene-projection-registry";

/** A rectangle in the canvas's own CSS pixels, from its top-left corner. */
export interface PixelBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface CanvasSize {
  readonly widthPx: number;
  readonly heightPx: number;
}

/** Chrome that draws over the canvas and would hide a control, and the canvas it lies on. */
export interface HandleClearance {
  readonly covers: readonly PixelBox[];
  readonly canvas: CanvasSize;
}

/** The gap kept between a control's box and the chrome it was moved off, in CSS pixels. */
export const COVER_GAP_PX = 8;

/** Half of a control's box on each axis, in CSS pixels. */
export interface HalfExtents {
  readonly widthPx: number;
  readonly heightPx: number;
}

export interface ClearOfCoversInput {
  /** The control's centre. */
  readonly point: CanvasPoint;
  readonly half: HalfExtents;
  readonly clearance: HandleClearance | undefined;
}

/**
 * Where a control stands so that nothing drawn over the canvas hides it. A control whose box (with `COVER_GAP_PX`)
 * meets a cover is lifted straight up, at the same x, to sit just above the cover's top edge. Where that place is off
 * the canvas, the nearest place on the canvas that is clear of the cover on the cover's other three sides is used
 * instead, and where there is none the lifted place is held inside the canvas. A control no cover meets is returned as
 * it is.
 */
export function clearOfCovers(input: ClearOfCoversInput): CanvasPoint {
  const { clearance, half } = input;
  if (!clearance) return input.point;
  const lowestFirst = [...clearance.covers].sort(
    (first, second) => second.top - first.top,
  );
  return lowestFirst.reduce(
    (point, cover) =>
      isMeeting(boxAround(point, half), grown(cover))
        ? relocatedOff({ point, cover, half, canvas: clearance.canvas })
        : point,
    input.point,
  );
}

/** The box a control of these half-extents has around its centre. */
export function boxAround(point: CanvasPoint, half: HalfExtents): PixelBox {
  return {
    left: point.xPx - half.widthPx,
    top: point.yPx - half.heightPx,
    right: point.xPx + half.widthPx,
    bottom: point.yPx + half.heightPx,
  };
}

interface Relocation {
  readonly point: CanvasPoint;
  readonly cover: PixelBox;
  readonly half: HalfExtents;
  readonly canvas: CanvasSize;
}

function relocatedOff({ point, cover, half, canvas }: Relocation): CanvasPoint {
  const reachX = half.widthPx + COVER_GAP_PX;
  const reachY = half.heightPx + COVER_GAP_PX;
  const above = { ...point, yPx: cover.top - reachY };
  if (isShownVertically(above, half, canvas)) return above;
  const otherSides = [
    {
      place: { ...point, xPx: cover.right + reachX },
      isShown: isShownHorizontally,
    },
    {
      place: { ...point, xPx: cover.left - reachX },
      isShown: isShownHorizontally,
    },
    {
      place: { ...point, yPx: cover.bottom + reachY },
      isShown: isShownVertically,
    },
  ];
  const nearest = otherSides
    .filter(({ place, isShown }) => isShown(place, half, canvas))
    .map(({ place }) => place)
    .sort(
      (first, second) =>
        distanceBetween(first, point) - distanceBetween(second, point),
    )[0];
  return nearest ?? held(above, half, canvas);
}

function held(
  point: CanvasPoint,
  half: HalfExtents,
  canvas: CanvasSize,
): CanvasPoint {
  return {
    ...point,
    xPx: Math.min(
      Math.max(point.xPx, half.widthPx),
      canvas.widthPx - half.widthPx,
    ),
    yPx: Math.min(
      Math.max(point.yPx, half.heightPx),
      canvas.heightPx - half.heightPx,
    ),
  };
}

function grown(cover: PixelBox): PixelBox {
  return {
    left: cover.left - COVER_GAP_PX,
    top: cover.top - COVER_GAP_PX,
    right: cover.right + COVER_GAP_PX,
    bottom: cover.bottom + COVER_GAP_PX,
  };
}

/** Boxes that only share an edge do not meet. */
function isMeeting(first: PixelBox, second: PixelBox): boolean {
  return (
    first.left < second.right &&
    first.right > second.left &&
    first.top < second.bottom &&
    first.bottom > second.top
  );
}

/** A moved control is judged on the axis it moved along: the other coordinate is the anchor's own, which a control at
 *  the canvas's edge may already have partly past it. */
function isShownVertically(
  point: CanvasPoint,
  half: HalfExtents,
  canvas: CanvasSize,
): boolean {
  return (
    point.yPx - half.heightPx >= 0 &&
    point.yPx + half.heightPx <= canvas.heightPx
  );
}

function isShownHorizontally(
  point: CanvasPoint,
  half: HalfExtents,
  canvas: CanvasSize,
): boolean {
  return (
    point.xPx - half.widthPx >= 0 && point.xPx + half.widthPx <= canvas.widthPx
  );
}

function distanceBetween(first: CanvasPoint, second: CanvasPoint): number {
  return Math.hypot(first.xPx - second.xPx, first.yPx - second.yPx);
}
