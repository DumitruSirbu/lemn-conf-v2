"use client";

import { cameraPresetsForRoom } from "@lemnaria/three-adapter";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  AccountControl,
  AccountFormProbes,
} from "@/account/session/account-control";
import { SessionExpiredSheet } from "@/account/session/session-expired-sheet";
import { useSessionExpiry } from "@/account/session/use-session-expiry";
import { EditorPanel } from "@/panel/editor-panel";
import { FlaggedTotalWarning } from "@/price/flagged-total-warning";
import { PriceBar } from "@/price/price-bar";
import { usePriceDisplay } from "@/price/price-book-provider";
import { PriceBreakdown } from "@/price/price-breakdown";
import { PriceNoticeBanner } from "@/price/price-notice-banner";
import {
  ReplacementConfirmation,
  ReplacementSheet,
  useReplacementSheet,
} from "@/price/replacement-sheet";
import { SentKitchenNote } from "@/price/sent-kitchen-note";
import { usePriceNotice } from "@/price/use-price-notice";
import { usePanelView } from "@/panel/use-panel-view";
import { WebGLUnavailable } from "@/components/webgl-unavailable";
import { Link } from "@/i18n/navigation";
import { useContent } from "@/i18n/use-content";
import { reviewHref } from "@/review/design-hrefs";
import { roomHrefFromDesignRoom } from "@/room/room-url-state";
import { useIsUpdatingPreset } from "@/preset/preset-authoring-store";
import { OverflowWarning } from "@/scene/overflow-warning";
import { SelectionHandles } from "@/scene/selection-handles";
import { SelectionWidthLabel } from "@/scene/selection-width-label";
import { GlobalSettings } from "@/settings/global-settings";
import { SettingsPillMeasurement } from "@/settings/settings-pill-measurement";
import { widestCounterFor } from "@/settings/global-settings-model";
import { useCameraPreset } from "@/scene/camera-preset-store";
import { useOpenFronts } from "@/scene/open-fronts-store";
import {
  OpenFrontsToggle,
  useOpenFrontsHint,
} from "@/scene/open-fronts-toggle";
import { presetForRoom, type SceneView } from "@/scene/scene-view";
import { useWebGLSupport } from "@/scene/webgl-support";
import { useConfiguratorStore } from "@/store/configurator-store";

import styles from "./configure.module.css";
import { BackConfirmation, BackConfirmationDialog } from "./back-confirmation";
import { LocaleMenu, type LocaleMenuQuery } from "./locale-menu";
import { CameraPresetRow } from "./camera-preset-row";
import { RoomCardOverScene } from "./room-card";
import { RoomSheet } from "./room-sheet";
import {
  SaveAsPresetButton,
  SaveAsPresetDialog,
  useSaveAsPresetControl,
} from "./save-as-preset";
import { SelectionDebug } from "./selection-debug";
import { StartOverDialog } from "./start-over";
import { useBackConfirmation } from "./use-back-confirmation";
import { useBackGuard } from "./use-back-guard";
import { useHonourArrival } from "./use-honour-arrival";
import { useTopBarFit } from "./use-top-bar-fit";
import { EditorBackLink, UpdateModeBadge } from "./update-mode-chrome";

// The canvas never renders on the server, and its bundle is only fetched on the step that needs 3D.
const KitchenCanvas = dynamic(() => import("@/scene/kitchen-canvas"), {
  ssr: false,
  loading: ConfigureLoading,
});

function ConfigureLoading() {
  const content = useContent();
  return <div className={styles.loading}>{content.configure.loading}</div>;
}

/** `"owner"` is the default and every existing mount's answer (G9). `"shared"` is the share view's
 *  own (M7 wave 7E3c D6, criterion 12): it drops the two Step 1 links and the review CTA row, which
 *  lead nowhere useful without the owner's write credential — `canWrite: false` already disables
 *  every control inside the panel and the settings surface, so this variant only ever removes
 *  navigation, never re-implements the read-only gating those already do. */
export type ConfigureScreenVariant = "owner" | "shared";

export function ConfigureScreen({
  variant = "owner",
  localeQuery,
}: {
  variant?: ConfigureScreenVariant;
  /** The query the language menu keeps across a switch; absent, it keeps the path alone. */
  localeQuery?: LocaleMenuQuery | undefined;
}) {
  const content = useContent();
  const room = useConfiguratorStore((state) => state.design.room);
  const roomHref = roomHrefFromDesignRoom(room);
  const support = useWebGLSupport();
  const designId = useConfiguratorStore((state) => state.designId);
  // The chrome follows the binding the first-frame hint names; `presetToUpdate` decides only the button.
  // Each band reads one of these two flags; the share view has neither.
  const showUpdateChrome = useIsUpdatingPreset(designId) && variant === "owner";
  const showQuoteChrome = variant === "owner" && !showUpdateChrome;
  // Module-scope, not `useState`: a language switch changes the `[locale]` segment and remounts this
  // subtree, and the camera was the one thing on the screen that did not survive it. See
  // `scene/camera-preset-store.ts`.
  const presetId = useCameraPreset((state) => state.presetId);
  const standAt = useCameraPreset((state) => state.standAt);
  const panel = usePanelView();
  // A consumer organization's customer is shown no price (ADR 0197 decision 3): the row below, the breakdown and the
  // flagged total are not drawn, as update mode already omits the row. The page's wrapper decides it, never the client.
  const isPriceShown = usePriceDisplay() === "shown";
  // The open-fronts view's instruction replaces the orbit hint while the view is on.
  const openFrontsHint = useOpenFrontsHint();
  // Leaving the editor leaves the view: the next arrival starts with every cabinet shut and a tap that selects.
  useEffect(
    () => () => {
      useOpenFronts.getState().setOpenMode(false);
    },
    [],
  );
  // The top bar's one measurement and the two decisions taken from it — how many settings the pill
  // names, and what the row gives up to leave room for them. See `use-top-bar-fit.ts`.
  const topBar = useTopBarFit();
  const backConfirmation = useBackConfirmation();
  // The phone's *Înapoi* asks where to (`RoomSheet`); the desktop card's *De la zero* asks before it leaves. Both keep
  // `useBackConfirmation`'s focus return, so a *Rămân aici* lands where the question was opened.
  const roomSheet = useBackConfirmation();
  const startOverQuestion = useBackConfirmation();
  const sessionExpiry = useSessionExpiry();
  const savePreset = useSaveAsPresetControl(variant === "owner");
  // The one reader of the price notice's `GET`; the share view never asks (it mounts this screen with `variant="shared"`).
  const priceNotice = usePriceNotice({ isOwner: showQuoteChrome });
  // The forced-replacement sheet (C4A-D). It opens only where the notice hook's `GET` runs, so the share view and a page
  // that cannot write get no sheet, no pending bar and no disabled control: they refuse the price as they always did.
  const replacementSheet = useReplacementSheet(priceNotice);
  // Where focus lands when the sheet closes and the control that had it before is gone.
  const reviewCtaRef = useRef<HTMLAnchorElement>(null);
  const backGuard = useBackGuard({
    isOwner: showQuoteChrome,
    isLinkQuestionOpen:
      backConfirmation.isAsking ||
      roomSheet.isAsking ||
      startOverQuestion.isAsking,
  });

  const arrival = useHonourArrival({
    isOwner: variant === "owner",
    support,
    settingsTrackRef: topBar.settingsTrackRef,
  });

  const view = useMemo<SceneView>(
    () => ({ kind: "preset", id: presetId }),
    [presetId],
  );
  // ADR 0130 D9: the room decides how many buttons this row draws — two for a straight kitchen,
  // three for an L — so a re-render that leaves `room` the same object does not rebuild the list.
  const cameraPresets = useMemo(() => cameraPresetsForRoom(room), [room]);
  // The phone folds the camera row to the view shown (`camera-preset-row.tsx`); opened, it takes the switch's place.
  const [isCameraRowOpen, setIsCameraRowOpen] = useState(false);
  // QA finding Q1: `presetId` is the camera store's own, possibly-stale id (a straight room that
  // outgrew a stored `"wallB"`, ADR 0130 D9) — `presetForRoom` is the same fallback `scene-view.ts`
  // resolves the scene's own camera with, so the button marked pressed is the one actually shown.
  const resolvedPresetId = useMemo(
    () => presetForRoom(presetId, room).id,
    [presetId, room],
  );

  if (support === "unsupported") {
    return <WebGLUnavailable />;
  }

  return (
    <main
      className={styles.screen}
      style={topBar.spacingMetrics}
      data-wordmark={topBar.isWordmarkDrawn ? "drawn" : "dropped"}
      data-title={topBar.isTitleDropped ? "dropped" : "drawn"}
    >
      {/* Frames 2A / D2A's top bar, as **five grid items of the screen** rather than one header
          element: the settings pill, the price, the actions and the locale each have to stand in a
          different place per shell, and a grid is what lets one element do that without a second
          copy of the row in the markup (§10.1's one permitted fork, taken in CSS).

          Which element opens the row is the shell's own answer and is decided in CSS: frame 2A puts
          the back control there, frame D2A the wordmark. Both are rendered and
          `configure.module.css` hides one. */}
      <header className={styles.nav}>
        {/* Frame 2A `:483` draws the glyph alone. The word is the link's accessible name, because a
            `‹` read aloud is not a destination.

            Both back links ask first (`BackConfirmation`): going back opens a new design from Step 1,
            and the owner wants the warning before the customer is there rather than after.

            Absent in the shared variant: Step 1 is the owner's own screen, and a link there from a
            share session would hand a visitor with no write credential a dead end (criterion 12). */}
        <EditorBackLink showUpdateChrome={showUpdateChrome}>
          {showQuoteChrome && (
            <Link
              className={styles.back}
              aria-label={content.configure.back}
              data-testid="top-bar-back"
              href={roomHref}
              onClick={backConfirmation.ask}
            >
              <span aria-hidden="true">‹</span>
            </Link>
          )}
        </EditorBackLink>
        <span className={styles.wordmark}>{content.brand}</span>
        {/* The step, twice over and from one source (`src/messages/ro.json`): the pill the frames
            draw, and — as its accessible name — the sentence the caption it replaced said. "2/4"
            read aloud is two numbers and a slash, which announces less than the surface used to.

            `role="img"` over a visually hidden span, because a hidden span is a clipped one: the
            900 px containment gate reads every span in this row and fails any whose text is cut, and
            it cannot tell "deliberately hidden" from "squeezed by the price cell" — which is the
            defect it exists to catch. */}
        <span
          className={styles.stepPill}
          role="img"
          aria-label={content.configure.step}
          data-testid="top-bar-step"
        >
          {content.configure.stepPill}
        </span>
        <span
          className={styles.title}
          data-testid="top-bar-title"
          data-preset-update={showUpdateChrome ? "true" : undefined}
        >
          {content.configure.title}
        </span>
      </header>
      {/* Frames D2A / 2A's settings pill, which is **also the trigger** for the sheet it names
          (ADR 0104 decision 2). A grid item of the screen rather than a child of the header, and the
          reason is stacking rather than taste: the sheet is modal on both shells, so its scrim has to
          paint above the price bar, §9's rail and the breakdown's popover, and a subtree of the
          header cannot. `configure.module.css` carries the whole stacking table.

          The item's own box — not the pill's — is what the ladder is measured against, so the pill
          can be given room it is not currently using. */}
      <div className={styles.settings} ref={topBar.settingsTrackRef}>
        <GlobalSettings visibleCount={topBar.visibleCount} />
      </div>
      {/* The account control, after the settings pill and before the language chip in the bar and in the Tab
          order. The cell is the band's; the control's menu is not in it but rendered into this `<main>`, so it is a direct
          child of the screen as the dialogs below are and marks the whole header inert. Drawn in the shared variant too:
          who is signed in has nothing to do with whose design is on screen. */}
      <AccountControl
        cellClassName={styles.account ?? ""}
        signInForm={topBar.isAccountCompact ? "icon" : "icon-below-desktop"}
      />
      {/* Frames 2A / D2A draw this chip exactly as it is drawn here, and the owner's 2026-09-10
          ruling gives the caret its meaning: it opens a menu of every locale `routing.locales`
          declares. The cell itself is the component's, because the popover is positioned against it
          — `locale-menu.tsx`, and `i18n/use-locale-menu.ts` for what the ruling supersedes.

          **Switching language does not move the customer**, which is the one property the menu keeps
          from the toggle it replaced: every choice's href is this page's own locale-free path, so
          `/d/{id}` stays `/d/{id}` and the configure step stays the configure step; and next-intl's
          `Link` navigates client-side, so the store — a module singleton — is never torn down and
          the design in it survives the switch whether or not it has been saved yet. */}
      <LocaleMenu query={localeQuery} />
      {/* On mobile this is the positioning context for the bottom sheet; on desktop it is the row
          the 420 px rail takes its space from. Which of the two happens is decided entirely in
          CSS — see `editor-panel.module.css`. */}
      <div className={styles.stage} data-scene-stage="true">
        <div className={styles.viewport}>
          {support === "probing" ? (
            <div className={styles.loading}>{content.configure.loading}</div>
          ) : (
            <KitchenCanvas view={view} onSettled={arrival.onSceneSettled} />
          )}
          {/* The *Poziție* actions where the cabinet stands, over the scene and a sibling of the canvas so a pointer
              on a handle never reaches its orbit. Owner only: the share view has no canvas handles, and its panel row
              is already the disabled, reasoned one (`canWrite` is false there). The desktop shell alone draws it. */}
          {variant === "owner" && support !== "probing" && (
            <SelectionHandles view={panel} />
          )}
          {/* The selected cabinet's width, on both shells and in the share view, under the handles' layer (hidden below
              900 px). It hides whole where chrome marked `data-over-scene` meets it; `children` marks the bottom stack,
              which spans the width only, so its children are what draw. */}
          {support !== "probing" && <SelectionWidthLabel />}
          {showUpdateChrome && <UpdateModeBadge />}
          <CameraPresetRow
            presetIds={cameraPresets.map((preset) => preset.id)}
            shownPresetId={resolvedPresetId}
            isBelowBadge={showUpdateChrome}
            isOpen={isCameraRowOpen}
            onOpenChange={setIsCameraRowOpen}
            onStandAt={standAt}
          />
          {/* The open-fronts view's switch: a way of looking inside the cabinets, offered wherever the scene is. */}
          {support !== "probing" && (
            <OpenFrontsToggle
              isBelowBadge={showUpdateChrome}
              isHiddenOnPhone={isCameraRowOpen}
            />
          )}
          {/* Frame C3: the room card, bottom-left over the scene, on the desktop shell only (the stylesheet hides it below
              900 px, where *Înapoi* opens the same card in a sheet). Owner chrome only, as the back links are. */}
          {showQuoteChrome && (
            <RoomCardOverScene
              room={room}
              actions={{
                changeHref: roomHref,
                onChange: backConfirmation.ask,
                onStartOver: startOverQuestion.ask,
              }}
            />
          )}
          {/* The scene's bottom stack. Every child is an overlay and none takes flow height, so the
              canvas's box does not depend on what is on screen — which is the whole of wave 6M's
              revised placement (`scene/overflow-warning-layout.ts`). The warning is last so it keeps
              the scene's bottom edge, directly above the price bar.

              **The flagged total's sentence joins the stack here** on the owner's ruling of
              2026-09-09 (ADR 0104 decision 8b), which took it out of the top bar so the header keeps
              frame D2A's shape on a flagged design as well as a seeded one. */}
          <div className={styles.sceneFooter} data-over-scene="children">
            {/* Frame C1: first in the stack, so the card stands above everything the stack holds and the
                price bar below it stays in view. A region with nothing in it takes no height. */}
            <PriceNoticeBanner
              banner={
                replacementSheet.isPending ? undefined : priceNotice.banner
              }
              onAcknowledge={priceNotice.acknowledge}
            />
            {/* Frame C4C: the sheet's confirmation, with C1's prices sentence merged in. C1 itself is never drawn while
                the sheet is up, or after it: the merged sentence says it. */}
            <ReplacementConfirmation
              lines={replacementSheet.confirmationLines}
              onElapsed={replacementSheet.dismissConfirmation}
            />
            {/* Frames C5A / C5AD: a kitchen already sent says so, softly, above the price. `isSent` is the one
                `GET`'s answer, which the share view never asks, so the note is never drawn there. */}
            <SentKitchenNote isSent={priceNotice.isSent} />
            {/* The owner's ruling of 2026-10-17: *Salvează ca preset* at the bottom of the editor, on the
                right, in every environment the server allows it in (ADR 0112 Amendment A). It is first in
                the stack, so it rides above the hint, the flagged total and the warning band and shares
                pixels with none of them; the stylesheet hides it while the phone's sheet is open. */}
            <SaveAsPresetButton
              control={savePreset}
              isPanelOpen={panel.kind === "open"}
            />
            {/* Frames 2A / D2A: the nothing-selected instruction copy, and the only place it lives.
                It is hidden while the panel is open, where it would sit behind the sheet — and it is
                gated on the same `PanelView` the panel renders from, so "panel open" and "hint
                hidden" cannot answer differently on a state one of them has not considered. */}
            {panel.kind === "open" ? null : (
              <p className={styles.hint} data-testid="scene-hint">
                <span>{openFrontsHint ?? content.configure.orbitHint}</span>
              </p>
            )}
            {!showUpdateChrome && isPriceShown && <FlaggedTotalWarning />}
            <OverflowWarning />
          </div>
        </div>
        <EditorPanel view={panel} />
        <SelectionDebug />
      </div>
      {/* Frames 2A / D2A: the bottom bar's first row on mobile, the top bar's price column on
          desktop. Placed in the grid by `configure.module.css`; which of the two it is, is decided
          there.

          The breakdown's control stands beside the figure it explains in both frames — which is also
          what makes the desktop popover a popover *anchored to the price* rather than a panel that
          happens to open near it. */}
      {!showUpdateChrome && isPriceShown && (
        <div className={styles.priceRow} data-testid="price-row">
          <div className={styles.priceColumn}>
            <PriceBar
              pendingReplacementPrompt={
                replacementSheet.isPending
                  ? replacementSheet.priceLine
                  : undefined
              }
            />
            <PriceBreakdown />
          </div>
        </div>
      )}
      {/* Frame 2A `:515–519`'s second bottom row, and frame D2A `:567`'s CTA. The room back link and
          the review link are live; a design with no id yet has no review to open, so it keeps the label
          without the link.

          The whole row is absent in the shared variant (criterion 12): both controls lead back to
          the owner's own Step 1 or M8's review, neither of which a share session may reach. */}
      {showQuoteChrome && (
        <div className={styles.actions}>
          <Link
            className={styles.backAction}
            data-testid="bottom-bar-back"
            href={roomHref}
            onClick={roomSheet.ask}
          >
            {content.configure.backAction}
          </Link>
          {/* Frames C4A / C4B / C4D's "Continuă" is this control (the frames' bar and CTA are one element, this screen's
              are two): it cannot be followed while a replacement is owed, since there is no price to review. */}
          {typeof designId === "string" && !replacementSheet.isPending ? (
            // Not prefetched: the review's page runs the owned lookup, which a visible link must not.
            <Link
              ref={reviewCtaRef}
              className={styles.reviewCta}
              data-testid="review-cta"
              href={reviewHref(designId)}
              prefetch={false}
            >
              {content.configure.reviewCta}
            </Link>
          ) : (
            <span
              className={styles.reviewCta}
              data-testid="review-cta"
              {...(replacementSheet.isPending
                ? { role: "link", "aria-disabled": true }
                : {})}
            >
              {content.configure.reviewCta}
            </span>
          )}
        </div>
      )}
      {/* A direct child of the screen, before the questions below it: the back confirmation asked from the sheet's ‹
          mounts after the sheet and so stands above it. */}
      <ReplacementSheet
        sheet={replacementSheet}
        leave={{ href: roomHref, onClick: backConfirmation.ask }}
        returnFocusRef={reviewCtaRef}
      />
      {backConfirmation.isAsking && (
        <BackConfirmation roomHref={roomHref} onStay={backConfirmation.stay} />
      )}
      {roomSheet.isAsking && (
        <RoomSheet room={room} roomHref={roomHref} onStay={roomSheet.stay} />
      )}
      {startOverQuestion.isAsking && (
        <StartOverDialog onStay={startOverQuestion.stay} />
      )}
      {/* The same question, asked of the browser's Back (`use-back-guard.ts`): the guard hook never
          opens it while the links' own is open, so the two are never on screen together. */}
      {backGuard.isAsking && (
        <BackConfirmationDialog
          onConfirm={backGuard.confirm}
          onStay={backGuard.stay}
        />
      )}
      {/* A direct child of the screen, as the two above are: the dialog marks every other band inert, and
          the band that holds it stays live. */}
      {savePreset.isOffered && savePreset.isOpen && (
        <SaveAsPresetDialog onClose={savePreset.close} />
      )}
      {/* A direct child of the screen too. It is drawn when a save is refused and the session behind the editor is found
          to have ended (`use-session-expiry.ts`); nothing leaves this page until the person presses its link. */}
      {sessionExpiry.isSheetOpen && (
        <SessionExpiredSheet onLater={sessionExpiry.closeSheet} />
      )}
      {/* The hidden nodes the row's fit is measured from. They stand outside every cell they are
          about: the wordmark's probe is not in the nav, so dropping the wordmark cannot destroy the
          measurement that would put it back, and the account control's two forms are not in its cell. */}
      <div className={styles.measure} aria-hidden="true">
        <span className={styles.wordmark} ref={topBar.wordmarkProbeRef}>
          {content.brand}
        </span>
      </div>
      <div className={styles.measure} aria-hidden="true">
        <span className={styles.title} ref={topBar.titleProbeRef}>
          {content.configure.title}
        </span>
      </div>
      <AccountFormProbes {...topBar.accountProbeRefs} />
      <SettingsPillMeasurement
        labels={topBar.pill.settings.map((setting) => setting.label)}
        widestCounter={widestCounterFor(topBar.pill)}
        onMeasured={topBar.onPillMeasured}
      />
    </main>
  );
}
