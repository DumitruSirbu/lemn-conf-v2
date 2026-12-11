// Where the canvas handles stand and what they are bound to (DEVELOPMENT-SPEC §3.1, ADR 0191 decision 4, ADR 0129 D4).
//
// The camera here is a real `PerspectiveCamera` and the room a real group, and every expected point is written out
// from the wall's own geometry as a literal vector, never read back from `getWallTransform`: asking the anchor to
// check itself cannot fail. Which side a handle sends is asserted as a literal per edge for the same reason.
import {
  derivePlacementRecords,
  KITCHEN_L_BODY_CATALOG,
  KITCHEN_L_DESIGN,
  type Frame,
  type MoveSide,
  type PlacementRecord,
  type VoidRecord,
} from "@lemnaria/configurator-domain";
import {
  applyCornerDirection,
  CAMERA_FIELD_OF_VIEW_DEGREES,
} from "@lemnaria/three-adapter";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import type {
  PositionExtendButton,
  PositionMoveButton,
  PositionSection,
} from "@/panel/panel-model";
import type { HandleClearance } from "@/scene/handle-clearance";
import {
  layoutHandles,
  type HandleLayout,
  type SelectedFrame,
} from "@/scene/selection-handles";
import { projectionOf } from "@/scene/scene-projection";

const CANVAS = { clientWidth: 1440, clientHeight: 900 } as HTMLElement;
const ROOM_WIDTH_M = 3.2;

/** The overview preset's own stand and look-at, seen from the front of the corner; mirrored for a right-hand room. */
interface Stand {
  readonly eye: readonly [number, number, number];
  readonly look: readonly [number, number, number];
}

const OVERVIEW: Stand = { eye: [4.3, 3, 5.3], look: [1.6, 1.35, 0.85] };

function cameraAt(
  { eye, look }: Stand,
  isMirrored = false,
): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(
    CAMERA_FIELD_OF_VIEW_DEGREES,
    CANVAS.clientWidth / CANVAS.clientHeight,
    0.01,
    500,
  );
  const sign = isMirrored ? -1 : 1;
  camera.position.set(sign * eye[0], eye[1], eye[2]);
  camera.lookAt(sign * look[0], look[1], look[2]);
  camera.updateMatrixWorld();
  return camera;
}

function projectorFor(options: { readonly isRightHand?: boolean } = {}) {
  const room = new THREE.Group();
  if (options.isRightHand) applyCornerDirection(room, "right");
  const camera = cameraAt(OVERVIEW, options.isRightHand);
  return projectionOf({ camera, canvas: CANVAS, room }).project;
}

/** The pixel a world point of an unmirrored room lands on, projected here with the camera alone. */
function pixelOf(point: readonly [number, number, number]) {
  const camera = cameraAt(OVERVIEW);
  const projected = new THREE.Vector3(...point).project(camera);
  return {
    xPx: ((projected.x + 1) / 2) * CANVAS.clientWidth,
    yPx: ((1 - projected.y) / 2) * CANVAS.clientHeight,
  };
}

/** To a thousandth of a pixel: the projection is float arithmetic, and the anchor is meant to the millimetre. */
function expectPixelsAt(
  actual: { readonly xPx: number; readonly yPx: number } | undefined,
  expected: { readonly xPx: number; readonly yPx: number },
): void {
  expect(actual?.xPx).toBeCloseTo(expected.xPx, 3);
  expect(actual?.yPx).toBeCloseTo(expected.yPx, 3);
}

/** The selected body's mid-height in these cases, and the lowest a +N may stand (its underside). */
const MID_HEIGHT_M = 0.43;

/** *+N* stands on the gap's vertical centre line, at the body's mid-height or lower down it where a handle would be
 *  covered: the point is the projection of that line at some height, and the horizontal position is the line's. */
function expectOnCentreLine(
  actual: { readonly xPx: number; readonly yPx: number } | undefined,
  [x, z]: readonly [number, number],
): void {
  if (!actual) throw new Error("no +N was drawn");
  let nearest = Number.POSITIVE_INFINITY;
  for (let y = 0; y <= MID_HEIGHT_M + 1e-9; y += 0.005) {
    const on = pixelOf([x, y, z]);
    nearest = Math.min(
      nearest,
      Math.hypot(on.xPx - actual.xPx, on.yPx - actual.yPx),
    );
  }
  expect(nearest).toBeLessThan(0.5);
}

function moveButton(domainSide: MoveSide): PositionMoveButton {
  return {
    screenSide: "left",
    domainSide,
    label: `move ${domainSide}`,
    accessibleName: `move ${domainSide}`,
    isDisabled: false,
    isBesideCorner: false,
  };
}

function extendButton(
  domainSide: MoveSide,
  gapMm: number,
): PositionExtendButton {
  return {
    screenSide: "right",
    domainSide,
    label: "+200",
    accessibleName: "extend",
    widthMm: 800,
    gapMm,
    isDisabled: false,
  };
}

function sectionWith(
  extensions: readonly PositionExtendButton[] = [],
): PositionSection {
  return {
    kind: "position",
    title: "position row",
    // Lower first: the row's screen order is not what a handle reads.
    moves: [moveButton("lower"), moveButton("higher")],
    extendWord: "extend",
    extensions,
  };
}

function frameOf(overrides: Partial<Frame> = {}): Frame {
  return {
    x: 1.3,
    z: 0.29,
    ry: 0,
    y0: 0,
    w: 0.6,
    h: 0.86,
    d: 0.58,
    ...overrides,
  };
}

function bodyOn(wall: PlacementRecord["wall"], frame: Frame): SelectedFrame {
  return { wall, frame };
}

function handleOn(
  layout: readonly HandleLayout[],
  kind: HandleLayout["kind"],
  side: MoveSide,
): HandleLayout | undefined {
  return layout.find((handle) => handle.kind === kind && handle.side === side);
}

function glyphOn(layout: readonly HandleLayout[], side: MoveSide) {
  const handle = handleOn(layout, "move", side);
  return handle?.kind === "move" ? handle.glyph : undefined;
}

describe("the anchors of ‹ and ›", () => {
  it("stand on the frame's two along-wall edges at mid-height on the front plane, on wall A", () => {
    const frame = frameOf({ x: 1.3, z: 0.29, w: 0.6, h: 0.86, d: 0.58 });

    const layout = layoutHandles({
      selected: bodyOn("A", frame),
      voids: [],
      roomWidthM: ROOM_WIDTH_M,
      section: sectionWith(),
      project: projectorFor(),
    });

    // Wall A walks +x and fronts +z: the front plane is 0.29 + 0.29 from the wall.
    expectPixelsAt(
      handleOn(layout, "move", "higher")?.point,
      pixelOf([1.6, 0.43, 0.58]),
    );
    expectPixelsAt(
      handleOn(layout, "move", "lower")?.point,
      pixelOf([1.0, 0.43, 0.58]),
    );
  });

  it("stand on the edges of a wall B frame, whose +along is +z and whose front is +x", () => {
    const frame = frameOf({ x: 0.29, z: 2.0, ry: Math.PI / 2 });

    const layout = layoutHandles({
      selected: bodyOn("B", frame),
      voids: [],
      roomWidthM: ROOM_WIDTH_M,
      section: sectionWith(),
      project: projectorFor(),
    });

    expectPixelsAt(
      handleOn(layout, "move", "higher")?.point,
      pixelOf([0.58, 0.43, 2.3]),
    );
    expectPixelsAt(
      handleOn(layout, "move", "lower")?.point,
      pixelOf([0.58, 0.43, 1.7]),
    );
  });

  it("stand on the edges of a wall C frame, whose +along is +z and whose front is -x", () => {
    const frame = frameOf({ x: ROOM_WIDTH_M - 0.29, z: 1.2, ry: -Math.PI / 2 });

    const layout = layoutHandles({
      selected: bodyOn("C", frame),
      voids: [],
      roomWidthM: ROOM_WIDTH_M,
      section: sectionWith(),
      project: projectorFor(),
    });

    expectPixelsAt(
      handleOn(layout, "move", "higher")?.point,
      pixelOf([ROOM_WIDTH_M - 0.58, 0.43, 1.5]),
    );
    expectPixelsAt(
      handleOn(layout, "move", "lower")?.point,
      pixelOf([ROOM_WIDTH_M - 0.58, 0.43, 0.9]),
    );
  });

  it("come from the frame's width, not from anything a mounted mesh could add", () => {
    const narrow = layoutHandles({
      selected: bodyOn("A", frameOf({ w: 0.4 })),
      voids: [],
      roomWidthM: ROOM_WIDTH_M,
      section: sectionWith(),
      project: projectorFor(),
    });

    expectPixelsAt(
      handleOn(narrow, "move", "higher")?.point,
      pixelOf([1.5, 0.43, 0.58]),
    );
  });
});

describe("a handle that would stand under chrome over the canvas", () => {
  const FRAME = frameOf({ x: 1.3, z: 0.29, w: 0.6, h: 0.86, d: 0.58 });

  function layoutWith(clearance: HandleClearance | undefined) {
    return layoutHandles({
      selected: bodyOn("A", FRAME),
      voids: [],
      roomWidthM: ROOM_WIDTH_M,
      section: sectionWith(),
      project: projectorFor(),
      clearance,
    });
  }

  /** A cover whose top edge is 10 px above the point and which reaches 30 px to each side of it. */
  function coverOver(point: { readonly xPx: number; readonly yPx: number }) {
    return {
      covers: [
        {
          left: point.xPx - 30,
          top: point.yPx - 10,
          right: point.xPx + 30,
          bottom: point.yPx + 200,
        },
      ],
      canvas: { widthPx: CANVAS.clientWidth, heightPx: CANVAS.clientHeight },
    };
  }

  it("is lifted above the cover while its side and glyph stay those of the edge it stands on", () => {
    const free = layoutWith(undefined);
    const edge = handleOn(free, "move", "lower")?.point;
    if (!edge) throw new Error("no lower handle");
    const cover = coverOver(edge);

    const covered = layoutWith(cover);

    const lifted = handleOn(covered, "move", "lower");
    expect(lifted?.point.xPx).toBeCloseTo(edge.xPx, 6);
    expect(lifted?.point.yPx).toBeCloseTo(edge.yPx - 10 - 8 - 22, 6);
    expect(glyphOn(covered, "lower")).toBe(glyphOn(free, "lower"));
    expect(glyphOn(covered, "higher")).toBe(glyphOn(free, "higher"));
  });

  it("leaves the handle that the cover does not reach where its edge is", () => {
    const free = layoutWith(undefined);
    const edge = handleOn(free, "move", "lower")?.point;
    if (!edge) throw new Error("no lower handle");

    const covered = layoutWith(coverOver(edge));

    expect(handleOn(covered, "move", "higher")?.point).toEqual(
      handleOn(free, "move", "higher")?.point,
    );
  });

  it("is not a reason to draw a handle whose edge is off the canvas", () => {
    const farFrame = frameOf({ x: 40, w: 0.6 });

    const layout = layoutHandles({
      selected: bodyOn("A", farFrame),
      voids: [],
      roomWidthM: ROOM_WIDTH_M,
      section: sectionWith(),
      project: projectorFor(),
      clearance: {
        covers: [{ left: 0, top: 0, right: 1440, bottom: 900 }],
        canvas: { widthPx: 1440, heightPx: 900 },
      },
    });

    expect(layout).toEqual([]);
  });
});

describe("what each handle is bound to, and the glyph it wears", () => {
  it("binds the higher edge to the higher side and wears › on wall A, where +along reads to the right", () => {
    const layout = layoutHandles({
      selected: bodyOn("A", frameOf()),
      voids: [],
      roomWidthM: ROOM_WIDTH_M,
      section: sectionWith(),
      project: projectorFor(),
    });

    expect(glyphOn(layout, "higher")).toBe("›");
    expect(glyphOn(layout, "lower")).toBe("‹");
  });

  it("keeps the higher edge bound to `higher` and wears ‹ on wall B, where +along reads to the left", () => {
    const layout = layoutHandles({
      selected: bodyOn("B", frameOf({ x: 0.29, z: 2.0, ry: Math.PI / 2 })),
      voids: [],
      roomWidthM: ROOM_WIDTH_M,
      section: sectionWith(),
      project: projectorFor(),
    });

    expect(glyphOn(layout, "higher")).toBe("‹");
    expect(glyphOn(layout, "lower")).toBe("›");
    expect(layout.map((handle) => handle.side).sort()).toEqual([
      "higher",
      "lower",
    ]);
  });

  it("swaps the glyphs and leaves the bindings alone in a right-hand room, where wall A reads reversed", () => {
    const layout = layoutHandles({
      selected: bodyOn("A", frameOf()),
      voids: [],
      roomWidthM: ROOM_WIDTH_M,
      section: sectionWith(),
      project: projectorFor({ isRightHand: true }),
    });

    expect(glyphOn(layout, "higher")).toBe("‹");
    expect(glyphOn(layout, "lower")).toBe("›");
  });

  it("hands each handle the section's own button for its side, not the row's screen order", () => {
    const section = sectionWith();

    const layout = layoutHandles({
      selected: bodyOn("A", frameOf()),
      voids: [],
      roomWidthM: ROOM_WIDTH_M,
      section,
      project: projectorFor(),
    });

    for (const handle of layout) {
      expect(handle.button.domainSide).toBe(handle.side);
      expect(handle.button).toBe(
        handle.kind === "move"
          ? section.moves.find((button) => button.domainSide === handle.side)
          : section.extensions.find(
              (button) => button.domainSide === handle.side,
            ),
      );
    }
  });
});

describe("a handle whose anchor is off the canvas", () => {
  it("is left out, and the other edge's handle stays", () => {
    // A frame far along the wall, so its higher edge leaves the right of the canvas while its lower edge stays.
    const layout = layoutHandles({
      selected: bodyOn("A", frameOf({ x: 2.0 })),
      voids: [],
      roomWidthM: ROOM_WIDTH_M,
      section: sectionWith(),
      project: (point) => ({
        xPx: point.x * 400,
        yPx: 450,
        isOnCanvas: point.x <= 2,
      }),
    });

    expect(layout.map((handle) => handle.side)).toEqual(["lower"]);
  });

  it("leaves every handle out when the camera looks away from the cabinet", () => {
    const room = new THREE.Group();
    const camera = cameraAt({ eye: [4.3, 3, 5.3], look: [9, 1.35, 12] });
    const { project } = projectionOf({ camera, canvas: CANVAS, room });

    const layout = layoutHandles({
      selected: bodyOn("A", frameOf()),
      voids: [],
      roomWidthM: ROOM_WIDTH_M,
      section: sectionWith([extendButton("higher", 200)]),
      project,
    });

    expect(layout).toEqual([]);
  });
});

describe("the anchor of +N", () => {
  function gapVoid(overrides: Partial<VoidRecord> = {}): VoidRecord {
    return {
      id: "A|1.90:v0:0.00",
      col: "A|1.90",
      wall: "A",
      x: 1.9,
      z: 0.29,
      ry: 0,
      w: 0.2,
      d: 0.58,
      y0: 0,
      h: 0.86,
      spanY0: 0,
      spanH: 0.86,
      ...overrides,
    };
  }

  it("stands at the centre of the void that fills the gap, at the selected body's mid-height", () => {
    const layout = layoutHandles({
      selected: bodyOn("A", frameOf({ x: 1.3, w: 0.6, y0: 0, h: 0.86 })),
      voids: [gapVoid({ x: 1.9, w: 0.2, y0: 0, h: 0.3 })],
      roomWidthM: ROOM_WIDTH_M,
      section: sectionWith([extendButton("higher", 200)]),
      project: projectorFor(),
    });

    expectOnCentreLine(
      handleOn(layout, "extend", "higher")?.point,
      [1.9, 0.58],
    );
  });

  it("chooses the void on the offer's own side and as wide as the gap, nearest the body", () => {
    const layout = layoutHandles({
      selected: bodyOn("A", frameOf({ x: 1.3 })),
      voids: [
        gapVoid({ id: "far", x: 2.6, w: 0.2 }),
        gapVoid({ id: "other-width", x: 1.8, w: 0.5 }),
        gapVoid({ id: "behind", x: 0.7, w: 0.2 }),
        gapVoid({ id: "near", x: 1.9, w: 0.2 }),
      ],
      roomWidthM: ROOM_WIDTH_M,
      section: sectionWith([extendButton("higher", 200)]),
      project: projectorFor(),
    });

    expectOnCentreLine(
      handleOn(layout, "extend", "higher")?.point,
      [1.9, 0.58],
    );
  });

  it("never takes a void of the selected body's own column, even one as wide as the gap and a few millimetres off its centre", () => {
    const layout = layoutHandles({
      selected: bodyOn("A", frameOf({ x: 1.3, w: 0.6 })),
      voids: [gapVoid({ id: "same-column-above", x: 1.302, w: 0.2, y0: 1.4 })],
      roomWidthM: ROOM_WIDTH_M,
      section: sectionWith([extendButton("higher", 200)]),
      project: projectorFor(),
    });

    // No void qualifies, so the point is the fallback: half a gap past the higher edge at 1.6.
    expectOnCentreLine(
      handleOn(layout, "extend", "higher")?.point,
      [1.7, 0.58],
    );
  });

  it("falls back to half a gap past the frame's edge when no void is as wide as the gap", () => {
    const layout = layoutHandles({
      selected: bodyOn("A", frameOf({ x: 1.3, w: 0.6 })),
      voids: [],
      roomWidthM: ROOM_WIDTH_M,
      section: sectionWith([extendButton("lower", 300)]),
      project: projectorFor(),
    });

    // Lower edge at 1.0, so the gap's centre is 0.15 below it.
    expectOnCentreLine(
      handleOn(layout, "extend", "lower")?.point,
      [0.85, 0.58],
    );
  });

  describe("where a narrow gap puts it beside a move handle", () => {
    /** The 44 px handle and the 62 × 72 pill, as the stylesheet draws them, and the clearance the layout keeps. */
    const REACH_PX = 22 + 6;
    const PILL_HALF = { width: 31, height: 36 };

    function layoutBeside(gapMm: number) {
      return layoutHandles({
        selected: bodyOn("A", frameOf({ x: 1.3, w: 0.6, y0: 0, h: 0.86 })),
        voids: [gapVoid({ x: 1.6 + gapMm / 2000, w: gapMm / 1000 })],
        roomWidthM: ROOM_WIDTH_M,
        section: sectionWith([extendButton("higher", gapMm)]),
        project: projectorFor(),
      });
    }

    function boxesMeet(
      handle: { readonly xPx: number; readonly yPx: number },
      pill: { readonly xPx: number; readonly yPx: number },
    ): boolean {
      return (
        Math.abs(handle.xPx - pill.xPx) < REACH_PX + PILL_HALF.width &&
        Math.abs(handle.yPx - pill.yPx) < REACH_PX + PILL_HALF.height
      );
    }

    it("would otherwise sit over the handle on its edge, so the fixture is a real overlap", () => {
      const layout = layoutBeside(200);
      const handle = handleOn(layout, "move", "higher")?.point;
      const centre = pixelOf([1.7, MID_HEIGHT_M, 0.58]);

      expect(handle && boxesMeet(handle, centre)).toBe(true);
    });

    it("steps down its centre line until it clears both move handles' boxes and their margin", () => {
      // Close enough that the body is tall on the screen: the room for the step is real, not capped by the floor.
      const closeUp = cameraAt({
        eye: [2.4, 1.5, 2.2],
        look: [1.7, 0.43, 0.3],
      });
      const room = new THREE.Group();
      const { project } = projectionOf({
        camera: closeUp,
        canvas: CANVAS,
        room,
      });
      const layout = layoutHandles({
        selected: bodyOn("A", frameOf({ x: 1.3, w: 0.6, y0: 0, h: 0.86 })),
        voids: [gapVoid({ x: 1.7, w: 0.2 })],
        roomWidthM: ROOM_WIDTH_M,
        section: sectionWith([extendButton("higher", 200)]),
        project,
      });
      const pill = handleOn(layout, "extend", "higher")?.point;
      if (!pill) throw new Error("no +N was drawn");
      const centred = project({ x: 1.7, y: MID_HEIGHT_M, z: 0.58 });
      const handles = layout.filter(({ kind }) => kind === "move");

      expect(handles).toHaveLength(2);
      expect(
        handles.some(({ point }) => boxesMeet(point, centred)),
        "the fixture overlaps at mid-height",
      ).toBe(true);
      for (const { point } of handles)
        expect(boxesMeet(point, pill)).toBe(false);
      expect(pill.yPx).toBeGreaterThan(centred.yPx);
      // A vertical line in the room is not quite vertical on the screen, but it does not leave the gap.
      expect(Math.abs(pill.xPx - centred.xPx)).toBeLessThan(4);
    });

    it("never goes below the body's underside, so it stays inside the gap", () => {
      const pill = handleOn(layoutBeside(60), "extend", "higher")?.point;
      const floor = pixelOf([1.63, 0, 0.58]);

      expect(pill).toBeDefined();
      expect((pill?.yPx ?? 0) + PILL_HALF.height).toBeLessThanOrEqual(
        floor.yPx + 1e-6,
      );
    });

    it("stays at the gap's mid-height where the gap is wide enough to clear the handles", () => {
      const layout = layoutBeside(1000);

      expectPixelsAt(
        handleOn(layout, "extend", "higher")?.point,
        pixelOf([2.1, MID_HEIGHT_M, 0.58]),
      );
    });
  });

  describe("where chrome over the canvas would cover it", () => {
    const PILL_HALF_HEIGHT_PX = 36;
    const HANDLE_HALF_PX = 22;
    const GAP_PX = 8;

    function layoutAt(gapMm: number, clearance: HandleClearance | undefined) {
      return layoutHandles({
        selected: bodyOn("A", frameOf({ x: 1.3, w: 0.6, y0: 0, h: 0.86 })),
        voids: [gapVoid({ x: 1.6 + gapMm / 2000, w: gapMm / 1000 })],
        roomWidthM: ROOM_WIDTH_M,
        section: sectionWith([extendButton("higher", gapMm)]),
        project: projectorFor(),
        clearance,
      });
    }

    function coverAround(
      point: { readonly xPx: number; readonly yPx: number },
      halfWidthPx: number,
    ): HandleClearance {
      return {
        covers: [
          {
            left: point.xPx - halfWidthPx,
            top: point.yPx - 10,
            right: point.xPx + halfWidthPx,
            bottom: point.yPx + 150,
          },
        ],
        canvas: { widthPx: CANVAS.clientWidth, heightPx: CANVAS.clientHeight },
      };
    }

    it("is lifted above the cover, at the same x, when the cover would hide it", () => {
      const free = handleOn(layoutAt(1000, undefined), "extend", "higher");
      const wide = handleOn(layoutAt(1000, undefined), "move", "higher");
      if (!free || !wide) throw new Error("the fixture drew no +N or no ›");
      const clearance = coverAround(free.point, 40);
      const [cover] = clearance.covers;
      if (!cover) throw new Error("no cover");
      expect(
        Math.abs(wide.point.xPx - free.point.xPx),
        "the fixture's cover is over the pill and not over the handle",
      ).toBeGreaterThan(40 + HANDLE_HALF_PX + GAP_PX);

      const lifted = handleOn(layoutAt(1000, clearance), "extend", "higher");

      expect(lifted?.point.xPx).toBeCloseTo(free.point.xPx, 6);
      expect(lifted?.point.yPx).toBeCloseTo(
        cover.top - GAP_PX - PILL_HALF_HEIGHT_PX,
        6,
      );
    });

    it("does not overlap a lifted move handle where both were lifted off one cover", () => {
      const free = layoutAt(200, undefined);
      const edge = handleOn(free, "move", "higher")?.point;
      if (!edge) throw new Error("no › was drawn");

      const covered = layoutAt(200, coverAround(edge, 200));

      const pill = handleOn(covered, "extend", "higher")?.point;
      const handles = covered.filter(({ kind }) => kind === "move");
      expect(handles).toHaveLength(2);
      if (!pill) throw new Error("no +N was drawn");
      for (const { point } of handles) {
        const isApart =
          Math.abs(point.xPx - pill.xPx) >= HANDLE_HALF_PX + 31 ||
          Math.abs(point.yPx - pill.yPx) >=
            HANDLE_HALF_PX + PILL_HALF_HEIGHT_PX;
        expect(isApart, `+N against the handle at ${String(point.xPx)}`).toBe(
          true,
        );
      }
    });

    it("is left where the move handles' stepping put it when no cover reaches it", () => {
      const withoutCover = handleOn(
        layoutAt(200, undefined),
        "extend",
        "higher",
      );
      const farCover = {
        covers: [{ left: 0, top: 880, right: 100, bottom: 900 }],
        canvas: { widthPx: CANVAS.clientWidth, heightPx: CANVAS.clientHeight },
      };

      const withFarCover = handleOn(
        layoutAt(200, farCover),
        "extend",
        "higher",
      );

      expect(withFarCover?.point).toEqual(withoutCover?.point);
    });
  });

  it("is absent when the section offers no extension", () => {
    const layout = layoutHandles({
      selected: bodyOn("A", frameOf()),
      voids: [gapVoid()],
      roomWidthM: ROOM_WIDTH_M,
      section: sectionWith(),
      project: projectorFor(),
    });

    expect(layout.filter(({ kind }) => kind === "extend")).toEqual([]);
  });
});

describe("on the seeded kitchen's own records", () => {
  const records = derivePlacementRecords(
    KITCHEN_L_DESIGN,
    KITCHEN_L_BODY_CATALOG,
  );

  it.each([
    { wall: "A", higherGlyph: "›" },
    { wall: "B", higherGlyph: "‹" },
  ] as const)(
    "wears $higherGlyph on the higher edge of a wall $wall body, as the camera reads it",
    ({ wall, higherGlyph }) => {
      const selected = records.find((record) => record.wall === wall);
      if (!selected) throw new Error(`the seeded L has no wall ${wall} body`);

      const layout = layoutHandles({
        selected,
        voids: [],
        roomWidthM: KITCHEN_L_DESIGN.room.widthMm / 1000,
        section: sectionWith(),
        project: projectorFor(),
      });

      expect(glyphOn(layout, "higher")).toBe(higherGlyph);
    },
  );
});
