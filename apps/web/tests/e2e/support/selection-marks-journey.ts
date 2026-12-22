// The journeys the corner-mark specs share between the desktop and the phone line: select a body by pressing the
// projected centre of its front, and say which of its four marks are on the canvas, drawn, and under no DOM chrome.
// The camera is the one the scene published, so a spec calls `standFreshlyAt` after anything that resizes the canvas
// (the desktop rail) before it projects.
import type { Design, PlacementRecord } from "@lemnaria/configurator-domain";
import { SELECTION_MARK_OFFSET_M } from "@lemnaria/three-adapter";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { expect, type Page } from "@playwright/test";

import {
  pageBoxOf,
  pagePointOfWorld,
  whatIsAt,
  recordIn,
  recordsOf,
  type PagePoint,
} from "./canvas-handles";
import { readSelection } from "./panel";
import {
  amberAround,
  frontPointWorld,
  markCornersOf,
  type CornerSign,
} from "./selection-marks";

/** The width from which the editor's panel is a right rail and the pointer is a mouse (DEVELOPMENT-SPEC §10.1). */
const RAIL_FROM_WIDTH_PX = 900;
const RENDER_SETTLE_MS = 500;
const SELECTION_POLL_MS = 1500;

/** Half the side of the square a mark's vertex is looked for in. A 3 px leg a few pixels long fills about a quarter. */
export const MARK_WINDOW_HALF_PX = 6;
/** Pixels of the selection's colour a window must hold before a mark is said to be drawn in it. */
export const MIN_MARK_PIXELS = 8;
/** How much further out than a mark's vertex a probe looks, along one axis, for amber that a mark of the right place and
 *  size does not reach (a 3 px line's cap is under 2 px), and the half side of the square it looks in. */
export const STRAY_PROBE_M = 0.04;
const STRAY_PROBE_HALF_PX = 1;

/** How far a drawn mark's nearest pixel may be from the vertex the frame predicts. */
export const MARK_VERTEX_TOLERANCE_PX = 4;

export function isPhone(page: Page): boolean {
  const viewport = page.viewportSize();
  if (viewport === null) throw new Error("the page has no viewport");
  return viewport.width < RAIL_FROM_WIDTH_PX;
}

/** A real input: a touch on the phone line, a click on the desktop line. */
export async function pressAt(page: Page, point: PagePoint): Promise<void> {
  if (isPhone(page)) await page.touchscreen.tap(point.x, point.y);
  else await page.mouse.click(point.x, point.y);
  await page.waitForTimeout(RENDER_SETTLE_MS);
}

/** Where along its front a press is tried, centre first: a corner piece's front is partly covered by the return that
 *  abuts it, so the centre may belong to another body. */
const PRESS_ALONG_FRACTIONS = [0, 0.8, -0.8, 0.5, -0.5, 0.3, -0.3] as const;

/** Presses the front of `record` (its middle, else the nearest part of it another body does not cover) and requires
 *  that to select it. Returns the fraction along the front that did. */
export async function selectByPressingItsFront(
  page: Page,
  design: Design,
  record: PlacementRecord,
): Promise<number> {
  // Its own handles stand over its front once it is selected, so a body already selected is not pressed again.
  if ((await readSelection(page)).selectionId === record.id) return 0;
  const tried: string[] = [];
  for (const along of PRESS_ALONG_FRACTIONS) {
    const point = await pagePointOfWorld(
      page,
      frontPointWorld(design, record.frame, { along, up: 0 }, 0),
    );
    const where = `${String(along)} at ${point.x.toFixed(0)},${point.y.toFixed(0)}`;
    if (!point.isOnCanvas) {
      tried.push(`${where} off the canvas`);
      continue;
    }
    if (!(await isCanvasAt(page, point))) {
      tried.push(`${where} under ${await whatIsAt(page, point)}`);
      continue;
    }
    tried.push(`${where} pressed`);
    const before = (await readSelection(page)).selectionId;
    await pressAt(page, point);
    if ((await selectionAnsweredAfter(page, before)) === record.id)
      return along;
  }
  throw new Error(
    `no press on ${record.id}'s front selected it (${tried.join("; ")}) ` +
      `(the last selection is "${(await readSelection(page)).selectionId}")`,
  );
}

/** The selection a press leaves, read as soon as it differs from the one `before` it. A press that found another body is
 *  answered then, and only one that has changed nothing is waited on for the whole poll. */
async function selectionAnsweredAfter(
  page: Page,
  before: string,
): Promise<string> {
  const read = async (): Promise<string> =>
    (await readSelection(page)).selectionId;
  await expect
    .poll(read, { timeout: SELECTION_POLL_MS })
    .not.toBe(before)
    .catch(() => undefined);
  return read();
}

export function recordOfDesign(design: Design, id: string): PlacementRecord {
  return recordIn(recordsOf(design), id);
}

/** Whether the canvas, and not an overlay, is what a pointer would meet at `point`. */
export async function isCanvasAt(
  page: Page,
  point: PagePoint,
): Promise<boolean> {
  return page.evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)?.tagName === "CANVAS",
    point,
  );
}

export interface MarkReading {
  readonly sign: CornerSign;
  readonly vertex: PagePoint;
  readonly isOnCanvas: boolean;
  /** Pixels of the selection's colour within `MARK_WINDOW_HALF_PX` of the vertex. */
  readonly amberPixels: number;
  /** Pixels of the selection's colour at the two probes `STRAY_PROBE_M` further out than the vertex, one along each of
   *  the frame's axes: a mark anchored to a mesh rather than the frame, or one drawn too large, reaches them. */
  readonly strayPixels: number;
  /** Distance from the vertex to the nearest of them. */
  readonly nearestPx: number;
  /** The canvas draws it, and nothing of the page's chrome (the sheet, a handle, the top bar) lies over it. */
  readonly isVisible: boolean;
  /** What a pointer at the vertex meets when it is not the canvas: the nearest test id, or the tag. */
  readonly coveredBy: string;
}

/** One reading per corner of `record`'s four marks, against the canvas as drawn now. */
export async function readMarks(
  page: Page,
  design: Design,
  record: PlacementRecord,
): Promise<MarkReading[]> {
  const canvas = await pageBoxOf(page.locator("canvas"));
  const readings: MarkReading[] = [];
  for (const { sign, point } of await markCornersOf(
    page,
    design,
    record.frame,
  )) {
    const stats = await amberAround(page, point, MARK_WINDOW_HALF_PX, canvas);
    let strayPixels = 0;
    for (const probe of [
      {
        alongM: SELECTION_MARK_OFFSET_M + STRAY_PROBE_M,
        upM: SELECTION_MARK_OFFSET_M,
      },
      {
        alongM: SELECTION_MARK_OFFSET_M,
        upM: SELECTION_MARK_OFFSET_M + STRAY_PROBE_M,
      },
    ]) {
      const farther = await pagePointOfWorld(
        page,
        frontPointWorld(
          design,
          record.frame,
          { along: sign[0], up: sign[1] },
          probe,
        ),
      );
      strayPixels += (
        await amberAround(page, farther, STRAY_PROBE_HALF_PX, canvas)
      ).count;
    }
    const isDrawn = stats.count >= MIN_MARK_PIXELS;
    const isReachable = await isCanvasAt(page, point);
    readings.push({
      sign,
      vertex: point,
      isOnCanvas: point.isOnCanvas,
      amberPixels: stats.count,
      strayPixels,
      nearestPx: stats.nearestPx,
      isVisible: isDrawn && point.isOnCanvas && isReachable,
      coveredBy: isReachable ? "" : await whatIsAt(page, point),
    });
  }
  return readings;
}

export function describeMarks(label: string, readings: MarkReading[]): string {
  const corners = readings
    .map(
      ({
        sign,
        amberPixels,
        strayPixels,
        nearestPx,
        isOnCanvas,
        isVisible,
        coveredBy,
      }) =>
        `${String(sign[0])},${String(sign[1])}: ${String(amberPixels)} px (stray ${String(strayPixels)})` +
        ` nearest ${Number.isFinite(nearestPx) ? nearestPx.toFixed(1) : "none"}` +
        `${isOnCanvas ? "" : " (off canvas)"}${isVisible ? "" : ` (not visible${coveredBy === "" ? "" : `, under ${coveredBy}`})`}`,
    )
    .join(" / ");
  const visible = readings.filter(({ isVisible }) => isVisible).length;
  return `[measured] ${label}: ${String(visible)} of 4 marks visible: ${corners}`;
}

/** Moves the pointer onto the canvas at a point where nothing is selectable or handled, so no hover preview is up. */
export async function parkThePointer(page: Page): Promise<void> {
  const canvas = await pageBoxOf(page.locator("canvas"));
  await page.mouse.move(canvas.x + 4, canvas.y + 4);
  await page.waitForTimeout(RENDER_SETTLE_MS);
}

/** The offset is millimetres and the line is pixels: a mark's centre line must stand further from the rectangle's edge
 *  than half the line, or the mark paints on the front. Measured as the page distance a corner moves, perpendicular to
 *  the nearer edge, when it is pushed out by the offset. */
export async function expectNoMarkStraddlesTheFront(
  page: Page,
  design: Design,
  record: PlacementRecord,
): Promise<void> {
  const pushedOut = await markCornersOf(page, design, record.frame);
  const perpendicular: number[] = [];
  for (const { sign, point } of pushedOut) {
    const flush = await pagePointOfWorld(
      page,
      frontPointWorld(design, record.frame, { along: sign[0], up: sign[1] }, 0),
    );
    perpendicular.push(
      Math.min(Math.abs(point.x - flush.x), Math.abs(point.y - flush.y)),
    );
  }
  console.info(
    `[measured] ${record.id}: a mark's centre line stands ${perpendicular.map((value) => value.toFixed(2)).join("/")} px outside the front's edge`,
  );
  for (const distance of perpendicular)
    expect(
      distance,
      "outside by more than half of the 3 px line",
    ).toBeGreaterThan(HALF_LINE_PX);
}

const HALF_LINE_PX = 1.5;

/** Where the captures a visual pass looks at are written: outside the watched tree, and named by the test. */
export const CAPTURE_DIR =
  process.env.QA_SELECTION_CAPTURE_DIR ??
  path.join(tmpdir(), "selection-marks-captures");

export async function capture(page: Page, name: string): Promise<void> {
  mkdirSync(CAPTURE_DIR, { recursive: true });
  await page.screenshot({ path: path.join(CAPTURE_DIR, `${name}.png`) });
}

/** Every mark whose corner is on the canvas with no chrome over it is drawn, within the tolerance of its predicted
 *  vertex: a mark missing where nothing covers it is the defect, and one under the sheet is the sheet's. */
export function expectEveryUncoveredMarkIsDrawn(
  label: string,
  readings: readonly MarkReading[],
): void {
  for (const reading of readings) {
    if (!reading.isOnCanvas || reading.coveredBy !== "") continue;
    expect(
      reading.amberPixels,
      `${label}: the mark at ${String(reading.sign)} is drawn`,
    ).toBeGreaterThanOrEqual(MIN_MARK_PIXELS);
    expect(reading.nearestPx).toBeLessThanOrEqual(MARK_VERTEX_TOLERANCE_PX);
    expect(
      reading.strayPixels,
      `${label}: amber beyond the mark's own vertex at ${String(reading.sign)}`,
    ).toBe(0);
  }
}
