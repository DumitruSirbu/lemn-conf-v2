// @vitest-environment happy-dom
//
// The canvas handles checked against what the domain commands do and where the domain's own gap lies, over generated
// rooms of every shape and both corner directions, at every camera preset the room offers. The layout tests already pin
// anchors to hand-written vectors on one camera; what no test there can see is whether a handle is *bound* to the side it
// stands on (the command's own along-wall shift answers that), whether its glyph and its accessible name describe the
// same screen side, and whether *+N* stands in the empty column the offer spends or somewhere near it.
//
// The expected pixel of every point is projected here with literal wall axes and the camera alone, never through the
// code under test.
import {
  cabinetDepthMmOf,
  cornerDirectionOf,
  generateKitchen,
  KITCHEN_L_DESIGN,
  type Design,
  type DesignPlacement,
  type DesignRoom,
  type MoveSide,
  type PlacementRecord,
} from "@lemnaria/configurator-domain";
import {
  applyCornerDirection,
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
import type { PanelView, PositionSection } from "@/panel/panel-model";
import { usePanelView } from "@/panel/use-panel-view";
import {
  clearPositionOutline,
  usePositionOutline,
} from "@/scene/position-outline";
import { registerSceneView } from "@/scene/scene-projection-registry";
import { projectionOf } from "@/scene/scene-projection";
import { SelectionHandles } from "@/scene/selection-handles";
import { useConfiguratorStore } from "@/store/configurator-store";

import { createFakeProbeFactory } from "../support/fake-body-probe";
import { yieldToTheEventLoop } from "../support/yield-to-the-event-loop";

const CANVAS_WIDTH_PX = 1440;
const CANVAS_HEIGHT_PX = 900;
const MM_PER_M = 1000;
/** A handle is placed to the pixel; a few pixels absorb the depth a void and a frame may differ by. */
const ANCHOR_TOLERANCE_PX = 3;
const EDGE_TOLERANCE_PX = 1;
/** Whole millimetres, as the document keeps them: two edges closer than this are one edge. */
const MEMBER_EDGE_TOLERANCE_M = 0.0005;

const FAKE_PROBE = createFakeProbeFactory();

function generated(room: DesignRoom): Design {
  const result = generateKitchen({
    room,
    occurredAt: "2026-12-01T00:00:00.000Z",
    probeAt: FAKE_PROBE,
  });
  if (!result.ok) throw new Error(`no kitchen for ${JSON.stringify(room)}`);
  return result.design;
}

const ROOMS: Readonly<Record<string, () => Design>> = {
  "left-hand L (the seeded one)": () => KITCHEN_L_DESIGN,
  "right-hand L": () =>
    generated({
      shape: "L",
      widthMm: 3560,
      depthMm: 4250,
      heightMm: 2700,
      cornerDirection: "right",
    }),
  U: () =>
    generated({
      shape: "U",
      widthMm: 3000,
      depthMm: 3000,
      wallCMm: 3000,
      heightMm: 2600,
    }),
  linear: () =>
    generated({
      shape: "linear",
      widthMm: 3700,
      depthMm: 3400,
      heightMm: 2600,
    }),
};

let container: HTMLDivElement;
let root: Root;
let unregisterScene: () => void;
let lastView: PanelView;
let openings = 0;

function Screen() {
  const view = usePanelView();
  lastView = view;
  return createElement("div", null, [
    createElement(SelectionHandles, { key: "handles", view }),
    createElement(EditorPanel, { key: "panel", view }),
  ]);
}

interface Stand {
  readonly camera: THREE.PerspectiveCamera;
  readonly mirror: 1 | -1;
  /** The U's walls the eye stands behind: not drawn, not pickable, and a selection on one is cleared. */
  readonly cutWalls: readonly string[];
}

/** The stage's own room (a group the corner direction reflects) seen from one of the room's own presets. */
function standAt(design: Design, presetId: string): Stand {
  const preset = cameraPresetsForRoom(design.room).find(
    (candidate) => candidate.id === presetId,
  );
  if (!preset) throw new Error(`the room offers no preset ${presetId}`);
  const camera = new THREE.PerspectiveCamera(
    CAMERA_FIELD_OF_VIEW_DEGREES,
    CANVAS_WIDTH_PX / CANVAS_HEIGHT_PX,
    0.01,
    500,
  );
  camera.position.set(...preset.position);
  camera.lookAt(...preset.target);
  camera.updateMatrixWorld();
  const direction = cornerDirectionOf(design.room);
  const room = new THREE.Group();
  applyCornerDirection(room, direction);
  const canvas = document.createElement("canvas");
  Object.defineProperty(canvas, "clientWidth", { value: CANVAS_WIDTH_PX });
  Object.defineProperty(canvas, "clientHeight", { value: CANVAS_HEIGHT_PX });
  act(() => {
    unregisterScene();
    unregisterScene = registerSceneView(projectionOf({ camera, canvas, room }));
  });
  return {
    camera,
    mirror: direction === "right" ? -1 : 1,
    cutWalls: cutawayWallsFor(
      preset.position,
      design.room,
      cabinetDepthMmOf(design),
    ),
  };
}

/** The same room seen by a camera the customer has orbited to: anywhere, as `OrbitControls` is not restricted. */
function standAtEye(
  design: Design,
  eye: readonly [number, number, number],
  look: readonly [number, number, number],
): Stand {
  const camera = new THREE.PerspectiveCamera(
    CAMERA_FIELD_OF_VIEW_DEGREES,
    CANVAS_WIDTH_PX / CANVAS_HEIGHT_PX,
    0.01,
    500,
  );
  camera.position.set(...eye);
  camera.lookAt(...look);
  camera.updateMatrixWorld();
  const direction = cornerDirectionOf(design.room);
  const room = new THREE.Group();
  applyCornerDirection(room, direction);
  const canvas = document.createElement("canvas");
  Object.defineProperty(canvas, "clientWidth", { value: CANVAS_WIDTH_PX });
  Object.defineProperty(canvas, "clientHeight", { value: CANVAS_HEIGHT_PX });
  act(() => {
    unregisterScene();
    unregisterScene = registerSceneView(projectionOf({ camera, canvas, room }));
  });
  return {
    camera,
    mirror: direction === "right" ? -1 : 1,
    cutWalls: cutawayWallsFor(eye, design.room, cabinetDepthMmOf(design)),
  };
}

function presetIdsOf(design: Design): string[] {
  return cameraPresetsForRoom(design.room).map((preset) => preset.id);
}

function open(design: Design, removing: readonly string[], selectedId: string) {
  act(() => {
    const store = useConfiguratorStore.getState();
    store.hydrate({
      design,
      designId: `oracle-${String(openings++)}`,
      revision: "1",
      canWrite: true,
    });
    store.attachBodyProbe(createFakeProbeFactory());
    for (const id of removing) {
      store.select({ kind: "placement", id });
      store.remove();
    }
    store.select({ kind: "placement", id: selectedId });
  });
}

function recordsNow(): readonly PlacementRecord[] {
  return useConfiguratorStore.getState().records;
}

function alongOf(record: Pick<PlacementRecord, "wall" | "frame">): number {
  return record.wall === "A" ? record.frame.x : record.frame.z;
}

/** A point of the room's own metres, at `alongM` of the record's wall, mid-height, on its front plane: the wall's axes
 *  written out (A runs along +x and faces +z, B along +z and faces +x, C along +z and faces -x). */
function worldPointAt(
  record: PlacementRecord,
  alongM: number,
  mirror: 1 | -1,
): THREE.Vector3 {
  const { frame, wall } = record;
  const y = frame.y0 + frame.h / 2;
  const point =
    wall === "A"
      ? new THREE.Vector3(alongM, y, frame.z + frame.d / 2)
      : new THREE.Vector3(
          frame.x + (wall === "B" ? 1 : -1) * (frame.d / 2),
          y,
          alongM,
        );
  point.x *= mirror;
  return point;
}

function pixelOf(point: THREE.Vector3, camera: THREE.Camera) {
  const projected = point.clone().project(camera);
  return {
    xPx: ((projected.x + 1) / 2) * CANVAS_WIDTH_PX,
    yPx: ((1 - projected.y) / 2) * CANVAS_HEIGHT_PX,
  };
}

/** The deepest a cabinet body stands from its wall, with room to spare: a gap's voids are as deep as the column that
 *  was cleared, which is not the depth of the body beside it. */
const GAP_DEPTH_M = 0.8;

interface Pixel {
  readonly xPx: number;
  readonly yPx: number;
}

/** The gap's centre line in the pixels: from the wall plane to `GAP_DEPTH_M` out of it, at the selected body's
 *  mid-height. The handle may stand anywhere on it (the gap's own front plane, the body's own) and nowhere beside it. */
function depthLineAt(
  record: PlacementRecord,
  alongM: number,
  mirror: 1 | -1,
  camera: THREE.Camera,
  heightFraction = 0.5,
): readonly [Pixel, Pixel] {
  const { frame, wall } = record;
  const y = frame.y0 + frame.h * heightFraction;
  const wallPlane =
    wall === "A"
      ? frame.z - frame.d / 2
      : frame.x + (wall === "B" ? -1 : 1) * (frame.d / 2);
  const outwards = wall === "C" ? -1 : 1;
  const at = (depthM: number) => {
    const fixed = wallPlane + outwards * depthM;
    const point =
      wall === "A"
        ? new THREE.Vector3(alongM, y, fixed)
        : new THREE.Vector3(fixed, y, alongM);
    point.x *= mirror;
    return pixelOf(point, camera);
  };
  return [at(0), at(GAP_DEPTH_M)];
}

/** The sheet a +N may stand on: the gap's centre line at mid-height, and the same line carried down to the body's
 *  underside. A +N that would cover a move handle steps down its centre line, so mid-height is where it starts and the
 *  floor where it must stop; between them it is still in the gap. */
function distanceToSheet(
  point: Pixel,
  [upper, lower]: readonly [readonly [Pixel, Pixel], readonly [Pixel, Pixel]],
) {
  const corners = [upper[0], upper[1], lower[1], lower[0]];
  const crosses = corners.map((from, index) => {
    const to = corners[(index + 1) % corners.length] ?? from;
    return (
      (to.xPx - from.xPx) * (point.yPx - from.yPx) -
      (to.yPx - from.yPx) * (point.xPx - from.xPx)
    );
  });
  if (crosses.every((c) => c >= 0) || crosses.every((c) => c <= 0)) return 0;
  return Math.min(
    ...corners.map((from, index) =>
      distanceToSegment(point, [
        from,
        corners[(index + 1) % corners.length] ?? from,
      ]),
    ),
  );
}

function distanceToSegment(point: Pixel, [from, to]: readonly [Pixel, Pixel]) {
  const dx = to.xPx - from.xPx;
  const dy = to.yPx - from.yPx;
  const lengthSquared = dx * dx + dy * dy;
  const along =
    lengthSquared === 0
      ? 0
      : Math.max(
          0,
          Math.min(
            1,
            ((point.xPx - from.xPx) * dx + (point.yPx - from.yPx) * dy) /
              lengthSquared,
          ),
        );
  return Math.hypot(
    point.xPx - (from.xPx + along * dx),
    point.yPx - (from.yPx + along * dy),
  );
}

function isWhollyOnCanvas(line: readonly [Pixel, Pixel]): boolean {
  return line.every(
    ({ xPx, yPx }) =>
      xPx >= 0 && xPx <= CANVAS_WIDTH_PX && yPx >= 0 && yPx <= CANVAS_HEIGHT_PX,
  );
}

function handles(kind: "move" | "extend"): HTMLButtonElement[] {
  return [
    ...container.querySelectorAll<HTMLButtonElement>(
      `[data-testid="canvas-handle-${kind}"]`,
    ),
  ];
}

function handlePixel(handle: HTMLElement) {
  return {
    xPx: Number.parseFloat(handle.style.left),
    yPx: Number.parseFloat(handle.style.top),
  };
}

function positionSection(): PositionSection {
  if (lastView.kind !== "open") throw new Error("the panel is closed");
  const section = lastView.sections.find(
    (candidate): candidate is PositionSection => candidate.kind === "position",
  );
  if (!section) throw new Error("the panel has no position section");
  return section;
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

beforeEach(() => {
  vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  unregisterScene = () => undefined;
});

// Back-to-back synchronous tests are one block for their sum (the runner steps from one to the next on microtasks), and
// this file's add up to 13 s: past a loaded runner's 60 s RPC timeout the run ends with an unhandled error.
afterEach(async () => {
  act(() => {
    root.unmount();
  });
  container.remove();
  act(() => {
    unregisterScene();
  });
  clearPositionOutline();
  useConfiguratorStore.getState().detachBodyProbe();
  useConfiguratorStore.getState().deselect();
  vi.unstubAllGlobals();
  await yieldToTheEventLoop();
});

/** Whether a corner piece of one corner stands on each of the two walls: the two walls meet there. */
function sharesACornerWith(
  records: readonly PlacementRecord[],
  wall: PlacementRecord["wall"],
  otherWall: PlacementRecord["wall"],
): boolean {
  const cornersOn = (onWall: PlacementRecord["wall"]) =>
    records
      .filter((record) => record.wall === onWall && record.corner !== undefined)
      .map((record) => record.corner);
  const here = cornersOn(wall);
  return cornersOn(otherWall).some((corner) => here.includes(corner));
}

describe.each(Object.entries(ROOMS))("in the %s", (_name, makeDesign) => {
  const design = makeDesign();

  it("binds each ‹ or › to the side its own edge is on: the command shifts the body that way, and the handle stands on that edge, at every preset", () => {
    const failures: string[] = [];
    const initial = openRoot(design);
    for (const record of initial) {
      for (const presetId of presetIdsOf(design)) {
        const { camera, mirror } = standAt(design, presetId);
        open(design, [], record.id);
        mountOnce();
        for (const handle of handles("move")) {
          if (handle.getAttribute("aria-disabled") === "true") continue;
          const side = handle.getAttribute("data-side") as MoveSide;
          const sign = side === "higher" ? 1 : -1;
          const own = recordsNow().find(({ id }) => id === record.id);
          if (!own) throw new Error("the selected record vanished");
          const edgeM = alongOf(own) + (sign * own.frame.w) / 2;
          const expected = pixelOf(worldPointAt(own, edgeM, mirror), camera);
          const actual = handlePixel(handle);
          if (
            Math.abs(actual.xPx - expected.xPx) > EDGE_TOLERANCE_PX ||
            Math.abs(actual.yPx - expected.yPx) > EDGE_TOLERANCE_PX
          )
            failures.push(
              `${record.id}@${presetId} ${side}: handle at ${actual.xPx.toFixed(1)},${actual.yPx.toFixed(1)}, edge at ${expected.xPx.toFixed(1)},${expected.yPx.toFixed(1)}`,
            );

          hover(handle);
          const predicted = usePositionOutline
            .getState()
            .outline?.records.find(({ id }) => id === record.id);
          // A jump over a corner (ADR 0196) stands the body on that corner's other wall, where an along-wall shift
          // is not defined; which way it moves on screen is the screen-direction check's, not this one's.
          const isJump = predicted !== undefined && predicted.wall !== own.wall;
          if (isJump) {
            if (!sharesACornerWith(recordsNow(), own.wall, predicted.wall))
              failures.push(
                `${record.id}@${presetId} ${side}: jumps from wall ${own.wall} to wall ${predicted.wall}, which share no corner`,
              );
          } else {
            const shiftM = predicted ? alongOf(predicted) - alongOf(own) : 0;
            if (Math.sign(shiftM) !== sign)
              failures.push(
                `${record.id}@${presetId} ${side}: the command shifts it ${shiftM.toFixed(3)} m along the wall`,
              );
          }
          leave(handle);
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it("wears a glyph that names the same screen side as its accessible name, at every preset", () => {
    const failures: string[] = [];
    for (const record of openRoot(design)) {
      for (const presetId of presetIdsOf(design)) {
        const { cutWalls } = standAt(design, presetId);
        // The stage clears a selection on a cut wall (it cannot be edited unseen), so no handle stands there.
        if (cutWalls.includes(record.wall)) continue;
        open(design, [], record.id);
        mountOnce();
        for (const handle of handles("move")) {
          const side = handle.getAttribute("data-side");
          const button = positionSection().moves.find(
            ({ domainSide }) => domainSide === side,
          );
          const wearsLeft = handle.getAttribute("data-glyph") === "‹";
          if (wearsLeft !== (button?.screenSide === "left"))
            failures.push(
              `${record.id} (wall ${record.wall}) @${presetId} ${String(side)}: wears ${String(handle.getAttribute("data-glyph"))}, named "${String(button?.accessibleName)}"`,
            );
        }
      }
    }
    expect(failures).toEqual([]);
  });
});

describe.each(Object.entries(ROOMS))(
  "the +N of an Extinde in the %s",
  (_name, makeDesign) => {
    const design = makeDesign();

    it("stands at the centre of the empty column the offer spends from, beside the whole column it extends, in every gap a deleted column opens", () => {
      const failures: string[] = [];
      let offersChecked = 0;
      const all = openRoot(design);
      for (const column of [...new Set(all.map(({ col }) => col))]) {
        const clearing = all
          .filter((record) => record.col === column)
          .map(({ id }) => id);
        for (const neighbour of all) {
          if (clearing.includes(neighbour.id)) continue;
          open(design, clearing, neighbour.id);
          const stillThere = recordsNow().find(({ id }) => id === neighbour.id);
          if (!stillThere) continue;
          mountOnce();
          offersChecked += checkExtendHandlesAtEveryPreset({
            design,
            selected: stillThere,
            clearedColumn: column,
            failures,
          }).offersChecked;
        }
      }
      // A sweep that checked nothing would pass on any room.
      expect(offersChecked).toBeGreaterThan(0);
      expect(failures).toEqual([]);
    });
  },
);

const LEVEL_GEOMETRY_MM = {
  base: { buildId: "base-drawer2-600", y0Mm: 0, heightMm: 820 },
  wall: { buildId: "open-shelf-600", y0Mm: 1500, heightMm: 700 },
} as const;

/** Starts built by hand, each with a member narrower than its own column, so the offer's `fromMm` (the column's) and
 *  the selected member's edge disagree. The M15 close audit counted 0 of 228 offers in the sweeps above beside such a
 *  member, so they cannot tell a +N read from the gap's void from one read from the member's edge. The rule a shipped
 *  kitchen cannot exercise owes a declared witness, not a moved fixture (ADR 0093), and the branch stays with its
 *  coverage converted (ADR 0123). The first start is the domain's mixed column (backlog 322,
 *  `position-actions.extend.test.ts`'s `mixedColumn`). Backlog 4's 800 mm base under two 400 mm
 *  uppers is not one: each upper keys its own column, and a hand-built copy of that start was offered no Extinde. */
const NARROW_MEMBER_STARTS = [
  {
    label: "a 300 mm base under a 500 mm wall cabinet, beside a 400 mm gap",
    placements: [
      seatedOnWallA("C-base", 550, "base", 300),
      seatedOnWallA("C-wall", 550, "wall", 500),
      seatedOnWallA("G-base", 1000, "base", 400),
      seatedOnWallA("G-wall", 1000, "wall", 400),
      seatedOnWallA("F-base", 2000, "base", 600),
    ],
    cleared: ["G-base", "G-wall"],
    selectedId: "C-base",
    gapLabel: "the 400 mm column",
  },
] as const;

function seatedOnWallA(
  id: string,
  alongMm: number,
  level: keyof typeof LEVEL_GEOMETRY_MM,
  widthMm: number,
): DesignPlacement {
  const { buildId, y0Mm, heightMm } = LEVEL_GEOMETRY_MM[level];
  return {
    id,
    wall: "A",
    alongMm,
    y0Mm,
    body: { buildId, widthMm, heightMm },
  };
}

describe.each(["left", "right"] as const)(
  "the +N of an Extinde beside a column wider than the member that is selected, in a %s-hand L",
  (cornerDirection) => {
    it.each(NARROW_MEMBER_STARTS)(
      "stands at the centre of the gap, beside the whole column, for $label, at every preset",
      ({ placements, cleared, selectedId, gapLabel }) => {
        const design: Design = {
          ...KITCHEN_L_DESIGN,
          room: { ...KITCHEN_L_DESIGN.room, cornerDirection },
          placements: [...placements],
        };
        const failures: string[] = [];
        open(design, cleared, selectedId);
        const selected = recordsNow().find(({ id }) => id === selectedId);
        if (!selected) throw new Error("the selected record vanished");
        mountOnce();

        const { offersChecked, mixedColumnOffersChecked } =
          checkExtendHandlesAtEveryPreset({
            design,
            selected,
            clearedColumn: gapLabel,
            failures,
          });

        expect(offersChecked).toBeGreaterThan(0);
        expect(mixedColumnOffersChecked).toBeGreaterThan(0);
        expect(failures).toEqual([]);
      },
    );
  },
);

interface ExtendCheck {
  readonly design: Design;
  readonly selected: PlacementRecord;
  readonly clearedColumn: string;
  readonly failures: string[];
}

/** Where each *+N* the open panel offers stands against the gap's centre line, at every preset of the room, and how
 *  many of the offers checked were beside a column wider than the selected member (the offer's `fromMm` is the
 *  column's, the member's own edge is not). */
function checkExtendHandlesAtEveryPreset(check: ExtendCheck): {
  readonly offersChecked: number;
  readonly mixedColumnOffersChecked: number;
} {
  const { design, selected, clearedColumn, failures } = check;
  let offersChecked = 0;
  let mixedColumnOffersChecked = 0;
  const offers = positionSection().extensions;
  if (offers.length === 0) return { offersChecked, mixedColumnOffersChecked };
  for (const presetId of presetIdsOf(design)) {
    const { camera, mirror } = standAt(design, presetId);
    for (const offer of offers) {
      const sign = offer.domainSide === "higher" ? 1 : -1;
      const members = recordsNow().filter(
        (record) =>
          record.wall === selected.wall && record.col === selected.col,
      );
      const edgeOf = (member: PlacementRecord) =>
        alongOf(member) + (sign * member.frame.w) / 2;
      const columnEdgeM = members
        .map(edgeOf)
        .reduce((outer, edge) =>
          sign > 0 ? Math.max(outer, edge) : Math.min(outer, edge),
        );
      const gapCentreM = columnEdgeM + (sign * offer.gapMm) / MM_PER_M / 2;
      const line = depthLineAt(selected, gapCentreM, mirror, camera);
      const floorLine = depthLineAt(selected, gapCentreM, mirror, camera, 0);
      const handle = handles("extend").find(
        (candidate) => candidate.getAttribute("data-side") === offer.domainSide,
      );
      offersChecked += 1;
      if (Math.abs(edgeOf(selected) - columnEdgeM) > MEMBER_EDGE_TOLERANCE_M)
        mixedColumnOffersChecked += 1;
      if (!handle) {
        if (isWhollyOnCanvas(line))
          failures.push(
            `${selected.id}@${presetId} ${offer.domainSide}: offered and in view, but no +N is drawn`,
          );
        continue;
      }
      const miss = distanceToSheet(handlePixel(handle), [line, floorLine]);
      if (miss > ANCHOR_TOLERANCE_PX)
        failures.push(
          `${selected.id} (column of ${String(members.length)}, ${(selected.frame.w * MM_PER_M).toFixed(0)} mm) @${presetId} ${offer.domainSide}, gap ${String(offer.gapMm)} mm after clearing ${clearedColumn}: ${miss.toFixed(1)} px from the gap's centre line`,
        );
    }
  }
  return { offersChecked, mixedColumnOffersChecked };
}

/** The records of `design` before anything is cleared, read through a store that holds it. */
function openRoot(design: Design): readonly PlacementRecord[] {
  act(() => {
    useConfiguratorStore.getState().hydrate({
      design,
      designId: `oracle-${String(openings++)}`,
      revision: "1",
      canWrite: true,
    });
  });
  return recordsNow();
}

function mountOnce(): void {
  act(() => {
    root.render(createElement(Screen));
  });
}

describe.each(Object.entries(ROOMS))(
  "after an orbit to an eye in front of the wall, in the %s",
  (_name, makeDesign) => {
    const design = makeDesign();
    const AZIMUTHS_DEG = [-70, -45, -20, 0, 20, 45, 70];
    const DISTANCES_M = [2.5, 6];
    const HEIGHTS_M = [0.9, 3.5];

    /** An eye at `azimuthDeg` from the wall's front normal, `distanceM` out, looking at the body's own front. */
    function eyeInFrontOf(
      record: PlacementRecord,
      azimuthDeg: number,
      distanceM: number,
      heightM: number,
    ): [number, number, number] {
      const { frame, wall } = record;
      const radians = (azimuthDeg * Math.PI) / 180;
      const normal = wall === "A" ? [0, 1] : [wall === "B" ? 1 : -1, 0];
      const tangent = wall === "A" ? [1, 0] : [0, 1];
      const toward = (axis: 0 | 1) =>
        distanceM *
        ((normal[axis] ?? 0) * Math.cos(radians) +
          (tangent[axis] ?? 0) * Math.sin(radians));
      return [frame.x + toward(0), heightM, frame.z + toward(1)];
    }

    it("keeps the glyph and the accessible name on the same screen side wherever the eye is in front of the body's wall", () => {
      const failures: string[] = [];
      for (const record of openRoot(design)) {
        for (const azimuth of AZIMUTHS_DEG)
          for (const distance of DISTANCES_M)
            for (const height of HEIGHTS_M) {
              const eye = eyeInFrontOf(record, azimuth, distance, height);
              // A room is mirrored about x = 0, so a right-hand room's wall B stands at the mirrored place.
              const mirror =
                cornerDirectionOf(design.room) === "right" ? -1 : 1;
              const mirroredEye: [number, number, number] = [
                eye[0] * mirror,
                eye[1],
                eye[2],
              ];
              const frame = record.frame;
              const { cutWalls } = standAtEye(design, mirroredEye, [
                frame.x * mirror,
                1.0,
                frame.z,
              ]);
              if (cutWalls.includes(record.wall)) continue;
              open(design, [], record.id);
              mountOnce();
              for (const handle of handles("move")) {
                const side = handle.getAttribute("data-side");
                const button = positionSection().moves.find(
                  ({ domainSide }) => domainSide === side,
                );
                const wearsLeft = handle.getAttribute("data-glyph") === "‹";
                if (wearsLeft !== (button?.screenSide === "left"))
                  failures.push(
                    `${record.id} (wall ${record.wall}) eye ${String(azimuth)} deg, ${String(distance)} m, ${String(height)} m: ${String(side)} wears ${String(handle.getAttribute("data-glyph"))}, named "${String(button?.accessibleName)}"`,
                  );
              }
            }
      }
      expect(failures).toEqual([]);
    });
  },
);
