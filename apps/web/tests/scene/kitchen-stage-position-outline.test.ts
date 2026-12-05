// The dotted outline of where a hovered or just-applied *Poziție* action leaves its bodies, as the stage mounts it
// (DEVELOPMENT-SPEC §3.1 frames, §6.1 picking), and the camera it must leave alone. Harness as
// `kitchen-stage-direction-camera-hold.test.ts`: real effects with dependency tracking over a mocked renderer, with the
// real preview outline and the real `seatObjectOnStage`, so an applied action that re-seated the camera shows.
import {
  derivePlacementRecords,
  KITCHEN_L_BODY_CATALOG,
  KITCHEN_L_DESIGN,
} from "@lemnaria/configurator-domain";
import * as React from "react";
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface HookCell {
  deps: readonly unknown[] | undefined;
  value?: unknown;
  cleanup?: () => void;
}

const harness = vi.hoisted(() => ({
  cells: [] as {
    deps: readonly unknown[] | undefined;
    value?: unknown;
    cleanup?: () => void;
  }[],
  cursor: 0,
  buildKitchenShell: vi.fn(),
  invalidate: vi.fn(),
  kit: {} as Record<string, unknown>,
  makeKit: vi.fn(),
  referenceBuilder: vi.fn(),
  seatObjectOnStage: vi.fn(),
  resizeShellToRoom: vi.fn(),
  storeState: {} as Record<string, unknown>,
  syncSolidBodies: vi.fn(),
  threeState: {} as Record<string, unknown>,
}));

function sameDependencies(
  previous: readonly unknown[] | undefined,
  next: readonly unknown[] | undefined,
): boolean {
  if (!previous || !next) return false;
  return (
    previous.length === next.length &&
    previous.every((value, index) => Object.is(value, next[index]))
  );
}

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useEffect(effect: () => unknown, deps?: readonly unknown[]) {
      const cell: HookCell | undefined = harness.cells[harness.cursor];
      const index = harness.cursor++;
      if (cell && sameDependencies(cell.deps, deps)) return;
      cell?.cleanup?.();
      const cleanup = effect();
      harness.cells[index] =
        typeof cleanup === "function"
          ? { deps, cleanup: cleanup as () => void }
          : { deps };
    },
    useMemo<T>(factory: () => T, deps?: readonly unknown[]): T {
      const cell: HookCell | undefined = harness.cells[harness.cursor];
      const index = harness.cursor++;
      if (cell && sameDependencies(cell.deps, deps)) return cell.value as T;
      const value = factory();
      harness.cells[index] = { deps, value };
      return value;
    },
    useRef<T>(initial: T): { current: T } {
      const cell: HookCell | undefined = harness.cells[harness.cursor];
      const index = harness.cursor++;
      if (cell) return cell.value as { current: T };
      const ref = { current: initial };
      harness.cells[index] = { deps: [], value: ref };
      return ref;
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

vi.mock("@lemnaria/three-adapter", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@lemnaria/three-adapter")>();
  const THREE = await import("three");
  return {
    ...actual,
    applyFinish: vi.fn(),
    buildKitchenShell: harness.buildKitchenShell,
    buildOverflowMark: vi.fn(() => ({ group: new THREE.Group() })),
    buildSelectionOutline: vi.fn(() => ({ group: new THREE.Group() })),
    collectFronts: vi.fn(() => []),
    configureRenderer: vi.fn(),
    createBodyProbe: vi.fn(() => ({ measure: vi.fn() })),
    createContactBlob: vi.fn(() => new THREE.Mesh()),
    createStudioEnvironment: vi.fn(() => new THREE.Texture()),
    disposeKit: vi.fn(),
    disposeKitAndStage: vi.fn(),
    disposeOverflowMark: vi.fn(),
    disposeSelectionOutline: vi.fn(),
    makeKit: harness.makeKit,
    resizeShellToRoom: harness.resizeShellToRoom,
    seatObjectOnStage: harness.seatObjectOnStage,
    syncSolidBodies: harness.syncSolidBodies,
    syncVoidMeshes: vi.fn(),
    applyCutaway: vi.fn(),
    cutawayWallsFor: vi.fn(() => []),
  };
});

import { KitchenStage } from "../../src/scene/kitchen-stage";
import {
  clearPositionOutline,
  usePositionOutline,
} from "../../src/scene/position-outline";
import { useSceneProjection } from "../../src/scene/scene-projection-registry";

const { seatObjectOnStage: realSeatObjectOnStage } = await vi.importActual<
  typeof import("@lemnaria/three-adapter")
>("@lemnaria/three-adapter");

const RECORDS = derivePlacementRecords(
  KITCHEN_L_DESIGN,
  KITCHEN_L_BODY_CATALOG,
);

const FIXED_VIEW = {
  kind: "fixed" as const,
  position: [4.3, 3, 5.3] as [number, number, number],
  target: [1.6, 1.35, 0.85] as [number, number, number],
};

/** What `KitchenStage` returns, reduced to the objects it mounts: the room is the one named for the L's shape. */
function mountedRoom(): THREE.Object3D {
  harness.cursor = 0;
  const tree = KitchenStage({ view: FIXED_VIEW }) as React.ReactElement<{
    children: React.ReactElement<{ object: THREE.Object3D }>[];
  }>;
  const room = tree.props.children
    .map((child) => child.props.object)
    .find((object) => object.name === "kitchen_l_shape");
  if (!room) throw new Error("the stage mounted no room");
  return room;
}

function outlineGroupsOn(room: THREE.Object3D): THREE.Object3D[] {
  return room.children.filter(
    (child) => child.name === "position_preview_outline",
  );
}

function boxShell(): THREE.Group {
  const shell = new THREE.Group();
  const box = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.9, 0.6));
  box.position.set(1.6, 0.45, 0.3);
  shell.add(box);
  return shell;
}

beforeEach(() => {
  vi.clearAllMocks();
  harness.cells = [];
  harness.cursor = 0;
  vi.stubGlobal("React", React);
  harness.kit = { builders: { "kitchen-l": harness.referenceBuilder } };
  harness.makeKit.mockImplementation(() => harness.kit);
  harness.buildKitchenShell.mockImplementation(() => boxShell());
  harness.seatObjectOnStage.mockImplementation(realSeatObjectOnStage);
  harness.storeState = {
    attachBodyProbe: vi.fn(),
    deselect: vi.fn(),
    design: KITCHEN_L_DESIGN,
    detachBodyProbe: vi.fn(),
    records: RECORDS,
    select: vi.fn(),
    selection: null,
    voids: [],
  };
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(...FIXED_VIEW.position);
  harness.threeState = {
    camera,
    controls: {
      target: new THREE.Vector3(9.9, -1.1, 2.2),
      update: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    },
    gl: {
      domElement: { addEventListener: vi.fn(), removeEventListener: vi.fn() },
    },
    invalidate: harness.invalidate,
    scene: new THREE.Scene(),
  };
});

afterEach(() => {
  clearPositionOutline();
  vi.unstubAllGlobals();
});

describe("the dotted outline on the stage", () => {
  it("draws one box per outlined record on the room, and removes them when the outline goes", () => {
    const room = mountedRoom();
    expect(outlineGroupsOn(room)).toHaveLength(0);

    usePositionOutline.setState({
      outline: { source: "preview", records: RECORDS.slice(0, 3) },
    });

    const [group] = outlineGroupsOn(room);
    expect(outlineGroupsOn(room)).toHaveLength(1);
    expect(group?.children).toHaveLength(3);

    clearPositionOutline();

    expect(outlineGroupsOn(room)).toHaveLength(0);
    expect(group?.parent).toBeNull();
  });

  it("replaces the outline rather than stacking a second one", () => {
    const room = mountedRoom();

    usePositionOutline.setState({
      outline: { source: "preview", records: RECORDS.slice(0, 2) },
    });
    usePositionOutline.setState({
      outline: { source: "applied", records: RECORDS.slice(0, 4) },
    });

    const groups = outlineGroupsOn(room);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.children).toHaveLength(4);
  });

  it("stands outside the subtrees picking raycasts, so it can never be a hit", () => {
    const room = mountedRoom();
    const sync = harness.syncSolidBodies.mock.calls[0]?.[0] as {
      readonly solidsRoot: THREE.Object3D;
    };

    usePositionOutline.setState({
      outline: { source: "preview", records: RECORDS.slice(0, 3) },
    });

    const [group] = outlineGroupsOn(room);
    expect(group).toBeDefined();
    expect(sync.solidsRoot.getObjectById(group?.id ?? -1)).toBeUndefined();
    const voidsRoot = room.children.find((child) => child.name === "voids");
    expect(voidsRoot).toBeDefined();
    expect(voidsRoot?.getObjectById(group?.id ?? -1)).toBeUndefined();
  });

  it("offers the scene's projection to the handles while it is mounted", () => {
    mountedRoom();

    expect(useSceneProjection.getState().project).not.toBeNull();
  });
});

describe("an applied move or extension leaves the camera where the customer put it", () => {
  it("does not re-seat the stage or move the camera or the orbit target when the records change and an outline appears", () => {
    mountedRoom();
    const camera = harness.threeState.camera as THREE.PerspectiveCamera;
    const controls = harness.threeState.controls as { target: THREE.Vector3 };
    const seatsBefore = harness.seatObjectOnStage.mock.calls.length;
    const heldPosition = camera.position.clone();
    const heldTarget = controls.target.clone();

    harness.storeState.records = RECORDS.map((record, index) =>
      index === 0
        ? { ...record, frame: { ...record.frame, x: record.frame.x + 0.6 } }
        : record,
    );
    mountedRoom();
    usePositionOutline.setState({
      outline: { source: "applied", records: RECORDS.slice(0, 2) },
    });
    mountedRoom();

    expect(seatsBefore).toBeGreaterThan(0);
    expect(harness.seatObjectOnStage).toHaveBeenCalledTimes(seatsBefore);
    expect(camera.position.equals(heldPosition)).toBe(true);
    expect(controls.target.equals(heldTarget)).toBe(true);
  });
});
