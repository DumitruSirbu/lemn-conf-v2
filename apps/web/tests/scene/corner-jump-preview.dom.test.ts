// @vitest-environment happy-dom
//
// The canvas handle that jumps a column over a corner, hovered, focused and pressed (ADR 0196 decision 11; DEVELOPMENT-
// SPEC §9 2a, §11 row 40). Hovering or focusing an enabled jump outlines where both columns would stand, on both
// walls, and pressing it applies the same move and outlines the bodies that moved. The expected frames are the other
// column's own, read off the held document before anything is pressed: a column jumps to the place its partner stood.
//
// Whether the dotted outline is *drawn*, and whether a click on a neighbour still selects it, are the browser's to see
// (raycasts and pixels): this file pins which frames the stage is told to outline.
import {
  cornerDirectionOf,
  generateKitchen,
  KITCHEN_L_DESIGN,
  type Design,
  type PlacementRecord,
} from "@lemnaria/configurator-domain";
import {
  applyCornerDirection,
  cameraPresetsForRoom,
  CAMERA_FIELD_OF_VIEW_DEGREES,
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
import { clearPositionOutcome } from "@/panel/position-actions";
import { usePanelView } from "@/panel/use-panel-view";
import {
  clearPositionOutline,
  usePositionOutline,
} from "@/scene/position-outline";
import { registerSceneView } from "@/scene/scene-projection-registry";
import { projectionOf } from "@/scene/scene-projection";
import { SelectionHandles } from "@/scene/selection-handles";
import { useConfiguratorStore } from "@/store/configurator-store";

import { ro } from "../support/romanian-content";
import { createFakeProbeFactory } from "../support/fake-body-probe";

const CANVAS_WIDTH_PX = 1440;
const CANVAS_HEIGHT_PX = 900;
const OCCURRED_AT = "2026-12-01T00:00:00.000Z";
/** Frames are in metres: two that differ by less than a tenth of a millimetre are one frame. */
const SAME_FRAME_M = 0.0001;

const OWNERS_ROOM = {
  shape: "L",
  widthMm: 3600,
  depthMm: 2400,
  heightMm: 2600,
  cornerDirection: "right",
} as const;

function ownersKitchen(): Design {
  const result = generateKitchen({
    room: OWNERS_ROOM,
    occurredAt: OCCURRED_AT,
    probeAt: createFakeProbeFactory(),
  });
  if (!result.ok) throw new Error("no kitchen for the owner's room");
  return result.design;
}

let container: HTMLDivElement;
let root: Root;
let unregisterScene: () => void;
let openings = 0;

function Screen() {
  const view = usePanelView();
  return createElement("div", null, [
    createElement(SelectionHandles, { key: "handles", view }),
    createElement(EditorPanel, { key: "panel", view }),
  ]);
}

beforeEach(() => {
  vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  unregisterScene = () => undefined;
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  act(() => {
    unregisterScene();
  });
  clearPositionOutline();
  clearPositionOutcome();
  useConfiguratorStore.getState().detachBodyProbe();
  useConfiguratorStore.getState().deselect();
  vi.unstubAllGlobals();
});

/** The room's own overview preset, projected over a 1440 x 900 canvas, registered as the scene the handles read. */
function standAtOverview(design: Design): void {
  const preset = cameraPresetsForRoom(design.room).find(
    ({ id }) => id === "overview",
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
  const room = new THREE.Group();
  applyCornerDirection(room, cornerDirectionOf(design.room));
  const canvas = document.createElement("canvas");
  Object.defineProperty(canvas, "clientWidth", { value: CANVAS_WIDTH_PX });
  Object.defineProperty(canvas, "clientHeight", { value: CANVAS_HEIGHT_PX });
  act(() => {
    unregisterScene = registerSceneView(projectionOf({ camera, canvas, room }));
  });
}

/** The design held and drawn, with nothing selected yet. */
function openDesign(design: Design): void {
  act(() => {
    const store = useConfiguratorStore.getState();
    store.hydrate({
      design,
      designId: `jump-preview-${String(openings++)}`,
      revision: "1",
      canWrite: true,
    });
    store.attachBodyProbe(createFakeProbeFactory());
  });
  act(() => {
    root.render(createElement(Screen));
  });
}

function selectPlacement(id: string): void {
  act(() => {
    useConfiguratorStore.getState().select({ kind: "placement", id });
  });
}

/** The owner's kitchen on screen at the overview, its columns read before anything moves, the sink's base selected. */
function openWithTheSinkSelected(): {
  readonly design: Design;
  readonly columns: Columns;
  readonly sinkBaseId: string;
} {
  const design = ownersKitchen();
  standAtOverview(design);
  openDesign(design);
  const columns = columnsOf(design);
  const sinkBaseId = baseIdOf(design, "A", "base-sink");
  selectPlacement(sinkBaseId);
  return { design, columns, sinkBaseId };
}

function recordsNow(): readonly PlacementRecord[] {
  return useConfiguratorStore.getState().records;
}

interface Columns {
  readonly sink: readonly PlacementRecord[];
  readonly dishwasher: readonly PlacementRecord[];
}

/** The column of the first body whose catalogue entry is `buildId`, on `wall`: every record that shares its `col`. */
function columnOf(
  design: Design,
  wall: "A" | "B",
  buildId: string,
): PlacementRecord[] {
  const baseId = baseIdOf(design, wall, buildId);
  const base = recordsNow().find((record) => record.id === baseId);
  if (!base) throw new Error(`no record for ${baseId}`);
  return recordsNow().filter(
    (record) => record.wall === wall && record.col === base.col,
  );
}

function baseIdOf(design: Design, wall: "A" | "B", buildId: string): string {
  const placement = design.placements.find(
    (candidate) =>
      candidate.wall === wall &&
      candidate.body.buildId === buildId &&
      candidate.y0Mm === 0,
  );
  if (!placement) throw new Error(`no ${buildId} on wall ${wall}`);
  return placement.id;
}

function columnsOf(design: Design): Columns {
  return {
    sink: columnOf(design, "A", "base-sink"),
    dishwasher: columnOf(design, "B", "base-dishwasher"),
  };
}

/** The handle for the domain side the engine says jumps: found by `data-side`, never by its glyph. */
function jumpHandle(): HTMLButtonElement {
  return jumpHandleOnSide("lower");
}

function jumpHandleOnSide(side: "lower" | "higher"): HTMLButtonElement {
  const handle = container.querySelector<HTMLButtonElement>(
    `[data-testid="canvas-handle-move"][data-side="${side}"]`,
  );
  if (!handle) throw new Error(`no handle stands on the ${side} side`);
  return handle;
}

function hover(element: Element): void {
  act(() => {
    element.dispatchEvent(
      new MouseEvent("pointerover", { bubbles: true, cancelable: true }),
    );
  });
}

function leave(element: Element): void {
  act(() => {
    element.dispatchEvent(
      new MouseEvent("pointerout", { bubbles: true, cancelable: true }),
    );
  });
}

function outlinedRecords(): readonly PlacementRecord[] {
  return usePositionOutline.getState().outline?.records ?? [];
}

function frameDiffersFrom(
  predicted: PlacementRecord,
  expected: PlacementRecord,
): boolean {
  const a = predicted.frame;
  const b = expected.frame;
  return (
    predicted.wall !== expected.wall ||
    [a.x - b.x, a.y0 - b.y0, a.z - b.z, a.w - b.w, a.h - b.h, a.d - b.d].some(
      (delta) => Math.abs(delta) > SAME_FRAME_M,
    )
  );
}

/**
 * Each member of a column is outlined at the frame of the partner's member on the same level, which is where it will
 * stand: the same wall, the same along-wall centre, the same depth from that wall.
 */
function expectEachMemberAtItsPartnersFrame(
  outlined: readonly PlacementRecord[],
  moving: readonly PlacementRecord[],
  partner: readonly PlacementRecord[],
): void {
  for (const member of moving) {
    const sameLevel = partner.find(
      (candidate) =>
        Math.abs(candidate.frame.y0 - member.frame.y0) < SAME_FRAME_M,
    );
    const predicted = outlined.find((record) => record.id === member.id);
    expect(sameLevel, `${member.id} has a partner on its level`).toBeDefined();
    expect(predicted, `${member.id} is outlined`).toBeDefined();
    if (!sameLevel || !predicted) continue;
    expect(
      frameDiffersFrom(predicted, sameLevel),
      `${member.id} is outlined on wall ${predicted.wall} at ${JSON.stringify(predicted.frame)}, expected wall ${sameLevel.wall} at ${JSON.stringify(sameLevel.frame)}`,
    ).toBe(false);
  }
}

function expectBothColumnsOutlinedOnBothWalls(
  outlined: readonly PlacementRecord[],
  columns: Columns,
): void {
  const expectedIds = [...columns.sink, ...columns.dishwasher]
    .map(({ id }) => id)
    .sort();
  expect(outlined.map(({ id }) => id).sort()).toEqual(expectedIds);
  expectEachMemberAtItsPartnersFrame(
    outlined,
    columns.sink,
    columns.dishwasher,
  );
  expectEachMemberAtItsPartnersFrame(
    outlined,
    columns.dishwasher,
    columns.sink,
  );
  expect(
    new Set(outlined.map(({ wall }) => wall)),
    "the outline stands on both walls",
  ).toEqual(new Set(["A", "B"]));
}

describe("the canvas handle that jumps a column over the corner", () => {
  it("is drawn enabled on the corner side, with the plain label as its name", () => {
    openWithTheSinkSelected();
    const handle = jumpHandle();

    expect(handle.getAttribute("aria-disabled")).toBe("false");
    expect(handle.getAttribute("aria-label")).toBe(ro.panel.position.moveRight);
  });

  it("outlines both columns on both walls when its pointer arrives, and nothing when it leaves", () => {
    const { columns } = openWithTheSinkSelected();
    const held = useConfiguratorStore.getState().design;

    const handle = jumpHandle();
    expect(outlinedRecords(), "nothing is outlined before").toHaveLength(0);
    hover(handle);

    expect(usePositionOutline.getState().outline?.source).toBe("preview");
    expectBothColumnsOutlinedOnBothWalls(outlinedRecords(), columns);
    expect(
      useConfiguratorStore.getState().design,
      "a preview applies nothing",
    ).toBe(held);

    leave(handle);
    expect(outlinedRecords()).toHaveLength(0);
  });

  it("is told apart from an ordinary move: the handle on the far side outlines columns of one wall only", () => {
    openWithTheSinkSelected();
    const ordinary = container.querySelector<HTMLButtonElement>(
      '[data-testid="canvas-handle-move"][data-side="higher"]',
    );
    if (!ordinary) throw new Error("no handle stands on the far side");

    hover(ordinary);

    expect(outlinedRecords().length).toBeGreaterThan(0);
    expect(new Set(outlinedRecords().map(({ wall }) => wall))).toEqual(
      new Set(["A"]),
    );
  });

  it("previews nothing and applies nothing where the column past the corner is another width", () => {
    standAtOverview(KITCHEN_L_DESIGN);
    openDesign(KITCHEN_L_DESIGN);
    selectPlacement("p0");
    const refused = jumpHandleOnSide("lower");
    const held = useConfiguratorStore.getState().design;

    expect(refused.getAttribute("aria-disabled")).toBe("true");
    hover(refused);
    act(() => {
      refused.focus();
    });
    act(() => {
      refused.click();
    });

    expect(outlinedRecords()).toHaveLength(0);
    expect(useConfiguratorStore.getState().design).toBe(held);
  });

  it("outlines the same frames when its focus arrives, and nothing when it leaves", () => {
    const { columns } = openWithTheSinkSelected();

    const handle = jumpHandle();
    act(() => {
      handle.focus();
    });

    expect(usePositionOutline.getState().outline?.source).toBe("preview");
    expectBothColumnsOutlinedOnBothWalls(outlinedRecords(), columns);

    act(() => {
      handle.blur();
    });
    expect(outlinedRecords()).toHaveLength(0);
  });

  it("applies the jump on a click, outlines the bodies that moved, and confirms it with the jump's line", () => {
    const { columns, sinkBaseId } = openWithTheSinkSelected();
    const before = useConfiguratorStore.getState().design;

    act(() => {
      jumpHandle().click();
    });

    const after = useConfiguratorStore.getState();
    expect(after.design).not.toBe(before);
    expect(
      after.records.find(({ id }) => id === sinkBaseId)?.wall,
      "the selected body stands on wall B",
    ).toBe("B");
    expect(usePositionOutline.getState().outline?.source).toBe("applied");
    expectBothColumnsOutlinedOnBothWalls(outlinedRecords(), columns);
    expect(
      container.querySelector('[data-testid="panel-notice"]')?.textContent,
    ).toBe(ro.panel.position.confirmMovedRightAcrossCorner);
    expect(after.selection).toEqual({ kind: "placement", id: sinkBaseId });
  });
});
