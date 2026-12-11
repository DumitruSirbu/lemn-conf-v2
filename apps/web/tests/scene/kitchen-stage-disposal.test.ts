// SCENE-002: what happens when this component goes away, and what a selection leaves behind when it comes and goes.
//
// R3F's reconciler never disposes a `<primitive>` — it skips disposal when
// `instance.type === 'primitive'` — and every object the stage mounts is one, so the component's
// own effect cleanups are the entire teardown. This suite runs the effects the way React does:
// their cleanups are collected in declaration order and replayed in that order, which is exactly
// what React's unmount does, and it is what keeps the selection outline leaving `stage.room` before
// the stage teardown walks it.
import {
  derivePlacementRecords,
  freeColourFinish,
  KITCHEN_L_BODY_CATALOG,
  KITCHEN_L_DESIGN,
  paletteFinish,
  PALETTE_ENTRIES,
  type Finish,
  type PlacementRecord,
} from "@lemnaria/configurator-domain";
import { SELECTION_HIGHLIGHT_COLOR } from "@lemnaria/three-adapter";
import * as React from "react";
import * as THREE from "three";
import type { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  cleanups: [] as (() => void)[],
  disposeKitAndStage: vi.fn(),
  disposeOverflowMark: vi.fn(),
  disposeSelectionOutline: vi.fn(),
  outline: null as THREE.Group | null,
  /** Every geometry and material the real selection builder made, until the real disposer releases it. */
  undisposed: new Set<unknown>(),
  overflowMarks: [] as THREE.Group[],
  roomAtDisposal: null as readonly THREE.Object3D[] | null,
  roomsAtDisposal: [] as (readonly THREE.Object3D[])[],
  storeState: {} as Record<string, unknown>,
  threeState: {} as Record<string, unknown>,
}));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useEffect(effect: () => unknown) {
      const cleanup = effect();
      if (typeof cleanup === "function") {
        harness.cleanups.push(cleanup as () => void);
      }
    },
    useMemo<T>(factory: () => T): T {
      return factory();
    },
    useRef<T>(initial: T): { current: T } {
      return { current: initial };
    },
  };
});

vi.mock("@react-three/fiber", () => ({
  useFrame: vi.fn(),
  useThree<T>(selector: (state: Record<string, unknown>) => T): T {
    return selector(harness.threeState);
  },
}));

vi.mock("../../src/store/configurator-store", () => ({
  useConfiguratorStore<T>(selector: (state: Record<string, unknown>) => T): T {
    return selector(harness.storeState);
  },
}));

vi.mock("@lemnaria/three-adapter", async () => {
  const THREE = await import("three");
  // The selection is the real one: a mock that returned an empty group could not tell a disposed buffer from a leaked one.
  const actual = await vi.importActual<
    typeof import("@lemnaria/three-adapter")
  >("@lemnaria/three-adapter");
  harness.disposeSelectionOutline.mockImplementation(
    actual.disposeSelectionOutline,
  );
  const named = (name: string) => {
    const group = new THREE.Group();
    group.name = name;
    return group;
  };
  return {
    applyCornerDirection: vi.fn(),
    applyCornerDirectionToLightRig: vi.fn(),
    applyFinish: vi.fn(),
    buildKitchenShell: vi.fn(() => {
      const shell = new THREE.Group();
      shell.name = "kitchen_l_shape";
      return shell;
    }),
    buildOverflowMark: vi.fn(() => {
      const group = new THREE.Group();
      group.name = "overflow_mark";
      harness.overflowMarks.push(group);
      return { group };
    }),
    buildSelectionOutline: vi.fn(
      (input: Parameters<typeof actual.buildSelectionOutline>[0]) => {
        const built = actual.buildSelectionOutline(input);
        harness.outline = built.group;
        for (const owned of [built.line.geometry, built.line.material]) {
          harness.undisposed.add(owned);
          owned.addEventListener("dispose", () =>
            harness.undisposed.delete(owned),
          );
        }
        return built;
      },
    ),
    collectFronts: vi.fn(() => []),
    configureRenderer: vi.fn(),
    createBodyProbe: vi.fn(() => ({ measure: vi.fn() })),
    // Each part is named for the factory that made it, so the teardown's fields can be told apart: handed two
    // anonymous groups, a stage that had its ground and its blob the wrong way round looked the same.
    // The open-fronts view, inert here: these stages are not about it (`front-opener.test.ts` is).
    createFrontOpener: vi.fn(() => ({
      setOpen: vi.fn(),
      resync: vi.fn(),
      step: vi.fn(() => false),
      dispose: vi.fn(),
    })),
    createContactBlob: vi.fn(() => named("contact_blob")),
    createLightRig: vi.fn(() => ({
      fill: named("fill_light"),
      hemisphere: named("hemisphere_light"),
      key: named("key_light"),
    })),
    createPickingRaycaster: vi.fn(() => new THREE.Raycaster()),
    createShadowGround: vi.fn(() => named("shadow_ground")),
    createStudioEnvironment: vi.fn(() => new THREE.Texture()),
    disposeKitAndStage: harness.disposeKitAndStage,
    disposeOverflowMark: harness.disposeOverflowMark,
    disposeSelectionOutline: harness.disposeSelectionOutline,
    SELECTION_HIGHLIGHT_COLOR: actual.SELECTION_HIGHLIGHT_COLOR,
    SELECTION_OUTLINE_NAME: actual.SELECTION_OUTLINE_NAME,
    findCameraPreset: vi.fn(() => ({
      id: "overview",
      position: [4.3, 3, 5.3],
      target: [1.6, 1.35, 0.85],
    })),
    isDragGesture: vi.fn(() => false),
    makeKit: vi.fn(() => ({ M: {} })),
    pick: vi.fn(() => null),
    resizeShellToRoom: vi.fn(),
    seatObjectOnStage: vi.fn(),
    syncSolidBodies: vi.fn(),
    syncVoidMeshes: vi.fn(),
    applyCutaway: vi.fn(),
    cutawayWallsFor: vi.fn(() => []),
  };
});

import { KitchenStage } from "../../src/scene/kitchen-stage";

const OVERVIEW_VIEW = {
  kind: "fixed",
  position: [4.3, 3, 5.3],
  target: [1.6, 1.35, 0.85],
} as const;

/** One select and one deselect per cycle: the mount's effect builds the selection, and its cleanup releases it. */
const SELECT_DESELECT_CYCLES = 50;

interface DisposedStage {
  readonly kit: unknown;
  readonly room: THREE.Object3D;
  readonly ground: THREE.Object3D;
  readonly blob: THREE.Object3D;
  readonly lights: Record<string, THREE.Object3D>;
}

/** A placement the selection can be drawn from: the real record, so its frame and wall are the domain's own. */
const SELECTED_RECORD: PlacementRecord = (() => {
  const [first] = derivePlacementRecords(
    KITCHEN_L_DESIGN,
    KITCHEN_L_BODY_CATALOG,
  );
  if (!first) throw new Error("the seeded kitchen derives no placement");
  return first;
})();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("React", React);
  harness.cleanups = [];
  harness.outline = null;
  harness.undisposed = new Set();
  harness.overflowMarks = [];
  harness.roomAtDisposal = null;
  harness.roomsAtDisposal = [];
  harness.disposeKitAndStage.mockImplementation((stage: DisposedStage) => {
    harness.roomAtDisposal = [...stage.room.children];
    harness.roomsAtDisposal.push(harness.roomAtDisposal);
  });

  harness.storeState = {
    attachBodyProbe: vi.fn(),
    deselect: vi.fn(),
    design: KITCHEN_L_DESIGN,
    detachBodyProbe: vi.fn(),
    records: [SELECTED_RECORD],
    select: vi.fn(),
    selection: null,
    voids: [],
  };
  harness.threeState = {
    camera: new THREE.PerspectiveCamera(),
    controls: null,
    gl: {
      domElement: {
        addEventListener: vi.fn(),
        getBoundingClientRect: vi.fn(() => ({
          bottom: 1,
          height: 1,
          left: 0,
          right: 1,
          top: 0,
          width: 1,
        })),
        removeEventListener: vi.fn(),
      },
    },
    invalidate: vi.fn(),
    scene: new THREE.Scene(),
  };
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/**
 * Mounts the component and replays its cleanups the way React's unmount does — in the order the
 * effects were declared.
 *
 * That order is the coupling this file exists to pin. `useEffect` above pushes each cleanup as the
 * effect runs, so `harness.cleanups` is in source declaration order, and running it front to back
 * reproduces React's own unmount. It is why the outline test below can assert the outline has left
 * `stage.room` before `disposeKitAndStage` is called: swap the two `useEffect` blocks in
 * `kitchen-stage.tsx` and that assertion fails here.
 */
function mountAndUnmount(): void {
  KitchenStage({ view: OVERVIEW_VIEW });
  const cleanups = [...harness.cleanups];
  harness.cleanups = [];
  for (const cleanup of cleanups) cleanup();
}

function disposedStage(call: number): DisposedStage {
  const stage = harness.disposeKitAndStage.mock.calls[call]?.[0] as
    | DisposedStage
    | undefined;
  if (!stage) {
    throw new Error(
      `the stage teardown ran fewer than ${String(call + 1)} times`,
    );
  }
  return stage;
}

describe("KitchenStage teardown", () => {
  it("disposes the kit and the whole stage exactly once on unmount", () => {
    mountAndUnmount();

    expect(harness.disposeKitAndStage).toHaveBeenCalledTimes(1);
  });

  it("hands the teardown the kit, room, ground, blob and lights it mounted", () => {
    mountAndUnmount();

    const stage = disposedStage(0);
    expect(stage.kit).toBeDefined();
    expect(stage.room.name).toBe("kitchen_l_shape");
    expect(stage.ground.name).toBe("shadow_ground");
    expect(stage.blob.name).toBe("contact_blob");
    expect(
      Object.entries(stage.lights)
        .map(([field, light]) => [field, light.name])
        .sort(),
    ).toEqual([
      ["fill", "fill_light"],
      ["hemisphere", "hemisphere_light"],
      ["key", "key_light"],
    ]);
  });

  it("disposes each mount's own stage when the component is remounted", () => {
    mountAndUnmount();
    mountAndUnmount();

    expect(harness.disposeKitAndStage).toHaveBeenCalledTimes(2);
    expect(disposedStage(0).room).not.toBe(disposedStage(1).room);
  });

  it("disposes the mounted selection outline and detaches it before the stage teardown", () => {
    harness.storeState.selection = {
      kind: "placement",
      id: SELECTED_RECORD.id,
    };

    mountAndUnmount();

    const outline = harness.outline;
    expect(outline, "no selection outline was built").not.toBeNull();
    expect(harness.disposeSelectionOutline).toHaveBeenCalledTimes(1);
    expect(harness.disposeSelectionOutline).toHaveBeenCalledWith(outline);
    expect(harness.roomAtDisposal).not.toContain(outline);
  });

  it("leaves no outline to dispose when nothing was selected", () => {
    mountAndUnmount();

    expect(harness.disposeSelectionOutline).not.toHaveBeenCalled();
    expect(harness.disposeKitAndStage).toHaveBeenCalledTimes(1);
  });

  it("leaves no selection buffer undisposed and none mounted over fifty select and deselect cycles", () => {
    for (let cycle = 0; cycle < SELECT_DESELECT_CYCLES; cycle += 1) {
      harness.storeState.selection = {
        kind: "placement",
        id: SELECTED_RECORD.id,
      };
      mountAndUnmount();
      harness.storeState.selection = null;
      mountAndUnmount();
    }

    expect(harness.undisposed.size).toBe(0);
    expect(harness.disposeSelectionOutline).toHaveBeenCalledTimes(
      SELECT_DESELECT_CYCLES,
    );
    expect(harness.roomsAtDisposal).toHaveLength(2 * SELECT_DESELECT_CYCLES);
    for (const room of harness.roomsAtDisposal)
      expect(room.map((child) => child.name)).not.toContain(
        "selection_outline",
      );
  });

  // One amber for every finish: nothing here may choose the selection's colour from what the front is painted. The
  // adapter's builder takes no finish, so only the mount, with the finish on the stage, the kitchen and the record, can
  // show a finish reaching it.
  const FINISHES: readonly Finish[] = [
    ...PALETTE_ENTRIES.map((entry) => paletteFinish(entry.entryId)),
    freeColourFinish("#d97706"),
    freeColourFinish("#101010"),
  ];

  it.each(FINISHES)(
    "draws the selection in the one amber over a %o front",
    (finish) => {
      harness.storeState.records = [
        { ...SELECTED_RECORD, finishKey: finish, drawnFinish: finish },
      ];
      harness.storeState.selection = {
        kind: "placement",
        id: SELECTED_RECORD.id,
      };

      KitchenStage({ view: OVERVIEW_VIEW, finish });

      const marks = harness.outline?.children[0] as LineSegments2 | undefined;
      expect(marks?.material.color.getHex()).toBe(SELECTION_HIGHLIGHT_COLOR);
    },
  );
});
