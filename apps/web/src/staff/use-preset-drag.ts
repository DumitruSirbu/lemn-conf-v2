"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";

// Dragging a preset card by its handle (M13 W4c, P-8). The drag is for a pointer and for a finger: a keyboard has the card's
// own "Mută" buttons, and nothing here listens for a key. It decides nothing about the write: a drop names the card it
// ended on, and the screen's one move (the same one the buttons use) takes it from there.
//
// The handle holds the pointer from the moment it is pressed (`setPointerCapture`), and the three events that follow are
// the handle's own React handlers, so a drop is read with the list of the render it happens in and never with an older one.
// What the drag is over is found by the position of the pointer among the rectangles of the cards, read when it is
// needed: a captured pointer reports the handle as its target, so the element under it cannot be asked.

/** Where a pointer is, in the page's client coordinates (CSS pixels). */
export interface PointerPlace {
  readonly x: number;
  readonly y: number;
}

/** The index of the first rectangle that holds the point, edges included, or `undefined` over none of them (a gap
 *  between cards, or outside the list): releasing there moves nothing. */
export function dropIndexAt(
  place: PointerPlace,
  rectangles: readonly DOMRectReadOnly[],
): number | undefined {
  const index = rectangles.findIndex(
    ({ left, right, top, bottom }) =>
      place.x >= left &&
      place.x <= right &&
      place.y >= top &&
      place.y <= bottom,
  );
  return index < 0 ? undefined : index;
}

/** What a card wears while a drag is on: it is the one being dragged, or the one a release would drop on. */
export type PresetDragRole = "dragged" | "drop-target";

export interface PresetHandleProps {
  readonly onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  readonly onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  readonly onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
  readonly onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => void;
  readonly onLostPointerCapture: (
    event: ReactPointerEvent<HTMLElement>,
  ) => void;
}

export interface PresetDragOfCard {
  readonly handleProps: PresetHandleProps;
  readonly role: PresetDragRole | undefined;
}

export interface PresetDragSources {
  /** The `<ol>` whose children are the cards, one per id of `presetIds`, in that order. */
  readonly listRef: RefObject<HTMLElement | null>;
  readonly presetIds: readonly string[];
  /** False while a write is out or a `429` is held: no drag starts then. */
  readonly canStart: () => boolean;
  /** A drag was released over the card at `toIndex`. The move itself ignores a place the card already holds. */
  readonly onDrop: (presetId: string, toIndex: number) => void;
}

export interface PresetDrag {
  readonly dragOfCard: (presetId: string) => PresetDragOfCard;
}

interface ActiveDrag {
  readonly presetId: string;
  readonly pointerId: number;
}

interface DragView {
  readonly draggedId: string;
  readonly overIndex: number | undefined;
}

export function usePresetDrag({
  listRef,
  presetIds,
  canStart,
  onDrop,
}: PresetDragSources): PresetDrag {
  const activeRef = useRef<ActiveDrag | undefined>(undefined);
  const [view, setView] = useState<DragView | undefined>(undefined);

  // The handles' props are made afresh on each render: the screen's `canStart` and `onDrop` are new on each one, so a
  // memoised copy would be rebuilt as often as it was read.
  const indexUnder = (event: ReactPointerEvent<HTMLElement>) =>
    dropIndexAt(
      { x: event.clientX, y: event.clientY },
      cardRectangles(listRef.current),
    );

  const end = useCallback(() => {
    activeRef.current = undefined;
    setView(undefined);
  }, []);

  const handlePropsOf = (presetId: string): PresetHandleProps => ({
    onPointerDown: (event) => {
      if (!isPrimaryPress(event) || !canStart()) return;
      holdPointer(event);
      activeRef.current = { presetId, pointerId: event.pointerId };
      setView({ draggedId: presetId, overIndex: indexUnder(event) });
    },
    onPointerMove: (event) => {
      if (!isDragOf(activeRef.current, presetId, event)) return;
      setView({ draggedId: presetId, overIndex: indexUnder(event) });
    },
    onPointerUp: (event) => {
      if (!isDragOf(activeRef.current, presetId, event)) return;
      const toIndex = indexUnder(event);
      end();
      if (toIndex !== undefined) onDrop(presetId, toIndex);
    },
    onPointerCancel: (event) => {
      if (isDragOf(activeRef.current, presetId, event)) end();
    },
    // A release has already ended the drag when the browser lets go of the pointer, so this is only for a pointer that was
    // taken from the handle (the page took the gesture, or the handle was removed).
    onLostPointerCapture: (event) => {
      if (isDragOf(activeRef.current, presetId, event)) end();
    },
  });

  const draggedId = view?.draggedId;
  const isDraggedListed =
    draggedId !== undefined && presetIds.includes(draggedId);
  useEffect(() => {
    // The card in hand has left the list (a list read again), so its handle is gone and no release will come.
    if (draggedId !== undefined && !isDraggedListed) end();
  }, [draggedId, isDraggedListed, end]);

  const dragOfCard = (presetId: string): PresetDragOfCard => ({
    handleProps: handlePropsOf(presetId),
    role: roleOf(view, presetIds, presetId),
  });

  return { dragOfCard };
}

function isPrimaryPress(event: ReactPointerEvent<HTMLElement>): boolean {
  return event.isPrimary && event.button === 0;
}

function isDragOf(
  active: ActiveDrag | undefined,
  presetId: string,
  event: ReactPointerEvent<HTMLElement>,
): boolean {
  return active?.presetId === presetId && active.pointerId === event.pointerId;
}

/** A pointer the handle holds keeps reporting to it when it leaves it, which a finger does at once. */
function holdPointer(event: ReactPointerEvent<HTMLElement>): void {
  event.currentTarget.setPointerCapture(event.pointerId);
}

function cardRectangles(list: HTMLElement | null): DOMRectReadOnly[] {
  return list === null
    ? []
    : [...list.children].map((card) => card.getBoundingClientRect());
}

function roleOf(
  view: DragView | undefined,
  presetIds: readonly string[],
  presetId: string,
): PresetDragRole | undefined {
  if (view === undefined) return undefined;
  if (view.draggedId === presetId) return "dragged";
  const isOver =
    view.overIndex !== undefined && presetIds[view.overIndex] === presetId;
  return isOver ? "drop-target" : undefined;
}
