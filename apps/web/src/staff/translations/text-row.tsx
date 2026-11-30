"use client";

import { useId, useMemo, useState, type KeyboardEvent } from "react";

import { routing, type AppLocale } from "@/i18n/routing";
import type { StaffTranslationsCopy } from "@/i18n/staff-translations-copy";
import type { PanelBadgesWire, PanelRowWire } from "@/translations/panel-wire";

import { ReviewBlocks } from "./review-block";
import { isEditedInline, resetWritesOf } from "./row-model";
import { SummaryCell } from "./summary-cell";
import { TextCell } from "./text-cell";
import styles from "./translations.module.css";
import type { TextSaving } from "./use-text-save";

// **One row of the list** (frame 1): the key and where it appears, both languages side by side, the badges, the „⋯” menu,
// and under it the „De revizuit” blocks. A short text is edited in its cell; a long one, a plural, a select and an
// account e-mail show a summary and „Editează”, which opens the side panel. The row answers ↑ ↓ (between rows), Enter (edit)
// and, inside a field, Escape (give the text back and return here).

const LOCALES: readonly AppLocale[] = routing.locales;
const ROW_SELECTOR = "[data-translation-row]";

export interface TextRowProps {
  readonly row: PanelRowWire;
  readonly wideLocale: AppLocale;
  readonly copy: StaffTranslationsCopy;
  readonly saving: TextSaving;
  readonly isPanelOpen: boolean;
  readonly onOpenPanel: (rowId: string) => void;
}

export function TextRow(props: TextRowProps) {
  const { row, wideLocale, copy, saving, isPanelOpen, onOpenPanel } = props;
  const isInline = useMemo(() => isEditedInline(row), [row]);
  const [first] = row.keys;
  const showsKeys = row.keys.length > 1;
  const hasDraftChange = row.badges.isUnpublished;

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      siblingRowOf(event.currentTarget, step)?.focus();
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (isInline) fieldOf(event.currentTarget, wideLocale)?.focus();
      else onOpenPanel(row.id);
    }
  };

  return (
    <div
      className={styles.rowGroup}
      role="rowgroup"
      data-testid="translation-row-group"
      data-unpublished={hasDraftChange}
      data-open={isPanelOpen}
    >
      <div
        className={styles.row}
        role="row"
        tabIndex={0}
        data-translation-row=""
        data-testid="translation-row"
        data-row-id={row.id}
        onKeyDown={handleKeyDown}
      >
        <KeyCell row={row} copy={copy} />
        <div className={styles.languages} role="cell">
          {LOCALES.map((locale) => (
            <LanguageCell
              key={locale}
              {...props}
              locale={locale}
              isInline={isInline}
            />
          ))}
        </div>
        <div className={styles.statusCell} role="cell">
          <Badges badges={row.badges} copy={copy} />
        </div>
        <div className={styles.actionsCell} role="cell">
          {first === undefined ? null : (
            <RowMenu row={row} copy={copy} saving={saving} />
          )}
        </div>
      </div>
      {row.keys.flatMap((keyWire) =>
        LOCALES.map((locale) => (
          <ReviewBlocks
            key={`${keyWire.key}:${locale}`}
            rowId={row.id}
            keyWire={keyWire}
            locale={locale}
            title={showsKeys ? keyWire.key : undefined}
            copy={copy}
            saving={saving}
          />
        )),
      )}
    </div>
  );
}

function siblingRowOf(
  from: HTMLElement,
  step: 1 | -1,
): HTMLElement | undefined {
  const rows = Array.from(
    from.closest("[role=table]")?.querySelectorAll<HTMLElement>(ROW_SELECTOR) ??
      [],
  );
  return rows[rows.indexOf(from) + step];
}

function fieldOf(row: HTMLElement, locale: AppLocale): HTMLElement | null {
  return row.querySelector<HTMLElement>(
    `[data-testid="translation-field-${locale}"]`,
  );
}

function KeyCell({
  row,
  copy,
}: {
  readonly row: PanelRowWire;
  readonly copy: StaffTranslationsCopy;
}) {
  const [isCopied, setIsCopied] = useState(false);
  const label = row.id;
  return (
    <div className={styles.keyCell} role="cell">
      <button
        type="button"
        className={styles.keyButton}
        aria-label={copy.row.copyKeyFor(label)}
        title={copy.row.copyKeyFor(label)}
        onClick={() => {
          void navigator.clipboard
            .writeText(label)
            .then(() => {
              setIsCopied(true);
            })
            .catch(() => undefined);
        }}
      >
        <code className={styles.keyName}>{label}</code>
        <span className={styles.copyMark} aria-hidden="true" />
      </button>
      <span className={styles.where}>{row.where}</span>
      <span role="status" className={styles.visuallyHidden}>
        {isCopied ? copy.page.keyCopied : ""}
      </span>
    </div>
  );
}

function LanguageCell({
  row,
  locale,
  isInline,
  wideLocale,
  copy,
  saving,
  onOpenPanel,
}: TextRowProps & {
  readonly locale: AppLocale;
  readonly isInline: boolean;
}) {
  const [only] = row.keys;
  const isWide = locale === wideLocale;
  return (
    <div className={styles.languageCell} lang={locale} data-wide={isWide}>
      {isInline && only !== undefined ? (
        <TextCell
          rowId={row.id}
          keyWire={only}
          locale={locale}
          isWide={isWide}
          copy={copy}
          saving={saving}
          onEscape={() => {
            focusRowOf(row.id);
          }}
        />
      ) : (
        <SummaryCell
          row={row}
          locale={locale}
          copy={copy}
          onOpenPanel={onOpenPanel}
        />
      )}
    </div>
  );
}

function focusRowOf(rowId: string): void {
  document
    .querySelector<HTMLElement>(
      `${ROW_SELECTOR}[data-row-id="${CSS.escape(rowId)}"]`,
    )
    ?.focus();
}

/** Every badge that holds, with its words: the status is never colour alone (A5-5). */
function Badges({
  badges,
  copy,
}: {
  readonly badges: PanelBadgesWire;
  readonly copy: StaffTranslationsCopy;
}) {
  const { row } = copy;
  return (
    <>
      {badges.isUnpublished ? (
        <span
          className={styles.badge}
          data-kind="unpublished"
          title={row.badges.unpublishedTip}
        >
          <span className={styles.badgeDot} aria-hidden="true" />
          {row.badges.unpublished}
        </span>
      ) : null}
      {badges.reviewReasons.length === 0 ? null : (
        <span
          className={styles.badge}
          data-kind="review"
          title={
            badges.reviewReasons.includes("file")
              ? row.badges.reviewFileTip
              : row.badges.reviewOtherTip
          }
        >
          {row.badges.review}
        </span>
      )}
      {badges.isMissing ? (
        <span
          className={styles.badge}
          data-kind="missing"
          title={row.badges.missingTip}
        >
          {row.badges.missing}
        </span>
      ) : null}
    </>
  );
}

/** „⋯”: the one thing a row's menu does, take every language of the row back to the file text. */
function RowMenu({
  row,
  copy,
  saving,
}: {
  readonly row: PanelRowWire;
  readonly copy: StaffTranslationsCopy;
  readonly saving: TextSaving;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const menuId = useId();
  const writes = resetWritesOf(row);
  return (
    <div className={styles.menuHost}>
      <button
        type="button"
        className={styles.menuButton}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        aria-label={copy.row.moreFor(row.id)}
        onClick={() => {
          setIsOpen((current) => !current);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") setIsOpen(false);
        }}
      >
        <span aria-hidden="true">{"⋯"}</span>
      </button>
      {isOpen ? (
        <div
          id={menuId}
          role="menu"
          className={styles.menu}
          onKeyDown={(event) => {
            if (event.key === "Escape") setIsOpen(false);
          }}
        >
          <button
            type="button"
            role="menuitem"
            className={styles.menuItem}
            aria-disabled={writes.length === 0 ? true : undefined}
            onClick={() => {
              if (writes.length === 0) return;
              setIsOpen(false);
              void saving.write(writes);
            }}
          >
            {copy.panel.revertToFiles}
          </button>
        </div>
      ) : null}
    </div>
  );
}
