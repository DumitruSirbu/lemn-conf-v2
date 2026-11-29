"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";

import { useStaffPresetsCopy } from "@/i18n/use-content";
import {
  PresetCarouselDialog,
  type PresetSlide,
} from "@/room/preset-carousel-dialog";

import type { StaffPresetWire } from "./staff-preset-wire";

// The preview of frame S5G: Step 1's Preview pop-up in its close-only mode (M13 P-9), opened on the card whose
// "Previzualizează" was pressed and walking through every preset of the list, the hidden ones included, as the cards do. It
// offers nothing to choose and writes nothing, so it takes no turn of the screen's one write at a time.

export interface StaffPresetPreviewState {
  /** The preset the pop-up was opened on, while it is open: the card focus goes back to. */
  readonly openId: string | undefined;
  /** The preset on the slide on screen, while it is open. The pop-up follows it, so it is the one whose going ends it. */
  readonly shownId: string | undefined;
  readonly open: (presetId: string) => void;
  readonly showing: (presetId: string) => void;
  readonly close: () => void;
  /** A ref callback per card, so the opener can be found again by its preset. */
  readonly previewButtonRef: (
    presetId: string,
  ) => (button: HTMLButtonElement | null) => void;
}

/**
 * Which preset the pop-up is open on, and the card to give focus back to. Focus returns in an effect after the pop-up has
 * unmounted, not in `close`: while it is open the page's other bands are inert, and focus on an inert element is ignored. It
 * returns to the card that opened the pop-up, not to the slide it ended on, and when that card has gone, to the first control of
 * the list in `pageRef` or to its heading.
 */
export function usePresetPreview(
  pageRef: RefObject<HTMLElement | null>,
): StaffPresetPreviewState {
  const [openId, setOpenId] = useState<string | undefined>(undefined);
  const [shownId, setShownId] = useState<string | undefined>(undefined);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const openerId = useRef<string | undefined>(undefined);
  const wasOpen = useRef(false);

  const open = useCallback((presetId: string) => {
    openerId.current = presetId;
    setOpenId(presetId);
    setShownId(presetId);
  }, []);
  const close = useCallback(() => {
    setOpenId(undefined);
    setShownId(undefined);
  }, []);
  const previewButtonRef = useCallback(
    (presetId: string) => (button: HTMLButtonElement | null) => {
      if (button === null) buttons.current.delete(presetId);
      else buttons.current.set(presetId, button);
    },
    [],
  );

  const isOpen = openId !== undefined;
  useEffect(() => {
    if (wasOpen.current && !isOpen && openerId.current !== undefined) {
      const opener = buttons.current.get(openerId.current);
      if (opener === undefined) focusWhereTheOpenerWas(pageRef.current);
      else opener.focus();
    }
    wasOpen.current = isOpen;
  }, [isOpen, pageRef]);

  return {
    openId,
    shownId,
    open,
    showing: setShownId,
    close,
    previewButtonRef,
  };
}

/** The opener card has left the list while the pop-up was open: focus goes to the list's first control a person can tab to,
 *  or to the page's heading when the list is empty, and never falls to the page. */
function focusWhereTheOpenerWas(page: HTMLElement | null): void {
  const firstControl = page?.querySelector<HTMLElement>(
    'ol button:not([tabindex="-1"])',
  );
  (firstControl ?? page?.querySelector<HTMLElement>("h1"))?.focus();
}

/** Drawn into the frame's `<main>`, as the pop-up asks, so the rest of the page goes inert; mounted only after a press, so
 *  it is never part of the server's page. The preset on the slide on screen is the one it is about: when the list no longer
 *  holds it the pop-up closes and forgets it, so a list that holds it again does not open it. The opener's own going changes
 *  nothing while another slide is on screen. */
export function StaffPresetPreview({
  presets,
  preview,
}: {
  readonly presets: readonly StaffPresetWire[];
  readonly preview: Pick<
    StaffPresetPreviewState,
    "openId" | "shownId" | "showing" | "close"
  >;
}) {
  const { card, preview: previewCopy } = useStaffPresetsCopy();
  const { openId, shownId, showing, close } = preview;
  const shownIndex = presets.findIndex(({ id }) => id === shownId);
  const isStale = openId !== undefined && shownIndex < 0;
  useEffect(() => {
    if (isStale) close();
  }, [isStale, close]);
  if (openId === undefined || isStale) return null;
  const slides: readonly PresetSlide[] = presets.map((preset) => ({
    id: preset.id,
    name: card.name(preset),
    imageUrl: preset.imageUrl,
    isAdjusted: false,
  }));
  return createPortal(
    <PresetCarouselDialog
      key={openId}
      mode="close-only"
      slides={slides}
      startIndex={shownIndex}
      closeLabel={previewCopy.close}
      titleOf={previewCopy.title}
      onShownChange={showing}
      onClose={close}
    />,
    document.querySelector("main") ?? document.body,
  );
}
