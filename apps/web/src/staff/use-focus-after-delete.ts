"use client";

import { useCallback, useMemo, useRef, type RefObject } from "react";

import type { StaffPresetWire } from "./staff-preset-wire";

// Where focus goes once a card's delete question has closed. The shared modal gives focus back to what opened the
// question. When that is gone (the card was deleted) or was never focused (a browser does not focus a button on a
// press), the fallback is read when the question closes: the card's own "Șterge" if it is still listed, else the
// "Editează în 3D" of the card that followed it, else the one before, else the page's heading. The neighbours are noted
// from the list as it is when the question is left or answered, before the grid changes.

/** A ref callback per card: it tracks the card's button under the preset's id. */
export type ButtonRefFor = (
  presetId: string,
) => (button: HTMLButtonElement | null) => void;

export interface FocusAfterDelete {
  /** Notes, from the list as it is now, the card focus goes to if this preset is gone when the question closes: the
   *  next card's, else the previous. A preset the list does not hold has no neighbour. */
  readonly noteNeighbours: (presetId: string) => void;
  readonly deleteButtonRef: ButtonRefFor;
  readonly editButtonRef: ButtonRefFor;
  /** Where focus goes when what held it is gone. Read when the question closes. */
  readonly fallbackRef: RefObject<HTMLElement | null>;
}

interface NotedNeighbours {
  readonly presetId: string;
  readonly neighbourId: string | undefined;
}

export function useFocusAfterDelete(
  pageRef: RefObject<HTMLElement | null>,
  presetsRef: RefObject<readonly StaffPresetWire[]>,
): FocusAfterDelete {
  const deleteButtons = useRef(new Map<string, HTMLButtonElement>());
  const editButtons = useRef(new Map<string, HTMLButtonElement>());
  const noted = useRef<NotedNeighbours | undefined>(undefined);

  const noteNeighbours = useCallback(
    (presetId: string) => {
      noted.current = {
        presetId,
        neighbourId: neighbourOf(presetsRef.current, presetId),
      };
    },
    [presetsRef],
  );
  const deleteButtonRef = useMemo(() => trackedIn(deleteButtons.current), []);
  const editButtonRef = useMemo(() => trackedIn(editButtons.current), []);
  const fallbackRef = useMemo(
    () => ({
      get current(): HTMLElement | null {
        const own =
          noted.current && deleteButtons.current.get(noted.current.presetId);
        const neighbourId = noted.current?.neighbourId;
        const neighbour =
          neighbourId === undefined
            ? undefined
            : editButtons.current.get(neighbourId);
        return own ?? neighbour ?? pageRef.current?.querySelector("h1") ?? null;
      },
    }),
    [pageRef],
  );
  return { noteNeighbours, deleteButtonRef, editButtonRef, fallbackRef };
}

/** The id of the card after the preset's, else the one before it; none for a preset the list does not hold. */
function neighbourOf(
  presets: readonly StaffPresetWire[],
  presetId: string,
): string | undefined {
  const index = presets.findIndex(({ id }) => id === presetId);
  if (index < 0) return undefined;
  return (presets[index + 1] ?? presets[index - 1])?.id;
}

function trackedIn(buttons: Map<string, HTMLButtonElement>): ButtonRefFor {
  return (presetId) => (button) => {
    if (button === null) buttons.delete(presetId);
    else buttons.set(presetId, button);
  };
}
