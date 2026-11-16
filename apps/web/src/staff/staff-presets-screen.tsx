"use client";

import { useRef } from "react";

import {
  AccountActions,
  AccountHeading,
  AccountPane,
  AccountShell,
  PrimaryAction,
} from "@/account/account-shell";
import { FormNotice } from "@/account/account-form-parts";
import { useReloadOnPageRestore } from "@/account/use-claim";
import type { AppLocale } from "@/i18n/routing";
import { useAccountKitCopy, useStaffPresetsCopy } from "@/i18n/use-content";

import type { StaffPresetControls } from "./staff-preset-card";
import { StaffPresetDeleteDialog } from "./staff-preset-delete-dialog";
import { StaffPresetPreview, usePresetPreview } from "./staff-preset-preview";
import { StaffPresetsGrid } from "./staff-presets-grid";
import styles from "./staff-presets.module.css";
import pageStyles from "./staff-kitchens.module.css";
import {
  FailedList,
  ListFailureNotice,
  useTextAfterFirstPaint,
} from "./staff-kitchens-states";
import {
  StaffForbiddenScreen,
  StaffShell,
  type StaffShellContext,
} from "./staff-shell";
import { usePresetWorkingCopy } from "./use-preset-working-copy";
import { useStaffPresetDelete } from "./use-staff-preset-delete";
import { useStaffPresetOrder } from "./use-staff-preset-order";
import {
  useStaffPresetVisibility,
  useStaffPresets,
  type StaffPresetToast,
  type StaffPresetsNotice,
  type StaffPresetsReading,
} from "./use-staff-presets";

// "Presete" (frames S5A to S5C): every live preset, in the order Step 1 uses, as the grid of cards of S5B. The states
// the frames do not draw reuse their drawn twins: a refused session is the frame's sheet, a staff account without
// `preset.manage` is S1D, and a list that could not be had is the kitchens list's notice with its one retry. Every name
// is a React text child: nothing here builds markup from one. A hide, a show, a move and a delete (frames S5D to S5F,
// S5I) are written from the cards and answered here, in one line of notice and one toast: each a live region that is on
// the page before it has anything to say.

const SKELETON_CARD_COUNT = 4;

export function StaffPresetsScreen({
  locale,
  context,
}: {
  readonly locale: AppLocale;
  readonly context: StaffShellContext;
}) {
  const presets = useStaffPresets();
  useReloadOnPageRestore();
  if (presets.state.phase === "forbidden") {
    return (
      <StaffForbiddenScreen locale={locale} page="presets" context={context} />
    );
  }
  return (
    <StaffShell locale={locale} page="presets" context={context}>
      <StaffPresetsContent locale={locale} presets={presets} />
    </StaffShell>
  );
}

function StaffPresetsContent({
  locale,
  presets,
}: {
  readonly locale: AppLocale;
  readonly presets: StaffPresetsReading;
}) {
  const copy = useStaffPresetsCopy();
  const { state } = presets;
  const isListed = state.phase === "ready" && state.presets.length > 0;
  const order = useStaffPresetOrder(presets);
  const visibility = useStaffPresetVisibility(presets);
  const workingCopy = usePresetWorkingCopy(presets, locale);
  const pageRef = useRef<HTMLElement>(null);
  const deletion = useStaffPresetDelete(presets, pageRef);
  const preview = usePresetPreview(pageRef);
  const controls: StaffPresetControls = {
    movingId: order.movingId,
    focusRequest: order.focusRequest,
    onMove: order.movePreset,
    onMoveTo: order.movePresetTo,
    canStartDrag: () => !order.isWriteHeld(),
    onToggleVisibility: visibility.toggleVisibility,
    workingCopyId: workingCopy.pendingId,
    onEditIn3d: workingCopy.startWorkingCopy,
    onPreview: preview.open,
    previewButtonRef: preview.previewButtonRef,
    onDelete: deletion.open,
    deleteButtonRef: deletion.deleteButtonRef,
    editButtonRef: deletion.editButtonRef,
  };
  return (
    <section
      ref={pageRef}
      className={pageStyles.page}
      data-testid="staff-presets-page"
    >
      <h1
        className={pageStyles.heading}
        tabIndex={-1}
        data-testid="staff-presets-heading"
      >
        {copy.title}
      </h1>
      {state.phase === "loading" || isListed ? (
        <p className={styles.subtitle} data-testid="staff-presets-subtitle">
          {copy.createHint}
        </p>
      ) : null}
      <div className={pageStyles.results}>
        {state.phase === "loading" ? <LoadingPresets /> : null}
        {state.phase === "failed" ? (
          <FailedList failure={state.failure} onRetry={presets.retry} />
        ) : null}
        {state.phase === "ready" ? (
          <PresetsNotice notice={presets.notice} />
        ) : null}
        {state.phase === "ready" && state.presets.length === 0 ? (
          <EmptyPresets />
        ) : null}
        {isListed ? (
          <StaffPresetsGrid presets={state.presets} controls={controls} />
        ) : null}
      </div>
      {isListed ? <PresetsToast toast={visibility.toast} /> : null}
      {state.phase === "ready" ? (
        <StaffPresetPreview presets={state.presets} preview={preview} />
      ) : null}
      <StaffPresetDeleteDialog deletion={deletion} />
    </section>
  );
}

/**
 * What the last write left on the page. One region holds the outcome, so each state is announced once, as the change of
 * its text. The saving line is drawn outside it: the moving card's own line is the live announcement of that state. It is
 * kept above the empty frame, so a list read again that turns out to be empty keeps the region that was already on the
 * page and the conflict is still announced.
 */
function PresetsNotice({ notice }: { readonly notice: StaffPresetsNotice }) {
  const copy = useStaffPresetsCopy();
  const kit = useAccountKitCopy();
  return (
    <>
      {notice.kind === "order-saving" ? (
        <FormNotice tone="info" isInLiveRegion>
          {copy.order.saving}
        </FormNotice>
      ) : null}
      <div role="status" data-testid="staff-presets-notice">
        {notice.kind === "order-saved" ? (
          <FormNotice tone="success" isInLiveRegion>
            {copy.order.saved}
          </FormNotice>
        ) : null}
        {notice.kind === "order-failed" ? (
          <FormNotice
            tone="error"
            title={copy.order.failedTitle}
            isInLiveRegion
          >
            {copy.order.failedBody}
          </FormNotice>
        ) : null}
        {notice.kind === "order-changed" ? (
          <FormNotice tone="info" isInLiveRegion>
            {copy.order.changed}
          </FormNotice>
        ) : null}
        {notice.kind === "preset-gone" ? (
          <FormNotice tone="info" isInLiveRegion>
            {copy.visibility.gone}
          </FormNotice>
        ) : null}
        {notice.kind === "preset-deleted" ? (
          <FormNotice tone="success" isInLiveRegion>
            {copy.deletion.deleted(copy.card.name(notice.preset))}
          </FormNotice>
        ) : null}
        {notice.kind === "delete-changed" ? (
          <FormNotice tone="info" isInLiveRegion>
            {copy.deletion.changed}
          </FormNotice>
        ) : null}
        {notice.kind === "delete-gone" ? (
          <FormNotice tone="info" isInLiveRegion>
            {copy.deletion.gone}
          </FormNotice>
        ) : null}
        {notice.kind === "delete-failed" ? (
          <FormNotice
            tone="error"
            title={copy.deletion.failedTitle}
            isInLiveRegion
          >
            {copy.deletion.failedBody}
          </FormNotice>
        ) : null}
        {notice.kind === "working-copy-failed" ? (
          <FormNotice tone="error" title={kit.unavailable.title} isInLiveRegion>
            {kit.unavailable.body}
          </FormNotice>
        ) : null}
        {notice.kind === "visibility-failed" ? (
          <FormNotice
            tone="error"
            title={copy.visibility.failedTitle}
            isInLiveRegion
          >
            {copy.visibility.failedBody}
          </FormNotice>
        ) : null}
      </div>
    </>
  );
}

/** Frame S5F's toast. It says what is now so and offers nothing to press: "Arată" on the same card is the way back. */
function PresetsToast({
  toast,
}: {
  readonly toast: StaffPresetToast | undefined;
}) {
  const { card, visibility } = useStaffPresetsCopy();
  const sentence =
    toast === undefined
      ? undefined
      : (toast.status === "hidden"
          ? visibility.hiddenToast
          : visibility.shownToast)(card.name(toast.preset));
  return (
    <div
      role="status"
      className={styles.toastRegion}
      data-testid="staff-presets-toast-region"
    >
      {sentence === undefined ? null : (
        <p className={styles.toast} data-testid="staff-presets-toast">
          {sentence}
        </p>
      )}
    </div>
  );
}

/** The words are a live region for a screen reader; the cards are only for the eye. */
function LoadingPresets() {
  const copy = useStaffPresetsCopy();
  const announcement = useTextAfterFirstPaint(copy.loading);
  return (
    <>
      <p role="status" className={pageStyles.visuallyHidden}>
        {announcement}
      </p>
      <ul
        className={styles.skeletonCards}
        role="list"
        aria-hidden="true"
        data-testid="staff-presets-skeleton"
      >
        {Array.from({ length: SKELETON_CARD_COUNT }, (_, index) => (
          <li key={index} className={styles.skeletonCard}>
            <span className={styles.skeletonThumb} />
            <span className={styles.skeletonLine} data-size="name" />
            <span className={styles.skeletonLine} data-size="meta" />
          </li>
        ))}
      </ul>
    </>
  );
}

/** Frame S5C: a library with nothing in it, with no line under the title: the hint is the hero's own body. */
function EmptyPresets() {
  const copy = useStaffPresetsCopy();
  return (
    <section className={pageStyles.state} data-testid="staff-presets-empty">
      <span className={pageStyles.stateMark} aria-hidden="true" />
      <h2 className={pageStyles.stateTitle}>{copy.emptyTitle}</h2>
      <p className={pageStyles.stateBody}>{copy.createHint}</p>
    </section>
  );
}

/** The page when the server gate could not read the session store: nothing is known of the person, so no staff frame is
 *  drawn and no request is made, and the way on is the page itself asked for again. */
export function StaffPresetsUnavailableScreen({
  locale,
}: {
  readonly locale: AppLocale;
}) {
  const copy = useStaffPresetsCopy();
  const kit = useAccountKitCopy();
  return (
    <AccountShell locale={locale} isWide>
      <AccountPane>
        <AccountHeading title={copy.title} />
        <ListFailureNotice failure={{ kind: "unavailable" }} />
      </AccountPane>
      <AccountActions>
        <PrimaryAction
          onClick={() => {
            window.location.reload();
          }}
        >
          {kit.retry}
        </PrimaryAction>
      </AccountActions>
    </AccountShell>
  );
}
