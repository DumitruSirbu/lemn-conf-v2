"use client";

import type { PlacementRecord } from "@lemnaria/configurator-domain";
import { create } from "zustand";

import {
  useConfiguratorStore,
  type PositionAction,
} from "@/store/configurator-store";

// Which predicted frames the stage outlines, and why: a hover's prediction, or the result of an action just applied.
// A prediction is not part of the document, so it lives here and not in `store/configurator-store.ts`.

/** Which predicted frames the stage draws, and why. A hover is cleared by leaving; an applied outline by time. */
export interface PositionOutline {
  readonly source: "preview" | "applied";
  readonly records: readonly PlacementRecord[];
  /** The control that asked for a preview: only it may clear one, so a control that goes away cannot take another
   *  control's preview with it. Absent on an applied outline. */
  readonly owner?: string;
}

interface PositionOutlineState {
  readonly outline: PositionOutline | null;
}

export const usePositionOutline = create<PositionOutlineState>(() => ({
  outline: null,
}));

/** How long the applied outline stays: long enough to read where the body went, short enough not to linger. */
export const APPLIED_OUTLINE_MS = 1200;

/** Outlines where `action` would leave its bodies, for `owner`. Nothing is applied: the store runs the command and
 *  discards it. A refused action shows nothing, and clears this owner's earlier preview. */
export function showPositionPreview(
  action: PositionAction,
  owner: string,
): void {
  const records = useConfiguratorStore.getState().positionPreview(action);
  if (!records || records.length === 0) {
    clearPositionPreview(owner);
    return;
  }
  holdAppliedBehindPreview();
  setOutline({ source: "preview", records, owner });
}

/** Leaving a control, or a control going away: removes a preview that `owner` holds and nobody else's. Without an
 *  owner it removes any preview. It never removes the applied outline: the click that applies an action is followed by
 *  the pointer leaving, and that must not cut the outline the action just earned. A preview that replaced the applied
 *  outline gives it back, for the time it has left. */
export function clearPositionPreview(owner?: string): void {
  const held = usePositionOutline.getState().outline;
  if (held?.source !== "preview") return;
  if (owner !== undefined && held.owner !== owner) return;
  const resumed = appliedBehindPreview ?? null;
  appliedBehindPreview = undefined;
  setOutline(resumed);
}

/** Outlines the bodies an applied action moved, for a moment. */
export function showAppliedOutline(records: readonly PlacementRecord[]): void {
  forgetApplied();
  const outline: PositionOutline = { source: "applied", records };
  setOutline(outline);
  appliedTimer = setTimeout(() => {
    appliedTimer = undefined;
    expireApplied(outline);
  }, APPLIED_OUTLINE_MS);
}

/** Drops whatever is outlined: a screen leaving, or a selection that no longer stands. */
export function clearPositionOutline(): void {
  forgetApplied();
  setOutline(null);
}

let appliedTimer: ReturnType<typeof setTimeout> | undefined;
/** The applied outline a hover's preview is standing in front of. The applied timer keeps running meanwhile, so what
 *  is given back is only what is left of its time. */
let appliedBehindPreview: PositionOutline | undefined;
let stopWatchingOutline: () => void = () => undefined;

/** Every outline is a claim about one design: a hovered prediction or a just-applied result stops being true the
 *  moment the held design changes, so the outline is dropped then (an edit under a resting pointer, a deleted
 *  cabinet). Leaving or timing out ends it earlier. */
function setOutline(outline: PositionOutline | null): void {
  stopWatchingOutline();
  usePositionOutline.setState({ outline });
  if (!outline) return;
  const { design } = useConfiguratorStore.getState();
  stopWatchingOutline = useConfiguratorStore.subscribe((state) => {
    if (state.design === design) return;
    if (usePositionOutline.getState().outline === outline)
      clearPositionOutline();
  });
}

function holdAppliedBehindPreview(): void {
  const held = usePositionOutline.getState().outline;
  if (held?.source === "applied") appliedBehindPreview = held;
}

function expireApplied(outline: PositionOutline): void {
  if (appliedBehindPreview === outline) appliedBehindPreview = undefined;
  if (usePositionOutline.getState().outline === outline) setOutline(null);
}

function forgetApplied(): void {
  appliedBehindPreview = undefined;
  if (appliedTimer === undefined) return;
  clearTimeout(appliedTimer);
  appliedTimer = undefined;
}
