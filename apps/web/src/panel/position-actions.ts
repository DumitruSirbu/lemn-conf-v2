"use client";

import { create } from "zustand";

import {
  clearPositionPreview,
  showAppliedOutline,
} from "@/scene/position-outline";
import type { Selection } from "@/store/apply-command-result";
import {
  useConfiguratorStore,
  type PositionAction,
} from "@/store/configurator-store";

import type { PositionOutcome } from "./panel-model";

// How a *Poziție* action is applied from any control, and the confirmation it earns. The confirmation is the panel's
// line, made by whichever control applied the action (the row, its keys, a canvas handle), so it lives here and not
// beside the scene's outline, which it only asks to show the bodies that moved.

interface PositionOutcomeState {
  /** What the last applied action did, for the panel's confirmation line. Dropped by `recordOutcome`'s own watch. */
  readonly outcome: PositionOutcome | null;
}

export const usePositionOutcome = create<PositionOutcomeState>(() => ({
  outcome: null,
}));

/**
 * The one way a *Poziție* action is applied, from the panel's row, its keys or a canvas handle: applies it, and where
 * it changed the design it records `outcome` for the panel's confirmation and outlines the bodies it moved for a
 * moment. The design is the store's and is applied before either appears, so there is no pending state (the outline
 * reads the applied records, not the prediction). The bodies come from running the command beforehand, the same call a
 * hover makes. The caller names the outcome because only the control knows the screen side it was on and the width it
 * offered. An action that changed nothing also drops any earlier confirmation, so a silent no-op cannot leave the
 * previous line standing as if it were this click's.
 */
export function applyPositionAction(
  action: PositionAction,
  outcome: PositionOutcome,
): void {
  const store = useConfiguratorStore.getState();
  const actedOnIds = new Set(
    store.positionPreview(action)?.map((record) => record.id),
  );
  const before = store.design;
  if (action.kind === "move") store.moveSelected(action.side);
  else store.extendSelected(action.side);

  const after = useConfiguratorStore.getState();
  if (after.design === before) {
    clearPositionPreview();
    clearPositionOutcome();
    return;
  }
  recordOutcome(outcome);
  if (actedOnIds.size === 0) return;
  showAppliedOutline(after.records.filter(({ id }) => actedOnIds.has(id)));
}

/** Drops the confirmation line: the editor screen it was made on is gone, or it stopped being true. */
export function clearPositionOutcome(): void {
  stopWatchingOutcome();
  usePositionOutcome.setState({ outcome: null });
}

let stopWatchingOutcome: () => void = () => undefined;

/** The confirmation stays only while it is still true: it is dropped, and never comes back, the moment the selection
 *  changes, the held design is replaced or edited some other way, the store raises a refusal, or the screen goes. */
function recordOutcome(outcome: PositionOutcome): void {
  stopWatchingOutcome();
  const recorded = useConfiguratorStore.getState();
  const selectionKey = selectionKeyOf(recorded.selection);
  usePositionOutcome.setState({ outcome });
  stopWatchingOutcome = useConfiguratorStore.subscribe((state) => {
    const isStillTrue =
      state.design === recorded.design &&
      selectionKeyOf(state.selection) === selectionKey &&
      state.lastRejection === null;
    if (!isStillTrue) clearPositionOutcome();
  });
}

function selectionKeyOf(selection: Selection): string {
  return selection ? `${selection.kind}:${selection.id}` : "";
}
