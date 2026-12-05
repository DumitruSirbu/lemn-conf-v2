"use client";

import { create } from "zustand";

// The seam between the canvas and the DOM that stands over it. The stage owns the camera and the room; the handles are
// ordinary React in the screen's own tree (so they keep its context and sit outside the canvas's event source). This
// module holds what they share about the view: how to project a point of the room onto the canvas, and a revision that
// says when an earlier projection went stale. The camera is not part of the design, so it does not belong in
// `store/configurator-store.ts` (as `camera-preset-store.ts` says of the camera).

/** A point in the room's own metres, before the room's corner-direction mirror (ADR 0129 D4). */
export interface RoomPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface CanvasPoint {
  readonly xPx: number;
  readonly yPx: number;
  /** In front of the camera and inside the canvas's box. */
  readonly isOnCanvas: boolean;
}

export type ProjectRoomPoint = (point: RoomPoint) => CanvasPoint;

/** What the stage hands over (`scene-projection.ts` builds it): how to project, and a fingerprint of everything the
 *  projection reads, so a still scene is told apart from a moved one without comparing matrices here. */
export interface ProjectedScene {
  readonly project: ProjectRoomPoint;
  readonly signature: () => string;
}

interface SceneProjectionState {
  readonly project: ProjectRoomPoint | null;
  /** Changes whenever the camera, the canvas or the room's transform moved, so a projection taken earlier is stale. */
  readonly viewRevision: number;
}

export const useSceneProjection = create<SceneProjectionState>(() => ({
  project: null,
  viewRevision: 0,
}));

let registeredView: ProjectedScene | null = null;
let lastViewSignature = "";

/** Registers the live scene for projection. Returns what to call when the stage goes away. */
export function registerSceneView(view: ProjectedScene): () => void {
  registeredView = view;
  lastViewSignature = "";
  useSceneProjection.setState({ project: view.project });
  notifySceneViewMoved();
  return () => {
    if (registeredView !== view) return;
    registeredView = null;
    useSceneProjection.setState({ project: null });
  };
}

/** Called each frame and on every camera change: bumps `viewRevision` only when something a projection reads moved,
 *  so a still scene costs the handles nothing. */
export function notifySceneViewMoved(): void {
  if (!registeredView) return;
  const signature = registeredView.signature();
  if (signature === lastViewSignature) return;
  lastViewSignature = signature;
  useSceneProjection.setState((state) => ({
    viewRevision: state.viewRevision + 1,
  }));
}
