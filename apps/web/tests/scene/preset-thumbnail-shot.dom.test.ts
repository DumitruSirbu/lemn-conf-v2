// @vitest-environment happy-dom
//
// The preset's thumbnail keeps what ADR 0112 Amendment A decision 6 gave it while a document's images share its draw
// step (M21 W7 S4): the fitted overview, the 1280 by 960 size, and the live cutaway rule, which cuts nothing of an L.
// The still-shot module is a stub that records what it is asked to draw.
import {
  buildLShellDesign,
  PRESET_THUMBNAIL_HEIGHT_PX,
  PRESET_THUMBNAIL_WIDTH_PX,
} from "@lemnaria/configurator-domain";
import {
  cutawayWallsFor,
  overviewFittedToFrame,
} from "@lemnaria/three-adapter";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

const fiber = vi.hoisted(() => ({ state: {} as Record<string, unknown> }));
const drawn = vi.hoisted(() => ({ shots: [] as unknown[] }));

vi.mock("@react-three/fiber", () => ({
  useThree<T>(selector: (state: Record<string, unknown>) => T): T {
    return selector(fiber.state);
  },
}));
vi.mock("@/scene/still-shot", () => ({
  takeStillShot: (_rig: unknown, shot: unknown) => {
    drawn.shots.push(shot);
    return document.createElement("canvas");
  },
}));

import { captureSceneImage } from "@/scene/capture-scene-image";
import { SceneCaptureRegistration } from "@/scene/scene-capture-registration";
import type { StillShot } from "@/scene/still-shot";
import { useConfiguratorStore } from "@/store/configurator-store";

const NARROW_L = buildLShellDesign({
  room: { shape: "L", widthMm: 900, depthMm: 6000, heightMm: 2600 },
  occurredAt: "2026-12-27T10:00:00.000Z",
});

async function thumbnailShot(): Promise<StillShot> {
  fiber.state = {
    gl: {},
    scene: {},
    camera: {},
    invalidate: vi.fn(),
  };
  drawn.shots = [];
  const root = createRoot(document.createElement("div"));
  act(() => {
    useConfiguratorStore.getState().hydrate({
      design: NARROW_L,
      designId: "thumbnail",
      revision: "1",
      canWrite: true,
    });
    root.render(createElement(SceneCaptureRegistration));
  });
  try {
    // The frame is a stub canvas that encodes nothing, so the capture is refused after the shot is drawn.
    await captureSceneImage().catch(() => undefined);
  } finally {
    act(() => {
      root.unmount();
    });
  }
  return drawn.shots[0] as StillShot;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the preset thumbnail's still", () => {
  it("is the overview fitted to the 1280 by 960 frame", async () => {
    const shot = await thumbnailShot();

    expect([shot.widthPx, shot.heightPx]).toEqual([
      PRESET_THUMBNAIL_WIDTH_PX,
      PRESET_THUMBNAIL_HEIGHT_PX,
    ]);
    expect(shot.preset).toEqual(
      overviewFittedToFrame(
        NARROW_L.room,
        PRESET_THUMBNAIL_WIDTH_PX / PRESET_THUMBNAIL_HEIGHT_PX,
      ),
    );
  });

  it("is cut by the live rule: an eye inside an L's wall B hides nothing, as in the editor", async () => {
    const shot = await thumbnailShot();
    const insideWallB = [0.5, 1.8, 3.4] as const;

    expect(shot.wallsToCut(insideWallB)).toEqual(
      cutawayWallsFor(insideWallB, NARROW_L.room, 600),
    );
    expect(shot.wallsToCut(insideWallB)).toEqual([]);
  });
});
