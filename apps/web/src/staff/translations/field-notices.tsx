"use client";

import type { StaffTranslationsCopy } from "@/i18n/staff-translations-copy";

import {
  problemWordsOf,
  refusalWordsOf,
  type FieldProblem,
} from "./field-check";
import type { FieldChip } from "./field-model";
import { chipLabelOf } from "./placeholder-chip";
import styles from "./translations.module.css";
import type { CellSave } from "./use-text-save";

// **What is said under a field** (frames 1·Valoare lipsă, 1·Eroare la salvare and the edit warning): the blocking problem
// of the text typed, the warning that the other language will be flagged, and the line a save leaves. Each is a live
// region on the page before it has anything to say, so a screen reader hears it as it appears.

type RowWords = StaffTranslationsCopy["row"];

/** The blocking problem of a field. A missing value is offered back as „+ valoare”; nothing is sent while it stands. */
export function FieldAlert({
  id,
  problem,
  words,
  onInsertChip,
}: {
  readonly id: string;
  readonly problem: FieldProblem | undefined;
  readonly words: RowWords;
  readonly onInsertChip: (chip: FieldChip) => void;
}) {
  return (
    <div id={id} role="alert" className={styles.alertSlot}>
      {problem === undefined ? null : (
        <div className={styles.alert} data-testid="translation-field-alert">
          <span className={styles.alertMark} aria-hidden="true" />
          <div className={styles.alertBody}>
            <span>{problemWordsOf(problem, words)}</span>
            {problem.kind === "missing-chip" ? (
              <span className={styles.alertActions}>
                {problem.chips.map((chip, index) => (
                  <button
                    key={`${chip.source}#${String(index)}`}
                    type="button"
                    className={styles.insertChip}
                    onMouseDown={(event) => {
                      // The field keeps the caret it had; the button only adds the chip.
                      event.preventDefault();
                    }}
                    onClick={() => {
                      onInsertChip(chip);
                    }}
                  >
                    {words.insertValue(chipLabelOf(chip, words))}
                  </button>
                ))}
              </span>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}

/** „Textul în rusă va fi marcat «De revizuit».” */
export function OtherLanguageWarning({
  languageOn,
  isShown,
  words,
}: {
  readonly languageOn: string;
  readonly isShown: boolean;
  readonly words: RowWords;
}) {
  return (
    <div role="status" className={styles.alertSlot}>
      {isShown ? (
        <div className={styles.warning} data-testid="translation-field-warning">
          <span className={styles.warningMark} aria-hidden="true" />
          <span>{words.otherLanguageWarning(languageOn)}</span>
        </div>
      ) : null}
    </div>
  );
}

/** „Se salvează…”, „✓ Salvat · intră pe site la publicare”, or why the save did not happen, with the retry it allows. */
export function SaveLine({
  cell,
  words,
  onRetry,
}: {
  readonly cell: CellSave;
  readonly words: RowWords;
  readonly onRetry: (() => void) | undefined;
}) {
  return (
    <div role="status" className={styles.alertSlot}>
      {cell.kind === "saving" ? (
        <span className={styles.saveLine} data-testid="translation-saving">
          <span className={styles.spinner} aria-hidden="true" />
          {words.saving}
        </span>
      ) : null}
      {cell.kind === "saved" ? (
        <span
          className={styles.saveLine}
          data-tone="saved"
          data-testid="translation-saved"
        >
          {"✓ "}
          {words.saved}
        </span>
      ) : null}
      {cell.kind === "failed" ? (
        <FailedLine cell={cell} words={words} onRetry={onRetry} />
      ) : null}
    </div>
  );
}

function FailedLine({
  cell,
  words,
  onRetry,
}: {
  readonly cell: Extract<CellSave, { kind: "failed" }>;
  readonly words: RowWords;
  readonly onRetry: (() => void) | undefined;
}) {
  const { failure } = cell;
  return (
    <div className={styles.failedLine} data-testid="translation-save-failed">
      <span className={styles.alertMark} aria-hidden="true" />
      <span className={styles.failedWords}>
        {failureWordsOf(failure, words)}
      </span>
      {failure.kind === "connection" && onRetry !== undefined ? (
        <button type="button" className={styles.retryButton} onClick={onRetry}>
          {words.retry}
        </button>
      ) : null}
    </div>
  );
}

function failureWordsOf(
  failure: Extract<CellSave, { kind: "failed" }>["failure"],
  words: RowWords,
): string {
  switch (failure.kind) {
    case "connection":
      return words.saveFailed;
    case "changed-meanwhile":
      return words.answers.changedMeanwhile;
    case "refused":
      return refusalWordsOf(failure.code, words);
  }
}
