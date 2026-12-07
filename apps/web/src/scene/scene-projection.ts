import * as THREE from "three";

import type { ProjectedScene } from "./scene-projection-registry";

export interface SceneProjectionInput {
  readonly camera: THREE.Camera;
  readonly canvas: HTMLElement;
  readonly room: THREE.Object3D;
}

/**
 * How a point of the room lands on the canvas, in CSS pixels from its top-left, and a fingerprint of what the answer
 * depends on (the camera, the room's transform, the canvas's box).
 *
 * The room carries the corner direction's mirror and the seat's offset (ADR 0129 D4), so a point is carried to the
 * world by the room itself and is never reflected here.
 */
export function projectionOf({
  camera,
  canvas,
  room,
}: SceneProjectionInput): ProjectedScene {
  const scratch = new THREE.Vector3();
  return {
    project: (point) => {
      refreshMatrices(camera, room);
      scratch.set(point.x, point.y, point.z);
      room.localToWorld(scratch);
      scratch.project(camera);
      return {
        xPx: ((scratch.x + 1) / 2) * canvas.clientWidth,
        yPx: ((1 - scratch.y) / 2) * canvas.clientHeight,
        isOnCanvas:
          Math.abs(scratch.x) <= 1 &&
          Math.abs(scratch.y) <= 1 &&
          scratch.z > -1 &&
          scratch.z < 1,
      };
    },
    signature: () => {
      refreshMatrices(camera, room);
      return [
        ...camera.matrixWorld.elements,
        ...camera.projectionMatrix.elements,
        ...room.matrixWorld.elements,
        canvas.clientWidth,
        canvas.clientHeight,
      ].join(",");
    },
  };
}

function refreshMatrices(camera: THREE.Camera, room: THREE.Object3D): void {
  camera.updateMatrixWorld();
  room.updateWorldMatrix(true, false);
}
