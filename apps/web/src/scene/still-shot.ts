import type { DesignRoom, DesignWall } from "@lemnaria/configurator-domain";
import {
  applyCutaway,
  CAMERA_FIELD_OF_VIEW_DEGREES,
  cutawayWallsFor,
  PREVIEW_OUTLINE_NAME,
  SELECTION_OUTLINE_NAME,
  STAGE_BACKGROUND,
  type CameraPreset,
  type Vector3Tuple,
} from "@lemnaria/three-adapter";
import * as THREE from "three";

import { SceneCaptureUnavailableError } from "./capture-scene-image";

/** The names the adapter gives the roots it mounts bodies and voids on, and the overlays it draws over them
 *  (`kitchen-stage.tsx`, `selection-outline.ts`, `overflow-mark.ts`). The selection's and the preview's are read from
 *  the adapter; the overflow mark's is still copied (backlog 271). */
const SOLIDS_ROOT_NAME = "solids";
const VOIDS_ROOT_NAME = "voids";
const OVERLAY_NAMES: readonly string[] = [
  SELECTION_OUTLINE_NAME,
  "overflow_mark",
  PREVIEW_OUTLINE_NAME,
];

/** The live scene a still is drawn from. `room` and `cabinetDepthMm` are the live scene's, read to put its own cutaway
 *  back afterwards. */
export interface SnapshotRig {
  readonly gl: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.Camera;
  readonly room: DesignRoom;
  readonly cabinetDepthMm: number;
  readonly invalidate: () => void;
}

/** One still: where the camera stands, the size it is drawn at, and which walls to hide from where it stands. Each kind
 *  of still owns its cutaway rule, so the preset's thumbnail and a document's image do not share one. */
export interface StillShot {
  readonly preset: CameraPreset;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly wallsToCut: (eye: Vector3Tuple) => readonly DesignWall[];
}

interface SceneRoots {
  readonly solids: THREE.Object3D;
  readonly voids: THREE.Object3D;
}

/**
 * One frame at `shot`'s camera and size, copied onto a canvas of its own. It all happens in one task, with nothing
 * awaited: the live canvas is resized, drawn and read, then put back and drawn again before the browser can paint, so
 * the customer sees no change. The renderer keeps its drawing buffer (`RENDERER_PARAMETERS`), which is what makes the
 * read possible after the draw; the output goes through the same tone mapping and colour space as the editor's own
 * frame, which a render target would not. Whatever happens, the live frame's size, pixel ratio, cutaway and outlines
 * are put back.
 */
export function takeStillShot(
  rig: SnapshotRig,
  shot: StillShot,
): HTMLCanvasElement {
  const roots = rootsOf(rig.scene);
  const liveWalls = cutawayWallsFor(
    eyeOf(rig.camera),
    rig.room,
    rig.cabinetDepthMm,
  );
  const liveFrame = frameOf(rig.gl);
  let still: HTMLCanvasElement;
  try {
    still = drawShot({ rig, roots, shot });
  } catch (error) {
    restoreLiveFrame({ rig, roots, liveFrame, liveWalls });
    throw error;
  }
  const [firstFailure] = restoreLiveFrame({ rig, roots, liveFrame, liveWalls });
  if (firstFailure !== undefined) {
    releaseCanvas(still);
    throw firstFailure;
  }
  return still;
}

interface LiveFrame {
  readonly pixelRatio: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Puts the live frame back, every step whatever the one before it did, and answers what failed (never throws, so it
 * cannot hide the error of the draw it follows). The size goes back **before** the pixel ratio: three's
 * `setPixelRatio` resizes the canvas at the size it holds, which is still the shot's, so the other order allocates the
 * shot's 1280 by 960 at the live ratio (2560 by 1920 at 2) for one frame, per shot. The cutaway follows, so the frame
 * drawn last is the customer's own.
 */
function restoreLiveFrame(input: {
  readonly rig: SnapshotRig;
  readonly roots: SceneRoots;
  readonly liveFrame: LiveFrame;
  readonly liveWalls: readonly DesignWall[];
}): readonly Error[] {
  const { rig, roots, liveFrame, liveWalls } = input;
  const steps: readonly (() => void)[] = [
    () => {
      rig.gl.setSize(liveFrame.width, liveFrame.height, false);
    },
    () => {
      rig.gl.setPixelRatio(liveFrame.pixelRatio);
    },
    () => {
      applyCutaway(roots.solids, roots.voids, liveWalls);
    },
    () => {
      rig.gl.render(rig.scene, rig.camera);
    },
    () => {
      rig.invalidate();
    },
  ];
  return steps.flatMap((step) => {
    try {
      step();
      return [];
    } catch (error) {
      return [error instanceof Error ? error : new Error(String(error))];
    }
  });
}

function drawShot(input: {
  readonly rig: SnapshotRig;
  readonly roots: SceneRoots;
  readonly shot: StillShot;
}): HTMLCanvasElement {
  const { rig, roots, shot } = input;
  const shotCamera = cameraFor(rig, shot);
  // A cut wall follows the eye, and the eye of this frame is not the customer's.
  applyCutaway(roots.solids, roots.voids, shot.wallsToCut(eyeOf(shotCamera)));
  const hidden = hideOutlines(rig.scene, roots.voids);
  try {
    rig.gl.setPixelRatio(1);
    rig.gl.setSize(shot.widthPx, shot.heightPx, false);
    rig.gl.render(rig.scene, shotCamera);
    return copyOnBackground(rig.gl.domElement, shot);
  } finally {
    for (const object of hidden) object.visible = true;
  }
}

function rootsOf(scene: THREE.Scene): SceneRoots {
  const solids = scene.getObjectByName(SOLIDS_ROOT_NAME);
  const voids = scene.getObjectByName(VOIDS_ROOT_NAME);
  if (!solids || !voids) throw new SceneCaptureUnavailableError("no stage");
  return { solids, voids };
}

/** A camera of the editor's own lens and clip planes, standing where the shot says. */
function cameraFor(rig: SnapshotRig, shot: StillShot): THREE.PerspectiveCamera {
  const live = rig.camera as THREE.PerspectiveCamera;
  const camera = new THREE.PerspectiveCamera(
    CAMERA_FIELD_OF_VIEW_DEGREES,
    shot.widthPx / shot.heightPx,
    live.near,
    live.far,
  );
  camera.position.set(...shot.preset.position);
  camera.lookAt(...shot.preset.target);
  camera.updateMatrixWorld();
  return camera;
}

/** The void outlines (the whole root), the selection outline and the overflow marks: drawn for editing, not part of the
 *  kitchen. Returns what was hidden so only that is shown again. */
function hideOutlines(
  scene: THREE.Scene,
  voids: THREE.Object3D,
): readonly THREE.Object3D[] {
  const outlines: THREE.Object3D[] = [];
  scene.traverseVisible((object) => {
    if (object === voids || OVERLAY_NAMES.includes(object.name)) {
      outlines.push(object);
    }
  });
  for (const outline of outlines) outline.visible = false;
  return outlines;
}

function copyOnBackground(
  source: HTMLCanvasElement,
  size: Pick<StillShot, "widthPx" | "heightPx">,
): HTMLCanvasElement {
  const copy = document.createElement("canvas");
  copy.width = size.widthPx;
  copy.height = size.heightPx;
  try {
    paintOnBackground(copy, source);
  } catch (error) {
    releaseCanvas(copy);
    throw error;
  }
  return copy;
}

function paintOnBackground(copy: HTMLCanvasElement, source: HTMLCanvasElement) {
  const context = copy.getContext("2d");
  if (context === null) throw new SceneCaptureUnavailableError("no 2d context");
  // The renderer is transparent over the page's colour, and a JPEG has no transparency.
  context.fillStyle = STAGE_BACKGROUND;
  context.fillRect(0, 0, copy.width, copy.height);
  context.drawImage(source, 0, 0);
}

/** A canvas nobody will read again gives its buffer back at once, not when the collector gets to it. */
export function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

function frameOf(gl: THREE.WebGLRenderer): LiveFrame {
  const size = gl.getSize(new THREE.Vector2());
  return { pixelRatio: gl.getPixelRatio(), width: size.x, height: size.y };
}

/** Where a camera stands, as the adapter's cutaway reads it. */
export function eyeOf(camera: THREE.Camera): Vector3Tuple {
  return [camera.position.x, camera.position.y, camera.position.z];
}
