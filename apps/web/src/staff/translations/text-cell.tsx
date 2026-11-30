"use client";

import { useId, useMemo, useRef, useState } from "react";

import type { AppLocale } from "@/i18n/routing";
import type { StaffTranslationsCopy } from "@/i18n/staff-translations-copy";
import type { PanelKeyWire } from "@/translations/panel-wire";

import { ChipField, type ChipFieldHandle } from "./chip-field";
import { checkFields } from "./field-check";
import { fieldedTextOf, type FieldSegment } from "./field-model";
import { FieldAlert, OtherLanguageWarning, SaveLine } from "./field-notices";
import { otherLocaleThan, wouldFlagOtherLanguage } from "./row-model";
import styles from "./translations.module.css";
import type { CellSave, TextSaving } from "./use-text-save";

// **One language of one short text, edited where it stands** (frame 1; A5-1, A5-3, A5-4). The cell is always the field: it
// reads as text until a person puts the caret in it. A save happens when the person leaves the field or presses ⌘/Ctrl+Enter,
// and only when the text changed and nothing blocks it; Escape puts the text back. What was typed is the field's until a
// save is stored: a failed save, a conflict and a refusal all leave it where it is.

/** The names of the two keys, as a keyboard prints them: not words of the interface. */
const SAVE_KEY_LABEL = "⌘/Ctrl+Enter";
const ESCAPE_KEY_LABEL = "Esc";

const IDLE_SAVE: CellSave = { kind: "idle" };

interface Edit {
  readonly segments: readonly FieldSegment[];
  /** The token the field had when the person began, so a row read again behind the field cannot reset it. */
  readonly startToken: string;
}

export interface TextCellProps {
  readonly rowId: string;
  readonly keyWire: PanelKeyWire;
  readonly locale: AppLocale;
  readonly isWide: boolean;
  readonly copy: StaffTranslationsCopy;
  readonly saving: TextSaving;
  readonly onEscape: () => void;
}

export function TextCell(props: TextCellProps) {
  const { keyWire, locale, copy } = props;
  const text = keyWire.texts[locale];
  // A Catalog row's Russian has no text yet and is written here: the field opens empty (M14 W6). A catalogue message
  // is never missing in a language, so its missing cell stays the prompt.
  if (text === null && keyWire.reading === "raw") {
    return <EditableCell {...props} text="" />;
  }
  if (text === null) {
    return <MissingCell copy={copy} locale={locale} />;
  }
  return <EditableCell {...props} text={text} />;
}

function MissingCell({
  copy,
  locale,
}: {
  readonly copy: StaffTranslationsCopy;
  readonly locale: AppLocale;
}) {
  return (
    <div
      className={styles.missingCell}
      lang={locale}
      data-testid="translation-missing"
    >
      {copy.row.missingPrompt}
    </div>
  );
}

function EditableCell(props: TextCellProps & { readonly text: string }) {
  const { rowId, keyWire, locale, isWide, copy, saving, text, onEscape } =
    props;
  const { reading } = keyWire;
  const fielded = useMemo(
    () => fieldedTextOf(text, locale, reading),
    [text, locale, reading],
  );
  const root = fielded.fields[0];
  const [edit, setEdit] = useState<Edit | undefined>(undefined);
  const [epoch, setEpoch] = useState(0);
  const handleRef = useRef<ChipFieldHandle>(null);
  const alertId = useId();
  const cell = saving.cellOf(keyWire.key, locale);

  const token = edit?.startToken ?? `${text}#${String(epoch)}`;
  const check = useMemo(
    () =>
      edit === undefined || root === undefined
        ? undefined
        : checkFields({
            fielded,
            edited: new Map([[root.id, edit.segments]]),
            locale,
            key: keyWire.key,
            shownText: text,
            deployedText:
              keyWire.deployed[locale] ?? (reading === "raw" ? "" : text),
            reading,
          }),
    [edit, fielded, root, locale, keyWire, text, reading],
  );

  const send = (typed: string) => {
    void saving
      .write([
        {
          rowId,
          key: keyWire.key,
          locale,
          change: { kind: "set", text: typed },
        },
      ])
      .then((result) => {
        if (result.kind === "saved") setEdit(undefined);
      });
  };

  const commit = () => {
    if (check === undefined) return;
    if (!check.isChanged) {
      setEdit(undefined);
      return;
    }
    if (check.problem === undefined) send(check.text);
  };

  const revert = () => {
    setEdit(undefined);
    setEpoch((current) => current + 1);
  };

  const isWarned =
    check !== undefined &&
    check.isChanged &&
    check.problem === undefined &&
    wouldFlagOtherLanguage(keyWire, locale, check.text);
  const retryText = cell.kind === "failed" ? cell.text : undefined;

  return (
    <div
      className={styles.cell}
      data-wide={isWide}
      data-editing={edit !== undefined}
    >
      <ChipField
        ref={handleRef}
        segments={root?.segments ?? []}
        resetToken={token}
        label={copy.row.fieldLabel(copy.language.languageOn[locale])}
        language={locale}
        isInvalid={check?.problem !== undefined}
        describedById={alertId}
        testId={`translation-field-${locale}`}
        words={copy.row}
        onEdit={(segments) => {
          setEdit((current) => ({
            segments,
            startToken: current?.startToken ?? token,
          }));
        }}
        onBlur={commit}
        onSaveKey={commit}
        onEscapeKey={() => {
          revert();
          onEscape();
        }}
      />
      <FieldAlert
        id={alertId}
        problem={check?.problem}
        words={copy.row}
        onInsertChip={(chip) => handleRef.current?.insertChip(chip)}
      />
      <OtherLanguageWarning
        isShown={isWarned}
        languageOn={copy.language.languageOn[otherLocaleThan(locale)]}
        words={copy.row}
      />
      <SaveLine
        cell={edit !== undefined && cell.kind === "saved" ? IDLE_SAVE : cell}
        words={copy.row}
        onRetry={
          retryText === undefined
            ? undefined
            : () => {
                send(retryText);
              }
        }
      />
      {edit === undefined ? null : <ShortcutHints copy={copy} />}
    </div>
  );
}

/** The two keys the field answers to, shown while it holds an edit. */
function ShortcutHints({ copy }: { readonly copy: StaffTranslationsCopy }) {
  return (
    <span className={styles.shortcuts}>
      <kbd className={styles.key}>{SAVE_KEY_LABEL}</kbd>
      {copy.row.shortcutSave}
      <kbd className={styles.key}>{ESCAPE_KEY_LABEL}</kbd>
      {copy.row.shortcutCancel}
    </span>
  );
}
