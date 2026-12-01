"use client";

import { useFormatter } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { AccountDialog } from "@/account/account-dialog";
import { FormNotice } from "@/account/account-form-parts";
import type { AppLocale } from "@/i18n/routing";
import type { StaffTranslationsCopy } from "@/i18n/staff-translations-copy";
import type {
  PanelVersionsWire,
  PanelVersionWire,
} from "@/translations/panel-wire";

import { PageNumbers } from "../staff-pagination";
import { raiseStaffSessionExpired } from "../staff-session-expiry";
import {
  readVersions,
  sendRestore,
  type WriteOutcome,
} from "./translations-requests";
import styles from "./translations.module.css";

// **„Versiuni”** (frame 4): every publish, newest first, the one that is live marked, and „Restaurează în modificări” on the
// others. A restore puts the version's texts back as unpublished changes and publishes nothing. When changes are already
// waiting it first says so and asks for the number it will replace, which the server checks (`confirmDropped`); the
// request carries the draft revision and the newest version this list was read at, so a restore made from a list that is
// out of date changes nothing.

type Listing =
  | { readonly kind: "loading" }
  | { readonly kind: "failed" }
  | { readonly kind: "listed"; readonly versions: PanelVersionsWire };

type Refusal = "changed-meanwhile" | "version-not-found" | "unavailable";

export interface VersionsDialogProps {
  readonly locale: AppLocale;
  readonly copy: StaffTranslationsCopy;
  readonly onClose: () => void;
  /** After a version was put back in the draft: its number, so the page can say it, and read itself again. */
  readonly onRestored: (sequenceNumber: number) => void;
}

/** Drawn into the frame's `<main>`, as the dialog asks, so the rest of the page goes inert. */
export function VersionsDialog(props: VersionsDialogProps) {
  return createPortal(
    <VersionsList {...props} />,
    document.querySelector("main") ?? document.body,
  );
}

function VersionsList({
  locale,
  copy,
  onClose,
  onRestored,
}: VersionsDialogProps) {
  const { versions: words } = copy.dialogs;
  const [page, setPage] = useState(1);
  const [listing, setListing] = useState<Listing>({ kind: "loading" });
  const [asked, setAsked] = useState<PanelVersionWire | undefined>(undefined);
  const [droppedCount, setDroppedCount] = useState(0);
  const [isBusy, setIsBusy] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | undefined>(undefined);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  const load = useCallback(
    (pageNumber: number) => {
      const controller = new AbortController();
      void readVersions(pageNumber, locale, controller.signal).then(
        (outcome) => {
          if (outcome.kind === "read") {
            setListing({ kind: "listed", versions: outcome.body });
          } else if (outcome.kind === "unauthenticated") {
            raiseStaffSessionExpired({ keepsTypedText: false });
            closeRef.current();
          } else if (outcome.kind !== "aborted") {
            setListing({ kind: "failed" });
          }
        },
      );
      return () => {
        controller.abort();
      };
    },
    [locale],
  );

  useEffect(() => load(page), [load, page]);

  const answer = (outcome: WriteOutcome, version: PanelVersionWire) => {
    setIsBusy(false);
    if (outcome.kind === "succeeded") {
      onRestored(version.sequenceNumber);
    } else if (outcome.kind === "confirm-required") {
      setDroppedCount(outcome.pendingCount);
      setAsked(version);
    } else if (outcome.kind === "unauthenticated") {
      raiseStaffSessionExpired({ keepsTypedText: false });
      onClose();
    } else {
      setRefusal(refusalOf(outcome));
      setAsked(undefined);
      load(page);
    }
  };

  const restore = (
    version: PanelVersionWire,
    confirmedCount: number | undefined,
  ) => {
    if (listing.kind !== "listed" || isBusy) return;
    setIsBusy(true);
    setRefusal(undefined);
    void sendRestore({
      versionId: version.versionId,
      expectedDraftRevision: listing.versions.draftRevision,
      expectedNewestSequenceNumber: listing.versions.newestSequenceNumber,
      ...(confirmedCount === undefined
        ? {}
        : { confirmDropped: confirmedCount }),
    }).then((outcome) => {
      answer(outcome, version);
    });
  };

  const choose = (version: PanelVersionWire) => {
    if (listing.kind !== "listed") return;
    const { pendingCount } = listing.versions;
    if (pendingCount > 0) {
      setDroppedCount(pendingCount);
      setAsked(version);
    } else {
      restore(version, undefined);
    }
  };

  return (
    <AccountDialog
      kind="standard"
      isWide
      title={words.title}
      description={words.lead}
      confirmTone="quiet"
      confirm={{
        label: words.close,
        busyLabel: words.close,
        isBusy: false,
        onPress: onClose,
      }}
      dismiss={onClose}
    >
      {listing.kind === "loading" ? (
        <p className={styles.dialogNote} role="status">
          {words.loading}
        </p>
      ) : null}
      {listing.kind === "failed" ? (
        <FormNotice tone="error">{copy.row.answers.unavailable}</FormNotice>
      ) : null}
      {refusal === undefined ? null : (
        <FormNotice tone="error" isInLiveRegion>
          {refusalWordsOf(refusal, copy)}
        </FormNotice>
      )}
      {asked === undefined ? null : (
        <div
          className={styles.restoreAsk}
          role="group"
          data-testid="translation-restore-ask"
        >
          <FormNotice tone="info" isInLiveRegion>
            {words.restoreWarning(droppedCount)}
          </FormNotice>
          <button
            type="button"
            className={styles.primaryButton}
            aria-busy={isBusy ? true : undefined}
            onClick={() => {
              restore(asked, droppedCount);
            }}
          >
            {isBusy ? words.restoreBusy : words.restoreConfirm}
          </button>
        </div>
      )}
      {listing.kind === "listed" ? (
        <>
          <VersionsTable
            versions={listing.versions.versions}
            copy={copy}
            locale={locale}
            isBusy={isBusy}
            onChoose={choose}
          />
          <PageNumbers
            current={page}
            pageCount={Math.ceil(
              listing.versions.total / listing.versions.pageSize,
            )}
            onGoToPage={setPage}
          />
        </>
      ) : null}
    </AccountDialog>
  );
}

function refusalOf(outcome: WriteOutcome): Refusal {
  if (outcome.kind === "changed-meanwhile") return "changed-meanwhile";
  if (outcome.kind === "version-not-found") return "version-not-found";
  return "unavailable";
}

function refusalWordsOf(refusal: Refusal, copy: StaffTranslationsCopy): string {
  switch (refusal) {
    case "changed-meanwhile":
      return copy.row.answers.changedMeanwhile;
    case "version-not-found":
      return copy.row.answers.versionNotFound;
    case "unavailable":
      return copy.row.answers.unavailable;
  }
}

function VersionsTable({
  versions,
  copy,
  locale,
  isBusy,
  onChoose,
}: {
  readonly versions: readonly PanelVersionWire[];
  readonly copy: StaffTranslationsCopy;
  readonly locale: AppLocale;
  readonly isBusy: boolean;
  readonly onChoose: (version: PanelVersionWire) => void;
}) {
  const { versions: words } = copy.dialogs;
  const format = useFormatter();
  return (
    <div
      role="table"
      aria-label={words.tableLabel}
      className={styles.versionTable}
      data-testid="translation-versions"
      lang={locale}
    >
      <div role="row" className={styles.versionRow} data-head="true">
        {[
          words.columnNumber,
          words.columnWho,
          words.columnWhen,
          words.columnCount,
          "",
        ].map((name, index) => (
          <span key={index} role="columnheader" className={styles.changeHead}>
            {name}
          </span>
        ))}
      </div>
      {versions.map((version) => (
        <div
          key={version.versionId}
          role="row"
          className={styles.versionRow}
          data-current={version.isNewest}
          data-testid="translation-version"
        >
          <span role="cell" className={styles.versionNumber}>
            {version.sequenceNumber}
          </span>
          <span role="cell">{version.who ?? copy.page.whoUnknown}</span>
          <span role="cell">
            {format.dateTime(new Date(version.publishedAt), {
              day: "numeric",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </span>
          <span role="cell" className={styles.versionCount}>
            {version.changeCount}
          </span>
          <span role="cell" className={styles.versionAction}>
            {version.isNewest ? (
              <span className={styles.livePill}>{words.liveNow}</span>
            ) : (
              <button
                type="button"
                className={styles.secondaryButton}
                aria-disabled={isBusy ? true : undefined}
                aria-label={words.restoreFor(version.sequenceNumber)}
                onClick={() => {
                  onChoose(version);
                }}
              >
                {words.restore}
              </button>
            )}
          </span>
        </div>
      ))}
    </div>
  );
}
