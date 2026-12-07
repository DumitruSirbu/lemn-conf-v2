// Where the width label stands (DEVELOPMENT-SPEC §3.1, ADR 0129 D4) and that it never meets a handle.
//
// The camera here is a real `PerspectiveCamera` and the room a real group, and every expected point is written out
// from the wall's own geometry as a literal vector, never read back from `getWallTransform`: asking the anchor to
// check itself cannot fail.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  derivePlacementRecords,
  KITCHEN_L_BODY_CATALOG,
  KITCHEN_L_DESIGN,
  type Frame,
} from "@lemnaria/configurator-domain";
import {
  applyCornerDirection,
  cameraPresetsForRoom,
  CAMERA_FIELD_OF_VIEW_DEGREES,
} from "@lemnaria/three-adapter";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import type {
  PositionExtendButton,
  PositionMoveButton,
  PositionSection,
} from "@/panel/panel-model";
import { projectionOf } from "@/scene/scene-projection";
import { layoutHandles } from "@/scene/selection-handles";
import {
  isLineLongerThanPill,
  layoutWidthLabel,
} from "@/scene/selection-width-label";

import { declarationsFor } from "../support/css-declarations";

const CANVAS = { clientWidth: 1440, clientHeight: 900 } as HTMLElement;
const ROOM_WIDTH_M = 3.2;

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
  const projected = new THREE.Vector3(...point).project(cameraAt(OVERVIEW));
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

describe("the anchors of the width label", () => {
  it("stand on the foot of the front plane, at its middle and its two ends, on wall A", () => {
    const anchors = layoutWidthLabel({
      wall: "A",
      frame: frameOf({ x: 1.3, z: 0.29, w: 0.6, d: 0.58 }),
      roomWidthM: ROOM_WIDTH_M,
      project: projectorFor(),
    });

    // Wall A walks +x and fronts +z: the front plane is 0.29 + 0.29 from the wall, at the floor.
    expectPixelsAt(anchors?.centre, pixelOf([1.3, 0, 0.58]));
    expectPixelsAt(anchors?.lowerEnd, pixelOf([1.0, 0, 0.58]));
    expectPixelsAt(anchors?.higherEnd, pixelOf([1.6, 0, 0.58]));
  });

  it("stand on a wall B frame, whose +along is +z and whose front is +x", () => {
    const anchors = layoutWidthLabel({
      wall: "B",
      frame: frameOf({ x: 0.29, z: 2.0, ry: Math.PI / 2 }),
      roomWidthM: ROOM_WIDTH_M,
      project: projectorFor(),
    });

    expectPixelsAt(anchors?.centre, pixelOf([0.58, 0, 2.0]));
    expectPixelsAt(anchors?.lowerEnd, pixelOf([0.58, 0, 1.7]));
    expectPixelsAt(anchors?.higherEnd, pixelOf([0.58, 0, 2.3]));
  });

  it("stand on a wall C frame, whose +along is +z and whose front is -x", () => {
    const anchors = layoutWidthLabel({
      wall: "C",
      frame: frameOf({ x: ROOM_WIDTH_M - 0.29, z: 1.2, ry: -Math.PI / 2 }),
      roomWidthM: ROOM_WIDTH_M,
      project: projectorFor(),
    });

    expectPixelsAt(anchors?.centre, pixelOf([ROOM_WIDTH_M - 0.58, 0, 1.2]));
    expectPixelsAt(anchors?.lowerEnd, pixelOf([ROOM_WIDTH_M - 0.58, 0, 0.9]));
    expectPixelsAt(anchors?.higherEnd, pixelOf([ROOM_WIDTH_M - 0.58, 0, 1.5]));
  });

  it("stand at the frame's floor, not at the foot of a tall body's middle or a wall unit's underside", () => {
    const wallUnit = layoutWidthLabel({
      wall: "A",
      frame: frameOf({ y0: 1.4, h: 0.72 }),
      roomWidthM: ROOM_WIDTH_M,
      project: projectorFor(),
    });

    expectPixelsAt(wallUnit?.centre, pixelOf([1.3, 1.4, 0.58]));
  });

  it("come from the frame's width, not from anything a mounted mesh could add", () => {
    const narrow = layoutWidthLabel({
      wall: "A",
      frame: frameOf({ w: 0.4 }),
      roomWidthM: ROOM_WIDTH_M,
      project: projectorFor(),
    });

    expectPixelsAt(narrow?.higherEnd, pixelOf([1.5, 0, 0.58]));
    expectPixelsAt(narrow?.lowerEnd, pixelOf([1.1, 0, 0.58]));
  });

  it("read reversed in a right-hand room, where wall A runs the other way on the screen", () => {
    const anchors = layoutWidthLabel({
      wall: "A",
      frame: frameOf(),
      roomWidthM: ROOM_WIDTH_M,
      project: projectorFor({ isRightHand: true }),
    });

    expect(anchors?.higherEnd.xPx).toBeLessThan(anchors?.lowerEnd.xPx ?? 0);
  });
});

describe("a label whose middle is off the canvas", () => {
  it("is left out, though an end of its line may still be on it", () => {
    const anchors = layoutWidthLabel({
      wall: "A",
      frame: frameOf({ x: 2.0 }),
      roomWidthM: ROOM_WIDTH_M,
      project: (point) => ({
        xPx: point.x * 400,
        yPx: 450,
        isOnCanvas: point.x <= 1.9,
      }),
    });

    expect(anchors).toBeUndefined();
  });

  it("is left out when the camera looks away from the cabinet", () => {
    const camera = cameraAt({ eye: [4.3, 3, 5.3], look: [9, 1.35, 12] });
    const { project } = projectionOf({
      camera,
      canvas: CANVAS,
      room: new THREE.Group(),
    });

    expect(
      layoutWidthLabel({
        wall: "A",
        frame: frameOf(),
        roomWidthM: ROOM_WIDTH_M,
        project,
      }),
    ).toBeUndefined();
  });
});

describe("the label against the handles, at 1440 × 900", () => {
  const css = readFileSync(
    join(__dirname, "../../src/scene/selection-width-label.module.css"),
    "utf8",
  );
  const pxOf = (value: string | undefined): number =>
    Number.parseFloat(value ?? "NaN");
  const onDesktop = (property: string, className: string) =>
    declarationsFor(css, className, property).find(
      (declaration) => declaration.media === "",
    )?.value;

  /** The sizes the stylesheets give the handles (`selection-handles.module.css`): a 44 px circle, a 62 × 72 pill. */
  const MOVE_HALF = { width: 22, height: 22 };
  const EXTEND_HALF = { width: 31, height: 36 };
  const TICK_HALF_HEIGHT_PX = 6;

  interface Box {
    readonly left: number;
    readonly right: number;
    readonly top: number;
    readonly bottom: number;
  }

  function boxAround(
    centre: { readonly xPx: number; readonly yPx: number },
    half: { readonly width: number; readonly height: number },
  ): Box {
    return {
      left: centre.xPx - half.width,
      right: centre.xPx + half.width,
      top: centre.yPx - half.height,
      bottom: centre.yPx + half.height,
    };
  }

  function boxesOverlap(first: Box, second: Box): boolean {
    return (
      first.left < second.right &&
      first.right > second.left &&
      first.top < second.bottom &&
      first.bottom > second.top
    );
  }

  /** The pill's floor size and the line, with its ticks, as the stylesheet draws them. */
  function labelBoxes(
    anchors: NonNullable<ReturnType<typeof layoutWidthLabel>>,
  ) {
    const dropPx = pxOf(onDesktop("--label-drop", "layer"));
    const pillHalf = {
      width: pxOf(onDesktop("min-width", "pill")) / 2,
      height: pxOf(onDesktop("height", "pill")) / 2,
    };
    const dropped = (point: {
      readonly xPx: number;
      readonly yPx: number;
    }) => ({
      xPx: point.xPx,
      yPx: point.yPx + dropPx,
    });
    const pillBox = boxAround(dropped(anchors.centre), pillHalf);
    return [...lineBoxes(anchors, dropped), pillBox];
  }

  /** The line is slanted where the wall is seen at an angle, so a bounding box of it would claim the empty corner
   *  above it: it is taken as a run of 2 px steps along it, with a tall box at each end for the tick. */
  function lineBoxes(
    { lowerEnd, higherEnd }: NonNullable<ReturnType<typeof layoutWidthLabel>>,
    dropped: (point: { readonly xPx: number; readonly yPx: number }) => {
      readonly xPx: number;
      readonly yPx: number;
    },
  ): Box[] {
    const length = Math.hypot(
      higherEnd.xPx - lowerEnd.xPx,
      higherEnd.yPx - lowerEnd.yPx,
    );
    const steps = Math.ceil(length / 2);
    const stepBoxes = Array.from({ length: steps + 1 }, (_, step) => {
      const along = step / steps;
      return boxAround(
        dropped({
          xPx: lowerEnd.xPx + (higherEnd.xPx - lowerEnd.xPx) * along,
          yPx: lowerEnd.yPx + (higherEnd.yPx - lowerEnd.yPx) * along,
        }),
        { width: 1, height: 0.75 },
      );
    });
    const tickBoxes = [lowerEnd, higherEnd].map((end) =>
      boxAround(dropped(end), { width: 0.75, height: TICK_HALF_HEIGHT_PX }),
    );
    return [...stepBoxes, ...tickBoxes];
  }

  function moveButton(domainSide: "lower" | "higher"): PositionMoveButton {
    return {
      screenSide: "left",
      domainSide,
      label: `move ${domainSide}`,
      accessibleName: `move ${domainSide}`,
      isDisabled: false,
      isBesideCorner: false,
    };
  }

  function extendButton(domainSide: "lower" | "higher"): PositionExtendButton {
    return {
      screenSide: "right",
      domainSide,
      label: "+200",
      accessibleName: "extend",
      widthMm: 800,
      gapMm: 200,
      isDisabled: false,
    };
  }

  const SECTION: PositionSection = {
    kind: "position",
    title: "position row",
    moves: [moveButton("lower"), moveButton("higher")],
    extendWord: "extend",
    extensions: [extendButton("lower"), extendButton("higher")],
  };

  it("pins the drop and the pill's floor size it reads, so the boxes below are the stylesheet's", () => {
    expect(onDesktop("--label-drop", "layer")).toBe("32px");
    expect(onDesktop("min-width", "pill")).toBe("68px");
    expect(onDesktop("height", "pill")).toBe("22px");
  });

  /**
   * An open finding, not a ruling: the one meeting the sweep finds, listed so that the count cannot grow. *Perete B*
   * shows wall A almost edge-on, so its 900 mm body is narrower on the screen than the pill, and the pill's right end
   * reaches 5 px into the *+N* box beside it, whose foot is about 50 px lower than the body's (the wall falls away
   * toward the camera). No drop clears it (it would take 64 px); moving the pill off it needs the handles' own layout,
   * which this layer does not read. The sweep offers a *+N* on both sides of every body, so it is a superset of what the
   * panel offers. Delete the entry when the meeting is resolved.
   */
  const GRAZING_MEETINGS = ["wallB: p25 A w900 extend higher"];

  it("meets no move handle and no +N, on any body of the seeded L, in any preset, beyond the one listed finding", () => {
    const room = KITCHEN_L_DESIGN.room;
    const records = derivePlacementRecords(
      KITCHEN_L_DESIGN,
      KITCHEN_L_BODY_CATALOG,
    );
    let comparisons = 0;
    const meetings: string[] = [];

    for (const preset of cameraPresetsForRoom(room)) {
      const camera = new THREE.PerspectiveCamera(
        CAMERA_FIELD_OF_VIEW_DEGREES,
        CANVAS.clientWidth / CANVAS.clientHeight,
        0.01,
        500,
      );
      camera.position.set(...preset.position);
      camera.lookAt(...preset.target);
      camera.updateMatrixWorld();
      const { project } = projectionOf({
        camera,
        canvas: CANVAS,
        room: new THREE.Group(),
      });

      for (const record of records) {
        const anchors = layoutWidthLabel({
          wall: record.wall,
          frame: record.frame,
          roomWidthM: room.widthMm / 1000,
          project,
        });
        if (!anchors) continue;
        const handles = layoutHandles({
          selected: record,
          voids: [],
          roomWidthM: room.widthMm / 1000,
          section: SECTION,
          project,
        });
        for (const handle of handles) {
          const handleBox = boxAround(
            handle.point,
            handle.kind === "move" ? MOVE_HALF : EXTEND_HALF,
          );
          for (const labelBox of labelBoxes(anchors)) {
            comparisons += 1;
            if (boxesOverlap(handleBox, labelBox))
              meetings.push(
                `${preset.id}: ${record.id} ${record.wall} w${String(record.widthMm)} ${handle.kind} ${handle.side}`,
              );
          }
        }
      }
    }

    expect(comparisons).toBeGreaterThan(100);
    expect([...new Set(meetings)]).toEqual(GRAZING_MEETINGS);
  });
});

describe("when a line is long enough to be drawn beside its pill", () => {
  const PILL_WIDTH_PX = 68;
  const CLEARANCE_BOTH_SIDES_PX = 16;
  const lineOf = (lineLengthPx: number) =>
    isLineLongerThanPill({ lineLengthPx, pillWidthPx: PILL_WIDTH_PX });

  it("is not drawn at the pill's width plus a clearance on each side, nor below it", () => {
    expect(lineOf(PILL_WIDTH_PX + CLEARANCE_BOTH_SIDES_PX)).toBe(false);
    expect(lineOf(PILL_WIDTH_PX)).toBe(false);
    expect(lineOf(0)).toBe(false);
  });

  it("is drawn once it is longer than the pill's width plus a clearance on each side", () => {
    expect(lineOf(PILL_WIDTH_PX + CLEARANCE_BOTH_SIDES_PX + 0.5)).toBe(true);
  });

  it("follows the pill's rendered width, which a longer text widens", () => {
    const lengthPx = 100;

    expect(
      isLineLongerThanPill({ lineLengthPx: lengthPx, pillWidthPx: 60 }),
    ).toBe(true);
    expect(
      isLineLongerThanPill({ lineLengthPx: lengthPx, pillWidthPx: 84 }),
    ).toBe(false);
  });
});
