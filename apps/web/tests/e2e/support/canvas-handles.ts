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
import { countPixels } from "./pixels";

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

export function alongOf(record: PlacementRecord): number {
  return record.wall === "A" ? record.frame.x : record.frame.z;
}

/** A point of a wall at `alongM`, at height `yM`, `depthM` out from the wall plane, in the room's own metres and then
 *  reflected as a right-hand room is. The wall's axes are written out: A runs along +x and faces +z, B along +z and
 *  faces +x, C along +z and faces -x; a right-hand room is the left-hand one reflected in x = 0. */
export function worldPointOnWall(input: {
  readonly design: Design;
  readonly record: PlacementRecord;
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

/** The outline's amber (`PREVIEW_OUTLINE_COLOR`, 0xd97706), written out so a changed colour fails here. */
const OUTLINE_AMBER: readonly [number, number, number] = [217, 119, 6];
const AMBER_TOLERANCE = 45;

/** How many pixels of the canvas are the outline's amber, with the handles made see-through for the capture: they are
 *  hit-testable still (the pointer stays on its handle) but their own amber border is not counted. */
export async function amberPixelsOnCanvas(page: Page): Promise<number> {
  const clip = await pageBoxOf(page.locator("canvas"));
  await setHandlesSeeThrough(page, true);
  try {
    return await countPixels(page, clip, {
      kind: "near",
      color: OUTLINE_AMBER,
      tolerance: AMBER_TOLERANCE,
    });
  } finally {
    await setHandlesSeeThrough(page, false);
  }
}

/** The selection outline's red (`SELECTION_HIGHLIGHT_COLOR`, 0xff2d2d), written out so a changed colour fails here. */
const SELECTION_RED: readonly [number, number, number] = [255, 45, 45];
const SELECTION_RED_TOLERANCE = 70;

/** How many pixels of the selection outline's red lie in a `widthPx` by `heightPx` window centred on `centre`, with the
 *  handles see-through so their own box does not hide the line. */
export async function selectionRedPixelsAround(
  page: Page,
  centre: PagePoint,
  window: { readonly widthPx: number; readonly heightPx: number },
): Promise<number> {
  await setHandlesSeeThrough(page, true);
  try {
    return await countPixels(
      page,
      {
        x: Math.round(centre.x - window.widthPx / 2),
        y: Math.round(centre.y - window.heightPx / 2),
        width: window.widthPx,
        height: window.heightPx,
      },
      {
        kind: "near",
        color: SELECTION_RED,
        tolerance: SELECTION_RED_TOLERANCE,
      },
    );
  } finally {
    await setHandlesSeeThrough(page, false);
  }
}

async function setHandlesSeeThrough(
  page: Page,
  isSeeThrough: boolean,
): Promise<void> {
  await page.evaluate(
    ({ selector, tagTestId, hide }) => {
      const opacity = hide ? "0" : "";
      for (const element of document.querySelectorAll<HTMLElement>(selector))
        element.style.opacity = opacity;
      for (const element of document.querySelectorAll<HTMLElement>(
        `[data-testid="${tagTestId}"]`,
      ))
        element.style.opacity = opacity;
    },
    {
      selector: HANDLE_SELECTOR,
      tagTestId: WIDTH_TAG_TESTID,
      hide: isSeeThrough,
    },
  );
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
