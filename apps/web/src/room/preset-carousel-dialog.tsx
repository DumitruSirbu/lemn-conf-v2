"use client";

// The Preview pop-up (ADR 0003 decision 4b, as its dated amendment changes it): a carousel
// of the presets the list shows, in the list's order, opened on the one that was tapped. Previous and Next stop at the
// ends, a position reads "2 / 5" (and is absent for one preset), and Select acts on the slide on screen. It draws the
// stored image and no live 3D. Frames: `Presete.dc.html#1g-first` … `#1g-ru-320`, `#d1g` … `#d1g-ru`.
//
// It is a modal dialog built from the pieces `components/use-modal-focus.ts` exports (the Tab ring, Escape, the inert
// background), not from `ConfirmationDialog` itself, whose shell is one sentence and two buttons. It must stand as a
// direct child of `<main>` so that `useBackgroundInert` can mark every other band of the screen inert; the caller
// returns focus to the card that opened it once this has unmounted and the bands are live again.
//
// Tab order is × → Previous → Next → Select on every screen (the DOM order); desktop draws Select between the two by
// grid placement alone.
//
// The staff presets screen opens the same pop-up in its close-only mode (M13 P-9, frame S5G): the same carousel, with no
// Select and no copy status, and one button, to close it, where Select stands. It takes its words from the caller.
import { useLocale, useTranslations } from "next-intl";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from "react";

import {
  trapTab,
  useBackgroundInert,
  useEscapeToDismiss,
} from "@/components/use-modal-focus";
import { accountPathOf } from "@/account/account-paths";
import { useContent } from "@/i18n/use-content";
import { keepFocus } from "@/preset/keep-focus";
import {
  PresetStatusNotice,
  type PresetStatus,
  type PresetStatusLink,
} from "@/preset/preset-status-notice";

import styles from "./preset-chooser.module.css";
import { AdjustedNote, PresetImage } from "./preset-image";
import { slideTransition, type SlideStep } from "./slide-transition";
import { isAccountRefusalStatus } from "./creation-refusal-status";
import type { PresetCopyStatus } from "./use-generation";
import { useSlideSwipe, type SlideSwipeHandlers } from "./use-slide-swipe";

/** Marks drawn by the stylesheet's typography rather than words, so no locale has a say in them. */
const CLOSE_GLYPH = "×";
const PREVIOUS_GLYPH = "‹";
const NEXT_GLYPH = "›";
const POSITION_SEPARATOR = " / ";

/** How many slides each side of the one on screen have their image fetched ahead of the tap. */
const NEIGHBOURS_FETCHED = 1;

/** What a slide draws. The caller builds it from the offer, so this file never reads a preset or a design. */
export interface PresetSlide {
  readonly id: string;
  /** Rendered as a React text child and as `alt` only: it is the owner's typed text. */
  readonly name: string;
  readonly imageUrl: string;
  readonly isAdjusted: boolean;
  /** Present, and `true`, only when the preset holds a cabinet the visitor may not add, or the server refused its copy
   *  as holding one: Select is then inert. */
  readonly isLocked?: true;
}

interface PresetCarouselBaseProps {
  readonly slides: readonly PresetSlide[];
  readonly startIndex: number;
  readonly onClose: () => void;
}

/** Step 1's pop-up: the customer picks the slide on screen. Every caller before the staff screen is this one. */
export interface PresetChoosingProps extends PresetCarouselBaseProps {
  readonly mode?: "choose";
  readonly copyStatus: PresetCopyStatus;
  /** Chooses the slide on screen, by its id: read when the button is pressed, not when the pop-up opened. */
  readonly onSelect: (presetId: string) => void;
  /** The slide on screen changed, so what was said about the last one no longer applies. */
  readonly onSlideChange: () => void;
}

/** The staff screen's pop-up: nothing to choose, one button that closes it. */
export interface PresetCloseOnlyProps extends PresetCarouselBaseProps {
  readonly mode: "close-only";
  /** The words of the one button, which closes the pop-up and holds focus when it opens. */
  readonly closeLabel: string;
  /** The title of a slide, from its name. */
  readonly titleOf: (slideName: string) => string;
  /** A person stepped to another slide: the id of the one now on screen. */
  readonly onShownChange: (presetId: string) => void;
}

export type PresetCarouselDialogProps =
  | PresetChoosingProps
  | PresetCloseOnlyProps;

export function PresetCarouselDialog(props: PresetCarouselDialogProps) {
  const { slides, startIndex, onClose } = props;
  const closeOnly = props.mode === "close-only" ? props : undefined;
  const isCloseOnly = closeOnly !== undefined;
  const copyStatus = props.mode === "close-only" ? "idle" : props.copyStatus;
  const onSlideChange =
    props.mode === "close-only" ? ignore : props.onSlideChange;
  const onShownChange =
    props.mode === "close-only" ? props.onShownChange : ignore;
  const content = useContent();
  const translate = useTranslations();
  const locale = useLocale();
  const signInLink: PresetStatusLink = {
    label: translate("room.compose.signInLink"),
    href: accountPathOf(locale, "login"),
    testId: "preset-carousel-sign-in",
  };
  const hostRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const previousRef = useRef<HTMLButtonElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const actionRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const { index, show } = useCurrentSlide(slides, startIndex);
  const slide = slides[index];
  const isWriting = copyStatus === "saving";
  // An account refusal, a preset that cannot be copied and a write in flight all leave Select unable to act. It stays
  // focusable (`aria-disabled`, not `disabled`) so that the focus the press left on it is not dropped to the page,
  // outside the Tab ring.
  const isSelectInert =
    isWriting || isAccountRefusalStatus(copyStatus) || slide?.isLocked === true;
  // A request in flight cannot be taken back, so nothing leaves the pop-up until it is answered.
  const dismiss = isWriting ? ignore : onClose;

  useEffect(() => {
    (isCloseOnly ? actionRef : surfaceRef).current?.focus();
  }, [isCloseOnly]);
  useEffect(() => {
    if (isWriting && isFocusStranded(previousRef, nextRef)) {
      actionRef.current?.focus();
    }
  }, [isWriting]);
  useEscapeToDismiss(true, dismiss);
  useBackgroundInert(true, hostRef);
  useEffect(() => {
    // With no slide there is nothing to draw, and a pop-up that draws nothing still holds the page inert. Step 1's keeps
    // its own way out: a copy may be in flight, and nothing leaves until it is answered.
    if (isCloseOnly && slides.length === 0) onClose();
  }, [isCloseOnly, slides.length, onClose]);

  const moveBy = useCallback(
    (step: SlideStep) => {
      const target = slideTransition({ index, count: slides.length, step });
      if (isWriting || target === index) return;
      show(target);
      onSlideChange();
      const shownId = slides[target]?.id;
      if (shownId !== undefined) onShownChange(shownId);
      // A button that has focus and is about to be disabled drops focus to the page, outside the Tab ring, and the other
      // way on may be disabled itself at this moment. The action is never disabled here, so focus goes to it first.
      const pressed = step === 1 ? nextRef : previousRef;
      const isReachingTheEnd = target === (step === 1 ? slides.length - 1 : 0);
      if (isReachingTheEnd && document.activeElement === pressed.current) {
        actionRef.current?.focus();
      }
    },
    [index, isWriting, slides, show, onSlideChange, onShownChange],
  );
  const swipe = useSlideSwipe({ isEnabled: !isWriting, onStep: moveBy });

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    trapTab(event);
    if (event.key === "ArrowLeft") moveBy(-1);
    if (event.key === "ArrowRight") moveBy(1);
  }

  if (slide === undefined) return null;
  const isOnly = slides.length === 1;

  return (
    <div
      className={styles.dialogHost}
      ref={hostRef}
      data-testid="preset-carousel-host"
    >
      <div
        className={styles.scrim}
        aria-hidden="true"
        data-testid="preset-carousel-scrim"
        onMouseDown={keepFocus}
        onClick={dismiss}
      />
      <div
        ref={surfaceRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={styles.dialog}
        data-testid="preset-carousel-dialog"
        onKeyDown={onKeyDown}
      >
        <span className={styles.handle} aria-hidden="true" />
        <div className={styles.dialogHead}>
          {isOnly ? null : (
            <div role="status" aria-live="polite" aria-atomic="true">
              <span
                className={styles.position}
                data-testid="preset-carousel-position"
              >
                {index + 1}
                {POSITION_SEPARATOR}
                {slides.length}
              </span>
              <span className={styles.visuallyHidden}>{slide.name}</span>
            </div>
          )}
          <button
            type="button"
            className={styles.closeButton}
            aria-label={content.presetChooser.close}
            aria-disabled={isWriting}
            data-testid="preset-carousel-close"
            onClick={dismiss}
          >
            <span aria-hidden="true">{CLOSE_GLYPH}</span>
          </button>
        </div>
        <SlideImages slides={slides} index={index} swipe={swipe} />
        <div className={styles.slideText}>
          <h2
            id={titleId}
            className={styles.slideTitle}
            data-testid="preset-carousel-name"
          >
            {closeOnly === undefined
              ? slide.name
              : closeOnly.titleOf(slide.name)}
          </h2>
          {slide.isAdjusted ? (
            <AdjustedNote testId="preset-carousel-adjusted" />
          ) : null}
        </div>
        <PresetStatusNotice
          status={statusOf({
            copyStatus,
            isSlideLocked: slide.isLocked === true,
            content,
            signInLink,
          })}
          testId="preset-carousel-status"
        />
        <div className={styles.dialogActions}>
          {isOnly ? null : (
            <>
              <button
                ref={previousRef}
                type="button"
                className={[styles.navButton, styles.previousButton].join(" ")}
                data-testid="preset-carousel-previous"
                disabled={index === 0 || isWriting}
                onClick={() => {
                  moveBy(-1);
                }}
              >
                <span className={styles.navGlyph} aria-hidden="true">
                  {PREVIOUS_GLYPH}
                </span>
                {content.presetChooser.previous}
              </button>
              <button
                ref={nextRef}
                type="button"
                className={[styles.navButton, styles.nextButton].join(" ")}
                data-testid="preset-carousel-next"
                disabled={index === slides.length - 1 || isWriting}
                onClick={() => {
                  moveBy(1);
                }}
              >
                {content.presetChooser.next}
                <span className={styles.navGlyph} aria-hidden="true">
                  {NEXT_GLYPH}
                </span>
              </button>
            </>
          )}
          {props.mode === "close-only" ? (
            <button
              ref={actionRef}
              type="button"
              className={styles.selectButton}
              data-testid="preset-carousel-close-action"
              onClick={onClose}
            >
              {props.closeLabel}
            </button>
          ) : (
            <button
              ref={actionRef}
              type="button"
              className={styles.selectButton}
              aria-busy={isWriting}
              aria-disabled={isSelectInert}
              data-testid="preset-carousel-select"
              onClick={() => {
                if (!isSelectInert) props.onSelect(slide.id);
              }}
            >
              {content.presetChooser.select}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * The slide on screen, kept by its id: a list that is reordered under the pop-up leaves it on the preset it shows, and
 * one that loses the slide leaves it at the same place, or at the last slide when the list is now shorter.
 */
function useCurrentSlide(
  slides: readonly PresetSlide[],
  startIndex: number,
): { readonly index: number; readonly show: (index: number) => void } {
  const [currentId, setCurrentId] = useState(slides[startIndex]?.id);
  const lastIndex = useRef(startIndex);
  const foundIndex = slides.findIndex(({ id }) => id === currentId);
  const index =
    foundIndex >= 0
      ? foundIndex
      : Math.min(lastIndex.current, slides.length - 1);
  const shownId = slides[index]?.id;
  useEffect(() => {
    lastIndex.current = index;
    if (shownId !== undefined && shownId !== currentId) setCurrentId(shownId);
  }, [index, shownId, currentId]);
  const show = useCallback(
    (target: number) => {
      setCurrentId(slides[target]?.id);
    },
    [slides],
  );
  return { index, show };
}

/** What the status area says for the copy's progress: nothing while idle. */
function statusOf({
  copyStatus,
  isSlideLocked,
  content,
  signInLink,
}: {
  readonly copyStatus: PresetCopyStatus;
  readonly isSlideLocked: boolean;
  readonly content: ReturnType<typeof useContent>;
  readonly signInLink: PresetStatusLink;
}): PresetStatus | undefined {
  // A locked slide cannot be chosen, and says why whatever was said about another. `premium-locked` is said only
  // there: it is the refusal of one preset's document, so on any other slide there is nothing to say.
  if (isSlideLocked) {
    return { tone: "warn", sentence: content.presetChooser.selectLocked };
  }
  switch (copyStatus) {
    case "saving":
      return { tone: "progress", sentence: content.presetChooser.selecting };
    case "failed":
      return { tone: "error", sentence: content.presetChooser.selectFailed };
    case "limited":
      return {
        tone: "warn",
        sentence: content.presetChooser.selectLimitReached,
      };
    case "allowance-spent":
      return {
        tone: "warn",
        sentence: content.presetChooser.selectAllowanceReached,
      };
    case "sign-in-required":
      return {
        tone: "warn",
        sentence: content.presetChooser.selectSignInRequired,
        link: signInLink,
      };
    case "client-account-required":
      return {
        tone: "warn",
        sentence: content.presetChooser.selectClientAccountRequired,
      };
    case "premium-locked":
    case "idle":
      return undefined;
  }
}

/** True when focus is on the page or on a button that is about to be disabled, so that nothing in the dialog has it. */
function isFocusStranded(
  ...buttons: readonly RefObject<HTMLButtonElement | null>[]
): boolean {
  const active = document.activeElement;
  return (
    active === document.body ||
    buttons.some((button) => button.current === active)
  );
}

/**
 * The slide on screen and the images next to it. A neighbour is mounted hidden and eager, because a hidden lazy image
 * is never fetched and the point is to have the next one by the time it is wanted; anything further away is not
 * mounted, so at most three of a list's `PRESET_LIST_LIMIT` full-size images are in play. The list's thumbnails are these same URLs.
 */
function SlideImages({
  slides,
  index,
  swipe,
}: {
  readonly slides: readonly PresetSlide[];
  readonly index: number;
  readonly swipe: SlideSwipeHandlers;
}) {
  const from = Math.max(0, index - NEIGHBOURS_FETCHED);
  const to = Math.min(slides.length - 1, index + NEIGHBOURS_FETCHED);

  return (
    <div
      className={styles.slide}
      data-testid="preset-carousel-slide"
      {...swipe}
    >
      {slides.slice(from, to + 1).map((slide, offset) => {
        const isCurrent = from + offset === index;
        return (
          <div key={slide.id} hidden={!isCurrent} className={styles.slideFrame}>
            <PresetImage slide={slide} loading={isCurrent ? "lazy" : "eager"} />
          </div>
        );
      })}
    </div>
  );
}

function ignore(): void {
  // Intentionally nothing: see `dismiss`.
}
