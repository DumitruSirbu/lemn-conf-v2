// @vitest-environment happy-dom
//
// M21 W7 adversarial QA, C-10 and C-11 at the seam: whatever call of the shot fails, in the draw or in the restore, the
// customer's live view is as it was (size, pixel ratio, the visibility of every object, the cutaway of a U whose eye is
// beside a wall) and no copy of the frame is left holding its 1280 by 960 buffer. The fault is injected at EVERY call the
// renderer and the 2d context receive in turn, over several live states, so a restore step that was only ever tried with
// one fault cannot hide behind it.
import { SELECTION_OUTLINE_NAME } from "@lemnaria/three-adapter";
import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  takeStillShot,
  type SnapshotRig,
  type StillShot,
} from "@/scene/still-shot";

type Call = "setPixelRatio" | "setSize" | "render" | "drawImage";

interface LiveState {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
  /** The U's eye stands in wall A's zone, so the live view has wall A cut; the other states cut nothing. */
  readonly eye: readonly [number, number, number];
  readonly hasHiddenOutline: boolean;
}

const FIRST_LIVE_STATE: LiveState = {
  name: "a phone at ratio 3",
  width: 390,
  height: 620,
  pixelRatio: 3,
  eye: [1.5, 2.2, 5],
  hasHiddenOutline: false,
};

const LIVE_STATES: readonly LiveState[] = [
  FIRST_LIVE_STATE,
  {
    name: "a desktop at ratio 1 with wall A cut away",
    width: 1440,
    height: 900,
    pixelRatio: 1,
    eye: [2, 1.6, 0.3],
    hasHiddenOutline: false,
  },
  {
    name: "a laptop at ratio 1.5 with a hidden outline and wall A cut away",
    width: 1100,
    height: 700,
    pixelRatio: 1.5,
    eye: [2, 1.6, 0.2],
    hasHiddenOutline: true,
  },
];

/** setPixelRatio, setSize, render, the copy's drawImage, then the restore's setSize, setPixelRatio and render. */
const TOTAL_CALLS_OF_A_SHOT = 7;

function wallGroup(name: string, wall: string): THREE.Group {
  const group = new THREE.Group();
  group.name = name;
  Object.assign(group.userData, { wall });
  return group;
}

function buildWorld(
  live: LiveState,
  failAt: number | undefined,
  failing: Call | "any",
) {
  const scene = new THREE.Scene();
  const room = new THREE.Group();
  const solids = new THREE.Group();
  solids.name = "solids";
  solids.add(wallGroup("a", "A"), wallGroup("b", "B"), wallGroup("c", "C"));
  const voids = new THREE.Group();
  voids.name = "voids";
  voids.add(wallGroup("void-a", "A"), wallGroup("void-b", "B"));
  const outline = new THREE.Group();
  outline.name = SELECTION_OUTLINE_NAME;
  outline.visible = !live.hasHiddenOutline;
  room.add(solids, voids, outline);
  scene.add(room);

  const camera = new THREE.PerspectiveCamera(
    45,
    live.width / live.height,
    0.01,
    500,
  );
  camera.position.set(...live.eye);
  camera.lookAt(2, 1, 2);

  const state = {
    width: live.width,
    height: live.height,
    pixelRatio: live.pixelRatio,
  };
  const callLog: Call[] = [];
  let calls = 0;
  const maybeFail = (call: Call): void => {
    callLog.push(call);
    calls += 1;
    if (calls === failAt && (failing === "any" || failing === call)) {
      throw new Error(`${call} failed (call ${String(calls)})`);
    }
  };
  const gl = {
    domElement: document.createElement("canvas"),
    getSize: (target: THREE.Vector2) => target.set(state.width, state.height),
    getPixelRatio: () => state.pixelRatio,
    setPixelRatio: (ratio: number) => {
      maybeFail("setPixelRatio");
      state.pixelRatio = ratio;
    },
    setSize: (width: number, height: number) => {
      maybeFail("setSize");
      state.width = width;
      state.height = height;
    },
    render: () => {
      maybeFail("render");
    },
  };
  const rig: SnapshotRig = {
    gl: gl as unknown as THREE.WebGLRenderer,
    scene,
    camera,
    room: {
      shape: "U",
      widthMm: 4000,
      depthMm: 3000,
      wallCMm: 3000,
      heightMm: 2600,
    },
    cabinetDepthMm: 600,
    invalidate: vi.fn(),
  };
  return { rig, scene, state, callLog, maybeFail, solids, voids };
}

function visibilityOf(scene: THREE.Scene): Record<string, boolean> {
  const seen: Record<string, boolean> = {};
  scene.traverse((object) => {
    seen[object.uuid] = object.visible;
  });
  return seen;
}

const SHOT: StillShot = {
  preset: { id: "wallA", position: [2, 1.5, 7], target: [2, 1.2, 0.3] },
  widthPx: 1280,
  heightPx: 960,
  // The still hides what is NOT hidden live, so every restore has something to put back.
  wallsToCut: () => ["B", "C"],
};

interface Outcome {
  readonly threw: boolean;
  readonly world: ReturnType<typeof buildWorld>;
  readonly before: Record<string, boolean>;
  readonly copies: HTMLCanvasElement[];
  readonly returned: HTMLCanvasElement | undefined;
  readonly failedCall: Call | undefined;
}

function runShot(
  live: LiveState,
  failAt: number | undefined,
  failing: Call | "any",
): Outcome {
  const world = buildWorld(live, failAt, failing);
  // What the live cutaway of a U shows: wall A hidden when the eye is in its zone, hidden by the cutaway itself.
  const liveWalls = live.eye[2] < 0.75 ? (["A"] as const) : [];
  for (const object of [...world.solids.children, ...world.voids.children]) {
    const wall = (object.userData as { wall?: string }).wall;
    if (wall !== undefined && (liveWalls as readonly string[]).includes(wall)) {
      object.visible = false;
      Object.assign(object.userData, { hiddenByCutaway: true });
    }
  }
  const before = visibilityOf(world.scene);
  const copies: HTMLCanvasElement[] = [];
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    function (this: HTMLCanvasElement) {
      // Only the copy asks for a 2d context: the renderer's own canvas is a stand-in that never does.
      copies.push(this);
      return {
        fillStyle: "",
        fillRect: vi.fn(),
        drawImage: () => {
          world.maybeFail("drawImage");
        },
      } as unknown as RenderingContext;
    } as never,
  );
  let returned: HTMLCanvasElement | undefined;
  let threw = false;
  try {
    returned = takeStillShot(world.rig, SHOT);
  } catch {
    threw = true;
  }
  vi.restoreAllMocks();
  const failedCall =
    failAt === undefined ? undefined : world.callLog[failAt - 1];
  return { threw, world, before, copies, returned, failedCall };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe.each(LIVE_STATES)(
  "the live view of $name, a fault at every call of the shot (C-10)",
  (live) => {
    it("is as it was after a clean shot: size, ratio, every object's visibility", () => {
      const { world, before, threw } = runShot(live, undefined, "any");

      expect(threw).toBe(false);
      expect(world.state).toEqual({
        width: live.width,
        height: live.height,
        pixelRatio: live.pixelRatio,
      });
      expect(visibilityOf(world.scene)).toEqual(before);
    });

    it("makes exactly the calls the sweep faults: a shot is seven, so no fault below is a no-op", () => {
      const { world } = runShot(live, undefined, "any");

      expect(world.callLog).toEqual([
        "setPixelRatio",
        "setSize",
        "render",
        "drawImage",
        "setSize",
        "setPixelRatio",
        "render",
      ]);
    });

    it("is swept over enough calls that every kind of call is failed at least once", () => {
      const kinds = new Set<string>();
      for (let at = 1; at <= TOTAL_CALLS_OF_A_SHOT; at += 1) {
        const kind = runShot(live, at, "any").failedCall;
        if (kind !== undefined) kinds.add(kind);
      }

      expect([...kinds].sort()).toEqual([
        "drawImage",
        "render",
        "setPixelRatio",
        "setSize",
      ]);
    });

    it.each(Array.from({ length: TOTAL_CALLS_OF_A_SHOT }, (_, at) => at + 1))(
      "fault at call %i: whatever else failed, every object is shown or hidden as it was and the setting the failed call did not touch is back",
      (at) => {
        const { world, before, failedCall } = runShot(live, at, "any");
        expect(failedCall).toBeDefined();

        expect(visibilityOf(world.scene)).toEqual(before);
        expect(live.name).toBeDefined();
        const isSizeLeftToTheFailure = failedCall === "setSize";
        const isRatioLeftToTheFailure = failedCall === "setPixelRatio";
        if (!isSizeLeftToTheFailure) {
          expect({
            width: world.state.width,
            height: world.state.height,
          }).toEqual({ width: live.width, height: live.height });
        }
        if (!isRatioLeftToTheFailure)
          expect(world.state.pixelRatio).toBe(live.pixelRatio);
      },
    );

    it.each(Array.from({ length: TOTAL_CALLS_OF_A_SHOT }, (_, at) => at + 1))(
      "fault at call %i: a copy of the frame that is not handed on is not left holding its buffer (C-11)",
      (at) => {
        const { threw, copies, returned, failedCall } = runShot(
          live,
          at,
          "any",
        );
        expect(failedCall).toBeDefined();

        const leaked = copies.filter(
          (copy) => copy !== returned && copy.width * copy.height >= 1280 * 960,
        );
        expect(threw).toBe(true);
        expect(leaked).toEqual([]);
      },
    );
  },
);

describe("a clean shot hands on its copy at the shot's size and nothing else", () => {
  it("makes one copy of 1280 by 960 and keeps it unreleased for the caller", () => {
    const { copies, returned } = runShot(FIRST_LIVE_STATE, undefined, "any");

    expect(returned).toBeDefined();
    expect(
      copies.filter((copy) => copy.width * copy.height >= 1280 * 960),
    ).toEqual([returned]);
  });
});
