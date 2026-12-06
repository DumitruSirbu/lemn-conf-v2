// Where a selected body's corner marks must stand on the page, derived from its record's frame and the camera the scene
// published, and how many pixels of the marks' colour stand there. Nothing here is read back from the code under test
// except the two exported constants a spec is allowed to name (the colour and the offset): the frame's pose is written
// out from `x`, `z`, `ry`, the mirror of a right-hand room and the front plane at `d / 2`.
//
// Counting by colour is sound only where no body wears the highlight's own hex; a spec that paints one says so and
// differences instead (`pixels.ts`, ADR 0091).
import {
  cornerDirectionOf,
  type Design,
  type Frame,
} from "@lemnaria/configurator-domain";
import {
  SELECTION_HIGHLIGHT_COLOR,
  SELECTION_MARK_OFFSET_M,
} from "@lemnaria/three-adapter";
import type { Page } from "@playwright/test";

import { pagePointOfWorld, type PagePoint } from "./canvas-handles";
import {
  captureCanvasOnly,
  toRgb,
  type CapturedPatch,
  type PixelRect,
} from "./pixels";

/** The ball `editor-rail.desktop.e2e.spec.ts` counts a selection pixel in. */
export const AMBER_TOLERANCE = 60;

export type CornerSign = readonly [-1 | 1, -1 | 1];

/** Lower or higher along the wall, bottom or top, in the order the corner windows use. */
export const FRONT_CORNERS: readonly CornerSign[] = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

/** A point of the frame's front face, `alongFraction` and `upFraction` of the way from its centre to its edges (so -1 and
 *  1 are the edges), pushed `outsideM` out past the rectangle along both axes, in the room's own metres and reflected as
 *  a right-hand room is. */
export function frontPointWorld(
  design: Design,
  frame: Frame,
  fractions: { readonly along: number; readonly up: number },
  outside: number | { readonly alongM: number; readonly upM: number },
): readonly [number, number, number] {
  const outsideAlongM = typeof outside === "number" ? outside : outside.alongM;
  const outsideUpM = typeof outside === "number" ? outside : outside.upM;
  const localAlong = fractions.along * (frame.w / 2 + outsideAlongM);
  const localFront = frame.d / 2;
  const mirror = cornerDirectionOf(design.room) === "right" ? -1 : 1;
  const worldX =
    frame.x + localAlong * Math.cos(frame.ry) + localFront * Math.sin(frame.ry);
  const worldZ =
    frame.z - localAlong * Math.sin(frame.ry) + localFront * Math.cos(frame.ry);
  return [
    mirror * worldX,
    frame.y0 + frame.h / 2 + fractions.up * (frame.h / 2 + outsideUpM),
    worldZ,
  ];
}

/** A corner of the frame's front face, pushed `outsideM` away from the rectangle. */
export function frontCornerWorld(
  design: Design,
  frame: Frame,
  sign: CornerSign,
  outsideM: number,
): readonly [number, number, number] {
  return frontPointWorld(
    design,
    frame,
    { along: sign[0], up: sign[1] },
    outsideM,
  );
}

export interface ProjectedCorner {
  readonly sign: CornerSign;
  readonly point: PagePoint & { readonly isOnCanvas: boolean };
}

export async function projectedCorners(
  page: Page,
  design: Design,
  frame: Frame,
  outsideM: number,
): Promise<ProjectedCorner[]> {
  const corners: ProjectedCorner[] = [];
  for (const sign of FRONT_CORNERS)
    corners.push({
      sign,
      point: await pagePointOfWorld(
        page,
        frontCornerWorld(design, frame, sign, outsideM),
      ),
    });
  return corners;
}

/** Where the marks' corners stand on the page: the frame's front corners moved out by the exported offset. */
export function markCornersOf(
  page: Page,
  design: Design,
  frame: Frame,
): Promise<ProjectedCorner[]> {
  return projectedCorners(page, design, frame, SELECTION_MARK_OFFSET_M);
}

/** The largest axis-aligned rectangle inside the frame's projected front face, shrunk by `insetPx` on every side. A
 *  perspective makes the face a trapezoid, so the rectangle is the one every side of which is inside it. */
export async function frontRectangleInside(
  page: Page,
  design: Design,
  frame: Frame,
  insetPx: number,
): Promise<PixelRect> {
  const corners = await projectedCorners(page, design, frame, 0);
  const at = (sign: CornerSign): PagePoint => {
    const found = corners.find(
      (corner) => corner.sign[0] === sign[0] && corner.sign[1] === sign[1],
    );
    if (found === undefined) throw new Error("a front corner did not project");
    return found.point;
  };
  const left = Math.max(at([-1, -1]).x, at([-1, 1]).x) + insetPx;
  const right = Math.min(at([1, -1]).x, at([1, 1]).x) - insetPx;
  const top = Math.max(at([-1, 1]).y, at([1, 1]).y) + insetPx;
  const bottom = Math.min(at([-1, -1]).y, at([1, -1]).y) - insetPx;
  return {
    x: Math.ceil(left),
    y: Math.ceil(top),
    width: Math.floor(right) - Math.ceil(left),
    height: Math.floor(bottom) - Math.ceil(top),
  };
}

export interface ColourStats {
  /** Pixels of the patch inside the ball. */
  readonly count: number;
  /** The distance in page pixels from `centre` to the nearest of them, `Infinity` when there is none. */
  readonly nearestPx: number;
}

/** A square of the canvas, `halfPx` either side of `centre`, cut at the canvas's edge; undefined when nothing is left. */
export function squareAround(
  centre: PagePoint,
  halfPx: number,
  canvas: PixelRect,
): PixelRect | undefined {
  const left = Math.max(Math.round(centre.x - halfPx), Math.ceil(canvas.x));
  const top = Math.max(Math.round(centre.y - halfPx), Math.ceil(canvas.y));
  const right = Math.min(
    Math.round(centre.x + halfPx),
    Math.floor(canvas.x + canvas.width),
  );
  const bottom = Math.min(
    Math.round(centre.y + halfPx),
    Math.floor(canvas.y + canvas.height),
  );
  if (right <= left || bottom <= top) return undefined;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** How many pixels of `patch` read as the selection's colour, and how near the nearest is to `centre`. */
export async function amberStatsIn(
  page: Page,
  patch: CapturedPatch,
  centre: PagePoint,
): Promise<ColourStats> {
  return page.evaluate(
    async ({ encoded, clip, color, tolerance, from }) => {
      const bytes = Uint8Array.from(atob(encoded), (char) =>
        char.charCodeAt(0),
      );
      const bitmap = await createImageBitmap(
        new Blob([bytes], { type: "image/png" }),
      );
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext("2d");
      if (!context) throw new Error("no 2D canvas context");
      context.drawImage(bitmap, 0, 0);
      const { data, width } = context.getImageData(
        0,
        0,
        bitmap.width,
        bitmap.height,
      );
      const scale = bitmap.width / clip.width;
      let count = 0;
      let nearest = Infinity;
      for (let offset = 0; offset < data.length; offset += 4) {
        const distanceSquared =
          ((data[offset] ?? 0) - color[0]) ** 2 +
          ((data[offset + 1] ?? 0) - color[1]) ** 2 +
          ((data[offset + 2] ?? 0) - color[2]) ** 2;
        if (distanceSquared > tolerance ** 2) continue;
        count += 1;
        const pixel = offset / 4;
        const pageX = clip.x + ((pixel % width) + 0.5) / scale;
        const pageY = clip.y + (Math.floor(pixel / width) + 0.5) / scale;
        nearest = Math.min(nearest, Math.hypot(pageX - from.x, pageY - from.y));
      }
      return { count, nearestPx: nearest };
    },
    {
      encoded: patch.encoded,
      clip: patch.clip,
      color: toRgb(SELECTION_HIGHLIGHT_COLOR),
      tolerance: AMBER_TOLERANCE,
      from: centre,
    },
  );
}

/** The amber a window of the canvas holds, canvas alone (no handle, panel or label stands in it). */
export async function amberAround(
  page: Page,
  centre: PagePoint,
  halfPx: number,
  canvas: PixelRect,
): Promise<ColourStats> {
  const square = squareAround(centre, halfPx, canvas);
  if (square === undefined) return { count: 0, nearestPx: Infinity };
  return amberStatsIn(page, await captureCanvasOnly(page, square), centre);
}

/** The coordinates of every pixel whose colour differs by more than `noiseFloor` between two captures of one clip. */
export interface ChangedStats {
  readonly count: number;
  readonly nearestPx: number;
}

export async function changedStatsIn(
  page: Page,
  before: CapturedPatch,
  after: CapturedPatch,
  centre: PagePoint,
  noiseFloor: number,
): Promise<ChangedStats> {
  return page.evaluate(
    async ({ first, second, clip, floor, from }) => {
      const decode = async (encoded: string) => {
        const bytes = Uint8Array.from(atob(encoded), (char) =>
          char.charCodeAt(0),
        );
        const bitmap = await createImageBitmap(
          new Blob([bytes], { type: "image/png" }),
        );
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = canvas.getContext("2d");
        if (!context) throw new Error("no 2D canvas context");
        context.drawImage(bitmap, 0, 0);
        return context.getImageData(0, 0, bitmap.width, bitmap.height);
      };
      const one = await decode(first);
      const other = await decode(second);
      const scale = one.width / clip.width;
      let count = 0;
      let nearest = Infinity;
      for (let offset = 0; offset < one.data.length; offset += 4) {
        const red = (other.data[offset] ?? 0) - (one.data[offset] ?? 0);
        const green =
          (other.data[offset + 1] ?? 0) - (one.data[offset + 1] ?? 0);
        const blue =
          (other.data[offset + 2] ?? 0) - (one.data[offset + 2] ?? 0);
        if (red * red + green * green + blue * blue <= floor * floor) continue;
        count += 1;
        const pixel = offset / 4;
        const pageX = clip.x + ((pixel % one.width) + 0.5) / scale;
        const pageY = clip.y + (Math.floor(pixel / one.width) + 0.5) / scale;
        nearest = Math.min(nearest, Math.hypot(pageX - from.x, pageY - from.y));
      }
      return { count, nearestPx: nearest };
    },
    {
      first: before.encoded,
      second: after.encoded,
      clip: before.clip,
      floor: noiseFloor,
      from: centre,
    },
  );
}

/** How far apart two page points are. */
export function distancePx(first: PagePoint, second: PagePoint): number {
  return Math.hypot(first.x - second.x, first.y - second.y);
}

/** The page position of every pixel whose colour differs by more than `noiseFloor` between two captures of one clip. */
export async function changedPointsIn(
  page: Page,
  before: CapturedPatch,
  after: CapturedPatch,
  noiseFloor: number,
): Promise<PagePoint[]> {
  return page.evaluate(
    async ({ first, second, clip, floor }) => {
      const decode = async (encoded: string) => {
        const bytes = Uint8Array.from(atob(encoded), (char) =>
          char.charCodeAt(0),
        );
        const bitmap = await createImageBitmap(
          new Blob([bytes], { type: "image/png" }),
        );
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = canvas.getContext("2d");
        if (!context) throw new Error("no 2D canvas context");
        context.drawImage(bitmap, 0, 0);
        return context.getImageData(0, 0, bitmap.width, bitmap.height);
      };
      const one = await decode(first);
      const other = await decode(second);
      const scale = one.width / clip.width;
      const points: { x: number; y: number }[] = [];
      for (let offset = 0; offset < one.data.length; offset += 4) {
        const red = (other.data[offset] ?? 0) - (one.data[offset] ?? 0);
        const green =
          (other.data[offset + 1] ?? 0) - (one.data[offset + 1] ?? 0);
        const blue =
          (other.data[offset + 2] ?? 0) - (one.data[offset + 2] ?? 0);
        if (red * red + green * green + blue * blue <= floor * floor) continue;
        const pixel = offset / 4;
        points.push({
          x: clip.x + ((pixel % one.width) + 0.5) / scale,
          y: clip.y + (Math.floor(pixel / one.width) + 0.5) / scale,
        });
      }
      return points;
    },
    {
      first: before.encoded,
      second: after.encoded,
      clip: before.clip,
      floor: noiseFloor,
    },
  );
}

export type PageSegment = readonly [PagePoint, PagePoint];

/** The twelve edges of a frame's box on the page: its front plane, its back plane and the four edges between them. The
 *  back plane is the front-plane arithmetic of `frontPointWorld` run on a frame whose depth is negated. */
export async function projectedBoxEdges(
  page: Page,
  design: Design,
  frame: Frame,
): Promise<PageSegment[]> {
  const corners: BoxCorner[] = [];
  for (const plane of [1, -1] as const)
    for (const along of [-1, 1] as const)
      for (const up of [-1, 1] as const)
        corners.push({
          axes: [plane, along, up],
          point: await pagePointOfWorld(
            page,
            frontPointWorld(
              design,
              plane === 1 ? frame : { ...frame, d: -frame.d },
              { along, up },
              0,
            ),
          ),
        });
  const edges: PageSegment[] = [];
  for (const [index, first] of corners.entries())
    for (const second of corners.slice(index + 1))
      if (differInExactlyOneAxis(first, second))
        edges.push([first.point, second.point]);
  return edges;
}

interface BoxCorner {
  /** Which plane (front 1, back -1), then which side along the wall, then which side up. */
  readonly axes: readonly [number, number, number];
  readonly point: PagePoint;
}

function differInExactlyOneAxis(first: BoxCorner, second: BoxCorner): boolean {
  return (
    first.axes.filter((side, axis) => side !== second.axes[axis]).length === 1
  );
}

/** How far `point` stands from the nearest of `segments`. */
export function distanceToSegmentsPx(
  point: PagePoint,
  segments: readonly PageSegment[],
): number {
  return Math.min(
    ...segments.map(([from, to]) => distanceToSegmentPx(point, from, to)),
  );
}

function distanceToSegmentPx(
  point: PagePoint,
  from: PagePoint,
  to: PagePoint,
): number {
  const alongX = to.x - from.x;
  const alongY = to.y - from.y;
  const lengthSquared = alongX ** 2 + alongY ** 2;
  const share =
    lengthSquared === 0
      ? 0
      : ((point.x - from.x) * alongX + (point.y - from.y) * alongY) /
        lengthSquared;
  const clamped = Math.max(0, Math.min(1, share));
  return Math.hypot(
    point.x - (from.x + clamped * alongX),
    point.y - (from.y + clamped * alongY),
  );
}
