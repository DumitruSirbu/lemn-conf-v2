"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { AccountDialog } from "@/account/account-dialog";
import { FormNotice } from "@/account/account-form-parts";
import { endonymOf } from "@/i18n/locale-endonyms";
import type { AppLocale } from "@/i18n/routing";
import type { StaffTranslationsCopy } from "@/i18n/staff-translations-copy";
import type {
  PanelPendingChangeWire,
  PanelPendingWire,
} from "@/translations/panel-wire";

import { TextOf } from "./review-block";
import { raiseStaffSessionExpired } from "../staff-session-expiry";
import {
  readPendingChanges,
  sendPublish,
  type WriteOutcome,
} from "./translations-requests";
import styles from "./translations.module.css";

// **„Publicare”** (frame 3): every change the draft holds, as the server lists it, and one button. The list's length is
// „Publică (N)” and the stored count of the version it makes. The button publishes the draft revision this list was
// read at, so a change made by someone else in between is refused, not published unseen. Nothing is published twice by a
// press made while the request is out.

type Listing =
  | { readonly kind: "loading" }
  | { readonly kind: "failed" }
  | { readonly kind: "listed"; readonly pending: PanelPendingWire };

type Refusal = "changed-meanwhile" | "unavailable" | undefined;

export interface PublishDialogProps {
  readonly locale: AppLocale;
  readonly copy: StaffTranslationsCopy;
  readonly onClose: () => void;
  /** After a version was made: its number, so the page can say it, and read itself again. */
  readonly onPublished: (sequenceNumber: number) => void;
}

/** Drawn into the frame's `<main>`, as the dialog asks, so the rest of the page goes inert. */
export function PublishDialog(props: PublishDialogProps) {
  return createPortal(
    <PublishQuestion {...props} />,
    document.querySelector("main") ?? document.body,
  );
}

function PublishQuestion({
  locale,
  copy,
  onClose,
  onPublished,
}: PublishDialogProps) {
  const { publish } = copy.dialogs;
  const [listing, setListing] = useState<Listing>({ kind: "loading" });
  const [isBusy, setIsBusy] = useState(false);
  const [refusal, setRefusal] = useState<Refusal>(undefined);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  const load = useCallback(() => {
    const controller = new AbortController();
    void readPendingChanges(locale, controller.signal).then((outcome) => {
      if (outcome.kind === "read") {
        setListing({ kind: "listed", pending: outcome.body });
      } else if (outcome.kind === "unauthenticated") {
        raiseStaffSessionExpired({ keepsTypedText: false });
        closeRef.current();
      } else if (outcome.kind !== "aborted") {
        setListing({ kind: "failed" });
      }
    });
    return () => {
      controller.abort();
    };
  }, [locale]);

  useEffect(() => load(), [load]);

  const answer = (outcome: WriteOutcome) => {
    setIsBusy(false);
    if (outcome.kind === "succeeded") {
      onPublished(publishedNumberOf(outcome.body));
      return;
    }
    if (outcome.kind === "unauthenticated") {
      raiseStaffSessionExpired({ keepsTypedText: false });
      onClose();
      return;
    }
    const isStale =
      outcome.kind === "changed-meanwhile" ||
      outcome.kind === "nothing-to-publish";
    setRefusal(isStale ? "changed-meanwhile" : "unavailable");
    if (isStale) {
      setListing({ kind: "loading" });
      load();
    }
  };

  const confirm = () => {
    if (listing.kind !== "listed" || listing.pending.count === 0) return;
    setIsBusy(true);
    setRefusal(undefined);
    void sendPublish({
      expectedDraftRevision: listing.pending.draftRevision,
      expectedNewestSequenceNumber: listing.pending.newestSequenceNumber,
    }).then(answer);
  };

  const count = listing.kind === "listed" ? listing.pending.count : 0;
  return (
    <AccountDialog
      kind="standard"
      isWide
      title={
        listing.kind === "listed" ? publish.title(count) : publish.dialogLabel
      }
      description={
        listing.kind === "listed" && count > 0 ? publish.lead : undefined
      }
      confirm={{
        label: publish.confirm,
        busyLabel: publish.busy,
        isBusy,
        isOff: listing.kind !== "listed" || count === 0,
        onPress: confirm,
      }}
      cancel={{ label: publish.cancel, onPress: onClose }}
    >
      {listing.kind === "loading" ? (
        <p className={styles.dialogNote} role="status">
          {copy.page.loading}
        </p>
      ) : null}
      {listing.kind === "failed" ? (
        <FormNotice tone="error">{copy.row.answers.unavailable}</FormNotice>
      ) : null}
      {listing.kind === "listed" && count === 0 ? (
        <FormNotice tone="info">
          {`${publish.nothingTitle}. ${publish.nothingBody}`}
        </FormNotice>
      ) : null}
      {listing.kind === "listed" && count > 0 ? (
        <ChangeList changes={listing.pending.changes} copy={copy} />
      ) : null}
      {refusal === undefined ? null : (
        <FormNotice tone="error" isInLiveRegion>
          {refusal === "changed-meanwhile"
            ? copy.row.answers.changedMeanwhile
            : copy.row.answers.unavailable}
        </FormNotice>
      )}
    </AccountDialog>
  );
}

function publishedNumberOf(body: unknown): number {
  const number =
    typeof body === "object" && body !== null && "sequenceNumber" in body
      ? body.sequenceNumber
      : undefined;
  return typeof number === "number" ? number : 0;
}

function ChangeList({
  changes,
  copy,
}: {
  readonly changes: readonly PanelPendingChangeWire[];
  readonly copy: StaffTranslationsCopy;
}) {
  const { publish } = copy.dialogs;
  return (
    <div
      role="table"
      aria-label={publish.listLabel}
      className={styles.changeTable}
      data-testid="translation-publish-list"
    >
      <div role="row" className={styles.changeRow} data-head="true">
        {[
          publish.columnText,
          publish.columnLanguage,
          publish.columnChange,
          publish.columnWho,
        ].map((name) => (
          <span key={name} role="columnheader" className={styles.changeHead}>
            {name}
          </span>
        ))}
      </div>
      {changes.map((change, index) => (
        <ChangeRow
          key={`${change.key}:${change.locale}:${String(index)}`}
          change={change}
          copy={copy}
        />
      ))}
    </div>
  );
}

function ChangeRow({
  change,
  copy,
}: {
  readonly change: PanelPendingChangeWire;
  readonly copy: StaffTranslationsCopy;
}) {
  const { publish } = copy.dialogs;
  return (
    <div
      role="row"
      className={styles.changeRow}
      data-testid="translation-publish-change"
    >
      <code role="cell" className={styles.keyName}>
        {change.key}
      </code>
      <span role="cell" className={styles.changeLanguage}>
        {endonymOf(change.locale)}
      </span>
      <div role="cell" className={styles.changeText} lang={change.locale}>
        {change.kind === "confirm" ? (
          <span>{publish.confirmedRow}</span>
        ) : (
          <>
            <del className={styles.changeBefore}>
              <TextOf
                text={change.before ?? null}
                locale={change.locale}
                copy={copy}
              />
            </del>
            <ins className={styles.changeAfter}>
              <TextOf
                text={change.after ?? null}
                locale={change.locale}
                copy={copy}
              />
            </ins>
          </>
        )}
      </div>
      <span role="cell">{change.who ?? copy.page.whoUnknown}</span>
    </div>
  );
}
