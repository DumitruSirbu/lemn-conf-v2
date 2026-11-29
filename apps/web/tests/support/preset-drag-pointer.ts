// A pointer dragging a preset card's handle, as a DOM test plays it. The DOM has no layout, so the cards are laid out here
// as one column: the card at index `n` of the list, wherever it is in the page now, spans y from `n * STRIDE` to
// `n * STRIDE + HEIGHT`, with a gap between cards that belongs to none of them. `unmountWritesScreen` restores the stub.
import { act } from "react";
import { vi } from "vitest";

const CARD_HEIGHT = 90;
const CARD_STRIDE = 100;
const CARD_WIDTH = 300;

export type PointerKind = "mouse" | "touch" | "pen";

/** Gives each card of a list the rectangle of its place in the list: a card that moves in the page moves its rectangle. */
export function layOutCardsInAColumn(): void {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function rectangleOfPlace(this: HTMLElement) {
      const place = this.parentElement
        ? [...this.parentElement.children].indexOf(this)
        : 0;
      const top = place * CARD_STRIDE;
      return new DOMRect(0, top, CARD_WIDTH, CARD_HEIGHT);
    },
  );
}

/** A y that is inside the card at `index`. */
export function insideCard(index: number): number {
  return index * CARD_STRIDE + CARD_HEIGHT / 2;
}

/** A y that is between the card at `index` and the one after it. */
export function inGapAfterCard(index: number): number {
  return index * CARD_STRIDE + CARD_HEIGHT + (CARD_STRIDE - CARD_HEIGHT) / 2;
}

export interface PointerSample {
  readonly type:
    | "pointerdown"
    | "pointermove"
    | "pointerup"
    | "pointercancel"
    | "lostpointercapture";
  readonly y: number;
  readonly kind?: PointerKind;
  readonly pointerId?: number;
  readonly isPrimary?: boolean;
  readonly button?: number;
}

/** One pointer event on `target`, as a browser sends it: bubbling, and primary unless the test says it is not. */
export function sendPointer(target: Element, sample: PointerSample): void {
  const {
    type,
    y,
    kind = "mouse",
    pointerId = 1,
    isPrimary = true,
    button = 0,
  } = sample;
  act(() => {
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId,
        isPrimary,
        pointerType: kind,
        button,
        clientX: CARD_WIDTH / 2,
        clientY: y,
      }),
    );
  });
}

/** Presses the handle, moves over each `via` y in turn and releases at `releaseY`. */
export function dragHandle(
  handle: Element,
  { via = [], releaseY, kind = "mouse" }: DragPath,
): void {
  const first = via[0] ?? releaseY;
  sendPointer(handle, { type: "pointerdown", y: first, kind });
  for (const y of via) sendPointer(handle, { type: "pointermove", y, kind });
  sendPointer(handle, { type: "pointerup", y: releaseY, kind });
}

export interface DragPath {
  /** Where the pointer goes between the press and the release. The press is where the first of these, or the release, is. */
  readonly via?: readonly number[];
  readonly releaseY: number;
  readonly kind?: PointerKind;
}
