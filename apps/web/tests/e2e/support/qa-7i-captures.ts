// M7 wave 7I adversarial QA — A18's capture set, written **outside the watched tree**
// (`QA_7I_CAPTURE_DIR`, default the OS temp dir), plus three claims no spec in S4 makes:
// - the right-hand design's width note reads `widthStepNoteRight` in the real panel (the only
//   evidence for `usePanelView`'s direction wiring — no unit test can render that hook);
// - the selection outline and the tap land on a right-hand body;
// - `/internal/mirror-shot` renders both panels with zero page errors.
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import type { Design } from "@lemnaria/configurator-domain";
import { expect, type Page } from "@playwright/test";

import { ro } from "../../support/romanian-content.e2e";
import { standFreshlyAt } from "./canvas-handles";
import {
  centreOf,
  composeRoomThroughStepOne,
  projectToCanvasX,
  projectToCanvasY,
  readScene,
  standAt,
  waitForSettleAfter,
} from "./mirror-flow";
import { openSheetSection } from "./panel";
import {
  MIN_CHANGED_PIXELS_PER_CORNER_WINDOW,
  captureCorners,
  changedPixelsPerCorner,
  cornerWindowsOf,
  frameBoxOfBody,
  type CornerWindow,
} from "./selection-corners";
import { FIRST_FRAME_FREEZE_TIMEOUT_MS } from "./seeded-design";

/** Covers the 302 s or more this set took on the CI runner. See ADR 0144 d2. */
export const MIRROR_CAPTURE_SET_TIMEOUT_MS = 600_000;

const CAPTURE_DIR =
  process.env.QA_7I_CAPTURE_DIR ?? path.join(tmpdir(), "qa-7i-captures");

/** A demand-driven canvas draws the outline on the frame after the selection; a screenshot taken in
 *  the same tick as the attribute change can precede it. */
const OUTLINE_FRAME_MS = 500;

/** The documents the selection is drawn on are minted rows, so the frame of the selected body is derived from the
 *  document the server holds, through the page's own credentials. */
async function storedDesignOf(page: Page, designId: string): Promise<Design> {
  return page.evaluate(async (id) => {
    const response = await fetch(`/api/designs/${id}`, {
      credentials: "same-origin",
    });
    if (!response.ok)
      throw new Error(`GET /api/designs/${id}: ${String(response.status)}`);
    return ((await response.json()) as { design: Design }).design;
  }, designId);
}

/**
 * What the selection changed at the corners of one body's front face: the canvas captured in the four windows that
 * straddle them with the body selected, and again with another base body selected (the rail stays open, so the canvas
 * keeps its width). The camera is republished at that width first, so the projected corners are the drawn ones.
 */
async function cornersTheSelectionChanged(
  page: Page,
  designId: string,
  selectedId: string,
): Promise<CornersChanged> {
  const design = await storedDesignOf(page, designId);
  await standFreshlyAt(page, ro.configure.cameraPresets.wallA);
  const windows = await cornerWindowsOf(
    page,
    design,
    frameBoxOfBody(design, selectedId),
  );
  const whileSelected = await captureCorners(page, windows);
  await tapABaseBodyAwayFrom(page, selectedId);
  const whileAnotherIsSelected = await captureCorners(page, windows);
  return {
    windows,
    counts: await changedPixelsPerCorner(
      page,
      whileAnotherIsSelected,
      whileSelected,
    ),
  };
}

const PRESETS = [
  ["overview", ro.configure.cameraPresets.overview],
  ["wallA", ro.configure.cameraPresets.wallA],
  ["wallB", ro.configure.cameraPresets.wallB],
] as const;

function trackPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

async function capture(page: Page, name: string): Promise<void> {
  mkdirSync(CAPTURE_DIR, { recursive: true });
  await page.screenshot({ path: path.join(CAPTURE_DIR, `${name}.png`) });
}

async function captureEveryPreset(
  page: Page,
  designId: string,
  prefix: string,
): Promise<void> {
  for (const [slug, label] of PRESETS) {
    await page.goto(`/ro/d/${designId}`);
    await waitForSettleAfter(page, 0);
    await standAt(page, label);
    await capture(page, `${prefix}-${slug}`);
  }
}

async function chooseDepth(page: Page, depthMm: string): Promise<void> {
  await page.getByTestId("global-settings-trigger").click();
  const option = page
    .getByTestId("global-settings-depth-option")
    .filter({ has: page.locator(`input[value="${depthMm}"]`) });
  await option.getByRole("radio").check();
  await page.getByTestId("global-settings-apply").click();
  await expect(page.getByTestId("global-settings-surface")).toHaveCount(0);
  await expect(page.getByTestId("selection-debug")).toHaveAttribute(
    "data-cabinet-depth",
    depthMm,
  );
}

interface CornersChanged {
  readonly windows: readonly CornerWindow[];
  readonly counts: readonly number[];
}

/** Every corner of the body moved by at least the floor, and all four are on the canvas. */
function expectEveryCornerPainted(
  label: string,
  changed: CornersChanged,
): void {
  console.info(`[measured] ${label}: ${changed.counts.join(" / ")}`);
  expect(changed.windows, `${label}: corners on the canvas`).toHaveLength(
    CORNERS_PER_FRONT,
  );
  for (const [index, count] of changed.counts.entries())
    expect(
      count,
      `${label}: pixels changed at the ${changed.windows[index]?.name ?? "?"} corner`,
    ).toBeGreaterThanOrEqual(MIN_CHANGED_PIXELS_PER_CORNER_WINDOW);
}

/** `expectEveryCornerPainted`, soft: a failure is reported and the capture set still runs to its end. */
function expectEveryCornerPaintedSoftly(
  label: string,
  changed: CornersChanged,
): void {
  console.info(`[measured] ${label}: ${changed.counts.join(" / ")}`);
  expect
    .soft(changed.windows, `${label}: corners on the canvas`)
    .toHaveLength(CORNERS_PER_FRONT);
  for (const [index, count] of changed.counts.entries())
    expect
      .soft(
        count,
        `${label}: pixels changed at the ${changed.windows[index]?.name ?? "?"} corner`,
      )
      .toBeGreaterThanOrEqual(MIN_CHANGED_PIXELS_PER_CORNER_WINDOW);
}

/** A front face has four corners, and the body measured here stands in the middle of the frame. */
const CORNERS_PER_FRONT = 4;

interface BodyInTheFrame {
  readonly x: number;
  readonly y: number;
  readonly id: string;
  readonly reach: number;
}

/** The base cabinets (under a metre tall, not the fridge: its panel carries the width *stepper*, whose note is the
 *  sentence under test) whose centres project well inside the frame, as page points. */
function baseBodiesInTheFrame(
  scene: Awaited<ReturnType<typeof readScene>>,
): BodyInTheFrame[] {
  const inFrame: BodyInTheFrame[] = [];
  for (const body of scene.bodies) {
    if (Math.abs(body.min[1]) > 0.01 || body.max[1] - body.min[1] > 1) continue;
    const centre = centreOf(body);
    const x = projectToCanvasX(centre, scene.camera, scene.canvasWidthPx);
    const y = projectToCanvasY(centre, scene.camera, scene.canvasHeightPx);
    const inside =
      x > scene.canvasWidthPx * 0.1 &&
      x < scene.canvasWidthPx * 0.9 &&
      y > scene.canvasHeightPx * 0.1 &&
      y < scene.canvasHeightPx * 0.9;
    if (inside)
      inFrame.push({
        x: scene.canvasBox.x + x,
        y: scene.canvasBox.y + y,
        id: body.placementId,
        reach: Math.abs(centre[0]),
      });
  }
  return inFrame;
}

/** Taps the base-row body farthest from the corner on *Perete A* and returns its id. */
async function tapABaseBody(page: Page): Promise<string> {
  const scene = await readScene(page);
  const best = baseBodiesInTheFrame(scene).reduce<BodyInTheFrame | undefined>(
    (farthest, body) =>
      farthest === undefined || body.reach > farthest.reach ? body : farthest,
    undefined,
  );
  if (!best) throw new Error("no base body inside the frame");
  await page.mouse.click(best.x, best.y);
  await expect(page.getByTestId("selection-debug")).toHaveAttribute(
    "data-selection-id",
    best.id,
  );
  return best.id;
}

/**
 * Taps a base body other than `selectedId`, the farthest along the screen from it that the tap reaches, so no corner of
 * the two is shared. A body whose centre is not on its own front (a corner piece's L-shaped footprint) answers another
 * id and is passed over.
 */
async function tapABaseBodyAwayFrom(
  page: Page,
  selectedId: string,
): Promise<string> {
  const scene = await readScene(page);
  const selected = baseBodiesInTheFrame(scene).find(
    (body) => body.id === selectedId,
  );
  if (!selected) throw new Error(`${selectedId} is not inside the frame`);
  const farthestFirst = baseBodiesInTheFrame(scene)
    .filter((body) => body.id !== selectedId)
    .sort(
      (first, second) =>
        Math.abs(second.x - selected.x) - Math.abs(first.x - selected.x),
    );
  for (const candidate of farthestFirst) {
    await page.mouse.click(candidate.x, candidate.y);
    if (await isSelectedWithinAWhile(page, candidate.id)) return candidate.id;
  }
  throw new Error(`no base body away from ${selectedId} answered its tap`);
}

async function isSelectedWithinAWhile(
  page: Page,
  id: string,
): Promise<boolean> {
  try {
    await expect(page.getByTestId("selection-debug")).toHaveAttribute(
      "data-selection-id",
      id,
      { timeout: SELECTION_ANSWER_MS },
    );
    return true;
  } catch {
    return false;
  }
}

const SELECTION_ANSWER_MS = 1500;

export async function runMirrorCaptureSet(
  page: Page,
  viewport: "mobile" | "desktop",
  mintedIds: string[],
): Promise<void> {
  const errors = trackPageErrors(page);

  const left = await composeRoomThroughStepOne(page, "left");
  mintedIds.push(left.designId);
  const right = await composeRoomThroughStepOne(page, "right");
  mintedIds.push(right.designId);

  for (const [direction, design] of [
    ["left", left],
    ["right", right],
  ] as const) {
    await captureEveryPreset(
      page,
      design.designId,
      `${viewport}-${direction}-600`,
    );
  }

  // The selected body, left twin first as the control the right-hand outline is compared against.
  await page.goto(`/ro/d/${left.designId}`);
  await waitForSettleAfter(page, 0);
  await standAt(page, ro.configure.cameraPresets.wallA);
  const leftSelected = await tapABaseBody(page);
  await page.waitForTimeout(OUTLINE_FRAME_MS);
  await capture(page, `${viewport}-left-600-selected`);
  const leftCorners =
    viewport === "desktop"
      ? await cornersTheSelectionChanged(page, left.designId, leftSelected)
      : undefined;

  // The selected right-hand body: outline visible, and the panel's width note is the reflected one.
  await page.goto(`/ro/d/${right.designId}`);
  await waitForSettleAfter(page, 0);
  await standAt(page, ro.configure.cameraPresets.wallA);
  expect(await tapABaseBody(page)).toBe(leftSelected);
  await page.waitForTimeout(OUTLINE_FRAME_MS);
  await capture(page, `${viewport}-right-600-selected`);
  await openSheetSection(page, "width");
  const widthSection = page.getByTestId("section-width");
  await widthSection.scrollIntoViewIfNeeded();
  await expect(page.getByTestId("width-step-narrower")).toBeAttached();
  await expect(widthSection).toContainText(ro.panel.widthStepNoteRight);
  await expect(widthSection).not.toContainText(ro.panel.widthStepNote);
  await capture(page, `${viewport}-right-600-width-note`);

  // The mobile sheet covers the canvas once a body is selected, so the selection is measured where it
  // is on screen: the desktop rail leaves the scene beside it. It is measured last on this page, since it
  // selects a second body to difference against.
  if (leftCorners !== undefined) {
    const rightCorners = await cornersTheSelectionChanged(
      page,
      right.designId,
      leftSelected,
    );
    expectEveryCornerPainted("control: the left-hand selection", leftCorners);
    // Soft, so the rest of the capture set still runs and is written when this fails.
    expectEveryCornerPaintedSoftly("the right-hand selection", rightCorners);
  }

  for (const [direction, design] of [
    ["left", left],
    ["right", right],
  ] as const) {
    await page.goto(`/ro/d/${design.designId}`);
    await waitForSettleAfter(page, 0);
    await chooseDepth(page, "700");
    await captureEveryPreset(
      page,
      design.designId,
      `${viewport}-${direction}-700`,
    );
  }

  await page.goto("/internal/mirror-shot");
  await expect(page.getByTestId("mirror-shot-left")).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: FIRST_FRAME_FREEZE_TIMEOUT_MS },
  );
  await expect(page.getByTestId("mirror-shot-right")).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: FIRST_FRAME_FREEZE_TIMEOUT_MS },
  );
  await capture(page, `${viewport}-mirror-shot`);

  expect(errors).toEqual([]);
}
