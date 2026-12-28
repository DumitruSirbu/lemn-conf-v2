// @vitest-environment happy-dom
//
// The draw step a preset's thumbnail and a document's images share (C-10): one synchronous task that points the live
// renderer at a shot, draws it, copies it, and puts the live frame back, whatever happens in between. A renderer that
// records what it was handed and what was visible at each `render` stands in for WebGL, which happy-dom has none of.
import { SELECTION_OUTLINE_NAME } from "@lemnaria/three-adapter";
import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  takeStillShot,
  type SnapshotRig,
  type StillShot,
} from "@/scene/still-shot";

const LIVE_SIZE = { width: 1020, height: 900 };
const LIVE_PIXEL_RATIO = 2;

interface DrawnFrame {
  readonly eye: readonly number[];
  readonly size: { width: number; height: number };
  readonly pixelRatio: number;
  readonly visibleNames: readonly string[];
}

function taggedGroup(name: string, wall: string): THREE.Group {
  const group = new THREE.Group();
  group.name = name;
  Object.assign(group.userData, { wall });
  return group;
}

function buildRig(options?: {
  readonly failOnShot?: boolean;
  /** The 1-based numbers of the `setSize` calls that throw. */
  readonly setSizeThrowsAt?: readonly number[];
}) {
  const scene = new THREE.Scene();
  const solids = new THREE.Group();
  solids.name = "solids";
  const bodyB = taggedGroup("body-b", "B");
  solids.add(taggedGroup("body-a", "A"), bodyB);
  const voids = new THREE.Group();
  voids.name = "voids";
  const outline = new THREE.Group();
  outline.name = SELECTION_OUTLINE_NAME;
  const room = new THREE.Group();
  room.add(solids, voids, outline);
  scene.add(room);

  const camera = new THREE.PerspectiveCamera(45, 1.1, 0.01, 500);
  camera.position.set(3, 2.2, 4);
  camera.lookAt(0, 1, 0);

  const live = { ...LIVE_SIZE, pixelRatio: LIVE_PIXEL_RATIO };
  const drawn: DrawnFrame[] = [];
  // What three's renderer does: the canvas is its size times its pixel ratio, and a change of the ratio resizes it at the
  // size it holds (`setPixelRatio` calls `setSize(width, height, false)`). Every buffer the canvas takes is kept.
  const buffers: { width: number; height: number }[] = [];
  const calls: { name: string; isBodyBVisible: boolean }[] = [];
  const takeBuffer = (): void => {
    buffers.push({
      width: Math.floor(live.width * live.pixelRatio),
      height: Math.floor(live.height * live.pixelRatio),
    });
  };
  const note = (name: string): void => {
    calls.push({ name, isBodyBVisible: bodyB.visible });
  };
  let setSizeCalls = 0;
  const gl = {
    domElement: document.createElement("canvas"),
    getSize: (target: THREE.Vector2) => target.set(live.width, live.height),
    getPixelRatio: () => live.pixelRatio,
    setPixelRatio: (ratio: number) => {
      note("setPixelRatio");
      live.pixelRatio = ratio;
      takeBuffer();
    },
    setSize: (width: number, height: number) => {
      note("setSize");
      setSizeCalls += 1;
      if (options?.setSizeThrowsAt?.includes(setSizeCalls) === true) {
        throw new Error("setSize failed");
      }
      live.width = width;
      live.height = height;
      takeBuffer();
    },
    render: (_scene: THREE.Scene, shotCamera: THREE.Camera) => {
      const visibleNames: string[] = [];
      scene.traverseVisible((object) => {
        if (object.name) visibleNames.push(object.name);
      });
      drawn.push({
        eye: shotCamera.position.toArray(),
        size: { width: live.width, height: live.height },
        pixelRatio: live.pixelRatio,
        visibleNames,
      });
      if (options?.failOnShot === true && drawn.length === 1) {
        throw new Error("the context was lost mid-frame");
      }
    },
  };
  const invalidate = vi.fn();
  const rig = {
    gl: gl as unknown as THREE.WebGLRenderer,
    scene,
    camera,
    room: { shape: "linear", widthMm: 3000, depthMm: 3400, heightMm: 2600 },
    cabinetDepthMm: 600,
    invalidate,
  } satisfies SnapshotRig;
  return { rig, drawn, live, camera, scene, invalidate, buffers, calls };
}

const SHOT_PRESET = {
  id: "wallA",
  position: [1.5, 1.4, 6] as const,
  target: [1.5, 1.3, 0.3] as const,
} as const;

function shotCutting(walls: readonly ("A" | "B" | "C")[]): StillShot {
  return {
    preset: {
      id: SHOT_PRESET.id,
      position: SHOT_PRESET.position,
      target: SHOT_PRESET.target,
    },
    widthPx: 1280,
    heightPx: 960,
    wallsToCut: () => walls,
  };
}

function visibilityOfEveryObject(scene: THREE.Scene): Map<string, boolean> {
  const seen = new Map<string, boolean>();
  scene.traverse((object) => {
    seen.set(object.uuid, object.visible);
  });
  return seen;
}

function stubTwoDimensionalContext(): void {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () =>
      ({
        fillStyle: "",
        fillRect: vi.fn(),
        drawImage: vi.fn(),
      }) as unknown as RenderingContext,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("takeStillShot", () => {
  it("draws the shot's camera at its size and a pixel ratio of 1, with the editing overlays and the cut wall hidden", () => {
    stubTwoDimensionalContext();
    const { rig, drawn } = buildRig();

    takeStillShot(rig, shotCutting(["B"]));

    const shotFrame = drawn[0];
    expect(shotFrame?.eye).toEqual([1.5, 1.4, 6]);
    expect(shotFrame?.size).toEqual({ width: 1280, height: 960 });
    expect(shotFrame?.pixelRatio).toBe(1);
    expect(shotFrame?.visibleNames).toContain("body-a");
    expect(shotFrame?.visibleNames).not.toContain("body-b");
    expect(shotFrame?.visibleNames).not.toContain(SELECTION_OUTLINE_NAME);
    expect(shotFrame?.visibleNames).not.toContain("voids");
  });

  it("answers a copy of the shot's size, not a promise: it is one synchronous task", () => {
    stubTwoDimensionalContext();
    const { rig } = buildRig();

    const copy = takeStillShot(rig, shotCutting([]));

    expect(copy).toBeInstanceOf(HTMLCanvasElement);
    expect([copy.width, copy.height]).toEqual([1280, 960]);
  });

  it("puts the live frame back: size, pixel ratio, camera, cutaway and outlines are what they were", () => {
    stubTwoDimensionalContext();
    const { rig, drawn, live, camera, scene, invalidate } = buildRig();
    const before = {
      visibility: visibilityOfEveryObject(scene),
      eye: camera.position.toArray(),
      matrix: camera.matrixWorld.toArray(),
    };

    takeStillShot(rig, shotCutting(["B"]));

    expect(live).toEqual({ ...LIVE_SIZE, pixelRatio: LIVE_PIXEL_RATIO });
    expect(visibilityOfEveryObject(scene)).toEqual(before.visibility);
    expect(camera.position.toArray()).toEqual(before.eye);
    expect(camera.matrixWorld.toArray()).toEqual(before.matrix);
    expect(drawn.at(-1)?.eye, "the live camera is drawn again").toEqual(
      before.eye,
    );
    expect(drawn.at(-1)?.visibleNames).toContain("body-b");
    expect(invalidate).toHaveBeenCalled();
  });

  it("puts the live frame back when the draw throws, and throws what the draw threw", () => {
    stubTwoDimensionalContext();
    const { rig, live, scene } = buildRig({ failOnShot: true });
    const before = visibilityOfEveryObject(scene);

    expect(() => takeStillShot(rig, shotCutting(["B"]))).toThrow(
      "the context was lost mid-frame",
    );

    expect(live).toEqual({ ...LIVE_SIZE, pixelRatio: LIVE_PIXEL_RATIO });
    expect(visibilityOfEveryObject(scene)).toEqual(before);
  });

  it("is refused for a scene with no stage, before it touches the renderer", () => {
    const { rig, live } = buildRig();
    rig.scene.clear();

    expect(() => takeStillShot(rig, shotCutting([]))).toThrow(
      /cannot be captured/,
    );
    expect(live).toEqual({ ...LIVE_SIZE, pixelRatio: LIVE_PIXEL_RATIO });
  });
});

describe("restoring the live frame", () => {
  it("never gives the canvas a buffer larger than the live one or the shot's: the size goes back before the pixel ratio", () => {
    stubTwoDimensionalContext();
    const { rig, buffers } = buildRig();

    takeStillShot(rig, shotCutting([]));

    const largestAllowed = Math.max(
      LIVE_SIZE.width * LIVE_PIXEL_RATIO * LIVE_SIZE.height * LIVE_PIXEL_RATIO,
      1280 * 960,
    );
    const largestTaken = Math.max(
      ...buffers.map((buffer) => buffer.width * buffer.height),
    );
    expect(largestTaken).toBeLessThanOrEqual(largestAllowed);
    expect(buffers.at(-1)).toEqual({
      width: LIVE_SIZE.width * LIVE_PIXEL_RATIO,
      height: LIVE_SIZE.height * LIVE_PIXEL_RATIO,
    });
  });

  it("puts the size and the pixel ratio back before the cutaway, and the cutaway before the last frame", () => {
    stubTwoDimensionalContext();
    const { rig, calls, drawn } = buildRig();

    takeStillShot(rig, shotCutting(["B"]));

    const restoring = calls.slice(-2);
    expect(restoring.map((call) => call.name)).toEqual([
      "setSize",
      "setPixelRatio",
    ]);
    expect(
      restoring.map((call) => call.isBodyBVisible),
      "wall B is still cut while the size and ratio go back",
    ).toEqual([false, false]);
    expect(drawn.at(-1)?.visibleNames).toContain("body-b");
  });

  it("goes on with the other steps when one throws, and throws that failure", () => {
    stubTwoDimensionalContext();
    const { rig, live, drawn, invalidate } = buildRig({
      setSizeThrowsAt: [2],
    });

    expect(() => takeStillShot(rig, shotCutting(["B"]))).toThrow(
      "setSize failed",
    );

    expect(live.pixelRatio).toBe(LIVE_PIXEL_RATIO);
    expect(drawn.at(-1)?.visibleNames, "wall B is back").toContain("body-b");
    expect(drawn).toHaveLength(2);
    expect(invalidate).toHaveBeenCalled();
  });

  it("throws the draw's own failure when a restore step fails after it", () => {
    stubTwoDimensionalContext();
    const { rig, invalidate } = buildRig({
      failOnShot: true,
      setSizeThrowsAt: [2],
    });

    expect(() => takeStillShot(rig, shotCutting([]))).toThrow(
      "the context was lost mid-frame",
    );

    expect(invalidate).toHaveBeenCalled();
  });
});
