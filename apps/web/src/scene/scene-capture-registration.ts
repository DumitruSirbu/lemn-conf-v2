"use client";

import {
  DEFAULT_CABINET_DEPTH_MM,
  PRESET_THUMBNAIL_HEIGHT_PX,
  PRESET_THUMBNAIL_WIDTH_PX,
} from "@lemnaria/configurator-domain";
import {
  cutawayWallsFor,
  overviewFittedToFrame,
} from "@lemnaria/three-adapter";
import { useThree } from "@react-three/fiber";
import { useEffect } from "react";

import { useConfiguratorStore } from "@/store/configurator-store";

import { registerSceneSnapshotter } from "./capture-scene-image";
import { takeStillShot, type SnapshotRig } from "./still-shot";

/**
 * Lets the preset dialog ask the mounted editor canvas for a thumbnail. It is mounted by the editor's canvas only, so a
 * view-only scene (the review, a shared link) offers no capture. Renders nothing.
 */
export function SceneCaptureRegistration(): null {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);
  const invalidate = useThree((state) => state.invalidate);
  const room = useConfiguratorStore((state) => state.design.room);
  const cabinetDepthMm = useConfiguratorStore(
    (state) =>
      state.design.settings?.cabinetDepthMm ?? DEFAULT_CABINET_DEPTH_MM,
  );

  useEffect(
    () =>
      registerSceneSnapshotter(() =>
        snapshotOverview({
          gl,
          scene,
          camera,
          room,
          cabinetDepthMm,
          invalidate,
        }),
      ),
    [gl, scene, camera, room, cabinetDepthMm, invalidate],
  );
  return null;
}

/** The preset's thumbnail: the overview, fitted to the frame, cut as the live view cuts. */
function snapshotOverview(rig: SnapshotRig): HTMLCanvasElement {
  const aspect = PRESET_THUMBNAIL_WIDTH_PX / PRESET_THUMBNAIL_HEIGHT_PX;
  return takeStillShot(rig, {
    preset: overviewFittedToFrame(rig.room, aspect),
    widthPx: PRESET_THUMBNAIL_WIDTH_PX,
    heightPx: PRESET_THUMBNAIL_HEIGHT_PX,
    wallsToCut: (eye) => cutawayWallsFor(eye, rig.room, rig.cabinetDepthMm),
  });
}
