// The journeys the width-label specs share between the desktop and the phone line: select a body or an opening, bring the
// camera to a preset at the canvas's present width, and say what the label does against the frame, the marks and the
// sheet. Every position is derived from the document's frame and the camera the scene published.
import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  derivePlacementRecords,
  type Design,
  type PlacementRecord,
  type VoidRecord,
} from "@lemnaria/configurator-domain";
import { expect, type Page } from "@playwright/test";

import { ro } from "../../support/romanian-content.e2e";
import { closePanelAndAwaitFullCanvas } from "./cabinet-move-extend";
import { standFreshlyAt, standStillAt } from "./canvas-handles";
import { readSelection } from "./panel";
import { openSeededDesign, type SeededDesign } from "./seeded-design";
import {
  boxOfSelector,
  boxesOverlap,
  expectLabelUnder,
  judgeLabel,
  readChrome,
  type ChromeReading,
  type LabelVerdict,
  footOf,
  readLabel,
  recordOf,
  RUSSIAN_PRESETS,
  widthTextOf,
  type AnchorMeasurement,
  type LabelReading,
} from "./selection-width-label";
import {
  parkThePointer,
  readMarks,
  selectByPressingItsFront,
} from "./selection-marks-journey";

export const OVERVIEW = ro.configure.cameraPresets.overview;
export const WALL_A = ro.configure.cameraPresets.wallA;
export const WALL_B = ro.configure.cameraPresets.wallB;
export const PRESETS = [OVERVIEW, WALL_A, WALL_B] as const;

export const SCENE_SETTLE_MS = 2500;
export const SETTLE_AFTER_PRESS_MS = 1200;

/** Where the sheet stands, and so what the phone's label must keep clear of. */
export const SHEET_SELECTOR = "[data-sheet]";

export async function openAndSettle(
  page: Page,
  design: SeededDesign,
): Promise<void> {
  await openSeededDesign(page, design);
  await page.waitForTimeout(SCENE_SETTLE_MS);
}

export function required<Value>(
  value: Value | null | undefined,
  what: string,
): Value {
  if (value === null || value === undefined)
    throw new Error(`expected ${what}`);
  return value;
}

export function recordsOfDesign(design: Design): PlacementRecord[] {
  return derivePlacementRecords(
    design,
    buildKitchenLBodyCatalog(cabinetDepthMmOf(design)),
  );
}

/** A press-able stand-in for an opening: the selection journeys read only its id and its frame. */
export function pressableOpening(opening: VoidRecord): PlacementRecord {
  return { id: opening.id, frame: opening } as unknown as PlacementRecord;
}

/** Clears whatever is selected and brings the canvas back to the width the published camera was measured at. */
export async function clearSelection(page: Page): Promise<void> {
  await closePanelAndAwaitFullCanvas(page);
}

/** Selects by pressing the front, from whichever preset has it on the canvas, then stands the camera freshly at
 *  `preset` with the canvas at the width the selection leaves it. */
export async function selectAt(
  page: Page,
  design: Design,
  target: PlacementRecord,
  preset: string,
): Promise<void> {
  await clearSelection(page);
  const failures: string[] = [];
  for (const candidate of [
    preset,
    ...PRESETS.filter((one) => one !== preset),
  ]) {
    await standStillAt(page, candidate);
    try {
      await selectByPressingItsFront(page, design, target);
      break;
    } catch (error) {
      failures.push(`${candidate}: ${String(error)}`);
    }
  }
  expect(
    (await readSelection(page)).selectionId,
    `${target.id} was selected (${failures.join(" | ")})`,
  ).toBe(target.id);
  await standFreshlyAt(page, preset);
  await parkThePointer(page);
  await page.waitForTimeout(SETTLE_AFTER_PRESS_MS);
}

export async function selectBodyAt(
  page: Page,
  design: Design,
  id: string,
  preset: string,
): Promise<PlacementRecord> {
  const record = recordOf(design, id);
  await selectAt(page, design, record, preset);
  return record;
}

export interface SheetVerdict {
  readonly sheet: { left: number; right: number; top: number; bottom: number };
  /** The pill or the line meets the sheet's box. */
  readonly isTouching: boolean;
  /** The nearest either part comes to the sheet's top, negative when it is inside. */
  readonly marginPx: number;
}

export async function sheetVerdictOf(
  page: Page,
  reading: LabelReading,
): Promise<SheetVerdict | undefined> {
  if ((await page.locator(SHEET_SELECTOR).count()) === 0) return undefined;
  const sheet = await boxOfSelector(page, SHEET_SELECTOR);
  const isTouching =
    boxesOverlap(reading.pill, sheet) || boxesOverlap(reading.line, sheet);
  return {
    sheet,
    isTouching,
    marginPx: sheet.top - Math.max(reading.pill.bottom, reading.line.bottom),
  };
}

export interface LabelOutcome {
  readonly reading: LabelReading;
  readonly anchor: AnchorMeasurement | undefined;
  readonly markCount: number;
}

/**
 * The selected body's label against everything it must agree with: present exactly when the body's own corner marks are
 * (the foot's middle on the canvas), reading the body's width in `locale`, standing under the foot, clear of the sheet or
 * hidden whole where the sheet meets it, and under no handle's way.
 */
export async function expectLabelForBody(
  page: Page,
  design: Design,
  record: PlacementRecord,
  description: string,
  locale: "ro" | "ru" = "ro",
): Promise<LabelOutcome> {
  const foot = await footOf(page, design, record.frame);
  const reading = await readLabel(page);
  const marks = await readMarks(page, design, record);
  const markCount = marks.filter(({ isVisible }) => isVisible).length;
  const isCentreComfortablyOn = foot.isOnCanvas;
  console.info(
    `[measured] ${description}: foot ${foot.x.toFixed(0)},${foot.y.toFixed(0)} on canvas ${String(foot.isOnCanvas)}; ` +
      `label ${reading.isAttached ? `"${reading.text}" ${reading.isShown ? "shown" : "hidden"}` : "absent"}; ` +
      `${String(markCount)} of 4 marks visible`,
  );

  if (!isCentreComfortablyOn) {
    expect(
      reading.isAttached,
      `${description}: the foot is off the canvas, so no label`,
    ).toBe(false);
    return { reading, anchor: undefined, markCount };
  }
  expect(
    reading.isAttached,
    `${description}: a label under a selected body`,
  ).toBe(true);
  expect(reading.text, `${description}: the body's width`).toBe(
    widthTextOf(locale, record.widthMm),
  );
  const anchor = await expectLabelUnder(
    page,
    design,
    record.frame,
    description,
  );
  await expectLabelVerdictIsRight(page, description);
  return { reading: await readLabel(page), anchor, markCount };
}

/**
 * The label's rule against the page: shown exactly when its pill is wholly inside the canvas and neither it nor the part
 * of its line inside the canvas meets chrome drawn over the canvas (the marked overlays, the bottom stack's children, the
 * phone's sheet). Chrome beside the canvas, the desktop rail, never counts. The verdict is derived from the DOM's boxes
 * here, and the clause that hides a hidden label is logged. It returns the verdict so a sweep can tell shown from hidden.
 */
export async function expectLabelVerdictIsRight(
  page: Page,
  description: string,
): Promise<{ readonly verdict: LabelVerdict; readonly isShown: boolean }> {
  let last:
    | { verdict: LabelVerdict; reading: LabelReading; chrome: ChromeReading }
    | undefined;
  await expect
    .poll(
      async () => {
        const chrome = await readChrome(page);
        const reading = await readLabel(page);
        const verdict = judgeLabel(chrome);
        last = { verdict, reading, chrome };
        return (
          verdict.expectedClear === undefined ||
          verdict.expectedClear === reading.isShown
        );
      },
      {
        message: `${description}: the label agrees with the rule`,
        timeout: 2500,
      },
    )
    .toBe(true);
  if (last === undefined) throw new Error("the label was never judged");
  const { verdict, reading, chrome } = last;
  console.info(
    `[measured] ${description}: label ${reading.isShown ? "shown" : "hidden"}; ` +
      (verdict.clauses.length > 0
        ? `hidden by: ${verdict.clauses.join("; ")}`
        : `no clause true${verdict.uncertain.length > 0 ? ` (within noise: ${verdict.uncertain.join("; ")})` : ""}`),
  );
  expect(
    reading.clearAttribute,
    `${description}: data-clear says what is drawn`,
  ).toBe(String(reading.isShown));
  const canvas = chrome.canvasElement;
  expect(
    Math.max(
      Math.abs(chrome.layer.left - canvas.left),
      Math.abs(chrome.layer.right - canvas.right),
      Math.abs(chrome.layer.top - canvas.top),
      Math.abs(chrome.layer.bottom - canvas.bottom),
    ),
    `${description}: the label's layer is the canvas's box`,
  ).toBeLessThanOrEqual(1);
  return { verdict, isShown: reading.isShown };
}

/** `selectBodyAt` on a page opened in Russian, whose preset buttons carry Russian's words: the body is pressed at the
 *  overview, where every body the specs name is on the canvas, and the camera is stood freshly at `preset`. */
export async function selectBodyInRussian(
  page: Page,
  design: Design,
  id: string,
  preset: keyof typeof RUSSIAN_PRESETS,
): Promise<PlacementRecord> {
  const record = recordOf(design, id);
  await clearSelection(page);
  await standStillAt(page, RUSSIAN_PRESETS.overview);
  await selectByPressingItsFront(page, design, record);
  const other = preset === "wallA" ? "wallB" : "wallA";
  await standStillAt(page, RUSSIAN_PRESETS[other]);
  await standStillAt(page, RUSSIAN_PRESETS[preset]);
  await parkThePointer(page);
  await page.waitForTimeout(SETTLE_AFTER_PRESS_MS);
  return record;
}
