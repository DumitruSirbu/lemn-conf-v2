// @vitest-environment happy-dom
//
// A preset's thumbnail is "the editor's scene as it would be shown on a card: no selection or void outlines"
// (`capture-scene-image.ts`). Every overlay the scene draws for editing therefore has to be hidden for the frame the
// capture renders. The dotted outline of a hovered or just-applied *Poziție* action is one such overlay, and it lives for
// as long as a pointer holds a handle and for a moment after every click, which is when a staff member who has just moved
// a cabinet opens the preset dialog. The capture is driven through the real registration with a renderer that records
// what is visible at the moment each frame is drawn.
import {
  derivePlacementRecords,
  KITCHEN_L_BODY_CATALOG,
  KITCHEN_L_DESIGN,
} from "@lemnaria/configurator-domain";
import {
  buildPreviewOutline,
  buildSelectionOutline,
  SELECTION_OUTLINE_NAME,
} from "@lemnaria/three-adapter";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

const rig = vi.hoisted(() => ({
  three: {} as Record<string, unknown>,
}));

vi.mock("@react-three/fiber", () => ({
  useThree<T>(selector: (state: Record<string, unknown>) => T): T {
    return selector(rig.three);
  },
}));

import { captureSceneImage } from "@/scene/capture-scene-image";
import { SceneCaptureRegistration } from "@/scene/scene-capture-registration";
import { useConfiguratorStore } from "@/store/configurator-store";

const RECORDS = derivePlacementRecords(
  KITCHEN_L_DESIGN,
  KITCHEN_L_BODY_CATALOG,
);

/** Names of what was visible in the scene at each `render` call, in order. */
interface Rendered {
  readonly names: string[][];
}

function mountedWith(overlay: THREE.Object3D | null): {
  readonly scene: THREE.Scene;
  readonly rendered: Rendered;
} {
  const scene = new THREE.Scene();
  const solids = new THREE.Group();
  solids.name = "solids";
  const voids = new THREE.Group();
  voids.name = "voids";
  const room = new THREE.Group();
  room.add(solids, voids);
  if (overlay) room.add(overlay);
  scene.add(room);

  const rendered: Rendered = { names: [] };
  const domElement = document.createElement("canvas");
  rig.three = {
    gl: {
      domElement,
      getSize: (target: THREE.Vector2) => target.set(1020, 900),
      getPixelRatio: () => 1,
      setPixelRatio: vi.fn(),
      setSize: vi.fn(),
      render: () => {
        const visible: string[] = [];
        scene.traverseVisible((object) => {
          if (object.name) visible.push(object.name);
        });
        rendered.names.push(visible);
      },
    },
    scene,
    camera: new THREE.PerspectiveCamera(),
    invalidate: vi.fn(),
  };
  return { scene, rendered };
}

async function captureWhile(overlay: THREE.Object3D | null): Promise<Rendered> {
  const { rendered } = mountedWith(overlay);
  const container = document.createElement("div");
  const root = createRoot(container);
  act(() => {
    useConfiguratorStore.getState().hydrate({
      design: KITCHEN_L_DESIGN,
      designId: "capture-overlays",
      revision: "1",
      canWrite: true,
    });
    root.render(createElement(SceneCaptureRegistration));
  });
  try {
    // The frame is drawn before the copy onto a canvas of its own, which a DOM with no 2d context cannot make: the
    // frames the renderer was asked for are what this reads, so the refusal after them is expected.
    await captureSceneImage().catch(() => undefined);
  } finally {
    act(() => {
      root.unmount();
    });
  }
  return rendered;
}

function overlayOf(name: string): THREE.Group {
  const group = new THREE.Group();
  group.name = name;
  return group;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the preset thumbnail's frame", () => {
  it("is drawn without the selection outline (the control: the overlays already known to be hidden)", async () => {
    const rendered = await captureWhile(overlayOf(SELECTION_OUTLINE_NAME));

    const captureFrame = rendered.names[0] ?? [];
    expect(captureFrame).toContain("solids");
    expect(captureFrame).not.toContain(SELECTION_OUTLINE_NAME);
  });

  it("is drawn without the selection's corner marks, built by the adapter as the stage builds them", async () => {
    const [record] = RECORDS;
    if (!record) throw new Error("the seeded kitchen derives no placement");
    const { group } = buildSelectionOutline({
      kind: "placement",
      frame: record.frame,
      wall: record.wall,
    });

    const rendered = await captureWhile(group);

    const captureFrame = rendered.names[0] ?? [];
    expect(captureFrame).toContain("solids");
    expect(captureFrame).not.toContain(group.name);
    expect(captureFrame).not.toContain("selection_corner_marks");
  });

  it("is drawn without the dotted outline of a previewed or just-applied action", async () => {
    const { group } = buildPreviewOutline(
      RECORDS.slice(0, 3).map(({ frame }) => ({ frame })),
    );

    const rendered = await captureWhile(group);

    const captureFrame = rendered.names[0] ?? [];
    expect(captureFrame).toContain("solids");
    expect(captureFrame).not.toContain(group.name);
    expect(captureFrame).not.toContain("position_preview_box");
  });

  it("shows the dotted outline again afterwards, as the customer's own frame still has it", async () => {
    const { group } = buildPreviewOutline(
      RECORDS.slice(0, 2).map(({ frame }) => ({ frame })),
    );

    await captureWhile(group);

    expect(group.visible).toBe(true);
  });
});
