// The dotted outline that shows where an action would leave a body. Decidable without a GPU: that each box is the
// record's own frame (DEVELOPMENT-SPEC §3.1) and nothing a mesh could inflate, that it lands where `void-mesh.ts` lands
// a void, that no line is a raycast target (§6.1), and that disposing it releases everything it owns.
import type { Frame } from "@lemnaria/configurator-domain";
import * as THREE from "three";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { describe, expect, it, vi } from "vitest";

import {
  buildPreviewOutline,
  disposePreviewOutline,
} from "../src/preview-outline.js";
import { NOOP_RAYCAST } from "../src/void-mesh.js";

function frameOf(overrides: Partial<Frame> = {}): Frame {
  return {
    x: 1.3,
    z: 0.3,
    ry: 0,
    y0: 0,
    w: 0.6,
    h: 0.86,
    d: 0.56,
    ...overrides,
  };
}

function boxLines(group: THREE.Group): LineSegments2[] {
  return group.children.filter(
    (child): child is LineSegments2 => child instanceof LineSegments2,
  );
}

function sizeOf(line: LineSegments2): THREE.Vector3 {
  line.geometry.computeBoundingBox();
  return (
    line.geometry.boundingBox?.getSize(new THREE.Vector3()) ??
    new THREE.Vector3()
  );
}

function expectSizeNear(
  actual: readonly number[] | undefined,
  expected: readonly number[],
): void {
  expect(actual).toHaveLength(expected.length);
  expected.forEach((metres, axis) => {
    expect(actual?.[axis]).toBeCloseTo(metres, 6);
  });
}

describe("buildPreviewOutline", () => {
  it("draws one box per predicted frame, in order, each the frame's own width, height and depth", () => {
    const first = frameOf({ w: 0.8, h: 0.86, d: 0.58 });
    const second = frameOf({ x: 2.1, w: 0.4, h: 0.7, d: 0.32, y0: 1.4 });

    const { group } = buildPreviewOutline([
      { frame: first },
      { frame: second },
    ]);

    const sizes = boxLines(group).map((line) => sizeOf(line).toArray());
    expect(sizes).toHaveLength(2);
    expectSizeNear(sizes[0], [0.8, 0.86, 0.58]);
    expectSizeNear(sizes[1], [0.4, 0.7, 0.32]);
  });

  it("builds from records alone, so no mounted mesh, handle or proud front can inflate a box", () => {
    // The input type carries a frame and nothing else: there is no mesh to read, so the box cannot depend on one.
    const { group } = buildPreviewOutline([{ frame: frameOf({ w: 0.45 }) }]);

    expectSizeNear(
      boxLines(group).map((line) => sizeOf(line).toArray())[0],
      [0.45, 0.86, 0.56],
    );
  });

  it("centres each box on the frame's plan point at half its height and yaws it by the frame's own ry", () => {
    const { group } = buildPreviewOutline([
      { frame: frameOf({ x: 0.3, z: 1.7, y0: 1.5, h: 0.7, ry: Math.PI / 2 }) },
    ]);

    const [line] = boxLines(group);
    expect(line?.position.toArray()).toEqual([
      0.3,
      expect.closeTo(1.5 + 0.7 / 2, 9),
      1.7,
    ]);
    expect(line?.rotation.y).toBe(Math.PI / 2);
  });

  it("is dotted, so it reads as a prediction and not as a body", () => {
    const { group } = buildPreviewOutline([{ frame: frameOf() }]);

    const [line] = boxLines(group);
    expect(line?.material.dashed).toBe(true);
    expect(line?.geometry.attributes["instanceDistanceStart"]).toBeDefined();
  });

  it("is empty for no predicted frames", () => {
    expect(buildPreviewOutline([]).group.children).toHaveLength(0);
  });

  it("installs the exact no-op raycast on every line, so it can never steal a click", () => {
    const { group } = buildPreviewOutline([
      { frame: frameOf() },
      { frame: frameOf({ x: 2.2 }) },
    ]);

    for (const line of boxLines(group)) {
      // eslint-disable-next-line @typescript-eslint/unbound-method -- identity check, never called unbound
      expect(line.raycast).toBe(NOOP_RAYCAST);
    }
  });

  it("yields no hit to a ray aimed straight through it", () => {
    const { group } = buildPreviewOutline([{ frame: frameOf() }]);
    group.updateMatrixWorld(true);
    const raycaster = new THREE.Raycaster(
      new THREE.Vector3(1.3, 0.4, 3),
      new THREE.Vector3(0, 0, -1),
    );
    raycaster.params.Line = { threshold: 5 };

    expect(raycaster.intersectObject(group, true)).toEqual([]);
  });
});

describe("disposePreviewOutline", () => {
  it("releases the geometry and material of every box", () => {
    const { group } = buildPreviewOutline([
      { frame: frameOf() },
      { frame: frameOf({ x: 2.2 }) },
    ]);
    const lines = boxLines(group);
    const geometryDisposals = lines.map((line) =>
      vi.spyOn(line.geometry, "dispose"),
    );
    const materialDisposals = lines.map((line) =>
      vi.spyOn(line.material, "dispose"),
    );

    disposePreviewOutline(group);

    for (const spy of [...geometryDisposals, ...materialDisposals])
      expect(spy).toHaveBeenCalledTimes(1);
  });
});
