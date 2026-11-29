"use client";

import type { KitchenViewed3dVersion } from "@lemnaria/configurator-domain";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";

import configureStyles from "@/app/configurator/configure/configure.module.css";
import dialogStyles from "@/app/configurator/configure/save-as-preset.module.css";
import { useCloseAfterSavedNotice } from "@/app/configurator/configure/use-save-as-preset";
import {
  trapTab,
  useBackgroundInert,
  useEscapeToDismiss,
} from "@/components/use-modal-focus";
import type { Content } from "@/i18n/content";
import type { AppLocale } from "@/i18n/routing";
import { useContent } from "@/i18n/use-content";
import { keepFocus } from "@/preset/keep-focus";
import {
  PresetStatusNotice,
  type PresetStatus,
} from "@/preset/preset-status-notice";
import { useFocusInsideWhileLocked } from "@/preset/use-focus-inside-while-locked";

import styles from "./staff-kitchen-3d.module.css";
import { useStaffSessionExpiry } from "./staff-session-expiry";
import { StaffSessionSheet } from "./staff-session-sheet";
import {
  usePresetFromKitchen,
  type PresetFromKitchen,
  type PresetFromKitchenPhase,
} from "./use-preset-from-kitchen";

// *Salvează ca preset* on the staff 3D page (M13 W8b, ADR 0186 decision 13): the administrator's button over the
// read-only scene and the dialog it opens. It is the customer's save dialog (`save-as-preset.tsx`, frames 3S and D3S)
// without its name field, because the preset starts unnamed, and with another sender: the customer's hook names the
// open design and a revision, and the store this page hydrates holds neither (it is the share view's sentinel session),
// so it would address a design that does not exist.
//
// The scene is mounted by the share view, whose `<main>` is the screen the modal behaviour needs: the dialog marks
// every other child of that `<main>` inert, and the session sheet does the same. Both are therefore drawn into it,
// through a portal, from outside the share view, which this page cannot change. The work of a save is held above the
// portal (`use-preset-from-kitchen.ts`), so a scene that replaces its screen loses none of it.

const TEST_ID_PREFIX = "staff-preset-from-kitchen";

const CLOSE_GLYPH = "×";

/** The mark `WebGLUnavailable` carries: what the scene draws in the place of its screen when the browser has no WebGL.
 *  There is no scene to capture then, so the control is not offered. */
const SCENE_UNAVAILABLE_ATTRIBUTE = "sceneUnavailable";

type PresetSaveCopy = Content["presetSave"];

/**
 * The button, the dialog it opens and the session sheet, drawn into the scene's `<main>` once the share view has
 * mounted it. Drawn for an administrator only: the page mounts this for no other role, and the route refuses one
 * anyway.
 */
export function StaffPresetFromKitchen({
  sceneRef,
  locale,
  email,
  kitchenId,
  version,
}: {
  /** The element the share view is mounted in. */
  readonly sceneRef: RefObject<HTMLElement | null>;
  readonly locale: AppLocale;
  /** The staff member the page was built for, whom the session sheet says to sign in again. */
  readonly email: string;
  readonly kitchenId: string;
  /** The copy of the kitchen the page shows: the one the preset is made from. */
  readonly version: KitchenViewed3dVersion;
}) {
  const screen = useSceneScreen(sceneRef);
  const sessionExpiry = useStaffSessionExpiry();
  const [isOpen, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setOpen(false);
  }, []);
  const save = usePresetFromKitchen({ kitchenId, version, onClose: close });
  const { forgetRefusal } = save;
  const open = useCallback(() => {
    forgetRefusal();
    setOpen(true);
  }, [forgetRefusal]);
  useReturnFocusToButton(isOpen, buttonRef);
  if (screen === null) return null;

  return createPortal(
    <>
      {isSceneDrawn(screen) ? (
        <>
          <SaveAsPresetChip
            buttonRef={buttonRef}
            isSaved={save.phase.kind === "saved"}
            onOpen={open}
          />
          {isOpen ? (
            <PresetFromKitchenDialog save={save} onClose={close} />
          ) : null}
        </>
      ) : null}
      {sessionExpiry === undefined ? null : (
        <StaffSessionSheet
          locale={locale}
          email={email}
          expiry={sessionExpiry}
        />
      )}
    </>,
    screen,
  );
}

function isSceneDrawn(screen: HTMLElement): boolean {
  return screen.dataset[SCENE_UNAVAILABLE_ATTRIBUTE] === undefined;
}

/**
 * The `<main>` the share view draws: found once it is mounted, and found again whenever anything under the element that
 * holds the share view changes, because the scene replaces its own `<main>` without this page being redrawn (the WebGL
 * probe swaps the screen for its unavailable notice, and back). Watched from an effect, which runs after the ref of
 * that element is attached (a layout effect would find nothing); the watch ends with the page.
 */
function useSceneScreen(
  sceneRef: RefObject<HTMLElement | null>,
): HTMLElement | null {
  const [screen, setScreen] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const scene = sceneRef.current;
    if (scene === null) return undefined;
    const findScreen = (): void => {
      setScreen(scene.querySelector("main"));
    };
    findScreen();
    const observer = new MutationObserver(findScreen);
    observer.observe(scene, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
    };
  }, [sceneRef]);
  return screen;
}

/**
 * The dialog unmounts with focus inside it, and the administrator goes back to the control that asked. Not from
 * `close`: there the screen is still inert, and focus on an inert element is ignored. By this effect the dialog's
 * cleanup has run.
 */
function useReturnFocusToButton(
  isOpen: boolean,
  buttonRef: RefObject<HTMLButtonElement | null>,
): void {
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !isOpen) buttonRef.current?.focus();
    wasOpen.current = isOpen;
  }, [isOpen, buttonRef]);
}

/** *Salvează ca preset*; once the preset is made it says the saved line instead and cannot be pressed (`aria-disabled`,
 *  so it stays a Tab stop and the sentence stays readable). */
function SaveAsPresetChip({
  buttonRef,
  isSaved,
  onOpen,
}: {
  readonly buttonRef: RefObject<HTMLButtonElement | null>;
  readonly isSaved: boolean;
  readonly onOpen: () => void;
}) {
  const copy = useContent().presetSave;
  return (
    <button
      ref={buttonRef}
      type="button"
      className={[configureStyles.savePreset, styles.savePresetChip].join(" ")}
      data-testid="staff-save-as-preset"
      aria-haspopup={isSaved ? undefined : "dialog"}
      aria-disabled={isSaved ? true : undefined}
      onClick={isSaved ? ignore : onOpen}
    >
      {isSaved ? copy.saved : copy.open}
    </button>
  );
}

/**
 * The dialog as a direct child of the scene's `<main>`: the head, the one status line, *Închide* and *Salvează*, then
 * the round × that sits in the head by grid placement alone (so the Tab order is *Închide*, *Salvează*, ×). Focus opens
 * on the dialog itself at every size: there is no field to land on, and a press of Enter must not save by accident.
 */
function PresetFromKitchenDialog({
  save,
  onClose,
}: {
  readonly save: PresetFromKitchen;
  readonly onClose: () => void;
}) {
  const copy = useContent().presetSave;
  const isFading = useCloseAfterSavedNotice(
    save.phase.kind === "saved" ? SAVED : IDLE,
    onClose,
  );
  const host = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const closeAction = useRef<HTMLButtonElement>(null);
  const confirmAction = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const introId = useId();
  const isSending = save.phase.kind === "sending";
  // A request in flight cannot be taken back, so the dialog stays until it is answered.
  const dismiss = isSending ? ignore : onClose;

  useEffect(() => {
    surface.current?.focus();
  }, []);
  useFocusInsideWhileLocked({
    isLocked: isSending || save.phase.kind === "saved",
    closeAction,
    confirmAction,
  });
  useEscapeToDismiss(true, dismiss);
  useBackgroundInert(true, host);

  return (
    <div
      ref={host}
      className={dialogStyles.host}
      data-closing={isFading}
      data-testid={`${TEST_ID_PREFIX}-host`}
    >
      <div
        className={dialogStyles.scrim}
        aria-hidden="true"
        data-testid={`${TEST_ID_PREFIX}-scrim`}
        onMouseDown={keepFocus}
        onClick={dismiss}
      />
      <div
        ref={surface}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={introId}
        tabIndex={-1}
        className={dialogStyles.dialog}
        data-mode="save"
        data-testid={`${TEST_ID_PREFIX}-dialog`}
        onKeyDown={trapTab}
      >
        <span className={dialogStyles.handle} aria-hidden="true" />
        <div className={dialogStyles.head}>
          <h2 id={titleId} className={dialogStyles.title}>
            {copy.open}
          </h2>
          <p id={introId} className={dialogStyles.intro}>
            {copy.intro}
          </p>
        </div>
        <div className={dialogStyles.status}>
          <PresetStatusNotice
            status={statusOf(save.phase, copy)}
            testId={`${TEST_ID_PREFIX}-status`}
          />
        </div>
        <div className={dialogStyles.actions}>
          <button
            ref={closeAction}
            type="button"
            className={dialogStyles.closeAction}
            aria-disabled={isSending}
            data-testid={`${TEST_ID_PREFIX}-confirm-back`}
            onClick={dismiss}
          >
            {copy.close}
          </button>
          <button
            ref={confirmAction}
            type="button"
            className={dialogStyles.confirmAction}
            data-testid={`${TEST_ID_PREFIX}-confirm`}
            disabled={!save.canSubmit}
            onClick={save.submit}
          >
            {copy.confirm}
          </button>
        </div>
        <button
          type="button"
          className={dialogStyles.closeButton}
          aria-label={copy.close}
          aria-disabled={isSending}
          data-testid={`${TEST_ID_PREFIX}-close`}
          onClick={dismiss}
        >
          <span aria-hidden="true">{CLOSE_GLYPH}</span>
        </button>
      </div>
    </div>
  );
}

/** `useCloseAfterSavedNotice` reads only whether the phase is the saved one. */
const SAVED = { kind: "saved" } as const;
const IDLE = { kind: "idle" } as const;

function statusOf(
  phase: PresetFromKitchenPhase,
  copy: PresetSaveCopy,
): PresetStatus | undefined {
  switch (phase.kind) {
    case "refused":
      return { tone: "error", sentence: copy.refusal[phase.reason] };
    case "sending":
      return { tone: "progress", sentence: copy.saving };
    case "saved":
      return { tone: "ok", sentence: copy.saved };
    case "idle":
      return undefined;
  }
}

function ignore(): void {
  // Intentionally nothing: a press that cannot act (a request in flight, a preset already made).
}
