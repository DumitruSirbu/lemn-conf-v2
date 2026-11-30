"use client";

import type { AppLocale } from "@/i18n/routing";
import type { StaffTranslationsCopy } from "@/i18n/staff-translations-copy";
import type { PanelRowWire } from "@/translations/panel-wire";

import { ReadOnlySegments } from "./placeholder-chip";
import { branchFieldsOf, readableSegmentsOf } from "./row-model";
import styles from "./translations.module.css";

// **A language of a row that is edited in the side panel** (frame 1, „Plural · 3 forme” and „E-mail · 4 câmpuri”): what the
// text is, how it reads, and „Editează”, which opens the panel. A long text has no label, only its words. Nothing here
// edits: the panel is where a plural's forms, a select's branches and an e-mail's fields are written.

export function SummaryCell({
  row,
  locale,
  copy,
  onOpenPanel,
}: {
  readonly row: PanelRowWire;
  readonly locale: AppLocale;
  readonly copy: StaffTranslationsCopy;
  readonly onOpenPanel: (rowId: string) => void;
}) {
  const [first] = row.keys;
  const text = first?.texts[locale] ?? null;
  const branches = text === null ? [] : branchFieldsOf(text, locale);
  const label = summaryLabelOf(row, branches.length, copy);
  return (
    <div className={styles.summary} data-testid="translation-summary">
      <div className={styles.summaryText}>
        {label === undefined ? null : (
          <span className={styles.summaryLabel}>{label}</span>
        )}
        <span className={styles.summaryWords}>
          {text === null ? (
            copy.row.missingPrompt
          ) : branches.length === 0 ? (
            <ReadOnlySegments
              segments={readableSegmentsOf(text, locale)}
              words={copy.row}
            />
          ) : (
            <BranchesPreview branches={branches} copy={copy} />
          )}
        </span>
      </div>
      <button
        type="button"
        className={styles.editLink}
        onClick={() => {
          onOpenPanel(row.id);
        }}
      >
        {copy.row.editLink}
        <span className={styles.visuallyHidden}> {row.id}</span>
      </button>
    </div>
  );
}

function summaryLabelOf(
  row: PanelRowWire,
  branchCount: number,
  copy: StaffTranslationsCopy,
): string | undefined {
  if (row.kind === "mail") return copy.row.mailSummary(row.keys.length);
  return branchCount > 0 ? copy.row.pluralSummary(branchCount) : undefined;
}

/** The forms of a plural or select one after the other, as a line of examples reads. */
function BranchesPreview({
  branches,
  copy,
}: {
  readonly branches: ReturnType<typeof branchFieldsOf>;
  readonly copy: StaffTranslationsCopy;
}) {
  return (
    <>
      {branches.map((segments, index) => (
        <span key={index}>
          {index === 0 ? "" : " · "}
          <ReadOnlySegments segments={segments} words={copy.row} />
        </span>
      ))}
    </>
  );
}
