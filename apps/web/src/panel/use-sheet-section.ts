"use client";

import type { Design } from "@lemnaria/configurator-domain";
import { useState } from "react";

import type { Selection } from "@/store/apply-command-result";
import { useConfiguratorStore } from "@/store/configurator-store";

import type { SectionIndexEntry, SheetSectionKind } from "./panel-model";

// Which section the phone sheet shows, or none while it is collapsed (DEVELOPMENT-SPEC §10.1). React-local on purpose:
// a module store would outlive the editor screen and bring a section back on the next visit. The panel stays mounted
// while closed, so the state is reset by what the store did, never by mounting.

export interface SheetState {
  readonly selectionKey: string;
  readonly design: Design;
  readonly openKind: SheetSectionKind | undefined;
}

export interface SheetObservation {
  readonly selection: Selection;
  readonly design: Design;
}

/** A void has one section and nothing else to look at, so it opens there. */
const VOID_SECTION: SheetSectionKind = "replace";

const NOTHING_SELECTED = "";

/** The sheet as it is the moment something is picked: collapsed, except on a void. */
export function sheetStateAt(observed: SheetObservation): SheetState {
  return {
    selectionKey: selectionKeyOf(observed.selection),
    design: observed.design,
    openKind: openingSectionFor(observed.selection),
  };
}

/**
 * What the sheet becomes when the store moves on. `select` and `deselect` write a selection and leave the design
 * alone; every applied command writes both in one update. So a new selection on the same design is a pick (or a
 * deselect) and starts collapsed, while a new selection on a new design is a command (a swap mints a new id) and
 * keeps the section the customer is working in. The same selection key is never a pick, so tapping the body that is
 * already selected leaves the sheet where it is.
 */
export function sheetStateAfter(
  previous: SheetState,
  observed: SheetObservation,
): SheetState {
  const selectionKey = selectionKeyOf(observed.selection);
  if (selectionKey === previous.selectionKey) {
    return previous.design === observed.design
      ? previous
      : { ...previous, design: observed.design };
  }
  if (!isCommandResult(previous, selectionKey, observed)) {
    return sheetStateAt(observed);
  }
  return {
    selectionKey,
    design: observed.design,
    openKind:
      observed.selection?.kind === "void" ? VOID_SECTION : previous.openKind,
  };
}

/** The state the sheet can honour: an open section the body in front of the customer no longer offers drops back to
 *  collapsed, and is gone, so it cannot come back marked on a later body that has it again. */
export function sheetStateWithin(
  state: SheetState,
  index: readonly SectionIndexEntry[],
): SheetState {
  const isOffered = index.some((entry) => entry.kind === state.openKind);
  return isOffered || state.openKind === undefined
    ? state
    : { ...state, openKind: undefined };
}

export interface SheetSectionControl {
  /** `undefined` while the sheet is collapsed. */
  readonly shownKind: SheetSectionKind | undefined;
  readonly show: (kind: SheetSectionKind) => void;
}

/**
 * Called before the panel's `closed` early return, since the panel stays mounted while nothing is selected. The state
 * is adjusted while rendering, not in an effect, so a sheet picked from another body is never painted open at the
 * previous body's section, not even for one frame.
 */
export function useSheetSection(
  index: readonly SectionIndexEntry[],
): SheetSectionControl {
  const selection = useConfiguratorStore((state) => state.selection);
  const design = useConfiguratorStore((state) => state.design);
  const [held, setHeld] = useState(() => sheetStateAt({ selection, design }));

  const current = sheetStateWithin(
    sheetStateAfter(held, { selection, design }),
    index,
  );
  if (current !== held) setHeld(current);

  const show = (kind: SheetSectionKind) => {
    setHeld({ ...current, openKind: kind });
  };
  return { shownKind: current.openKind, show };
}

function openingSectionFor(selection: Selection): SheetSectionKind | undefined {
  return selection?.kind === "void" ? VOID_SECTION : undefined;
}

function isCommandResult(
  previous: SheetState,
  selectionKey: string,
  observed: SheetObservation,
): boolean {
  return (
    previous.selectionKey !== NOTHING_SELECTED &&
    selectionKey !== NOTHING_SELECTED &&
    previous.design !== observed.design
  );
}

function selectionKeyOf(selection: Selection): string {
  return selection ? `${selection.kind}:${selection.id}` : NOTHING_SELECTED;
}
