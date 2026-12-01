"use client";

import { useState } from "react";

import { FormNotice } from "@/account/account-form-parts";
import { useAccountShellCopy, useStaffKitchensCopy } from "@/i18n/use-content";
import { useStaffTranslationsCopy } from "@/i18n/use-content";
import { endonymOf } from "@/i18n/locale-endonyms";
import { routing, type AppLocale } from "@/i18n/routing";
import type { StaffTranslationsCopy } from "@/i18n/staff-translations-copy";
import type { PanelPageWire, PanelRowWire } from "@/translations/panel-wire";

import pageStyles from "../staff-kitchens.module.css";
import type { StaffAreaPage } from "../staff-paths";
import { PageNumbers } from "../staff-pagination";
import { FailedList, useTextAfterFirstPaint } from "../staff-kitchens-states";
import { TranslationsForbiddenBody } from "./translations-forbidden";
import { PublishDialog } from "./publish-dialog";
import { TextEditorPanel } from "./text-editor-panel";
import { TextRow } from "./text-row";
import { TextsFilters } from "./texts-filters";
import styles from "./translations.module.css";
import { useTextSaving } from "./use-text-save";
import {
  useTranslationsList,
  type TranslationsFilters,
  type TranslationsListing,
} from "./use-translations-list";
import { VersionsDialog } from "./versions-dialog";

// **„Traduceri”** (frames 1 to 4): the texts of the site, Romanian and Russian side by side, each short one edited where it
// stands; the side panel for the long, the plural and the e-mails; „Publică (N)” and „Versiuni” as two dialogs. The page
// holds no rule: every row, badge, count and warning is what the read model answered, and a save is one draft change
// followed by the row read again.

const SKELETON_ROW_COUNT = 7;
const DEFAULT_WIDE_LOCALE: AppLocale = "ru";

type OpenDialog = "none" | "publish" | "versions";

type PageNote =
  | { readonly kind: "published"; readonly sequenceNumber: number }
  | { readonly kind: "restored"; readonly sequenceNumber: number };

export function TranslationsPage({
  locale,
  navigation,
  initialSearch,
}: {
  readonly locale: AppLocale;
  /** The pages the account's navigation holds, for the way back from a refusal. */
  readonly navigation: readonly StaffAreaPage[];
  /** What the search box starts with: a link to a row names its key. */
  readonly initialSearch?: string;
}) {
  const copy = useStaffTranslationsCopy();
  const listing = useTranslationsList(locale, initialSearch);
  const saving = useTextSaving(listing);
  const [wideLocale, setWideLocale] = useState<AppLocale>(DEFAULT_WIDE_LOCALE);
  const [openRowId, setOpenRowId] = useState<string | undefined>(undefined);
  const [dialog, setDialog] = useState<OpenDialog>("none");
  const [note, setNote] = useState<PageNote | undefined>(undefined);

  if (listing.state.phase === "forbidden") {
    return (
      <TranslationsForbiddenBody locale={locale} navigation={navigation} />
    );
  }
  const page = listing.state.phase === "ready" ? listing.state.page : undefined;
  const rows = page?.rows ?? [];
  const openRow = rows.find((row) => row.id === openRowId);
  const nextRow =
    openRow === undefined ? undefined : rows[rows.indexOf(openRow) + 1];

  const finishDialog = (next: PageNote) => {
    setDialog("none");
    setNote(next);
    void listing.reloadInPlace();
  };

  return (
    <section
      className={`${pageStyles.page ?? ""} ${styles.page ?? ""}`}
      data-testid="staff-translations-page"
    >
      <TopBar
        copy={copy}
        pendingCount={page?.pendingCount ?? 0}
        onPublish={() => {
          setDialog("publish");
        }}
        onVersions={() => {
          setDialog("versions");
        }}
      />
      <PageNote
        note={note}
        copy={copy}
        onClose={() => {
          setNote(undefined);
        }}
      />
      <TextsFilters
        copy={copy}
        filters={listing.filters}
        counts={page?.counts}
        wideLocale={wideLocale}
        onWideLocale={setWideLocale}
        onSearch={listing.setSearchInput}
        onGroup={listing.setGroup}
        onStatus={listing.setStatus}
        onSource={listing.setSource}
      />
      <div className={pageStyles.results}>
        <ListBody
          listing={listing}
          page={page}
          copy={copy}
          wideLocale={wideLocale}
          saving={saving}
          openRowId={openRow?.id}
          onOpenPanel={setOpenRowId}
        />
      </div>
      {openRow === undefined ? null : (
        <PanelHost
          row={openRow}
          wideLocale={wideLocale}
          copy={copy}
          saving={saving}
          onClose={() => {
            setOpenRowId(undefined);
          }}
          onNext={
            nextRow === undefined
              ? undefined
              : () => {
                  setOpenRowId(nextRow.id);
                }
          }
        />
      )}
      {dialog === "publish" ? (
        <PublishDialog
          locale={locale}
          copy={copy}
          onClose={() => {
            setDialog("none");
          }}
          onPublished={(sequenceNumber) => {
            finishDialog({ kind: "published", sequenceNumber });
          }}
        />
      ) : null}
      {dialog === "versions" ? (
        <VersionsDialog
          locale={locale}
          copy={copy}
          onClose={() => {
            setDialog("none");
          }}
          onRestored={(sequenceNumber) => {
            finishDialog({ kind: "restored", sequenceNumber });
          }}
        />
      ) : null}
    </section>
  );
}

function PanelHost({
  row,
  ...rest
}: {
  readonly row: PanelRowWire;
  readonly wideLocale: AppLocale;
  readonly copy: StaffTranslationsCopy;
  readonly saving: ReturnType<typeof useTextSaving>;
  readonly onClose: () => void;
  readonly onNext: (() => void) | undefined;
}) {
  const shell = useAccountShellCopy();
  return (
    <TextEditorPanel key={row.id} row={row} sender={shell.brand} {...rest} />
  );
}

function TopBar({
  copy,
  pendingCount,
  onPublish,
  onVersions,
}: {
  readonly copy: StaffTranslationsCopy;
  readonly pendingCount: number;
  readonly onPublish: () => void;
  readonly onVersions: () => void;
}) {
  return (
    <div className={styles.topBar}>
      <h1
        className={pageStyles.heading}
        tabIndex={-1}
        data-testid="staff-translations-heading"
      >
        {copy.page.title}
      </h1>
      <span className={styles.spacer} />
      <button
        type="button"
        className={styles.secondaryButton}
        onClick={onVersions}
      >
        {copy.page.versionsButton}
      </button>
      <button
        type="button"
        className={styles.primaryButton}
        disabled={pendingCount === 0}
        data-testid="translations-publish-button"
        onClick={onPublish}
      >
        {pendingCount === 0
          ? copy.page.publishButton
          : copy.page.publishButtonCount(pendingCount)}
      </button>
    </div>
  );
}

/** „Versiunea 13 este publicată.”: said once a version was made, until the person closes it. */
function PageNote({
  note,
  copy,
  onClose,
}: {
  readonly note: PageNote | undefined;
  readonly copy: StaffTranslationsCopy;
  readonly onClose: () => void;
}) {
  return (
    <div role="status" data-testid="translations-note">
      {note === undefined ? null : (
        <div className={styles.note}>
          <FormNotice tone="success" isInLiveRegion>
            {note.kind === "published"
              ? copy.page.publishedNote(note.sequenceNumber)
              : copy.page.restoredNote(note.sequenceNumber)}
          </FormNotice>
          <button type="button" className={styles.noteClose} onClick={onClose}>
            {copy.page.closeNote}
          </button>
        </div>
      )}
    </div>
  );
}

function ListBody({
  listing,
  page,
  copy,
  wideLocale,
  saving,
  openRowId,
  onOpenPanel,
}: {
  readonly listing: TranslationsListing;
  readonly page: PanelPageWire | undefined;
  readonly copy: StaffTranslationsCopy;
  readonly wideLocale: AppLocale;
  readonly saving: ReturnType<typeof useTextSaving>;
  readonly openRowId: string | undefined;
  readonly onOpenPanel: (rowId: string) => void;
}) {
  const { state } = listing;
  if (state.phase === "loading") return <LoadingRows copy={copy} />;
  if (state.phase === "failed") {
    return <FailedList failure={state.failure} onRetry={listing.retry} />;
  }
  if (page === undefined) return null;
  if (page.rows.length === 0) {
    return (
      <EmptyList
        filters={listing.filters}
        copy={copy}
        onClearSearch={() => {
          listing.setSearchInput("");
        }}
      />
    );
  }
  return (
    <>
      <RowsTable
        page={page}
        copy={copy}
        wideLocale={wideLocale}
        saving={saving}
        openRowId={openRowId}
        onOpenPanel={onOpenPanel}
      />
      <ListFoot page={page} onGoToPage={listing.goToPage} />
    </>
  );
}

function RowsTable({
  page,
  copy,
  wideLocale,
  saving,
  openRowId,
  onOpenPanel,
}: {
  readonly page: PanelPageWire;
  readonly copy: StaffTranslationsCopy;
  readonly wideLocale: AppLocale;
  readonly saving: ReturnType<typeof useTextSaving>;
  readonly openRowId: string | undefined;
  readonly onOpenPanel: (rowId: string) => void;
}) {
  return (
    <div
      role="table"
      aria-label={copy.page.tableLabel}
      className={styles.table}
      data-wide={wideLocale}
    >
      <div role="row" className={styles.headRow}>
        <span role="columnheader" className={styles.columnHead}>
          {copy.page.columnText}
        </span>
        <div className={styles.languages}>
          {routing.locales.map((locale) => (
            <span
              key={locale}
              role="columnheader"
              className={styles.columnHead}
              lang={locale}
              data-wide={locale === wideLocale}
            >
              {endonymOf(locale)}
            </span>
          ))}
        </div>
        <span role="columnheader" className={styles.columnHead}>
          {copy.page.columnState}
        </span>
        <span role="columnheader" className={styles.columnHead}>
          <span className={styles.visuallyHidden}>
            {copy.page.columnActions}
          </span>
        </span>
      </div>
      {page.rows.map((row) => (
        <TextRow
          key={row.id}
          row={row}
          wideLocale={wideLocale}
          copy={copy}
          saving={saving}
          isPanelOpen={row.id === openRowId}
          onOpenPanel={onOpenPanel}
        />
      ))}
    </div>
  );
}

function ListFoot({
  page,
  onGoToPage,
}: {
  readonly page: PanelPageWire;
  readonly onGoToPage: (page: number) => void;
}) {
  const pagination = useStaffKitchensCopy().pagination;
  const from = (page.page - 1) * page.pageSize + 1;
  const to = from + page.rows.length - 1;
  return (
    <div className={pageStyles.foot}>
      <p className={pageStyles.showing}>
        {pagination.showing({ from, to, total: page.total })}
      </p>
      <PageNumbers
        current={page.page}
        pageCount={Math.ceil(page.total / page.pageSize)}
        onGoToPage={onGoToPage}
      />
    </div>
  );
}

/** Frame „Se încarcă”: the words are a live region for a screen reader; the rows are only for the eye. */
function LoadingRows({ copy }: { readonly copy: StaffTranslationsCopy }) {
  const announcement = useTextAfterFirstPaint(copy.page.loading);
  return (
    <>
      <p role="status" className={pageStyles.visuallyHidden}>
        {announcement}
      </p>
      <ul
        className={styles.skeleton}
        aria-hidden="true"
        data-testid="translations-skeleton"
      >
        {Array.from({ length: SKELETON_ROW_COUNT }, (_, index) => (
          <li key={index} className={styles.skeletonRow}>
            <span className={styles.skeletonLine} data-size="key" />
            <span className={styles.skeletonLine} data-size="text" />
            <span className={styles.skeletonLine} data-size="text" />
          </li>
        ))}
      </ul>
    </>
  );
}

/** Frames „Filtru gol” and „Căutare fără rezultat”, and the plain empty list for a filter that holds nothing. */
function EmptyList({
  filters,
  copy,
  onClearSearch,
}: {
  readonly filters: TranslationsFilters;
  readonly copy: StaffTranslationsCopy;
  readonly onClearSearch: () => void;
}) {
  const { page: words } = copy;
  const query = filters.searchInput.trim();
  const isSearch = query !== "";
  const isMissing = !isSearch && filters.status === "missing";
  const groupName =
    filters.group === "all"
      ? copy.filters.groupAll
      : copy.filters.groups[filters.group];
  const title = isSearch
    ? words.emptySearchTitle(query)
    : isMissing
      ? words.emptyMissingTitle
      : words.emptyFilterTitle;
  const body = isSearch
    ? words.emptySearchBody
    : isMissing
      ? words.emptyMissingBody(groupName)
      : words.emptyFilterBody;
  return (
    <section className={pageStyles.state} data-testid="translations-empty">
      <span
        className={pageStyles.stateMark}
        aria-hidden="true"
        data-mark={isSearch ? "search" : undefined}
      />
      <h2 className={pageStyles.stateTitle}>{title}</h2>
      <p className={pageStyles.stateBody}>{body}</p>
      {isSearch ? (
        <button
          type="button"
          className={pageStyles.stateAction}
          onClick={onClearSearch}
        >
          {copy.filters.searchClear}
        </button>
      ) : null}
    </section>
  );
}
