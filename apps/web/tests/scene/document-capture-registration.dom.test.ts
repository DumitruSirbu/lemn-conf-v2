// @vitest-environment happy-dom
//
// When a capturable canvas can be read (M21 W7 S4, §3.3 *Settling*): once the camera has landed and
// `FRAMES_BEFORE_READY` more frames have been drawn, each asked for with `invalidate()` because a `demand` loop draws
// none unasked. react-three-fiber is a stub that hands the registration its frame callback to call by hand; WebGL and
// the real frame loop are the browser run's.
import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fiber = vi.hoisted(() => ({
  state: {} as Record<string, unknown>,
  frame: null as null | (() => void),
}));
const stillShot = vi.hoisted(() => ({ calls: [] as unknown[][] }));

vi.mock("@react-three/fiber", () => ({
  useThree<T>(selector: (state: Record<string, unknown>) => T): T {
    return selector(fiber.state);
  },
  useFrame(callback: () => void): void {
    fiber.frame = callback;
  },
}));
vi.mock("@/scene/still-shot", () => ({
  takeStillShot: (...args: unknown[]) => {
    stillShot.calls.push(args);
    return document.createElement("canvas");
  },
}));

import { FRAMES_BEFORE_READY } from "@/app/internal/capture-settle";
import { DocumentCaptureRegistration } from "@/scene/document-capture-registration";
import {
  currentDocumentSnapshotter,
  documentCaptureState,
  markDocumentSceneSettled,
} from "@/scene/document-capture-registry";
import type { StillShot } from "@/scene/still-shot";
import { useConfiguratorStore } from "@/store/configurator-store";

let container: HTMLDivElement;
let root: Root;
const invalidate = vi.fn();
const isContextLost = vi.fn(() => false);

function mount(): void {
  act(() => {
    root.render(createElement(DocumentCaptureRegistration));
  });
}

function drawFrames(count: number): void {
  for (let frame = 0; frame < count; frame += 1) {
    act(() => {
      fiber.frame?.();
    });
  }
}

beforeEach(() => {
  invalidate.mockClear();
  stillShot.calls = [];
  fiber.state = {
    gl: { getContext: () => ({ isContextLost }) },
    scene: { name: "scene" },
    camera: { name: "camera" },
    invalidate,
  };
  fiber.frame = null;
  container = document.createElement("div");
  root = createRoot(container);
  act(() => {
    useConfiguratorStore.getState().hydrate({
      design: KITCHEN_L_DESIGN,
      designId: "registration",
      revision: "1",
      canWrite: true,
    });
  });
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
});

describe("the registration of a capturable canvas", () => {
  it("offers the canvas while it settles, and withdraws it when the canvas unmounts", () => {
    mount();
    expect(documentCaptureState()).toBe("settling");
    expect(currentDocumentSnapshotter()).not.toBeNull();

    act(() => {
      root.unmount();
    });

    expect(documentCaptureState()).toBe("absent");
    root = createRoot(container);
  });

  it("is not ready, and asks for no frame, while the camera has not landed, however many frames are drawn", () => {
    mount();

    drawFrames(FRAMES_BEFORE_READY * 3);

    expect(documentCaptureState()).toBe("settling");
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("is ready after exactly FRAMES_BEFORE_READY frames that follow the settle, each asking for the next", () => {
    mount();
    markDocumentSceneSettled();

    drawFrames(FRAMES_BEFORE_READY - 1);
    expect(documentCaptureState()).toBe("settling");
    expect(invalidate).toHaveBeenCalledTimes(FRAMES_BEFORE_READY - 1);

    drawFrames(1);
    expect(documentCaptureState()).toBe("ready");
  });

  it("is not stuck when its registration is made again part-way through the count", () => {
    mount();
    markDocumentSceneSettled();
    drawFrames(2);
    expect(documentCaptureState()).toBe("settling");

    // A new renderer is a new registration; the stage will not land its camera again.
    fiber.state = {
      ...fiber.state,
      gl: { getContext: () => ({ isContextLost }) },
    };
    mount();
    expect(documentCaptureState()).toBe("settling");
    drawFrames(FRAMES_BEFORE_READY - 3);
    expect(documentCaptureState()).toBe("settling");
    drawFrames(1);

    expect(documentCaptureState()).toBe("ready");
  });

  it("is ready again at once when its registration is made again after the count was done", () => {
    mount();
    markDocumentSceneSettled();
    drawFrames(FRAMES_BEFORE_READY);

    fiber.state = {
      ...fiber.state,
      gl: { getContext: () => ({ isContextLost }) },
    };
    mount();

    expect(documentCaptureState()).toBe("ready");
  });

  it("does not inherit a landing that came while no canvas was mounted", () => {
    markDocumentSceneSettled();
    mount();

    drawFrames(FRAMES_BEFORE_READY * 2);

    expect(documentCaptureState()).toBe("settling");
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("stays ready through further frames, and asks for none", () => {
    mount();
    markDocumentSceneSettled();
    drawFrames(FRAMES_BEFORE_READY);
    invalidate.mockClear();

    drawFrames(10);

    expect(documentCaptureState()).toBe("ready");
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("stays offered, and ready, when the room is edited: the room is read when a still is drawn", () => {
    mount();
    markDocumentSceneSettled();
    drawFrames(FRAMES_BEFORE_READY);
    const editedRoom = { ...KITCHEN_L_DESIGN.room, widthMm: 4100 };

    act(() => {
      useConfiguratorStore.getState().hydrate({
        design: { ...KITCHEN_L_DESIGN, room: editedRoom },
        designId: "registration",
        revision: "2",
        canWrite: true,
      });
    });

    expect(documentCaptureState()).toBe("ready");
    const shot = {} as StillShot;
    currentDocumentSnapshotter()?.draw(shot);
    const [rig, drawnShot] = stillShot.calls[0] ?? [];
    expect(drawnShot).toBe(shot);
    expect(rig).toMatchObject({
      room: editedRoom,
      cabinetDepthMm: 600,
      invalidate,
    });
  });

  it("answers the renderer's own word on a lost context", () => {
    mount();

    expect(currentDocumentSnapshotter()?.isContextLost()).toBe(false);
    isContextLost.mockReturnValueOnce(true);
    expect(currentDocumentSnapshotter()?.isContextLost()).toBe(true);
  });
});
