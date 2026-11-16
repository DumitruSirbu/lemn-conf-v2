"use client";

import type { DesignId } from "@lemnaria/configurator-domain";
import { createContext, useContext } from "react";
import { create } from "zustand";

import {
  presetToUpdateAfterSave,
  type PresetToUpdate,
} from "@/persistence/fetch-configuration-repository";
import type { PresetUpdateRefusalReason } from "@/persistence/preset-update-refusal";

/** What the server said about preset authoring for one design: the control's availability and the update target. */
interface PresetAuthoringAnswer {
  readonly designId: DesignId;
  readonly canAuthorPresets: boolean;
  readonly presetToUpdate: PresetToUpdate | null;
}

/** What a stored update changed of its target: the revision the server now holds and the name it was saved under. */
interface PresetUpdateSaved {
  readonly designId: DesignId;
  readonly contentRevision: number;
  /** Absent when the name was cleared, so the preset is shown under its generated name. */
  readonly typedName?: string;
}

interface PresetAuthoringState {
  readonly designId: DesignId | null;
  readonly canAuthorPresets: boolean;
  readonly presetToUpdate: PresetToUpdate | null;
  /** Why an update of this design's target can no longer be pressed until the server is asked again, or `null`. */
  readonly updateBlock: PresetUpdateRefusalReason | null;
  readonly record: (answer: PresetAuthoringAnswer) => void;
  readonly recordUpdateSaved: (saved: PresetUpdateSaved) => void;
  readonly blockUpdate: (
    designId: DesignId,
    reason: PresetUpdateRefusalReason,
  ) => void;
}

/**
 * **What the server said about preset authoring, held outside the design.** It is a fact about this browser and this
 * design (ADR 0112 decision 2, bullet 3: the client never decides), never saved, hydrated or shared, so it has a store
 * of its own beside `configurator-store.ts` rather than a field on it. It is recorded by the write-access probe from
 * the one `GET /api/designs/{id}` that already answers `canWrite`.
 */
export const usePresetAuthoring = create<PresetAuthoringState>((set) => ({
  designId: null,
  canAuthorPresets: false,
  presetToUpdate: null,
  updateBlock: null,
  record: (answer) => {
    set((state) =>
      isLaterThanAnswer(state, answer)
        ? { canAuthorPresets: answer.canAuthorPresets }
        : { ...answer, updateBlock: null },
    );
  },
  // Held here, not in the dialog, which mounts a fresh phase on every open.
  blockUpdate: (designId, reason) => {
    set((state) =>
      state.designId === designId ? { updateBlock: reason } : state,
    );
  },
  // The next save must expect the revision this one produced, or the server answers it 409.
  recordUpdateSaved: ({ designId, contentRevision, typedName }) => {
    set((state) => {
      const target = state.presetToUpdate;
      if (state.designId !== designId || target === null) return state;
      return {
        presetToUpdate: presetToUpdateAfterSave(
          target,
          contentRevision,
          typedName,
        ),
      };
    });
  },
}));

/** A read that arrives after a bump of the same preset must not undo it. */
function isLaterThanAnswer(
  state: PresetAuthoringState,
  answer: PresetAuthoringAnswer,
): boolean {
  const held = state.presetToUpdate;
  const read = answer.presetToUpdate;
  return (
    held !== null &&
    read !== null &&
    state.designId === answer.designId &&
    held.id === read.id &&
    held.contentRevision > read.contentRevision
  );
}

/** True only for the design the answer was given for, so an answer never carries over to another design. */
export function useCanAuthorPresetsFor(designId: DesignId | null): boolean {
  return usePresetAuthoring(
    (state) =>
      designId !== null &&
      state.designId === designId &&
      state.canAuthorPresets,
  );
}

/** The update target the server named for this design, or `null`: never another design's. */
export function usePresetToUpdateFor(
  designId: DesignId | null,
): PresetToUpdate | null {
  return usePresetAuthoring((state) =>
    designId !== null && state.designId === designId
      ? state.presetToUpdate
      : null,
  );
}

/** The refusal that blocks updating this design's target since the last answer, or `null`. */
export function updateBlockOf(
  state: Pick<PresetAuthoringState, "designId" | "updateBlock">,
  designId: DesignId | null,
): PresetUpdateRefusalReason | null {
  return designId !== null && state.designId === designId
    ? state.updateBlock
    : null;
}

export function usePresetUpdateBlockFor(
  designId: DesignId | null,
): PresetUpdateRefusalReason | null {
  return usePresetAuthoring((state) => updateBlockOf(state, designId));
}

/** The same answer read outside a render, at the moment a request is sent. */
export function presetToUpdateNow(designId: DesignId): PresetToUpdate | null {
  const state = usePresetAuthoring.getState();
  return state.designId === designId ? state.presetToUpdate : null;
}

/** What the server has said about this design's update target: nothing yet, a target, or none. */
type PresetUpdateAnswer = "pending" | "target" | "none";

function updateAnswerOf(
  state: PresetAuthoringState,
  designId: DesignId | null,
): PresetUpdateAnswer {
  if (designId === null || state.designId !== designId) return "pending";
  return state.presetToUpdate === null ? "none" : "target";
}

/** Update mode follows the first-frame hint's binding whatever `presetToUpdate` answers; a target counts too. */
export function useIsUpdatingPreset(designId: DesignId | null): boolean {
  const isCandidate = usePresetUpdateCandidate();
  const hasTarget = usePresetAuthoring(
    (state) => updateAnswerOf(state, designId) === "target",
  );
  return isCandidate || hasTarget;
}

/** True from the first frame of a candidate until `presetToUpdate` answers: the button is drawn, not yet pressable. */
export function useIsAwaitingPresetUpdateAnswer(
  designId: DesignId | null,
): boolean {
  const isCandidate = usePresetUpdateCandidate();
  const answer = usePresetAuthoring((state) => updateAnswerOf(state, designId));
  return answer === "pending" && isCandidate;
}

/**
 * The server's hint, taken from the design page's own request, that this design may be a preset's working copy. A
 * context and not a field of the store above, which is module-wide and must not be written during a server render
 * (ADR 0133 decision 4): the server render and the hydration pass read the one value the page passed.
 */
const PresetUpdateCandidateContext = createContext(false);

export const PresetUpdateCandidateProvider =
  PresetUpdateCandidateContext.Provider;

/** Whether the first frame is to be drawn in update mode. A hint only: `presetToUpdate` decides. */
export function usePresetUpdateCandidate(): boolean {
  return useContext(PresetUpdateCandidateContext);
}
