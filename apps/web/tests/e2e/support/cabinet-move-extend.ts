// Drives the editor panel's *Poziție* row in a browser and reads what the scene itself projects (ADR 0191;
// DEVELOPMENT-SPEC §9; mockup `Configurare actiuni dulap.dc.html` lines 31, 68, 101, 107). Shared by the phone and the
// desktop spec so both viewports run one set of journeys; the assertions stay in the specs.
//
// **Why every projected position is read after a reload.** `selection-debug` republishes the camera's matrices and the
// bodies' bounds only when the camera's ease lands (`scene-measurement-store.ts`), and a move never re-frames the
// camera. A reading taken straight after a move is therefore the old one, and "x after > x before" would compare a
// number with itself. A reload re-seats the stage on the saved design, so the bodies read back are the ones that were
// stored, and the reload doubles as the proof that the move was saved. The reload also keeps the desktop rail closed,
// so every reading is in one canvas regime (`desktop-scene-points.ts`).
import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  deriveRecordedColumns,
  derivePlacementRecords,
  KITCHEN_L_DESIGN,
  reconcileSuccessfulCommandResult,
  removePlacement,
  toMetres,
  type Design,
  type DesignWall,
  type MoveVerdict,
} from "@lemnaria/configurator-domain";
import { expect, type Locator, type Page } from "@playwright/test";

import { ro } from "../../support/romanian-content.e2e";
import {
  centreOf,
  projectToCanvasX,
  projectToCanvasY,
  readScene,
  readSettleCount,
  standAt,
  waitForSettleAfter,
  type SceneBodyBounds,
} from "./mirror-flow";
import { verdictOf } from "./cabinet-move-across-corner";
import { waitForFirstSave } from "./panel";
import {
  FIRST_FRAME_FREEZE_TIMEOUT_MS,
  openSeededDesign,
  type SeededDesign,
} from "./seeded-design";
import {
  frontPointOf,
  pagePointOf,
  selectedId,
  tapScene,
  type Vec3,
} from "./u-cutaway-scene";

export type ScreenSide = "left" | "right";

/** The scene's own words for a camera preset: found by the message leaf, never by the Romanian they say today. */
const PRESET_LABELS = [
  ro.configure.cameraPresets.overview,
  ro.configure.cameraPresets.wallA,
  ro.configure.cameraPresets.wallB,
] as const;

/** Heights, in metres, at which a tap is aimed on a front: a drawer front, a door, then up a tall column. The phone's
 *  first-touch hint is drawn over the lower part of the scene until a first tap dismisses it, so a body can be
 *  unreachable at the floor and reachable a metre up; a height that misses the body selects another or nothing, and the
 *  next is tried. */
const TAP_HEIGHTS_M = [0.65, 0.4, 0.8, 1.2, 1.8] as const;

/** Where along its front a body is tapped: the middle first, then a quarter in from each side. A body at the edge of
 *  a preset's frame (M19 W2b's taller phone canvas narrows the horizontal field) can have its middle in the canvas's
 *  unsafe margin and still show a side well inside it. */
const ALONG_FRONT_FRACTIONS = [0.5, 0.25, 0.75] as const;

const TAP_SPOTS = ALONG_FRONT_FRACTIONS.flatMap((along) =>
  TAP_HEIGHTS_M.map((height) => [height, along] as const),
);

/** `frontPointOf`, moved `along` the front's run: 0 is the body's low end on the wall's run axis, 1 its high end. */
function frontPointAlong(
  body: SceneBodyBounds,
  wall: DesignWall,
  heightM: number,
  along: number,
): Vec3 {
  const [x, y, z] = frontPointOf(body, wall, heightM);
  const runAxis = wall === "A" ? 0 : 2;
  const atRun =
    body.min[runAxis] + (body.max[runAxis] - body.min[runAxis]) * along;
  return runAxis === 0 ? [atRun, y, z] : [x, y, atRun];
}

/** A base body's bottom is on the floor; a wall cabinet's is not. */
const FLOOR_STANDING_BELOW_M = 0.05;

/** The move of a cabinet is at least a neighbour's width (400 mm) and the camera is metres away: a body that stays
 *  within a pixel did not move on screen. */
export const MINIMUM_SHIFT_PX = 1;

/** The clock the seeded documents are stamped with: after the fixture's `createdAt`, before any real run. */
const STAMP = "2026-12-01T00:00:00.000Z";

export function positionControl(page: Page, testId: PositionTestId): Locator {
  return page.getByTestId(testId);
}

export type PositionTestId =
  | "position-move-left"
  | "position-move-right"
  | "position-extend-left"
  | "position-extend-right";

/** Every *Poziție* control the panel draws now, whichever of them exist. */
export function positionControls(page: Page): Locator {
  return page
    .getByTestId("position-row")
    .locator('button[data-testid^="position-"]');
}

/** `KITCHEN_L_DESIGN` with `ids` removed the way the editor's *Elimină* removes them: through the domain command, and
 *  then through the same reconciliation the store applies, which is what writes the strips they leave into the document
 *  (`emptyColumns`). Taking the command's `design` alone would save no gap, and a reload would close it again. The seed
 *  is a document with a gap beside `p6`, for *Extinde*. */
export function seededKitchenWithout(ids: readonly string[]): Design {
  const catalog = buildKitchenLBodyCatalog(cabinetDepthMmOf(KITCHEN_L_DESIGN));
  let design: Design = KITCHEN_L_DESIGN;
  for (const id of ids) {
    const removed = removePlacement({
      design,
      catalog,
      target: { kind: "placement", id },
      occurredAt: STAMP,
    });
    if (!removed.ok) {
      throw new Error(`seededKitchenWithout: removing ${id} was refused`);
    }
    design = reconcileSuccessfulCommandResult({
      result: removed,
      catalog,
      previousRecordedColumns: deriveRecordedColumns(
        derivePlacementRecords(design, catalog),
        design,
        toMetres(design.room.widthMm),
      ),
    }).design;
  }
  return design;
}

/** Every placement of `design` on `wall`, in the order the document lists them. Which of them stand on the floor, and
 *  can be tapped on their front, is read from the mounted scene, not assumed here. */
export function idsOnWall(design: Design, wall: DesignWall): string[] {
  const catalog = buildKitchenLBodyCatalog(cabinetDepthMmOf(design));
  return derivePlacementRecords(design, catalog)
    .filter((record) => record.wall === wall)
    .map((record) => record.id);
}

/** `idsOnWall` without the placements whose move toward a corner would jump onto the other wall. A test that measures a
 *  move along its own wall must not select one: the first press would take the body to the other wall, where the tap
 *  for the second press looks for it on this one. */
export function idsWithOrdinaryMovesOnWall(
  design: Design,
  wall: DesignWall,
): string[] {
  return idsOnWall(design, wall).filter(
    (id) =>
      !isJump(verdictOf(design, id, "lower")) &&
      !isJump(verdictOf(design, id, "higher")),
  );
}

function isJump(verdict: MoveVerdict): boolean {
  return verdict.status === "available" && verdict.acrossCorner;
}

export async function openEditor(
  page: Page,
  design: SeededDesign,
): Promise<void> {
  await openSeededDesign(page, design, { locale: "ro" });
  await waitForSettleAfter(page, 0);
}

export async function reloadEditor(page: Page): Promise<void> {
  await page.reload();
  await expect(page.getByTestId("selection-debug")).toBeAttached();
  await waitForSettleAfter(page, 0);
  await expect(page.getByTestId("global-settings-trigger")).toBeEnabled({
    timeout: 60_000,
  });
}

/** The placement's projected centre x, in canvas pixels, through the camera the scene published. */
export async function projectedXOf(page: Page, id: string): Promise<number> {
  const scene = await readScene(page);
  const body = bodyIn(scene.bodies, id);
  return projectToCanvasX(centreOf(body), scene.camera, scene.canvasWidthPx);
}

function bodyIn(
  bodies: readonly SceneBodyBounds[],
  id: string,
): SceneBodyBounds {
  const body = bodies.find((candidate) => candidate.placementId === id);
  if (!body) throw new Error(`the scene mounted no body for ${id}`);
  return body;
}

/** Whether the scene mounted a floor-standing body for `id`: the ids a base-row candidate list can be trusted on. */
export async function isFloorStanding(
  page: Page,
  id: string,
): Promise<boolean> {
  const { bodies } = await readScene(page);
  return bodyIn(bodies, id).min[1] < FLOOR_STANDING_BELOW_M;
}

/**
 * Selects `id` by a real tap on its front face, trying the overview and then each wall's own preset until the scene
 * answers that id. Needs the panel closed: a tap through an open sheet or rail reaches the sheet, and the published
 * projection belongs to the canvas as it was when the camera last settled.
 */
export async function selectByTap(
  page: Page,
  id: string,
  wall: DesignWall,
): Promise<void> {
  const trail: string[] = [];
  if (await trySelectingByTap(page, id, wall, trail)) return;
  throw new Error(
    `no tap on ${id}'s front, at any of the three camera presets, selected it: ${trail.join("; ")}`,
  );
}

async function trySelectingByTap(
  page: Page,
  id: string,
  wall: DesignWall,
  trail: string[] = [],
): Promise<boolean> {
  await closePanelAndAwaitFullCanvas(page);
  // The overview again, last: the scene republishes body bounds only when the camera settles, so after a move made
  // without a camera move the first overview pass aims at where the body was. Coming back to it after a wall preset
  // reads bounds published after the move (seen 2026-12-14, once M19 W2b's taller canvas framed p1 near the edge of
  // wall A's preset, where the pass that used to refresh them found it off screen).
  for (const label of presetsToTapFrom(wall)) {
    await standStillAt(page, label);
    if (await tapFindsIt(page, id, wall, label, trail)) return true;
  }
  return false;
}

/** The overview, the body's own wall, which faces its front, and then the rest: in another wall's view its neighbours
 *  stand in front of it, and a jump to wall B cost fifteen taps on `n0` before that wall's own view was tried. */
function presetsToTapFrom(wall: DesignWall): readonly string[] {
  const [overview, wallA, wallB] = PRESET_LABELS;
  const walls = wall === "A" ? [wallA, wallB] : [wallB, wallA];
  return [overview, ...walls, overview];
}

async function tapFindsIt(
  page: Page,
  id: string,
  wall: DesignWall,
  presetLabel: string,
  trail: string[],
): Promise<boolean> {
  const { bodies } = await readScene(page);
  const body = bodyIn(bodies, id);
  for (const [height, along] of TAP_SPOTS) {
    const where = frontPointAlong(body, wall, height, along);
    const point = await pagePointOf(page, where);
    if (point === undefined) {
      const scene = await readScene(page);
      trail.push(
        `${presetLabel} ${String(height)} m ${String(along)}: off screen (canvas ${String(scene.canvasWidthPx)}x${String(scene.canvasHeightPx)}, ` +
          `x ${projectToCanvasX(where, scene.camera, scene.canvasWidthPx).toFixed(0)}, ` +
          `y ${projectToCanvasY(where, scene.camera, scene.canvasHeightPx).toFixed(0)}, ` +
          `settles ${String(await readSettleCount(page))})`,
      );
      continue;
    }
    await tapScene(page, point);
    trail.push(
      `${presetLabel} ${String(height)} m ${String(along)} at (${point.x.toFixed(0)}, ${point.y.toFixed(0)}): answered "${await selectedId(page)}"`,
    );
    if (await isSelectedWithinAWhile(page, id)) {
      await expect(page.getByTestId("position-row")).toBeVisible();
      return true;
    }
    await closePanelAndAwaitFullCanvas(page);
  }
  return false;
}

/** Puts the camera on `label` and returns only once no further ease lands. `standAt` waits for *a* settle after the
 *  press, and a slow runner can deliver the previous preset's landing after the press was read: the next frame's
 *  matrices are then those of the camera mid-ease, and a body that is in view at the preset projects off the canvas. */
async function standStillAt(page: Page, label: string): Promise<void> {
  await standAt(page, label);
  let previous = -1;
  for (let attempt = 0; attempt < 10; attempt++) {
    const count = await readSettleCount(page);
    if (count === previous) return;
    previous = count;
    await page.waitForTimeout(EASE_QUIET_MS);
  }
  throw new Error(`the camera never stopped settling at ${label}`);
}

/** Longer than a frame, shorter than the 0.7 s ease: a landing that is going to arrive has arrived. */
const EASE_QUIET_MS = 900;

/** A pick lands on a later frame, and a phone's software renderer can be slow to draw it: the answer is awaited, not
 *  read once. Any selection is the tap's answer, since the panel was closed and nothing selected before it, so a tap
 *  that found another body is not waited on; only one that has selected nothing yet is. */
async function isSelectedWithinAWhile(
  page: Page,
  id: string,
): Promise<boolean> {
  try {
    await expect.poll(() => selectedId(page), { timeout: 3000 }).not.toBe("");
  } catch {
    return false;
  }
  return (await selectedId(page)) === id;
}

/** The panel closed and the canvas back at the width the published projection was measured at. On a page just opened the
 *  canvas keeps its default 300 px until the first WebGL frame's freeze ends, so the width waits as long as that may take. */
export async function closePanelAndAwaitFullCanvas(page: Page): Promise<void> {
  if ((await page.getByTestId("editor-panel").count()) > 0) {
    await page.getByTestId("panel-done").click();
  }
  await expect(page.getByTestId("editor-panel")).toHaveCount(0);
  await expect.poll(() => selectedId(page)).toBe("");
  const viewport = page.viewportSize();
  if (!viewport) throw new Error("the page has no viewport");
  await expect
    .poll(async () => (await page.locator("canvas").boundingBox())?.width, {
      timeout: FIRST_FRAME_FREEZE_TIMEOUT_MS,
    })
    .toBe(viewport.width);
}

export async function updatedAtOf(page: Page): Promise<string> {
  return (
    (await page
      .getByTestId("selection-debug")
      .getAttribute("data-updated-at")) ?? ""
  );
}

export async function isRefused(control: Locator): Promise<boolean> {
  return (await control.getAttribute("aria-disabled")) === "true";
}

/** The first of `ids` whose move left and move right are both offered, selected and left selected; `undefined`
 *  with the reason each other candidate was refused for, so a wall with no movable body can say why. */
export async function selectAMovableBody(
  page: Page,
  ids: readonly string[],
  wall: DesignWall,
): Promise<{ readonly id: string | undefined; readonly refusals: string[] }> {
  const refusals: string[] = [];
  for (const id of ids) {
    if (!(await isFloorStanding(page, id))) continue;
    if (!(await trySelectingByTap(page, id, wall))) {
      refusals.push(`${id}: no tap on it selected it`);
      continue;
    }
    const left = positionControl(page, "position-move-left");
    const right = positionControl(page, "position-move-right");
    if (!(await isRefused(left)) && !(await isRefused(right))) {
      return { id, refusals };
    }
    refusals.push(
      `${id}: left ${(await isRefused(left)) ? "refused" : "offered"}, right ${
        (await isRefused(right)) ? "refused" : "offered"
      }`,
    );
  }
  return { id: undefined, refusals };
}

/** Presses a control with the line's own gesture and waits for the document to be saved past `revision`. */
export async function pressAndAwaitSave(
  page: Page,
  design: SeededDesign,
  control: Locator,
  revision: string,
): Promise<string> {
  await control.scrollIntoViewIfNeeded();
  if (await hasTouch(page)) await control.tap();
  else await control.click();
  return waitForFirstSave(page, design, revision);
}

/** A press on a control Playwright would not wait for: `aria-disabled` is "not enabled" to its actionability checks, but
 *  a customer can still press it, and the row must do nothing then. */
export async function pressEvenIfRefused(
  page: Page,
  control: Locator,
): Promise<void> {
  if (await hasTouch(page)) await control.tap({ force: true });
  else await control.click({ force: true });
}

export async function hasTouch(page: Page): Promise<boolean> {
  return page.evaluate(() => navigator.maxTouchPoints > 0);
}

/** One direction, measured: the body's projected x before and after, each read on a fresh load of the page. */
export interface ShiftOnScreen {
  readonly id: string;
  readonly before: number;
  readonly after: number;
  readonly revision: string;
}

/**
 * Moves `id` by the panel's own button for `side` and reports where the body projects before and after. The page must
 * be freshly loaded and is left so: `before` is then in the same canvas regime as `after`, and `after`, read from the
 * reloaded page, is the state the server holds.
 */
export async function moveAndMeasure(
  page: Page,
  design: SeededDesign,
  step: {
    readonly id: string;
    readonly wall: DesignWall;
    readonly side: ScreenSide;
    readonly revision: string;
  },
): Promise<ShiftOnScreen> {
  const before = await projectedXOf(page, step.id);
  await selectByTap(page, step.id, step.wall);
  const revision = await pressAndAwaitSave(
    page,
    design,
    positionControl(page, `position-move-${step.side}`),
    step.revision,
  );
  await reloadEditor(page);
  const after = await projectedXOf(page, step.id);
  return { id: step.id, before, after, revision };
}

/** The panel's one status line, as text. */
export async function noticeText(page: Page): Promise<string> {
  return (await page.getByTestId("panel-notice").textContent()) ?? "";
}

export const COPY = ro.panel.position;
