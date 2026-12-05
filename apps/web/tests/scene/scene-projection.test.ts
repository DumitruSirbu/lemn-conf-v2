// How a point of the room lands on the canvas, and how the handles are told the answer went stale. The camera is a real
// `PerspectiveCamera` and the room a real group; the expected pixels are projected here from the world point written
// out as a literal, so the room's own mirror (ADR 0129 D4) is checked and not re-derived.
import { applyCornerDirection } from "@lemnaria/three-adapter";
import * as THREE from "three";
import { afterEach, describe, expect, it } from "vitest";

import {
  notifySceneViewMoved,
  registerSceneView,
  useSceneProjection,
} from "@/scene/scene-projection-registry";
import { projectionOf } from "@/scene/scene-projection";

interface FakeCanvas {
  clientWidth: number;
  clientHeight: number;
}

function stand(): {
  readonly camera: THREE.PerspectiveCamera;
  readonly room: THREE.Group;
  readonly canvas: FakeCanvas;
} {
  const camera = new THREE.PerspectiveCamera(35, 1440 / 900, 0.01, 500);
  camera.position.set(4.3, 3, 5.3);
  camera.lookAt(1.6, 1.35, 0.85);
  return {
    camera,
    room: new THREE.Group(),
    canvas: { clientWidth: 1440, clientHeight: 900 },
  };
}

function project(
  input: ReturnType<typeof stand>,
  point: readonly [number, number, number],
) {
  return projectionOf({
    camera: input.camera,
    room: input.room,
    canvas: input.canvas as unknown as HTMLElement,
  }).project({ x: point[0], y: point[1], z: point[2] });
}

function pixelOfWorld(
  camera: THREE.Camera,
  point: readonly [number, number, number],
) {
  camera.updateMatrixWorld();
  const projected = new THREE.Vector3(...point).project(camera);
  return {
    xPx: ((projected.x + 1) / 2) * 1440,
    yPx: ((1 - projected.y) / 2) * 900,
  };
}

describe("projecting a point of the room", () => {
  it("lands where the camera puts the same world point, from the canvas's top-left", () => {
    const scene = stand();

    const landed = project(scene, [1.0, 0.9, 0.5]);

    const expected = pixelOfWorld(scene.camera, [1.0, 0.9, 0.5]);
    expect(landed.xPx).toBeCloseTo(expected.xPx, 6);
    expect(landed.yPx).toBeCloseTo(expected.yPx, 6);
    expect(landed.isOnCanvas).toBe(true);
  });

  it("carries a point through the room's mirror and does not reflect it again", () => {
    const scene = stand();
    applyCornerDirection(scene.room, "right");

    const landed = project(scene, [1.0, 0.9, 0.5]);

    // A right-hand room mirrors x about the origin: room point x = 1 stands at world x = -1.
    const expected = pixelOfWorld(scene.camera, [-1.0, 0.9, 0.5]);
    expect(landed.xPx).toBeCloseTo(expected.xPx, 6);
    expect(landed.yPx).toBeCloseTo(expected.yPx, 6);
  });

  it("is off the canvas for a point behind the camera and for one beyond its edge", () => {
    const scene = stand();
    // Twice the eye minus the look-at point: straight behind the camera. A perspective divide mirrors it through the
    // centre, so its x and y fall inside the canvas and only the depth says it is not in front.
    const straightBehind: [number, number, number] = [7, 4.65, 9.75];
    const mirrored = pixelOfWorld(scene.camera, straightBehind);
    expect(mirrored.xPx).toBeGreaterThan(0);
    expect(mirrored.xPx).toBeLessThan(1440);
    expect(mirrored.yPx).toBeGreaterThan(0);
    expect(mirrored.yPx).toBeLessThan(900);

    expect(project(scene, straightBehind).isOnCanvas).toBe(false);
    expect(project(scene, [9, 3, 12]).isOnCanvas).toBe(false);
    expect(project(scene, [30, 0.9, -20]).isOnCanvas).toBe(false);
  });
});

describe("telling the handles that the projection went stale", () => {
  afterEach(() => {
    useSceneProjection.setState({ project: null, viewRevision: 0 });
  });

  it("bumps the revision when the camera moves and not when nothing did", () => {
    const scene = stand();
    const unregister = registerSceneView(
      projectionOf({
        camera: scene.camera,
        room: scene.room,
        canvas: scene.canvas as unknown as HTMLElement,
      }),
    );
    const afterRegistering = useSceneProjection.getState().viewRevision;

    notifySceneViewMoved();
    notifySceneViewMoved();
    expect(useSceneProjection.getState().viewRevision).toBe(afterRegistering);

    scene.camera.position.x += 0.5;
    notifySceneViewMoved();
    expect(useSceneProjection.getState().viewRevision).toBe(
      afterRegistering + 1,
    );
    unregister();
  });

  it("bumps it for a resize and for the room's mirror flipping", () => {
    const scene = stand();
    const unregister = registerSceneView(
      projectionOf({
        camera: scene.camera,
        room: scene.room,
        canvas: scene.canvas as unknown as HTMLElement,
      }),
    );
    const start = useSceneProjection.getState().viewRevision;

    scene.canvas.clientWidth = 1000;
    notifySceneViewMoved();
    applyCornerDirection(scene.room, "right");
    notifySceneViewMoved();

    expect(useSceneProjection.getState().viewRevision).toBe(start + 2);
    unregister();
  });

  it("offers no projection once the stage has gone", () => {
    const scene = stand();
    const unregister = registerSceneView(
      projectionOf({
        camera: scene.camera,
        room: scene.room,
        canvas: scene.canvas as unknown as HTMLElement,
      }),
    );
    expect(useSceneProjection.getState().project).not.toBeNull();

    unregister();

    expect(useSceneProjection.getState().project).toBeNull();
  });
});
