// The images of a kitchen's PDF (M21 W7 §3.3, acceptance criteria C-9 to C-11): the fitted overview, then the fitted view
// of each wall the room has, drawn one at a time from the mounted view-only canvas and encoded as JPEG. A view that
// cannot be made well is left out, never printed blank, and a failure never rejects: the document is still made.
import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  derivePlacementRecords,
  type Design,
  type DesignRoom,
  type DesignWall,
  type PlacementRecord,
} from "@lemnaria/configurator-domain";
import {
  cameraPresetsForRoom,
  cutawayWallsForShot,
  overviewFittedToFrame,
  wallViewFittedToFrame,
  type CameraPresetId,
  type WallViewId,
} from "@lemnaria/three-adapter";

import { isBlankFrame } from "@/scene/blank-frame";
import {
  currentDocumentSnapshotter,
  waitForReadySnapshotter,
  type DocumentSnapshotter,
} from "@/scene/document-capture-registry";
import type { StillShot } from "@/scene/still-shot";
import { useConfiguratorStore } from "@/store/configurator-store";

/** Every image is drawn at this size, at a pixel ratio of 1 (C-11's memory bound: one 1280 by 960 copy). */
export const DOCUMENT_IMAGE_WIDTH_PX = 1280;
export const DOCUMENT_IMAGE_HEIGHT_PX = 960;

/** A first encoding at this quality, and a second, once, if it is over the budget. */
const JPEG_QUALITIES: readonly number[] = [0.85, 0.7];
/** The most one image may weigh; over it after the second quality, the image is left out. */
export const MAX_DOCUMENT_IMAGE_BYTES = 600_000;
const JPEG_TYPE = "image/jpeg";

/** How long the scene has to settle, and an encoder has to answer, before the image is left out. */
export const DOCUMENT_CAPTURE_TIMEOUT_MS = 5_000;

export interface DocumentImage {
  readonly view: CameraPresetId;
  readonly contentType: typeof JPEG_TYPE;
  readonly widthPx: number;
  readonly heightPx: number;
  /** Plain bytes, never a data URL: the writer takes them as they are. */
  readonly bytes: Uint8Array;
}

export interface DocumentImages {
  /** The views the room has, in order: overview, then wall A, B and C as it has them. Whether or not each was made. */
  readonly requested: readonly CameraPresetId[];
  /** The ones that were made, in that order. */
  readonly images: readonly DocumentImage[];
}

export interface CaptureDocumentImagesInput {
  /** The design as the caller read it once, which the document's own rows are made from. The images are of this
   *  design or of none: if the live scene's design stops being it, the views not yet drawn are left out. */
  readonly design: Design;
  /** Ends the wait and the loop early, as a page that is left does. */
  readonly signal?: AbortSignal | undefined;
}

/**
 * Draws the document's images from the mounted capturable canvas. Never rejects. With no canvas mounted it answers at
 * once with no image; with one that has not settled it waits `DOCUMENT_CAPTURE_TIMEOUT_MS` for it. The views are drawn
 * and encoded sequentially, and a view that fails (a lost context, a throw, an encoder that answers null, a frame in
 * which nothing is drawn) is left out while the next is tried.
 */
export async function captureDocumentImages(
  input: CaptureDocumentImagesInput,
): Promise<DocumentImages> {
  const { design, signal } = input;
  const requested = viewIdsOf(design.room);
  const images: DocumentImage[] = [];
  try {
    const snapshotter = await waitForReadySnapshotter({
      timeoutMs: DOCUMENT_CAPTURE_TIMEOUT_MS,
      signal,
    });
    if (snapshotter !== null) {
      await captureEach({ design, snapshotter, signal, images });
    }
  } catch {
    // What was made stands; whatever failed outside a single view is one more reason to leave the rest out.
  }
  return { requested, images };
}

function viewIdsOf(room: DesignRoom): readonly CameraPresetId[] {
  return cameraPresetsForRoom(room).map((preset) => preset.id);
}

interface CaptureRun {
  readonly design: Design;
  readonly snapshotter: DocumentSnapshotter;
  readonly signal: AbortSignal | undefined;
  readonly images: DocumentImage[];
}

async function captureEach(run: CaptureRun): Promise<void> {
  const kitchen = kitchenOf(run.design);
  for (const view of viewIdsOf(kitchen.room)) {
    if (!isStillTheSameKitchen(run)) return;
    const image = await captureOne(run.snapshotter, view, kitchen);
    if (image !== null) run.images.push(image);
  }
}

/** What every view of one document shares, read once: the room, the depth its cabinets are at, and the records. */
interface Kitchen {
  readonly room: DesignRoom;
  readonly cabinetDepthMm: number;
  readonly records: readonly PlacementRecord[];
}

function kitchenOf(design: Design): Kitchen {
  const cabinetDepthMm = cabinetDepthMmOf(design);
  return {
    room: design.room,
    cabinetDepthMm,
    records: derivePlacementRecords(
      design,
      buildKitchenLBodyCatalog(cabinetDepthMm),
    ),
  };
}

/** The scene is the one the loop started on, and the store still holds the design this document is of. */
function isStillTheSameKitchen(run: CaptureRun): boolean {
  return (
    run.signal?.aborted !== true &&
    currentDocumentSnapshotter() === run.snapshotter &&
    useConfiguratorStore.getState().design === run.design
  );
}

async function captureOne(
  snapshotter: DocumentSnapshotter,
  view: CameraPresetId,
  kitchen: Kitchen,
): Promise<DocumentImage | null> {
  let frame: HTMLCanvasElement | null = null;
  try {
    if (snapshotter.isContextLost()) return null;
    frame = snapshotter.draw(stillShotOf(view, kitchen));
    if (isBlankFrame(frame)) return null;
    const bytes = await encodeWithinBudget(frame);
    return bytes === null
      ? null
      : {
          view,
          contentType: JPEG_TYPE,
          widthPx: DOCUMENT_IMAGE_WIDTH_PX,
          heightPx: DOCUMENT_IMAGE_HEIGHT_PX,
          bytes,
        };
  } catch {
    return null;
  } finally {
    if (frame !== null) releaseCanvas(frame);
  }
}

function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

function stillShotOf(view: CameraPresetId, kitchen: Kitchen): StillShot {
  const { room, cabinetDepthMm, records } = kitchen;
  const aspect = DOCUMENT_IMAGE_WIDTH_PX / DOCUMENT_IMAGE_HEIGHT_PX;
  const ownWall = wallOfView(view);
  return {
    preset:
      view === "overview"
        ? overviewFittedToFrame(room, aspect)
        : wallViewFittedToFrame({ id: view, room, records, aspect }),
    widthPx: DOCUMENT_IMAGE_WIDTH_PX,
    heightPx: DOCUMENT_IMAGE_HEIGHT_PX,
    wallsToCut: (eye) =>
      cutawayWallsForShot({ eye, room, cabinetDepthMm, ownWall }),
  };
}

function wallOfView(view: CameraPresetId): DesignWall | undefined {
  const walls: Readonly<Record<WallViewId, DesignWall>> = {
    wallA: "A",
    wallB: "B",
    wallC: "C",
  };
  return view === "overview" ? undefined : walls[view];
}

async function encodeWithinBudget(
  frame: HTMLCanvasElement,
): Promise<Uint8Array | null> {
  for (const quality of JPEG_QUALITIES) {
    const blob = await encodeJpeg(frame, quality);
    if (blob === null || blob.type !== JPEG_TYPE) return null;
    if (blob.size <= MAX_DOCUMENT_IMAGE_BYTES) {
      return new Uint8Array(await blob.arrayBuffer());
    }
  }
  return null;
}

/** The encoded blob, or `null` when the encoder answers none or does not answer in time. */
function encodeJpeg(
  frame: HTMLCanvasElement,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      resolve(null);
    }, DOCUMENT_CAPTURE_TIMEOUT_MS);
    const answer = (blob: Blob | null): void => {
      clearTimeout(timer);
      resolve(blob);
    };
    try {
      frame.toBlob(answer, JPEG_TYPE, quality);
    } catch {
      answer(null);
    }
  });
}
