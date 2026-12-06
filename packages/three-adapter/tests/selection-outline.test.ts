// The selection the customer is meant to see, decided without a GPU: a selected body shows four L-shaped amber corner
// marks standing outside its frame's front face, and nothing else (no outline, tint, rim or depth-ignoring ghost box).
// A selected void shows a dashed amber line on its own box, in the dash rhythm of its blue edges, and no marks. The
// record is M16 plan §3.2.
//
// What is not decidable here is whether a customer can see it, which is why
// `apps/web/tests/e2e/editor-rail.desktop.e2e.spec.ts` counts the pixels at the frame's corners in a real render.
import {
  deriveCabinetWorldTransform,
  derivePlacementRecords,
  getWallTransform,
  KITCHEN_L_BODY_CATALOG,
  KITCHEN_L_DESIGN,
  type DesignWall,
  type Frame,
  type VoidRecord,
} from "@lemnaria/configurator-domain";
import * as THREE from "three";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { applyCornerDirection } from "../src/corner-direction.js";
import { applyCutaway } from "../src/cutaway.js";
import { makeKit } from "../src/kitchen-parts.js";
import { syncSolidBodies } from "../src/scene-sync.js";
import * as adapterIndex from "../src/index.js";
import { buildPreviewOutline } from "../src/preview-outline.js";
import {
  buildSelectionOutline,
  cornerMarkLegM,
  disposeSelectionOutline,
  SELECTION_HIGHLIGHT_COLOR,
  SELECTION_LINE_WIDTH_PX,
  SELECTION_MARK_LEG_CEILING_FRACTION,
  SELECTION_MARK_LEG_FRACTION,
  SELECTION_MARK_LEG_MAX_M,
  SELECTION_MARK_LEG_MIN_M,
  SELECTION_MARK_OFFSET_M,
  SELECTION_OUTLINE_NAME,
  type SelectionOutline,
} from "../src/selection-outline.js";
import { isMesh } from "../src/three-guards.js";
import {
  buildVoidMesh,
  NOOP_RAYCAST,
  VOID_DASH_SIZE_M,
  VOID_GAP_SIZE_M,
} from "../src/void-mesh.js";
import { wallOf } from "../src/wall-tag.js";
import {
  createHeadlessCanvas,
  installHeadlessDocument,
} from "./support/headless-canvas.js";
import { required } from "./support/required.js";

beforeAll(() => {
  installHeadlessDocument();
});

const SINK_BASE: Frame = {
  x: 1.3,
  z: 0.29,
  ry: 0,
  y0: 0,
  w: 0.6,
  h: 0.72,
  d: 0.58,
};

/** The narrowest body the grid places and the shortest row: the legs must stay clear of the edge midpoints on both. */
const NARROWEST: Frame = { ...SINK_BASE, w: 0.2 };
const SHORTEST: Frame = { ...SINK_BASE, y0: 2.2, h: 0.4 };

const OPENING: VoidRecord = {
  id: "A|1.30:v0:0.00",
  col: "A|1.30",
  wall: "A",
  x: 1.3,
  z: 0.3,
  ry: 0,
  w: 0.6,
  d: 0.56,
  y0: 0,
  h: 0.86,
  spanY0: 0,
  spanH: 0.86,
};

/** Where along its wall the body of the front-plane cases stands. */
const ALONG_M = 1.4;

/** `LineSegmentsGeometry` stores its positions as 32-bit floats. */
const FLOAT32_TOLERANCE_M = 1e-6;

type Segment = readonly [THREE.Vector3, THREE.Vector3];

function placementSelection(frame: Frame = SINK_BASE): SelectionOutline {
  return buildSelectionOutline({ kind: "placement", frame, wall: "A" });
}

/** The segments of a `LineSegments2`, in the group's local space. */
function segmentsOf(line: SelectionOutline["line"]): Segment[] {
  const starts = line.geometry.getAttribute("instanceStart");
  const ends = line.geometry.getAttribute("instanceEnd");
  return Array.from({ length: starts.count }, (_, index) => [
    new THREE.Vector3().fromBufferAttribute(starts, index),
    new THREE.Vector3().fromBufferAttribute(ends, index),
  ]);
}

/** The segments in the room's space, through the line's own parent chain. */
function worldSegmentsOf(
  outline: SelectionOutline,
  room: THREE.Object3D,
): Segment[] {
  room.add(outline.group);
  room.updateMatrixWorld(true);
  return segmentsOf(outline.line).map(([from, to]) => [
    from.clone().applyMatrix4(outline.line.matrixWorld),
    to.clone().applyMatrix4(outline.line.matrixWorld),
  ]);
}

describe("the constants of the restyle", () => {
  it("pins one amber, three pixels, the offset and the leg rule", () => {
    expect(SELECTION_HIGHLIGHT_COLOR).toBe(0xd97706);
    expect(SELECTION_LINE_WIDTH_PX).toBe(3);
    expect(SELECTION_MARK_OFFSET_M).toBe(0.02);
    expect(SELECTION_MARK_LEG_FRACTION).toBe(0.11);
    expect(SELECTION_MARK_LEG_MIN_M).toBe(0.03);
    expect(SELECTION_MARK_LEG_MAX_M).toBe(0.08);
    expect(SELECTION_MARK_LEG_CEILING_FRACTION).toBe(0.4);
    expect(SELECTION_OUTLINE_NAME).toBe("selection_outline");
  });

  it("leaves no rule that chooses the colour from the finish", () => {
    const exported = Object.keys(adapterIndex);

    expect(exported).not.toContain("selectionColourFor");
    expect(
      exported.filter((name) => /LUMINANCE|DARK_FRONT/i.test(name)),
    ).toEqual([]);
    // The input has no finish to read: the colour is a function of nothing.
    const first = placementSelection();
    const second = buildSelectionOutline({
      kind: "placement",
      frame: { ...SINK_BASE, w: 0.9 },
      wall: "B",
    });
    expect(first.line.material.color.getHex()).toBe(SELECTION_HIGHLIGHT_COLOR);
    expect(second.line.material.color.getHex()).toBe(SELECTION_HIGHLIGHT_COLOR);
  });
});

describe("the corner marks of a selected body", () => {
  it("draws exactly four L's: eight solid segments, two at each corner", () => {
    const { line } = placementSelection();

    expect(segmentsOf(line)).toHaveLength(8);
    expect(line.material.dashed).toBe(false);
    expect(line.name).toBe("selection_corner_marks");
  });

  it("stands each corner the offset outside the front rectangle, its legs running along the edges", () => {
    const { line } = placementSelection();
    const leg = cornerMarkLegM(SINK_BASE);
    const outerX = SINK_BASE.w / 2 + SELECTION_MARK_OFFSET_M;
    const outerY = SINK_BASE.h / 2 + SELECTION_MARK_OFFSET_M;

    for (const [signX, signY] of [
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, 1],
    ] as const) {
      const corner = new THREE.Vector3(
        signX * outerX,
        signY * outerY,
        SINK_BASE.d / 2,
      );
      const atThisCorner = segmentsOf(line).filter(
        ([from]) => from.distanceTo(corner) < FLOAT32_TOLERANCE_M,
      );
      expect(atThisCorner).toHaveLength(2);
      const legVectors = atThisCorner.map(([from, to]) => to.clone().sub(from));
      const horizontal = legVectors.find((vector) => vector.y === 0);
      const vertical = legVectors.find((vector) => vector.x === 0);
      expect(horizontal?.x).toBeCloseTo(-signX * leg, 6);
      expect(vertical?.y).toBeCloseTo(-signY * leg, 6);
    }
  });

  it("puts no mark inside the front rectangle and none at an edge midpoint", () => {
    for (const frame of [SINK_BASE, NARROWEST, SHORTEST]) {
      for (const [from, to] of segmentsOf(placementSelection(frame).line)) {
        for (const point of [from, to]) {
          const isInsideRectangle =
            Math.abs(point.x) < frame.w / 2 && Math.abs(point.y) < frame.h / 2;
          expect(isInsideRectangle).toBe(false);
          // Every endpoint stays on its own side of both midlines, so a preview's dotted midpoints are never painted.
          expect(Math.abs(point.x)).toBeGreaterThan(0);
          expect(Math.abs(point.y)).toBeGreaterThan(0);
        }
      }
    }
  });

  it("keeps the two legs along one edge short of its midpoint, on the narrowest and the shortest body", () => {
    for (const frame of [SINK_BASE, NARROWEST, SHORTEST]) {
      const leg = cornerMarkLegM(frame);
      const shorterSide = Math.min(frame.w, frame.h);

      expect(leg).toBeGreaterThan(0);
      expect(leg).toBeLessThanOrEqual(
        SELECTION_MARK_LEG_CEILING_FRACTION * shorterSide,
      );
      expect(2 * leg).toBeLessThan(shorterSide);
    }
  });

  it("takes frame H's own leg on a 600 mm body, and clamps it between the minimum and the maximum", () => {
    // Frame H: 14 px on a 128 px body, which is 66 mm on 600.
    expect(cornerMarkLegM({ w: 0.6, h: 0.82 })).toBeCloseTo(0.066, 12);
    expect(cornerMarkLegM({ w: 0.15, h: 0.5 })).toBeCloseTo(
      SELECTION_MARK_LEG_MIN_M,
      12,
    );
    expect(cornerMarkLegM({ w: 0.9, h: 2 })).toBe(SELECTION_MARK_LEG_MAX_M);
    expect(cornerMarkLegM({ w: 0.2, h: 0.4 })).toBeCloseTo(
      SELECTION_MARK_LEG_MIN_M,
      12,
    );
    // Below the minimum's reach the ceiling wins, so the legs still stop short of the midpoint.
    expect(cornerMarkLegM({ w: 0.05, h: 0.4 })).toBeCloseTo(0.02, 12);
  });

  it("anchors the marks to the frame: the top marks stand over the frame's top, whatever its mesh holds", () => {
    // A sink base's frame stops at the carcass; the tap stands above it and the mesh with it. Nothing here reads a mesh.
    const outline = placementSelection(SINK_BASE);
    const tops = segmentsOf(outline.line).flatMap(([from, to]) => [
      from.y,
      to.y,
    ]);

    expect(Math.max(...tops)).toBeCloseTo(
      SINK_BASE.h / 2 + SELECTION_MARK_OFFSET_M,
      6,
    );
    expect(outline.group.position.y).toBeCloseTo(
      SINK_BASE.y0 + SINK_BASE.h / 2,
      12,
    );
    expect(outline.group.position.x).toBe(SINK_BASE.x);
    expect(outline.group.position.z).toBe(SINK_BASE.z);
  });

  it("stands the top marks at the real sink base's carcass top, below the worktop and tap its mounted body carries", () => {
    const [sinkRecord] = derivePlacementRecords(
      KITCHEN_L_DESIGN,
      KITCHEN_L_BODY_CATALOG,
    ).filter((record) => record.buildId === "base-sink-800");
    const record = required(sinkRecord, "the seeded kitchen's sink base");
    const solidsRoot = new THREE.Group();
    syncSolidBodies({
      kit: makeKit({ createCanvas: createHeadlessCanvas }),
      solidsRoot,
      records: [record],
      room: KITCHEN_L_DESIGN.room,
    });
    solidsRoot.updateMatrixWorld(true);
    const mountedTop = new THREE.Box3().setFromObject(solidsRoot).max.y;

    const outline = buildSelectionOutline({
      kind: "placement",
      frame: record.frame,
      wall: record.wall,
    });
    const room = new THREE.Group();
    const marksTop = new THREE.Box3().setFromObject(
      (room.add(outline.group), room.updateMatrixWorld(true), outline.line),
    ).max.y;

    // The premise the anchor stands on: the frame is the carcass, so no row of the live catalogue lifts it, and the
    // mounted body rises above it by its tap.
    expect(record.frame.h * 1000).toBeCloseTo(record.heightMm, 6);
    expect(mountedTop).toBeGreaterThan(
      record.frame.y0 + record.frame.h + SELECTION_MARK_OFFSET_M,
    );
    // The behaviour: the marks stand the offset above the carcass top and not at the tap.
    expect(marksTop).toBeCloseTo(
      record.frame.y0 + record.frame.h + SELECTION_MARK_OFFSET_M,
      6,
    );
  });

  it("draws nothing but the marks: one line object, no edge box, no tint, no ghost, no casing", () => {
    const { group } = placementSelection();

    expect(group.children).toHaveLength(1);
    const meshes: THREE.Mesh[] = [];
    group.traverse((node) => {
      if (isMesh(node)) meshes.push(node);
    });
    expect(meshes).toHaveLength(1);
    expect(meshes[0]?.constructor.name).toBe("LineSegments2");
  });

  it("is amber at three pixels, depth-blind, untoned, and double-sided so a mirrored room cannot cull it", () => {
    const { line } = placementSelection();

    expect(line.material.color.getHex()).toBe(SELECTION_HIGHLIGHT_COLOR);
    expect(line.material.linewidth).toBe(SELECTION_LINE_WIDTH_PX);
    expect(line.material.depthTest).toBe(false);
    expect(line.material.depthWrite).toBe(false);
    expect(line.material.toneMapped).toBe(false);
    expect(line.material.opacity).toBe(1);
    expect(line.material.side).toBe(THREE.DoubleSide);
  });

  it("draws below the preview's dotted box, which keeps its own draw order above the marks", () => {
    const { line } = placementSelection();
    const preview = buildPreviewOutline([{ frame: SINK_BASE }]);
    const previewBox = preview.group.children[0];

    expect(previewBox?.renderOrder).toBeGreaterThan(line.renderOrder);
  });

  it("installs the exact no-op raycast function on its line", () => {
    const { line, group } = placementSelection();

    // §6.1: the selection must not become a target for the click that produced it, nor for the click beside it.
    /* eslint-disable @typescript-eslint/unbound-method -- identity check, never called unbound */
    expect(line.raycast).toBe(NOOP_RAYCAST);
    /* eslint-enable @typescript-eslint/unbound-method */
    const hits: THREE.Intersection[] = [];
    const raycaster = new THREE.Raycaster(
      new THREE.Vector3(SINK_BASE.x, 0.3, 3),
      new THREE.Vector3(0, 0, -1),
    );
    group.updateMatrixWorld(true);
    raycaster.intersectObject(group, true, hits);
    expect(hits).toEqual([]);
  });
});

describe("where the marks stand on every wall", () => {
  /** The frame the domain derives for a body `alongM` along `wall`, as `PlacementRecord.frame` holds it. */
  function frameOn(wall: DesignWall, roomWidthM: number): Frame {
    const alongM = ALONG_M;
    const depthM = 0.58;
    const world = deriveCabinetWorldTransform({
      wall,
      roomWidthM,
      alongM,
      y0M: 0,
      depthM,
    });
    return {
      x: world.position.x,
      z: world.position.z,
      ry: getWallTransform(wall, roomWidthM).yawRadians,
      y0: 0,
      w: 0.6,
      h: 0.86,
      d: depthM,
    };
  }

  it.each(["A", "B", "C"] as const)(
    "puts wall %s's marks on the front plane, d from the wall, never on the back plane",
    (wall) => {
      const roomWidthM = 3.6;
      const frame = frameOn(wall, roomWidthM);
      const { origin, tangent, frontNormal } = getWallTransform(
        wall,
        roomWidthM,
      );
      const outline = buildSelectionOutline({ kind: "placement", frame, wall });

      for (const [from, to] of worldSegmentsOf(outline, new THREE.Group())) {
        for (const point of [from, to]) {
          const fromWall = point
            .clone()
            .sub(new THREE.Vector3(origin.x, origin.y, origin.z));
          const outOfWall = fromWall.dot(
            new THREE.Vector3(frontNormal.x, frontNormal.y, frontNormal.z),
          );
          const alongWall = fromWall.dot(
            new THREE.Vector3(tangent.x, tangent.y, tangent.z),
          );

          expect(outOfWall).toBeCloseTo(frame.d, 6);
          // A leg runs inward from its corner along the edge, so a point is between the leg's far end and the corner.
          const outerAlong = frame.w / 2 + SELECTION_MARK_OFFSET_M;
          const alongFromCentre = Math.abs(alongWall - ALONG_M);
          expect(alongFromCentre).toBeLessThanOrEqual(
            outerAlong + FLOAT32_TOLERANCE_M,
          );
          expect(alongFromCentre).toBeGreaterThanOrEqual(
            outerAlong - cornerMarkLegM(frame) - FLOAT32_TOLERANCE_M,
          );
        }
      }
    },
  );

  it("stands in the mirror image of the left-hand room's marks in a right-hand room, none of them culled", () => {
    const frame = frameOn("A", 3.6);
    const leftRoom = new THREE.Group();
    const rightRoom = new THREE.Group();
    applyCornerDirection(rightRoom, "right");
    const left = worldSegmentsOf(
      buildSelectionOutline({ kind: "placement", frame, wall: "A" }),
      leftRoom,
    );
    const outline = buildSelectionOutline({
      kind: "placement",
      frame,
      wall: "A",
    });
    const right = worldSegmentsOf(outline, rightRoom);

    expect(outline.line.matrixWorld.determinant()).toBeLessThan(0);
    expect(outline.line.material.side).toBe(THREE.DoubleSide);
    expect(outline.line.scale.toArray()).toEqual([1, 1, 1]);
    for (const [index, [from, to]] of left.entries()) {
      expect(right[index]?.[0].x).toBeCloseTo(-from.x, 6);
      expect(right[index]?.[1].x).toBeCloseTo(-to.x, 6);
      expect(right[index]?.[0].z).toBeCloseTo(from.z, 6);
      expect(right[index]?.[1].y).toBeCloseTo(to.y, 6);
    }
  });

  it("follows an already-mirrored room without a rebuild", () => {
    const room = new THREE.Group();
    const outline = placementSelection();
    const canonical = worldSegmentsOf(outline, room);

    applyCornerDirection(room, "right");
    room.updateMatrixWorld(true);
    const mirrored = segmentsOf(outline.line).map(([from]) =>
      from.clone().applyMatrix4(outline.line.matrixWorld),
    );

    for (const [index, [from]] of canonical.entries()) {
      expect(mirrored[index]?.x).toBeCloseTo(-from.x, 6);
      expect(mirrored[index]?.y).toBeCloseTo(from.y, 6);
    }
  });
});

describe("the cutaway hides a selection on a cut wall", () => {
  function roomWith(outline: SelectionOutline): {
    solids: THREE.Object3D;
    voids: THREE.Object3D;
  } {
    const room = new THREE.Group();
    const solids = new THREE.Group();
    const voids = new THREE.Group();
    room.add(solids, voids, outline.group);
    return { solids, voids };
  }

  it("tags the group with the record's wall, which is all the cutaway reads", () => {
    const outline = buildSelectionOutline({
      kind: "placement",
      frame: SINK_BASE,
      wall: "C",
    });

    expect(wallOf(outline.group)).toBe("C");
  });

  it("hides a wall C selection when wall C is cut, shows it again when it is not, and leaves wall A's alone", () => {
    const onC = buildSelectionOutline({
      kind: "placement",
      frame: SINK_BASE,
      wall: "C",
    });
    const { solids, voids } = roomWith(onC);
    const onA = buildSelectionOutline({
      kind: "void",
      frame: OPENING,
      wall: "A",
    });
    solids.parent?.add(onA.group);

    applyCutaway(solids, voids, ["C"]);
    expect(onC.group.visible).toBe(false);
    expect(onA.group.visible).toBe(true);

    applyCutaway(solids, voids, []);
    expect(onC.group.visible).toBe(true);
  });
});

describe("the selection of an empty space", () => {
  it("draws the void's own box, twelve dashed edges, and no corner marks", () => {
    const { line, group } = buildSelectionOutline({
      kind: "void",
      frame: OPENING,
      wall: OPENING.wall,
    });

    expect(segmentsOf(line)).toHaveLength(12);
    expect(line.material.dashed).toBe(true);
    expect(line.name).toBe("selection_void_dashes");
    expect(group.children).toHaveLength(1);
    const bounds = new THREE.Box3();
    for (const [from, to] of segmentsOf(line))
      bounds.expandByPoint(from).expandByPoint(to);
    const size = bounds.getSize(new THREE.Vector3());
    expect(size.x).toBeCloseTo(OPENING.w, 6);
    expect(size.y).toBeCloseTo(OPENING.h, 6);
    expect(size.z).toBeCloseTo(OPENING.d, 6);
    expect(group.position.y).toBeCloseTo(OPENING.y0 + OPENING.h / 2, 12);
  });

  it("keeps the depth test, so a neighbour's front hides the dashes behind it (plan: depth test off is the body's corner marks only)", () => {
    const { line } = buildSelectionOutline({
      kind: "void",
      frame: OPENING,
      wall: "A",
    });

    expect(line.material.depthTest).toBe(true);
    expect(line.material.depthWrite).toBe(false);
    expect(line.material.polygonOffset).toBe(true);
    expect(line.material.polygonOffsetFactor).toBeLessThan(0);
    expect(line.material.polygonOffsetUnits).toBeLessThan(0);
  });

  it("dashes at the one rhythm the void's own blue edges share, in amber at three pixels", () => {
    const { line } = buildSelectionOutline({
      kind: "void",
      frame: OPENING,
      wall: "A",
    });
    const blueDashes = buildVoidMesh(OPENING).edges
      .material as THREE.LineDashedMaterial;

    expect(blueDashes.dashSize).toBe(VOID_DASH_SIZE_M);
    expect(blueDashes.gapSize).toBe(VOID_GAP_SIZE_M);
    expect(line.material.dashSize).toBe(VOID_DASH_SIZE_M);
    expect(line.material.gapSize).toBe(VOID_GAP_SIZE_M);
    expect(line.material.color.getHex()).toBe(SELECTION_HIGHLIGHT_COLOR);
    expect(line.material.linewidth).toBe(SELECTION_LINE_WIDTH_PX);
  });

  it("is no raycast target either", () => {
    const { line } = buildSelectionOutline({
      kind: "void",
      frame: OPENING,
      wall: "A",
    });

    // eslint-disable-next-line @typescript-eslint/unbound-method -- identity check, never called unbound
    expect(line.raycast).toBe(NOOP_RAYCAST);
  });
});

describe("disposeSelectionOutline", () => {
  it.each(["placement", "void"] as const)(
    "disposes the geometry and the material of a %s selection exactly once",
    (kind) => {
      const outline = buildSelectionOutline({
        kind,
        frame: kind === "void" ? OPENING : SINK_BASE,
        wall: "A",
      });
      const geometryDispose = vi.spyOn(outline.line.geometry, "dispose");
      const materialDispose = vi.spyOn(outline.line.material, "dispose");

      disposeSelectionOutline(outline.group);

      expect(geometryDispose).toHaveBeenCalledTimes(1);
      expect(materialDispose).toHaveBeenCalledTimes(1);
    },
  );

  it("leaves nothing undisposed over fifty build and dispose cycles", () => {
    const undisposed = new Set<{ dispose: () => void }>();
    for (let cycle = 0; cycle < 50; cycle += 1) {
      const kind = cycle % 2 === 0 ? "placement" : "void";
      const outline = buildSelectionOutline({
        kind,
        frame: kind === "void" ? OPENING : SINK_BASE,
        wall: "A",
      });
      for (const owned of [outline.line.geometry, outline.line.material]) {
        undisposed.add(owned);
        owned.addEventListener("dispose", () => undisposed.delete(owned));
      }
      disposeSelectionOutline(outline.group);
    }

    expect(undisposed.size).toBe(0);
  });
});
