"use client";

import { useLayoutEffect, useState } from "react";
import { create } from "zustand";

import type { HandleClearance, PixelBox } from "./handle-clearance";

// The seam between chrome that draws over the canvas and the handles that must not stand under it. The chrome hands
// over its own element; the box the handles keep clear of is read off that element, so it follows the card's size and
// the canvas's, and no pixel number is copied from a stylesheet.

const useRegionElement = create<{ readonly element: HTMLElement | null }>(
  () => ({ element: null }),
);

/** A ref callback for the element handles keep clear of; it receives `null` when the element goes away. */
export function registerHandleClearanceRegion(
  element: HTMLElement | null,
): void {
  useRegionElement.setState({ element });
}

/** What the handles keep clear of, measured now; `undefined` while nothing is drawn (the phone hides the card). */
export function useHandleClearance(): HandleClearance | undefined {
  const element = useRegionElement((state) => state.element);
  const [measured, setMeasured] = useState<HandleClearance | undefined>();
  useLayoutEffect(() => {
    if (!element) return undefined;
    return observeClearance(element, setMeasured);
  }, [element]);
  return element ? measured : undefined;
}

function observeClearance(
  element: HTMLElement,
  onMeasured: (
    next: (held: HandleClearance | undefined) => HandleClearance | undefined,
  ) => void,
): () => void {
  const measure = () => {
    const next = measureClearance(element);
    onMeasured((held) => (isSameClearance(held, next) ? held : next));
  };
  measure();
  const observer = new ResizeObserver(measure);
  observer.observe(element);
  // The card sits on the canvas's bottom edge: a taller canvas moves it without resizing it.
  if (element.offsetParent) observer.observe(element.offsetParent);
  return () => {
    observer.disconnect();
  };
}

/** The element's box in the pixels of the canvas it is positioned in (the handles' own frame), or nothing where it is
 *  not drawn: `display: none` leaves no offset parent and a zero-area box. */
export function measureClearance(
  element: HTMLElement,
): HandleClearance | undefined {
  const canvas = element.offsetParent;
  if (!canvas) return undefined;
  const box = element.getBoundingClientRect();
  if (box.width <= 0 || box.height <= 0) return undefined;
  const origin = canvas.getBoundingClientRect();
  return {
    covers: [
      {
        left: box.left - origin.left,
        top: box.top - origin.top,
        right: box.right - origin.left,
        bottom: box.bottom - origin.top,
      },
    ],
    canvas: { widthPx: canvas.clientWidth, heightPx: canvas.clientHeight },
  };
}

function isSameClearance(
  held: HandleClearance | undefined,
  next: HandleClearance | undefined,
): boolean {
  if (!held || !next) return held === next;
  return (
    held.canvas.widthPx === next.canvas.widthPx &&
    held.canvas.heightPx === next.canvas.heightPx &&
    held.covers.length === next.covers.length &&
    held.covers.every((cover, index) => isSameBox(cover, next.covers[index]))
  );
}

function isSameBox(first: PixelBox, second: PixelBox | undefined): boolean {
  return (
    first.left === second?.left &&
    first.top === second.top &&
    first.right === second.right &&
    first.bottom === second.bottom
  );
}
