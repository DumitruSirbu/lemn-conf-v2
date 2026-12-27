"use client";

import { DEFAULT_CABINET_DEPTH_MM } from "@lemnaria/configurator-domain";
import { useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect, useRef } from "react";

import { FRAMES_BEFORE_READY } from "@/app/internal/capture-settle";
import { useConfiguratorStore } from "@/store/configurator-store";

import {
  hasDocumentSceneSettled,
  markDocumentCaptureReady,
  markDocumentSceneSettled,
  registerDocumentSnapshotter,
} from "./document-capture-registry";
import { takeStillShot, type SnapshotRig } from "./still-shot";

/**
 * Lets a document ask the mounted view-only canvas for stills, and says when its frames can be read: once the camera
 * has landed (`onSettled`, through `markDocumentSceneSettled`) and `FRAMES_BEFORE_READY` further frames have been drawn.
 * A `demand` frame loop draws none unasked, so each frame asks for the next with `invalidate()`. Mounted only by a canvas
 * that opted in with `isCapturable`. Renders nothing.
 */
export function DocumentCaptureRegistration(): null {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);
  const invalidate = useThree((state) => state.invalidate);
  // What this canvas has settled and counted lives here, beside the registry's per-registration copy, so that an effect
  // that runs again (a new `gl`, a strict-mode remount) hands its new registration the progress already made: the stage
  // fires its landing once, and a registration that lost it would wait for ever.
  const hasSettled = useRef(false);
  const framesLeft = useRef(FRAMES_BEFORE_READY);

  // A layout effect, so the canvas is registered before its first frame can land the camera.
  // The room is read when a still is drawn, not when this registers: a room edit must not withdraw a canvas that has
  // already settled.
  useLayoutEffect(() => {
    const withdraw = registerDocumentSnapshotter({
      draw: (shot) =>
        takeStillShot({ gl, scene, camera, ...liveRoom(), invalidate }, shot),
      isContextLost: () => gl.getContext().isContextLost(),
    });
    if (hasSettled.current) markDocumentSceneSettled();
    if (framesLeft.current === 0) markDocumentCaptureReady();
    return withdraw;
  }, [gl, scene, camera, invalidate]);

  useFrame(() => {
    if (!hasSettled.current) hasSettled.current = hasDocumentSceneSettled();
    if (!hasSettled.current || framesLeft.current === 0) return;
    framesLeft.current -= 1;
    if (framesLeft.current === 0) markDocumentCaptureReady();
    else invalidate();
  });
  return null;
}

/** The room the live scene draws, and the cabinet depth its cutaway is measured at. */
function liveRoom(): Pick<SnapshotRig, "room" | "cabinetDepthMm"> {
  const { design } = useConfiguratorStore.getState();
  return {
    room: design.room,
    cabinetDepthMm: design.settings?.cabinetDepthMm ?? DEFAULT_CABINET_DEPTH_MM,
  };
}
