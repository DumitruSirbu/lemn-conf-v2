// What the selected cabinet's width label does on the page, read from the DOM, and where it must stand, derived from the
// record's frame and the camera the scene published (never read back from the label's own code). The label is a pill on
// a dimension line under the foot of the selected front; its drop below the foot is the stylesheet's, written out here as
// the two values the stylesheet declares (desktop 32 px, phone 17 px).
import { readFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  cabinetDepthMmOf,
  type Design,
  type Frame,
} from "@lemnaria/configurator-domain";
import { SELECTION_HIGHLIGHT_COLOR } from "@lemnaria/three-adapter";
import { expect, type Page } from "@playwright/test";
import { createTranslator, type Messages } from "next-intl";

import { resolveContent } from "../../../src/i18n/content";
import { ro } from "../../support/romanian-content.e2e";
import { pagePointOfWorld, type PagePoint } from "./canvas-handles";
import { captureCanvasOnly, toRgb } from "./pixels";
import { AMBER_TOLERANCE, frontPointWorld } from "./selection-marks";
import { isPhone } from "./selection-marks-journey";
import { recordsByPlacementId } from "./u-design";

export const LAYER_TEST_ID = "selection-width-layer";
export const PILL_TEST_ID = "selection-width-label";
export const LINE_TEST_ID = "selection-width-line";

/** The stylesheet's own drops below the front's foot, on the desktop shell and on the phone's. */
export const DESKTOP_DROP_PX = 32;
export const PHONE_DROP_PX = 17;
/** The criterion's tolerance: the pill's centre against the projected foot plus the drop. */
export const ANCHOR_TOLERANCE_PX = 4;

export interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

export interface LabelReading {
  readonly isAttached: boolean;
  readonly text: string;
  /** The layer's `data-clear`: the label's own verdict on the sheet. */
  readonly clearAttribute: string;
  /** The pill's computed `visibility` is `visible`. */
  readonly isShown: boolean;
  readonly pill: Box;
  readonly pillScrollWidth: number;
  readonly pillClientWidth: number;
  /** The line is in the DOM: a line that does not run past its pill is not rendered at all. */
  readonly hasLine: boolean;
  readonly line: Box;
  readonly lineWidthPx: number;
  readonly tickDisplays: readonly string[];
  readonly pointerEvents: readonly string[];
  readonly ariaHidden: string | null;
  readonly layerBox: Box;
}

const NO_BOX: Box = { left: 0, right: 0, top: 0, bottom: 0 };

export async function readLabel(page: Page): Promise<LabelReading> {
  return page.evaluate(
    ({ layerId, pillId, lineId }) => {
      const boxOf = (element: Element | null) => {
        if (!element) return { left: 0, right: 0, top: 0, bottom: 0 };
        const rect = element.getBoundingClientRect();
        return {
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom,
        };
      };
      const layer = document.querySelector(`[data-testid="${layerId}"]`);
      const pill = document.querySelector(`[data-testid="${pillId}"]`);
      const line = document.querySelector(`[data-testid="${lineId}"]`);
      return {
        isAttached: layer !== null && pill !== null,
        text: pill?.textContent ?? "",
        clearAttribute: layer?.getAttribute("data-clear") ?? "",
        isShown: pill ? getComputedStyle(pill).visibility === "visible" : false,
        pill: boxOf(pill),
        pillScrollWidth: pill?.scrollWidth ?? 0,
        pillClientWidth: pill?.clientWidth ?? 0,
        hasLine: line !== null,
        line: boxOf(line),
        lineWidthPx: line ? Number.parseFloat(getComputedStyle(line).width) : 0,
        tickDisplays: line
          ? [...line.children].map((tick) => getComputedStyle(tick).display)
          : [],
        pointerEvents: [layer, pill, line].map((element) =>
          element ? getComputedStyle(element).pointerEvents : "",
        ),
        ariaHidden: layer?.getAttribute("aria-hidden") ?? null,
        layerBox: boxOf(layer),
      };
    },
    { layerId: LAYER_TEST_ID, pillId: PILL_TEST_ID, lineId: LINE_TEST_ID },
  );
}

export function centreOfBox(box: Box): PagePoint {
  return { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
}

export function boxesOverlap(first: Box, second: Box): boolean {
  return (
    first.left < second.right &&
    first.right > second.left &&
    first.top < second.bottom &&
    first.bottom > second.top
  );
}

/** How many pixels two boxes share across, on the two axes; zero when they do not meet. */
export function overlapOf(
  first: Box,
  second: Box,
): { widthPx: number; heightPx: number } {
  return {
    widthPx: Math.max(
      0,
      Math.min(first.right, second.right) - Math.max(first.left, second.left),
    ),
    heightPx: Math.max(
      0,
      Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top),
    ),
  };
}

export async function boxOfSelector(
  page: Page,
  selector: string,
): Promise<Box> {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) return NO_BOX;
  return {
    left: box.x,
    right: box.x + box.width,
    top: box.y,
    bottom: box.y + box.height,
  };
}

export function dropOf(page: Page): number {
  return isPhone(page) ? PHONE_DROP_PX : DESKTOP_DROP_PX;
}

/** Where the foot of a frame's front stands on the page now: the point the pill hangs `dropOf` below. */
export async function footOf(
  page: Page,
  design: Design,
  frame: Frame,
  alongFraction: -1 | 0 | 1 = 0,
): Promise<PagePoint & { readonly isOnCanvas: boolean }> {
  return pagePointOfWorld(
    page,
    frontPointWorld(design, frame, { along: alongFraction, up: -1 }, 0),
  );
}

export interface AnchorMeasurement {
  readonly pillCentreOffsetPx: number;
  /** Zero when no line is owed. */
  readonly lineCentreOffsetPx: number;
  readonly lineLengthErrorPx: number;
  readonly foot: PagePoint & { readonly isOnCanvas: boolean };
  /** The projected foot's length, from the frame, and the pill's rendered width. */
  readonly footLengthPx: number;
  readonly pillWidthPx: number;
  /** Whether the line is drawn, as the DOM has it; `owedLine` is what the rule asks: longer than the pill by 8 px a side. */
  readonly hasLine: boolean;
  readonly owedLine: boolean | undefined;
}

/** The gap the line must keep past each end of the pill to be drawn. */
export const LINE_CLEARANCE_PX = 8;
/** A length this close to the threshold is a rounding, not a verdict. */
const LINE_THRESHOLD_NOISE_PX = 1.5;

/** How far the label stands from where the frame says it must: the pill's centre against the foot plus the drop, and,
 *  when the line is drawn, its centre against the middle of the two projected ends plus the drop and its length against
 *  theirs. Whether it is drawn at all is the rule's: the foot's length against the pill's width plus the clearances. */
export async function measureAnchor(
  page: Page,
  design: Design,
  frame: Frame,
): Promise<AnchorMeasurement> {
  const reading = await readLabel(page);
  const foot = await footOf(page, design, frame);
  const lower = await footOf(page, design, frame, -1);
  const higher = await footOf(page, design, frame, 1);
  const drop = dropOf(page);
  const pill = centreOfBox(reading.pill);
  const line = centreOfBox(reading.line);
  const footLengthPx = Math.hypot(higher.x - lower.x, higher.y - lower.y);
  const pillWidthPx = reading.pill.right - reading.pill.left;
  const margin = footLengthPx - (pillWidthPx + 2 * LINE_CLEARANCE_PX);
  return {
    foot,
    footLengthPx,
    pillWidthPx,
    hasLine: reading.hasLine,
    owedLine:
      Math.abs(margin) <= LINE_THRESHOLD_NOISE_PX ? undefined : margin > 0,
    pillCentreOffsetPx: Math.hypot(pill.x - foot.x, pill.y - (foot.y + drop)),
    lineCentreOffsetPx: reading.hasLine
      ? Math.hypot(
          line.x - (lower.x + higher.x) / 2,
          line.y - ((lower.y + higher.y) / 2 + drop),
        )
      : 0,
    lineLengthErrorPx: reading.hasLine
      ? Math.abs(reading.lineWidthPx - footLengthPx)
      : 0,
  };
}

/** Waits for the label to stand within the criterion's tolerance of the frame, then returns what it measured. A
 *  label that never gets there fails with the last measurement. A line is drawn exactly when the foot runs past the pill
 *  by the clearance on both sides, and a line that is not drawn leaves the pill alone, with no tick. */
export async function expectLabelUnder(
  page: Page,
  design: Design,
  frame: Frame,
  description: string,
): Promise<AnchorMeasurement> {
  let last: AnchorMeasurement | undefined;
  await expect
    .poll(
      async () => {
        last = await measureAnchor(page, design, frame);
        return last.pillCentreOffsetPx;
      },
      {
        message: `${description}: the pill stands under the foot`,
        timeout: 4000,
      },
    )
    .toBeLessThanOrEqual(ANCHOR_TOLERANCE_PX);
  if (last === undefined) throw new Error("the label was never measured");
  console.info(
    `[measured] ${description}: foot ${last.footLengthPx.toFixed(1)} px across, pill ${last.pillWidthPx.toFixed(1)} px, line ${last.hasLine ? "drawn" : "not drawn"}`,
  );
  if (last.owedLine !== undefined)
    expect(
      last.hasLine,
      `${description}: the line is drawn exactly when the foot (${last.footLengthPx.toFixed(1)} px) is longer than the pill (${last.pillWidthPx.toFixed(1)} px) plus ${String(2 * LINE_CLEARANCE_PX)} px`,
    ).toBe(last.owedLine);
  expect(
    last.lineCentreOffsetPx,
    `${description}: the line's middle`,
  ).toBeLessThanOrEqual(ANCHOR_TOLERANCE_PX);
  expect(
    last.lineLengthErrorPx,
    `${description}: the line's length`,
  ).toBeLessThanOrEqual(ANCHOR_TOLERANCE_PX);
  return last;
}

// ---- The words ---------------------------------------------------------------------------------------------------

const ruMessages = JSON.parse(
  readFileSync(
    new URL("../../../src/messages/ru.json", import.meta.url),
    "utf8",
  ),
) as unknown as Messages;

const ru = resolveContent(
  createTranslator({ locale: "ru", messages: ruMessages }),
);

/** The width in the panel's own format, in a locale's own words. */
export function widthTextOf(locale: "ro" | "ru", widthMm: number): string {
  return (locale === "ro" ? ro : ru).panel.widthValue(widthMm);
}

// ---- Documents ---------------------------------------------------------------------------------------------------

/** The document the server holds now, as the editor saved it. */
export async function storedDesignOf(page: Page, id: string): Promise<Design> {
  const stored = await page.evaluate(async (designId) => {
    const loaded = await fetch(`/api/designs/${designId}`, {
      credentials: "same-origin",
    });
    return ((await loaded.json()) as { design: unknown }).design;
  }, id);
  return stored as Design;
}

export function recordOf(design: Design, id: string) {
  const found = recordsByPlacementId(design, cabinetDepthMmOf(design)).get(id);
  if (!found) throw new Error(`the document holds no placement ${id}`);
  return found;
}

// ---- Captures ----------------------------------------------------------------------------------------------------

export const LABEL_CAPTURE_DIR =
  process.env.QA_WIDTH_LABEL_CAPTURE_DIR ??
  path.join(tmpdir(), "width-label-captures");

export async function captureLabelPage(
  page: Page,
  name: string,
): Promise<void> {
  mkdirSync(LABEL_CAPTURE_DIR, { recursive: true });
  await page.screenshot({ path: path.join(LABEL_CAPTURE_DIR, `${name}.png`) });
}

// ---- What stands over the pill -----------------------------------------------------------------------------------

/** Nine points across the pill, inset from its edge. */
const SAMPLE_FRACTIONS = [0.1, 0.5, 0.9] as const;

/**
 * The pointer-reachable element on top at nine points of the pill, as the nearest test id (or the tag), skipping the ones
 * that are the canvas. The label takes no pointer events, so `elementFromPoint` never answers with it: anything else that
 * answers stands over the pill in the stacking, or is the scene's own surface. Empty when the pill is bare.
 */
export async function coveringThePill(page: Page): Promise<string[]> {
  return page.evaluate(
    ({ pillId, fractions }) => {
      const pill = document.querySelector(`[data-testid="${pillId}"]`);
      if (!pill) return [];
      const rect = pill.getBoundingClientRect();
      const found = new Set<string>();
      for (const across of fractions)
        for (const down of fractions) {
          const element = document.elementFromPoint(
            rect.left + rect.width * across,
            rect.top + rect.height * down,
          );
          if (!element || element.tagName === "CANVAS") continue;
          found.add(
            element.closest("[data-testid]")?.getAttribute("data-testid") ??
              element.tagName,
          );
        }
      return [...found];
    },
    { pillId: PILL_TEST_ID, fractions: SAMPLE_FRACTIONS },
  );
}

// ---- Where the marks stand, found in the pixels ------------------------------------------------------------------

export interface AmberBounds {
  readonly count: number;
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/**
 * The bounding box, in page pixels, of every pixel of the canvas alone that wears the marks' colour. Counted by colour,
 * which is sound only where no body wears it (the seeded kitchen paints none). It needs no published camera, so it reads
 * the marks where an orbit has just left them.
 */
export async function amberBoundsOnCanvas(page: Page): Promise<AmberBounds> {
  const canvas = await page.locator("canvas").boundingBox();
  if (!canvas) throw new Error("the scene canvas is not on the page");
  const patch = await captureCanvasOnly(page, canvas);
  return page.evaluate(
    async ({ encoded, clip, color, tolerance }) => {
      const bytes = Uint8Array.from(atob(encoded), (char) =>
        char.charCodeAt(0),
      );
      const bitmap = await createImageBitmap(
        new Blob([bytes], { type: "image/png" }),
      );
      const surface = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = surface.getContext("2d");
      if (!context) throw new Error("no 2D canvas context");
      context.drawImage(bitmap, 0, 0);
      const { data, width } = context.getImageData(
        0,
        0,
        bitmap.width,
        bitmap.height,
      );
      const scale = bitmap.width / clip.width;
      const found = {
        count: 0,
        left: Infinity,
        right: -Infinity,
        top: Infinity,
        bottom: -Infinity,
      };
      for (let offset = 0; offset < data.length; offset += 4) {
        const distanceSquared =
          ((data[offset] ?? 0) - color[0]) ** 2 +
          ((data[offset + 1] ?? 0) - color[1]) ** 2 +
          ((data[offset + 2] ?? 0) - color[2]) ** 2;
        if (distanceSquared > tolerance ** 2) continue;
        const pixel = offset / 4;
        const x = clip.x + ((pixel % width) + 0.5) / scale;
        const y = clip.y + (Math.floor(pixel / width) + 0.5) / scale;
        found.count += 1;
        found.left = Math.min(found.left, x);
        found.right = Math.max(found.right, x);
        found.top = Math.min(found.top, y);
        found.bottom = Math.max(found.bottom, y);
      }
      return found;
    },
    {
      encoded: patch.encoded,
      clip: patch.clip,
      color: toRgb(SELECTION_HIGHLIGHT_COLOR),
      tolerance: AMBER_TOLERANCE,
    },
  );
}

// ---- Russian ----------------------------------------------------------------------------------------------------

/** The camera presets' own words in Russian: a page opened in Russian has no button called what Romanian calls it. */
export const RUSSIAN_PRESETS = ru.configure.cameraPresets;

/** The marks stand `SELECTION_MARK_OFFSET_M` outside the front's corners and a 3 px line has a width, at a metre or two
 *  that is a few pixels: the label's line is this close to the marks' span. */
const EDGE_CUT_PX = 3;

export const MARK_SPAN_TOLERANCE_PX = 20;

/**
 * The label's line against the marks found in the pixels, with no camera read: the line spans the front's foot, and the
 * marks stand just outside its corners, so the line's box runs the marks' width, and its lowest edge, less the drop, is
 * the nearer corner's foot, which the lowest of the marks stands just under. A wall seen at an angle slants the line, so
 * its box is compared rather than its middle.
 */
export function describeLineAgainstMarks(
  reading: LabelReading,
  marks: AmberBounds,
  dropPx: number,
): {
  readonly leftPx: number;
  readonly rightPx: number;
  readonly footPx: number;
} {
  return {
    leftPx: reading.line.left - marks.left,
    rightPx: reading.line.right - marks.right,
    footPx: reading.line.bottom - dropPx - marks.bottom,
  };
}

export function expectLineOnMarks(
  description: string,
  reading: LabelReading,
  marks: AmberBounds,
  dropPx: number,
  canvas: { readonly x: number; readonly width: number },
): string {
  if (!reading.hasLine)
    return expectPillOnMarks(description, reading, marks, dropPx, canvas);
  const found = describeLineAgainstMarks(reading, marks, dropPx);
  const text = `${description}: line ${found.leftPx.toFixed(1)} / ${found.rightPx.toFixed(1)} px off the marks' sides, ${found.footPx.toFixed(1)} px off their foot`;
  // A side whose marks the canvas's own edge cuts says nothing of where the line ends.
  const isLeftCut =
    marks.left <= canvas.x + EDGE_CUT_PX || reading.line.left < canvas.x;
  const isRightCut =
    marks.right >= canvas.x + canvas.width - EDGE_CUT_PX ||
    reading.line.right > canvas.x + canvas.width;
  if (!isLeftCut)
    expect(Math.abs(found.leftPx), `${text} (left)`).toBeLessThanOrEqual(
      MARK_SPAN_TOLERANCE_PX,
    );
  if (!isRightCut)
    expect(Math.abs(found.rightPx), `${text} (right)`).toBeLessThanOrEqual(
      MARK_SPAN_TOLERANCE_PX,
    );
  expect(Math.abs(found.footPx), `${text} (foot)`).toBeLessThanOrEqual(
    MARK_SPAN_TOLERANCE_PX,
  );
  return text;
}

// ---- The label's rule against the chrome over the canvas ----------------------------------------------------------

/** The chrome drawn over the canvas that the label must stay clear of, as the scene marks it: an overlay, the children of
 *  the bottom stack, the phone's sheet included. The stack itself is a wrapper and is not one of them. */
const OVERLAY_SELECTOR =
  '[data-over-scene="true"], [data-over-scene="children"] > *';

export interface Segment {
  readonly fromX: number;
  readonly fromY: number;
  readonly toX: number;
  readonly toY: number;
}

export interface OverlayBox {
  readonly name: string;
  readonly box: Box;
}

export interface ChromeReading {
  readonly canvasElement: Box;
  readonly layer: Box;
  readonly pill: Box;
  readonly line: Box;
  /** The drawn line as a segment: the middle of its box, its length and its turn. */
  readonly segment: Segment;
  readonly overlays: readonly OverlayBox[];
}

export async function readChrome(page: Page): Promise<ChromeReading> {
  return page.evaluate(
    ({ layerId, pillId, lineId, selector }) => {
      const boxOf = (element: Element | null) => {
        if (!element) return { left: 0, right: 0, top: 0, bottom: 0 };
        const rect = element.getBoundingClientRect();
        return {
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom,
        };
      };
      const nameOf = (element: Element) => {
        const kind = element.hasAttribute("data-sheet")
          ? "sheet"
          : element.parentElement?.getAttribute("data-over-scene") ===
              "children"
            ? "footer child"
            : "overlay";
        const own =
          element.getAttribute("data-testid") ??
          element.querySelector("[data-testid]")?.getAttribute("data-testid") ??
          element.getAttribute("class")?.split(" ")[0] ??
          element.tagName;
        return `${kind} ${own}`;
      };
      const line = document.querySelector(`[data-testid="${lineId}"]`);
      const lineBox = boxOf(line);
      const lineStyle = line ? getComputedStyle(line) : undefined;
      const turn = new DOMMatrix(lineStyle?.transform ?? "none");
      const halfLength = (Number.parseFloat(lineStyle?.width ?? "0") || 0) / 2;
      const angle = Math.atan2(turn.b, turn.a);
      const middleX = (lineBox.left + lineBox.right) / 2;
      const middleY = (lineBox.top + lineBox.bottom) / 2;
      return {
        segment: {
          fromX: middleX - halfLength * Math.cos(angle),
          fromY: middleY - halfLength * Math.sin(angle),
          toX: middleX + halfLength * Math.cos(angle),
          toY: middleY + halfLength * Math.sin(angle),
        },
        canvasElement: boxOf(document.querySelector("canvas")),
        layer: boxOf(document.querySelector(`[data-testid="${layerId}"]`)),
        pill: boxOf(document.querySelector(`[data-testid="${pillId}"]`)),
        line: boxOf(document.querySelector(`[data-testid="${lineId}"]`)),
        overlays: [
          ...(
            document.querySelector("[data-scene-stage]") ?? document
          ).querySelectorAll(selector),
        ].map((element) => ({
          name: nameOf(element),
          box: boxOf(element),
        })),
      };
    },
    {
      layerId: LAYER_TEST_ID,
      pillId: PILL_TEST_ID,
      lineId: LINE_TEST_ID,
      selector: OVERLAY_SELECTOR,
    },
  );
}

/** A box that draws nothing: a zero side, or a hidden element's empty rect. */
function hasArea(box: Box): boolean {
  return box.right - box.left > 0 && box.bottom - box.top > 0;
}

/** How far two boxes go into each other: the smaller of the two overlaps, negative when they do not meet. */
function penetrationOf(first: Box, second: Box): number {
  return Math.min(
    Math.min(first.right, second.right) - Math.max(first.left, second.left),
    Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top),
  );
}

/** A reading closer than this to a rule's threshold is a rounding of the layout, not a verdict either way. */
const THRESHOLD_NOISE_PX = 0.5;

export interface LabelVerdict {
  /** The clauses of the rule that are true now: each one hides the whole label. */
  readonly clauses: readonly string[];
  /** Clauses within the noise of their threshold, so neither true nor false. */
  readonly uncertain: readonly string[];
  /** The label must be shown, must be hidden, or cannot be told. */
  readonly expectedClear: boolean | undefined;
}

/**
 * Whether the label is owed, from the DOM's own boxes and nothing of the component's: hidden when the pill is not wholly
 * inside the canvas, or when the pill, or the part of the line inside the canvas, strictly meets a marked overlay. A
 * shared edge and a box with no area meet nothing.
 */
export function judgeLabel(chrome: ChromeReading): LabelVerdict {
  const clauses: string[] = [];
  const uncertain: string[] = [];
  const { layer, pill } = chrome;
  const offCanvasPx = Math.max(
    layer.left - pill.left,
    pill.right - layer.right,
    layer.top - pill.top,
    pill.bottom - layer.bottom,
  );
  if (offCanvasPx > THRESHOLD_NOISE_PX)
    clauses.push(`pill ${offCanvasPx.toFixed(1)} px off the canvas`);
  else if (offCanvasPx > 0)
    uncertain.push(`pill ${offCanvasPx.toFixed(2)} px off the canvas`);

  const lineInCanvas: Box = {
    left: Math.max(chrome.line.left, layer.left),
    right: Math.min(chrome.line.right, layer.right),
    top: Math.max(chrome.line.top, layer.top),
    bottom: Math.min(chrome.line.bottom, layer.bottom),
  };
  for (const overlay of chrome.overlays.filter(({ box }) => hasArea(box)))
    for (const [part, box] of [
      ["pill", pill],
      ["line", lineInCanvas],
    ] as const) {
      if (!hasArea(box)) continue;
      const depthPx = penetrationOf(box, overlay.box);
      if (depthPx > THRESHOLD_NOISE_PX) {
        const drawnLineMeets =
          part === "line" &&
          segmentMeetsBox(chrome.segment, overlay.box, layer);
        const note =
          part !== "line"
            ? ""
            : drawnLineMeets
              ? " (the drawn line enters it)"
              : " (its box only: the drawn line stays out of it)";
        clauses.push(
          `${part} meets ${overlay.name} by ${depthPx.toFixed(1)} px${note}`,
        );
      } else if (depthPx > -THRESHOLD_NOISE_PX && depthPx !== 0)
        uncertain.push(
          `${part} against ${overlay.name} by ${depthPx.toFixed(2)} px`,
        );
    }
  const expectedClear =
    clauses.length > 0 ? false : uncertain.length > 0 ? undefined : true;
  return { clauses, uncertain, expectedClear };
}

/** Whether the drawn segment, cut to the canvas, passes through the interior of `box` (Liang-Barsky). */
function segmentMeetsBox(segment: Segment, box: Box, canvas: Box): boolean {
  const clipped = [
    Math.max(box.left, canvas.left),
    Math.min(box.right, canvas.right),
    Math.max(box.top, canvas.top),
    Math.min(box.bottom, canvas.bottom),
  ] as const;
  const [left, right, top, bottom] = clipped;
  const deltaX = segment.toX - segment.fromX;
  const deltaY = segment.toY - segment.fromY;
  let enter = 0;
  let leave = 1;
  const edges = [
    [-deltaX, segment.fromX - left],
    [deltaX, right - segment.fromX],
    [-deltaY, segment.fromY - top],
    [deltaY, bottom - segment.fromY],
  ] as const;
  for (const [direction, distance] of edges) {
    if (direction === 0) {
      if (distance <= 0) return false;
      continue;
    }
    const at = distance / direction;
    if (direction < 0) enter = Math.max(enter, at);
    else leave = Math.min(leave, at);
  }
  return enter < leave;
}

/** With no line drawn the pill stands alone, and it is compared to the marks instead: centred across them (where the
 *  canvas's edge does not cut them), and its foot, the pill less the drop, no lower than the marks' lowest edge and no
 *  higher than their top. */
function expectPillOnMarks(
  description: string,
  reading: LabelReading,
  marks: AmberBounds,
  dropPx: number,
  canvas: { readonly x: number; readonly width: number },
): string {
  const pill = centreOfBox(reading.pill);
  const acrossPx = pill.x - (marks.left + marks.right) / 2;
  const footY = pill.y - dropPx;
  const text = `${description}: pill alone (no line drawn), ${acrossPx.toFixed(1)} px off the marks' middle, its foot ${(footY - marks.bottom).toFixed(1)} px from their lowest edge`;
  const isCut =
    marks.left <= canvas.x + EDGE_CUT_PX ||
    marks.right >= canvas.x + canvas.width - EDGE_CUT_PX;
  if (!isCut)
    expect(Math.abs(acrossPx), `${text} (across)`).toBeLessThanOrEqual(
      MARK_SPAN_TOLERANCE_PX,
    );
  expect(footY, `${text} (not below the marks)`).toBeLessThanOrEqual(
    marks.bottom + MARK_SPAN_TOLERANCE_PX,
  );
  expect(footY, `${text} (not above the marks)`).toBeGreaterThanOrEqual(
    marks.top,
  );
  return text;
}
