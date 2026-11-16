"use client";

import type { DesignId } from "@lemnaria/configurator-domain";
import { createContext, useContext } from "react";
import { create } from "zustand";

import type { PresetToUpdate } from "@/persistence/fetch-configuration-repository";

/** What the server said about preset authoring for one design: the control's availability and the update target. */
interface PresetAuthoringAnswer {
  readonly designId: DesignId;
  readonly canAuthorPresets: boolean;
  readonly presetToUpdate: PresetToUpdate | null;
}

interface PresetAuthoringState {
  readonly designId: DesignId | null;
  readonly canAuthorPresets: boolean;
  readonly presetToUpdate: PresetToUpdate | null;
  readonly record: (answer: PresetAuthoringAnswer) => void;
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
  record: ({ designId, canAuthorPresets, presetToUpdate }) => {
    set({ designId, canAuthorPresets, presetToUpdate });
  },
}));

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
