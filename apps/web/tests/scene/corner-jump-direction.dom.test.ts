// @vitest-environment happy-dom
//
// A jump over a corner, seen from the default camera: the button a customer presses moves the selected body the way its
// label says. The panel's *Mută la stânga* and *Mută la dreapta* are pressed as rendered, on every column of four
// corners (a left-hand L, a right-hand L, a U's left corner and its right corner) from each of the corner's two walls.
// The body's centre is projected here through the room's own overview preset, with the wall axes written out and the
// reflection of a right-hand room applied by hand, so neither the panel's mapping nor the scene's projection helper
// is the instrument that checks itself.
//
// Which presses are jumps comes from `positionActionsFor(...).move[side].acrossCorner` on the store's held design, and
// from nothing the move predicts. A direction that fails is a finding for the architect (ADR 0191 decision 4: the one
// mapping is `crossesOnScreen`), never a reason for a second mapping here.
import {
  cabinetDepthMmOf,
  cornerDirectionOf,
  generateKitchen,
  positionActionsFor,
  type Design,
  type DesignRoom,
  type DesignWall,
  type MoveSide,
  type PlacementRecord,
} from "@lemnaria/configurator-domain";
import {
  cameraPresetsForRoom,
  CAMERA_FIELD_OF_VIEW_DEGREES,
  cutawayWallsFor,
} from "@lemnaria/three-adapter";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/i18n/use-content", async () => {
  const { ro } = await import("../support/romanian-content");
  return { useContent: () => ro };
});

import { EditorPanel } from "@/panel/editor-panel";
import type {
  PanelView,
  PositionMoveButton,
  PositionSection,
  ScreenSide,
} from "@/panel/panel-model";
import { clearPositionOutcome } from "@/panel/position-actions";
import { usePanelView } from "@/panel/use-panel-view";
import { clearPositionOutline } from "@/scene/position-outline";
import { useConfiguratorStore } from "@/store/configurator-store";

import { createFakeProbeFactory } from "../support/fake-body-probe";

const CANVAS_WIDTH_PX = 1440;
const CANVAS_HEIGHT_PX = 900;
const DEFAULT_PRESET_ID = "overview";
/** A body that moves across a corner moves by at least a column; below a pixel it did not move on screen. */
const MINIMUM_SHIFT_PX = 1;
/** Two projections of one body at one place: the arithmetic's noise, not a move. */
const SAME_PLACE_PX = 0.01;
const FAKE_PROBE = createFakeProbeFactory();
const OCCURRED_AT = "2026-12-01T00:00:00.000Z";

function generated(room: DesignRoom): Design {
  const result = generateKitchen({
    room,
    occurredAt: OCCURRED_AT,
    probeAt: FAKE_PROBE,
  });
  if (!result.ok) throw new Error(`no kitchen for ${JSON.stringify(room)}`);
  return result.design;
}

const L_ROOM = {
  shape: "L",
  widthMm: 3600,
  depthMm: 2400,
  heightMm: 2600,
} as const;

const ROOMS: Readonly<Record<string, () => Design>> = {
  "left-hand L": () => generated({ ...L_ROOM, cornerDirection: "left" }),
  "right-hand L": () => generated({ ...L_ROOM, cornerDirection: "right" }),
  U: () =>
    generated({
      shape: "U",
      widthMm: 3000,
      depthMm: 3000,
      wallCMm: 3000,
      heightMm: 2600,
    }),
};

/**
 * The screen side of the button that jumps, per room and per pair of walls, read once off the overview camera by hand:
 * the eye stands in front of wall A looking toward the back corner, wall B runs away from it on the left (the right in
 * a right-hand room), and wall C, a U's, on the right. A body that crosses a corner goes toward the other wall.
 */
const EXPECTED_PRESS_BY_CELL: Readonly<Record<string, ScreenSide>> = {
  "left-hand L: A->B": "left",
  "left-hand L: B->A": "right",
  "right-hand L: A->B": "right",
  "right-hand L: B->A": "left",
  "U: A->B": "left",
  "U: B->A": "right",
  "U: A->C": "right",
  "U: C->A": "left",
};

/** The floor of the sweep: the eight cells above, each seen at least once, and as many jumps as cells. */
const MINIMUM_JUMP_CELLS = Object.keys(EXPECTED_PRESS_BY_CELL).length;

let container: HTMLDivElement;
let root: Root;
let lastView: PanelView;
let openings = 0;

function Screen() {
  const view = usePanelView();
  lastView = view;
  return createElement(EditorPanel, { view });
}

beforeEach(() => {
  vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  clearPositionOutline();
  clearPositionOutcome();
  useConfiguratorStore.getState().detachBodyProbe();
  useConfiguratorStore.getState().deselect();
  vi.unstubAllGlobals();
});

function open(design: Design, selectedId: string): void {
  act(() => {
    const store = useConfiguratorStore.getState();
    store.hydrate({
      design,
      designId: `jump-direction-${String(openings++)}`,
      revision: "1",
      canWrite: true,
    });
    store.attachBodyProbe(createFakeProbeFactory());
    store.select({ kind: "placement", id: selectedId });
  });
}

function mountOnce(): void {
  act(() => {
    root.render(createElement(Screen));
  });
}

function recordsNow(): readonly PlacementRecord[] {
  return useConfiguratorStore.getState().records;
}

function recordOf(id: string): PlacementRecord {
  const found = recordsNow().find((record) => record.id === id);
  if (!found) throw new Error(`the held design has no placement ${id}`);
  return found;
}

function positionSection(): PositionSection {
  if (lastView.kind !== "open") throw new Error("the panel is closed");
  const section = lastView.sections.find(
    (candidate): candidate is PositionSection => candidate.kind === "position",
  );
  if (!section) throw new Error("the panel has no position section");
  return section;
}

// ---- The camera, by hand ----------------------------------------------------------------------------------------

interface Eye {
  readonly camera: THREE.PerspectiveCamera;
  readonly mirror: 1 | -1;
}

function defaultEyeOf(design: Design): Eye {
  const preset = cameraPresetsForRoom(design.room).find(
    (candidate) => candidate.id === DEFAULT_PRESET_ID,
  );
  if (!preset) throw new Error("the room offers no overview preset");
  const camera = new THREE.PerspectiveCamera(
    CAMERA_FIELD_OF_VIEW_DEGREES,
    CANVAS_WIDTH_PX / CANVAS_HEIGHT_PX,
    0.01,
    500,
  );
  camera.position.set(...preset.position);
  camera.lookAt(...preset.target);
  camera.updateMatrixWorld();
  return {
    camera,
    mirror: cornerDirectionOf(design.room) === "right" ? -1 : 1,
  };
}

/** A body's centre in canvas pixels. A point behind the camera projects mirrored, so it is refused, never read. */
function screenXOf(record: PlacementRecord, eye: Eye): number {
  const { frame } = record;
  const centre = new THREE.Vector3(
    eye.mirror * frame.x,
    frame.y0 + frame.h / 2,
    frame.z,
  );
  const inViewSpace = centre
    .clone()
    .applyMatrix4(eye.camera.matrixWorldInverse);
  if (inViewSpace.z >= 0)
    throw new Error(`${record.id} is behind the camera at the overview`);
  return ((centre.project(eye.camera).x + 1) / 2) * CANVAS_WIDTH_PX;
}

// ---- What the engine says, asked independently of the move --------------------------------------------------------

type VerdictOnASide = NonNullable<
  ReturnType<typeof positionActionsFor>
>["move"][MoveSide];

function engineVerdictOn(side: MoveSide): VerdictOnASide {
  const state = useConfiguratorStore.getState();
  if (!state.selection) throw new Error("nothing is selected");
  const actions = positionActionsFor({
    design: state.design,
    catalog: state.catalog,
    columns: state.recordedColumns,
    target: state.selection,
  });
  if (!actions) throw new Error("the engine has no actions for the selection");
  return actions.move[side];
}

const SIDES: readonly MoveSide[] = ["lower", "higher"];

/** The sides on which the engine says a press stands the column on another wall. */
function jumpSidesNow(): MoveSide[] {
  return SIDES.filter((side) => {
    const verdict = engineVerdictOn(side);
    return verdict.status === "available" && verdict.acrossCorner;
  });
}

/**
 * The rule the engine's flag must keep: a press changes the selected body's wall if and only if the verdict says it
 * jumps. Pure, so its own failure modes can be exercised with made-up inputs below.
 */
function judgeFlagAgainstWalls(input: {
  readonly acrossCorner: boolean;
  readonly wallBefore: DesignWall;
  readonly wallAfter: DesignWall;
}): string | undefined {
  const changedWall = input.wallBefore !== input.wallAfter;
  if (input.acrossCorner === changedWall) return undefined;
  return input.acrossCorner
    ? `the verdict says a jump but the body stays on wall ${input.wallBefore}`
    : `the verdict says no jump but the body goes from wall ${input.wallBefore} to wall ${input.wallAfter}`;
}

// ---- Pressing the rendered button ------------------------------------------------------------------------------

function pressRendered(button: PositionMoveButton): void {
  const element = container.querySelector<HTMLButtonElement>(
    `[data-testid="position-move-${button.screenSide}"]`,
  );
  if (!element) throw new Error(`no ${button.screenSide} button is rendered`);
  act(() => {
    element.click();
  });
}

function buttonFor(side: MoveSide): PositionMoveButton {
  const button = positionSection().moves.find(
    ({ domainSide }) => domainSide === side,
  );
  if (!button) throw new Error(`the panel has no button for ${side}`);
  return button;
}

/** Whether `after` is where a press toward `pressed` leaves a body that was at `before`. */
function movedToward(
  pressed: ScreenSide,
  before: number,
  after: number,
): boolean {
  return pressed === "left"
    ? after < before - MINIMUM_SHIFT_PX
    : after > before + MINIMUM_SHIFT_PX;
}

interface JumpObservation {
  readonly cell: string;
  readonly id: string;
  readonly pressed: ScreenSide;
  readonly pressedBack: ScreenSide;
  readonly landsOnCutWall: boolean;
  readonly failures: readonly string[];
}

/** Every selectable body of `design`, jumped wherever the engine offers a jump, and jumped back. */
function exerciseEveryJump(
  roomName: string,
  design: Design,
): JumpObservation[] {
  const eye = defaultEyeOf(design);
  const cutWalls = cutawayWallsFor(
    eye.camera.position.toArray() as [number, number, number],
    design.room,
    cabinetDepthMmOf(design),
  );
  const observations: JumpObservation[] = [];
  open(design, firstIdOf(design));
  for (const { id } of [...recordsNow()]) {
    open(design, id);
    mountOnce();
    for (const side of jumpSidesNow()) {
      observations.push(
        jumpAndBack({ roomName, design, id, side, eye, cutWalls }),
      );
      open(design, id);
      mountOnce();
    }
  }
  return observations;
}

function firstIdOf(design: Design): string {
  const [first] = design.placements;
  if (!first) throw new Error("the design has no placement");
  return first.id;
}

function jumpAndBack(input: {
  readonly roomName: string;
  readonly design: Design;
  readonly id: string;
  readonly side: MoveSide;
  readonly eye: Eye;
  readonly cutWalls: readonly string[];
}): JumpObservation {
  const { roomName, id, side, eye } = input;
  const failures: string[] = [];
  const before = recordOf(id);
  const xBefore = screenXOf(before, eye);
  const button = buttonFor(side);
  if (button.isDisabled)
    failures.push(
      `${id} ${side}: the engine offers the jump, the button is disabled`,
    );
  pressRendered(button);

  const landed = recordOf(id);
  const xLanded = screenXOf(landed, eye);
  const cell = `${roomName}: ${before.wall}->${landed.wall}`;
  const flagFailure = judgeFlagAgainstWalls({
    acrossCorner: true,
    wallBefore: before.wall,
    wallAfter: landed.wall,
  });
  if (flagFailure) failures.push(`${cell} ${id}: ${flagFailure}`);
  if (!movedToward(button.screenSide, xBefore, xLanded))
    failures.push(
      `${cell} ${id}: pressed ${button.screenSide} and the centre went ${xBefore.toFixed(1)} -> ${xLanded.toFixed(1)} px`,
    );

  const back = jumpBack(id, before, eye);
  failures.push(...back.failures.map((failure) => `${cell} ${id}: ${failure}`));
  return {
    cell,
    id,
    pressed: button.screenSide,
    pressedBack: back.pressed,
    landsOnCutWall: input.cutWalls.includes(landed.wall),
    failures,
  };
}

/** The press that returns the body to the wall it left: found among the engine's jump sides, pressed as rendered. */
function jumpBack(
  id: string,
  original: PlacementRecord,
  eye: Eye,
): { readonly pressed: ScreenSide; readonly failures: string[] } {
  const failures: string[] = [];
  const landed = recordOf(id);
  const xLanded = screenXOf(landed, eye);
  const backSides = jumpSidesNow().filter(
    (side) =>
      useConfiguratorStore
        .getState()
        .positionPreview({ kind: "move", side })
        ?.find((record) => record.id === id)?.wall === original.wall,
  );
  const [backSide] = backSides;
  if (backSide === undefined || backSides.length !== 1) {
    return {
      pressed: "left",
      failures: [
        `${String(backSides.length)} jumps lead back to wall ${original.wall}, expected exactly one`,
      ],
    };
  }
  const button = buttonFor(backSide);
  pressRendered(button);
  const returned = recordOf(id);
  const xReturned = screenXOf(returned, eye);
  if (!movedToward(button.screenSide, xLanded, xReturned))
    failures.push(
      `jumping back, pressed ${button.screenSide} and the centre went ${xLanded.toFixed(1)} -> ${xReturned.toFixed(1)} px`,
    );
  if (returned.wall !== original.wall)
    failures.push(
      `the jump back lands on wall ${returned.wall}, not ${original.wall}`,
    );
  if (Math.abs(xReturned - screenXOf(original, eye)) > SAME_PLACE_PX)
    failures.push("the jump back does not return the body to where it stood");
  return { pressed: button.screenSide, failures };
}

function observationsOfEveryRoom(): JumpObservation[] {
  return Object.entries(ROOMS).flatMap(([name, make]) =>
    exerciseEveryJump(name, make()),
  );
}

describe("a jump over a corner, as the default camera sees it", () => {
  it.each(Object.entries(ROOMS))(
    "moves the selected body's centre the way the pressed button says, and back the other way, in the %s",
    (roomName, makeDesign) => {
      const observations = exerciseEveryJump(roomName, makeDesign());

      expect(observations.length, "the room offers jumps").toBeGreaterThan(0);
      expect(observations.flatMap(({ failures }) => failures)).toEqual([]);
    },
  );

  it("is exercised on at least eight jumps, with each of the four corners seen from both of its walls", () => {
    const observations = observationsOfEveryRoom();

    const perCell = new Map<string, number>();
    for (const { cell } of observations)
      perCell.set(cell, (perCell.get(cell) ?? 0) + 1);
    expect(observations.length).toBeGreaterThanOrEqual(MINIMUM_JUMP_CELLS);
    expect([...perCell.keys()].sort()).toEqual(
      Object.keys(EXPECTED_PRESS_BY_CELL).sort(),
    );
    for (const [cell, count] of perCell)
      expect(count, `${cell} was jumped`).toBeGreaterThanOrEqual(1);
  });

  it("presses one button per corner side whichever body of the column is selected, and records the one that jumps back", () => {
    const pressedByCell = new Map<string, Set<string>>();
    const jumpsByCell = new Map<string, number>();
    for (const { cell, pressed, pressedBack } of observationsOfEveryRoom()) {
      const entry = pressedByCell.get(cell) ?? new Set<string>();
      entry.add(`${pressed}/back ${pressedBack}`);
      pressedByCell.set(cell, entry);
      jumpsByCell.set(cell, (jumpsByCell.get(cell) ?? 0) + 1);
    }
    const lines = [...pressedByCell]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(
        ([cell, presses]) =>
          `${cell}: pressed/back ${[...presses].join(", ")} (${String(jumpsByCell.get(cell))} jumps)`,
      );
    console.info(`[jump buttons]\n${lines.join("\n")}`);

    for (const [cell, presses] of pressedByCell) {
      expect(presses.size, `${cell}: one button per side`).toBe(1);
      const expected = EXPECTED_PRESS_BY_CELL[cell];
      const opposite = expected === "left" ? "right" : "left";
      expect([...presses], cell).toEqual([
        `${String(expected)}/back ${opposite}`,
      ]);
    }
  });

  it("reports whether the wall a jump lands on is one the overview camera cuts away", () => {
    const cutLandings = observationsOfEveryRoom()
      .filter(({ landsOnCutWall }) => landsOnCutWall)
      .map(({ cell }) => cell);

    expect([...new Set(cutLandings)]).toEqual([]);
  });
});

describe("the engine's jump flag against where the press puts the body", () => {
  it("agrees on every side of every body: the wall changes if and only if the verdict says jump", () => {
    const failures: string[] = [];
    let jumps = 0;
    let ordinaryMoves = 0;
    for (const [roomName, make] of Object.entries(ROOMS)) {
      const design = make();
      open(design, firstIdOf(design));
      for (const { id } of [...recordsNow()]) {
        open(design, id);
        for (const side of SIDES) {
          const verdict = engineVerdictOn(side);
          if (verdict.status !== "available") continue;
          const predicted = useConfiguratorStore
            .getState()
            .positionPreview({ kind: "move", side })
            ?.find((record) => record.id === id);
          if (!predicted) {
            failures.push(
              `${roomName} ${id} ${side}: available, no prediction`,
            );
            continue;
          }
          if (verdict.acrossCorner) jumps += 1;
          else ordinaryMoves += 1;
          const failure = judgeFlagAgainstWalls({
            acrossCorner: verdict.acrossCorner,
            wallBefore: recordOf(id).wall,
            wallAfter: predicted.wall,
          });
          if (failure) failures.push(`${roomName} ${id} ${side}: ${failure}`);
        }
      }
    }

    expect(jumps, "the sweep met jumps").toBeGreaterThan(0);
    expect(ordinaryMoves, "the sweep met ordinary moves").toBeGreaterThan(0);
    expect(failures).toEqual([]);
  });

  it("fails a non-jump side whose prediction changes the wall", () => {
    expect(
      judgeFlagAgainstWalls({
        acrossCorner: false,
        wallBefore: "A",
        wallAfter: "B",
      }),
    ).toBeDefined();
  });

  it("fails a jump side whose prediction stays on the wall", () => {
    expect(
      judgeFlagAgainstWalls({
        acrossCorner: true,
        wallBefore: "A",
        wallAfter: "A",
      }),
    ).toBeDefined();
  });

  it("passes the two honest cases", () => {
    expect(
      judgeFlagAgainstWalls({
        acrossCorner: true,
        wallBefore: "A",
        wallAfter: "B",
      }),
    ).toBeUndefined();
    expect(
      judgeFlagAgainstWalls({
        acrossCorner: false,
        wallBefore: "C",
        wallAfter: "C",
      }),
    ).toBeUndefined();
  });
});
