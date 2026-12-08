// Instruments for the canvas handles in a browser (DEVELOPMENT-SPEC §9; mockup `Configurare actiuni dulap.dc.html` B2).
// No assertion lives here: only where the scene projects a point, where a handle stands, how many pixels the dotted
// outline paints, and how many writes the page sent. Every expected position is computed from the document's own frame
// and the camera the scene published, with the wall's axes written out, never read back from the code under test.
import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  cornerDirectionOf,
  derivePlacementRecords,
  type Design,
  type DesignWall,
  type PlacementRecord,
} from "@lemnaria/configurator-domain";
import type { Locator, Page } from "@playwright/test";

import { ro } from "../../support/romanian-content.e2e";
import {
  projectToCanvasX,
  projectToCanvasY,
  readScene,
  readSettleCount,
  standAt,
} from "./mirror-flow";
import {
  CAPTURE_NOISE_FLOOR,
  captureCanvasOnly,
  countChangedPixels,
  type CapturedPatch,
} from "./pixels";

export type DomainSide = "lower" | "higher";

export interface PagePoint {
  readonly x: number;
  readonly y: number;
}

/** The scene's own words for a camera preset, found by the message leaf and never by the Romanian they say today. */
export const THREE_PRESET_LABELS = [
  ro.configure.cameraPresets.overview,
  ro.configure.cameraPresets.wallA,
  ro.configure.cameraPresets.wallB,
] as const;

const HANDLE_SELECTOR =
  '[data-testid="canvas-handle-move"], [data-testid="canvas-handle-extend"]';
const WIDTH_TAG_TESTID = "canvas-handle-width";

export function moveHandle(page: Page, side: DomainSide): Locator {
  return page.locator(
    `[data-testid="canvas-handle-move"][data-side="${side}"]`,
  );
}

export function extendHandle(page: Page, side: DomainSide): Locator {
  return page.locator(
    `[data-testid="canvas-handle-extend"][data-side="${side}"]`,
  );
}

export function everyHandle(page: Page): Locator {
  return page.locator(HANDLE_SELECTOR);
}

export function handleLayer(page: Page): Locator {
  return page.getByTestId("canvas-handles");
}

export function widthTag(page: Page): Locator {
  return page.getByTestId(WIDTH_TAG_TESTID);
}

export async function pageBoxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("the element has no box on the page");
  return box;
}

export async function centreOf(locator: Locator): Promise<PagePoint> {
  const box = await pageBoxOf(locator);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** A handle follows the camera frame by frame; this returns its centre once two reads 150 ms apart agree. */
export async function settledCentreOf(locator: Locator): Promise<PagePoint> {
  const page = locator.page();
  let previous = await centreOf(locator);
  for (let attempt = 0; attempt < 20; attempt++) {
    await page.waitForTimeout(150);
    const next = await centreOf(locator);
    if (Math.hypot(next.x - previous.x, next.y - previous.y) < 0.5) return next;
    previous = next;
  }
  throw new Error("the handle never stopped moving");
}

/** The camera at a preset, with the ease landed and no further one coming: `standAt` waits for *a* settle, and a slow
 *  runner can deliver the previous preset's landing after it, so the counter must hold still for a quiet period. */
export async function standStillAt(page: Page, label: string): Promise<void> {
  await standAt(page, label);
  let previous = -1;
  for (let attempt = 0; attempt < 10; attempt++) {
    const count = await readSettleCount(page);
    if (count === previous) return;
    previous = count;
    await page.waitForTimeout(QUIET_MS);
  }
  throw new Error(`the camera never stopped settling at ${label}`);
}

const QUIET_MS = 900;

/**
 * `standStillAt`, from a camera the scene has certainly republished at the canvas's present width. The readout
 * (`selection-debug`) publishes the matrices only when an ease lands, and opening the rail narrows the canvas without
 * one: a reading taken at the preset already pressed is the full-width camera's, and projecting through it with the
 * narrowed canvas's width puts every point tens of pixels off (measured: 21, 27 and 129 px). Pressing another preset
 * first guarantees the settle.
 */
export async function standFreshlyAt(page: Page, label: string): Promise<void> {
  const other = THREE_PRESET_LABELS.find((candidate) => candidate !== label);
  if (other === undefined) throw new Error("no second preset to leave from");
  await standStillAt(page, other);
  await standStillAt(page, label);
}

/** The element a pointer at `point` would land on, as the nearest test id it sits inside. */
export async function whatIsAt(page: Page, point: PagePoint): Promise<string> {
  return page.evaluate(({ x, y }) => {
    const element = document.elementFromPoint(x, y);
    return (
      element?.closest("[data-testid]")?.getAttribute("data-testid") ??
      element?.tagName ??
      ""
    );
  }, point);
}

// ---- Where a frame's edge projects -------------------------------------------------------------------------------

export function recordsOf(design: Design): PlacementRecord[] {
  return derivePlacementRecords(
    design,
    buildKitchenLBodyCatalog(cabinetDepthMmOf(design)),
  );
}

export function recordIn(
  records: readonly PlacementRecord[],
  id: string,
): PlacementRecord {
  const found = records.find((record) => record.id === id);
  if (!found) throw new Error(`the document holds no placement ${id}`);
  return found;
}

/** What a point on a wall's front plane needs of a body or an opening: the wall it stands on and where its frame
 *  stands. A placement record and a void's frame both satisfy it. */
export interface FrameAnchor {
  readonly wall: DesignWall;
  readonly frame: {
    readonly x: number;
    readonly z: number;
    readonly d: number;
  };
}

export function alongOf(record: FrameAnchor): number {
  return record.wall === "A" ? record.frame.x : record.frame.z;
}

/** A point of a wall at `alongM`, at height `yM`, `depthM` out from the wall plane, in the room's own metres and then
 *  reflected as a right-hand room is. The wall's axes are written out: A runs along +x and faces +z, B along +z and
 *  faces +x, C along +z and faces -x; a right-hand room is the left-hand one reflected in x = 0. */
export function worldPointOnWall(input: {
  readonly design: Design;
  readonly record: FrameAnchor;
  readonly alongM: number;
  readonly yM: number;
  readonly depthM: number;
}): readonly [number, number, number] {
  const { design, record, alongM, yM, depthM } = input;
  const mirror = cornerDirectionOf(design.room) === "right" ? -1 : 1;
  const { frame, wall } = record;
  // The wall plane is the frame's back face: A's at z = 0 (front +z), B's at x = 0 (front +x), C's at x = W (front -x).
  const wallPlane =
    wall === "A"
      ? frame.z - frame.d / 2
      : frame.x + (wall === "B" ? -1 : 1) * (frame.d / 2);
  const outwards = wall === "C" ? -1 : 1;
  const fixed = wallPlane + outwards * depthM;
  return wall === "A"
    ? [mirror * alongM, yM, fixed]
    : [mirror * fixed, yM, alongM];
}

/** Where `world` lands on the page through the camera the scene last published (so the camera must have settled with
 *  the canvas at the width it has now). */
export async function pagePointOfWorld(
  page: Page,
  world: readonly [number, number, number],
): Promise<PagePoint & { readonly isOnCanvas: boolean }> {
  const scene = await readScene(page);
  const x = projectToCanvasX(world, scene.camera, scene.canvasWidthPx);
  const y = projectToCanvasY(world, scene.camera, scene.canvasHeightPx);
  return {
    x: scene.canvasBox.x + x,
    y: scene.canvasBox.y + y,
    isOnCanvas:
      x >= 0 && x <= scene.canvasWidthPx && y >= 0 && y <= scene.canvasHeightPx,
  };
}

// ---- What the dotted outline paints -------------------------------------------------------------------------------

/**
 * The whole scene as the canvas drew it, with every DOM overlay transparent (the handles, the width tag, whatever
 * stands over the canvas). The preview is told from the selection by difference: both are in the captures being
 * compared, so the selection, whatever it is painted, cancels, and no colour is named anywhere.
 */
export async function captureTheScene(page: Page): Promise<CapturedPatch> {
  const canvas = await pageBoxOf(page.locator("canvas"));
  return captureCanvasOnly(page, canvas);
}

/** How many pixels of the scene differ from `quiet`, a capture of the same canvas at the same camera taken earlier. */
export async function pixelsChangedSince(
  page: Page,
  quiet: CapturedPatch,
): Promise<number> {
  return countChangedPixels(
    page,
    quiet,
    await captureTheScene(page),
    CAPTURE_NOISE_FLOOR,
  );
}

/** How many pixels differ between two captures of the scene, with the preview's noise floor. */
export async function pixelsChangedBetween(
  page: Page,
  before: CapturedPatch,
  after: CapturedPatch,
): Promise<number> {
  return countChangedPixels(page, before, after, CAPTURE_NOISE_FLOOR);
}

// ---- What the page wrote -----------------------------------------------------------------------------------------

export interface WriteCounter {
  readonly count: () => number;
  readonly stop: () => void;
}

/** Counts the design writes (`PUT` or `PATCH` to `/api/designs/…`) the page sends from now on. */
export function countDesignWrites(page: Page): WriteCounter {
  let writes = 0;
  const onRequest = (request: { method: () => string; url: () => string }) => {
    const isWrite = request.method() === "PUT" || request.method() === "PATCH";
    if (isWrite && new URL(request.url()).pathname.startsWith("/api/designs/"))
      writes += 1;
  };
  page.on("request", onRequest);
  return { count: () => writes, stop: () => page.off("request", onRequest) };
}

export interface StoredPlacement {
  readonly id: string;
  readonly wall: string;
  readonly alongMm: number;
}

/** The document the server holds, read through the page's own credentials. */
export async function storedPlacements(
  page: Page,
  designId: string,
): Promise<StoredPlacement[]> {
  return page.evaluate(async (id) => {
    const response = await fetch(`/api/designs/${id}`, {
      credentials: "same-origin",
    });
    if (!response.ok)
      throw new Error(`GET /api/designs/${id}: ${String(response.status)}`);
    const payload = (await response.json()) as {
      design: { placements: StoredPlacement[] };
    };
    return payload.design.placements.map(
      ({ id: placementId, wall, alongMm }) => ({
        id: placementId,
        wall,
        alongMm,
      }),
    );
  }, designId);
}

export async function settleCounterOf(page: Page): Promise<string> {
  return (
    (await page
      .getByTestId("selection-debug")
      .getAttribute("data-scene-settle-count")) ?? ""
  );
}

export async function publishedCameraOf(page: Page): Promise<string> {
  return (
    (await page
      .getByTestId("selection-debug")
      .getAttribute("data-scene-camera")) ?? ""
  );
}
