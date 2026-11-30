"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { endonymOf } from "@/i18n/locale-endonyms";
import { routing, type AppLocale } from "@/i18n/routing";
import type { StaffTranslationsCopy } from "@/i18n/staff-translations-copy";
import type { PanelKeyWire, PanelRowWire } from "@/translations/panel-wire";

import { checkFields, refusalWordsOf, type FieldCheck } from "./field-check";
import {
  fieldedTextOf,
  type FieldedText,
  type FieldSegment,
} from "./field-model";
import { OtherLanguageWarning, SaveLine } from "./field-notices";
import { MailPreview } from "./mail-preview";
import { LocaleFields } from "./plural-fields";
import {
  otherLocaleThan,
  resetWritesOf,
  wouldFlagOtherLanguage,
} from "./row-model";
import styles from "./translations.module.css";
import type { CellSave, TextSaving, TextWrite } from "./use-text-save";

// **„Editare text”, the side panel** (frames 2a and 2b; A5-1 to A5-3, A5-7): a long text, a plural, a select and an account
// e-mail, both languages at once. Nothing is stored until „Salvează”, and nothing is sent while a value is missing or doubled
// or the text would be refused: the field says why, in the words of the panel. „Următorul text →” saves what is changed
// first, so moving on never drops what was typed.

const LOCALES: readonly AppLocale[] = routing.locales;
const MAIL_FAMILY_PREFIX = "accountMail.";

/** One language of one key: the text it shows, what it parses to, and where it is deployed. */
interface Unit {
  readonly id: string;
  readonly key: string;
  readonly keyWire: PanelKeyWire;
  readonly locale: AppLocale;
  readonly text: string;
  readonly deployedText: string;
  readonly fielded: FieldedText;
  /** The e-mail field the key is (`subject`, `intro`, …); empty for a text that is not an e-mail's. */
  readonly mailField: string;
}

interface UnitEdit {
  readonly fields: ReadonlyMap<string, readonly FieldSegment[]>;
  readonly startToken: string;
}

const NO_FIELDS: ReadonlyMap<string, readonly FieldSegment[]> = new Map();
const IDLE: CellSave = { kind: "idle" };

export interface TextEditorPanelProps {
  readonly row: PanelRowWire;
  readonly wideLocale: AppLocale;
  readonly copy: StaffTranslationsCopy;
  readonly saving: TextSaving;
  readonly sender: string;
  readonly onClose: () => void;
  /** Opens the row after this one; absent where there is none. */
  readonly onNext: (() => void) | undefined;
}

export function TextEditorPanel(props: TextEditorPanelProps) {
  const { row, wideLocale, copy, saving, sender, onClose, onNext } = props;
  const units = useMemo(() => unitsOf(row), [row]);
  const [edits, setEdits] = useState<ReadonlyMap<string, UnitEdit>>(new Map());
  const [epoch, setEpoch] = useState(0);
  const [save, setSave] = useState<CellSave>(IDLE);
  const panelRef = useRef<HTMLElement>(null);
  const isMail = row.kind === "mail";

  useEffect(() => {
    panelRef.current?.querySelector<HTMLElement>('[role="textbox"]')?.focus();
  }, []);

  const checks = useMemo(
    () =>
      new Map(
        units.map((unit) => [
          unit.id,
          checkFields({
            fielded: unit.fielded,
            edited: edits.get(unit.id)?.fields ?? NO_FIELDS,
            locale: unit.locale,
            key: unit.key,
            shownText: unit.text,
            deployedText: unit.deployedText,
            reading: unit.keyWire.reading,
          }),
        ]),
      ),
    [units, edits],
  );
  const hasProblem = [...checks.values()].some(
    (check) => check.problem !== undefined,
  );

  const edit = (
    unit: Unit,
    fieldId: string,
    segments: readonly FieldSegment[],
  ) => {
    setSave(IDLE);
    setEdits((current) => {
      const previous = current.get(unit.id);
      const fields = new Map(previous?.fields ?? NO_FIELDS).set(
        fieldId,
        segments,
      );
      return new Map(current).set(unit.id, {
        fields,
        startToken: previous?.startToken ?? tokenOf(unit, epoch),
      });
    });
  };

  const saveChanges = async (): Promise<boolean> => {
    if (hasProblem) return false;
    const writes = writesOf(row.id, units, checks);
    if (writes.length === 0) return true;
    setSave({ kind: "saving" });
    const result = await saving.write(writes);
    if (result.kind === "failed") {
      setSave({ kind: "failed", failure: result.failure, text: undefined });
      return false;
    }
    setEdits(new Map());
    setSave({ kind: "saved" });
    return true;
  };

  const revertToFiles = () => {
    setSave({ kind: "saving" });
    void saving.write(resetWritesOf(row)).then((result) => {
      setEdits(new Map());
      setEpoch((current) => current + 1);
      setSave(
        result.kind === "saved"
          ? { kind: "saved" }
          : { kind: "failed", failure: result.failure, text: undefined },
      );
    });
  };

  return (
    <aside
      ref={panelRef}
      className={styles.panel}
      data-wide={isMail}
      role="complementary"
      aria-label={copy.panel.label}
      data-testid="translation-panel"
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <PanelHeader row={row} copy={copy} onClose={onClose} />
      <div className={styles.panelBody} data-mail={isMail}>
        <div className={styles.panelFields}>
          {isMail ? (
            <MailFields
              units={units}
              checks={checks}
              edits={edits}
              epoch={epoch}
              copy={copy}
              onEdit={edit}
            />
          ) : (
            <TextFields
              units={units}
              checks={checks}
              edits={edits}
              epoch={epoch}
              copy={copy}
              onEdit={edit}
            />
          )}
        </div>
        {isMail ? (
          <MailPreview
            mailName={row.id.slice(MAIL_FAMILY_PREFIX.length)}
            locale={wideLocale}
            fields={previewFieldsOf(units, checks, wideLocale)}
            copy={copy}
            sender={sender}
          />
        ) : null}
      </div>
      <SaveLine
        cell={save}
        words={copy.row}
        onRetry={() => {
          void saveChanges();
        }}
      />
      <div className={styles.panelFooter}>
        <button
          type="button"
          className={styles.primaryButton}
          aria-disabled={hasProblem ? true : undefined}
          onClick={() => {
            void saveChanges();
          }}
        >
          {copy.panel.save}
        </button>
        <button
          type="button"
          className={styles.secondaryButton}
          onClick={revertToFiles}
        >
          {copy.panel.revertToFiles}
        </button>
        <span className={styles.spacer} />
        <button
          type="button"
          className={styles.secondaryButton}
          disabled={onNext === undefined}
          onClick={() => {
            if (onNext === undefined) return;
            void saveChanges().then((isSaved) => {
              if (isSaved) onNext();
            });
          }}
        >
          {copy.panel.nextText}
        </button>
      </div>
    </aside>
  );
}

function PanelHeader({
  row,
  copy,
  onClose,
}: {
  readonly row: PanelRowWire;
  readonly copy: StaffTranslationsCopy;
  readonly onClose: () => void;
}) {
  return (
    <header className={styles.panelHeader}>
      <div className={styles.panelTitle}>
        <h2 className={styles.panelHeading}>{copy.panel.label}</h2>
        <code className={styles.keyName}>{row.id}</code>
        <p className={styles.panelWhere}>
          <strong>{copy.panel.where}</strong> {row.where}
        </p>
      </div>
      <button
        type="button"
        className={styles.closeButton}
        aria-label={copy.panel.close}
        onClick={onClose}
      >
        <span aria-hidden="true">×</span>
      </button>
    </header>
  );
}

interface FieldsProps {
  readonly units: readonly Unit[];
  readonly checks: ReadonlyMap<string, FieldCheck>;
  readonly edits: ReadonlyMap<string, UnitEdit>;
  readonly epoch: number;
  readonly copy: StaffTranslationsCopy;
  readonly onEdit: (
    unit: Unit,
    fieldId: string,
    segments: readonly FieldSegment[],
  ) => void;
}

/** A text, a plural or a select: each language in turn, with the warning about the other language under it. */
function TextFields(props: FieldsProps) {
  const { units, copy } = props;
  return (
    <>
      {LOCALES.map((locale) =>
        units
          .filter((unit) => unit.locale === locale)
          .map((unit) => (
            <section
              key={unit.id}
              className={styles.languageSection}
              lang={locale}
            >
              <h3 className={styles.languageHeading}>{endonymOf(locale)}</h3>
              <UnitFields unit={unit} rootLabel={undefined} {...props} />
              <UnitNotices unit={unit} {...props} />
            </section>
          )),
      )}
      {units.length === 0 ? (
        <p className={styles.panelWhere}>{copy.row.missingPrompt}</p>
      ) : null}
    </>
  );
}

/** An account e-mail: one row of fields per part of it, Romanian beside Russian (frame 2b). */
function MailFields(props: FieldsProps) {
  const { units, copy } = props;
  const parts = [...new Set(units.map((unit) => unit.mailField))];
  return (
    <>
      {parts.map((part) => (
        <section key={part} className={styles.mailPart}>
          <h3 className={styles.languageHeading}>
            {mailFieldName(part, copy)}
          </h3>
          <div className={styles.mailPair}>
            {units
              .filter((unit) => unit.mailField === part)
              .map((unit) => (
                <div
                  key={unit.id}
                  className={styles.mailLanguage}
                  lang={unit.locale}
                >
                  <UnitFields
                    unit={unit}
                    rootLabel={`${mailFieldName(part, copy)} · ${endonymOf(unit.locale)}`}
                    {...props}
                  />
                  <UnitNotices unit={unit} {...props} />
                </div>
              ))}
          </div>
        </section>
      ))}
    </>
  );
}

function UnitFields({
  unit,
  rootLabel,
  checks,
  edits,
  epoch,
  copy,
  onEdit,
}: FieldsProps & {
  readonly unit: Unit;
  readonly rootLabel: string | undefined;
}) {
  return (
    <LocaleFields
      fielded={unit.fielded}
      locale={unit.locale}
      copy={copy}
      rootLabel={rootLabel}
      resetToken={edits.get(unit.id)?.startToken ?? tokenOf(unit, epoch)}
      problem={checks.get(unit.id)?.problem}
      onEdit={(fieldId, segments) => {
        onEdit(unit, fieldId, segments);
      }}
    />
  );
}

/** What is said about a language of a key as a whole: a refusal the words fail, and the flag its edit would raise. */
function UnitNotices({
  unit,
  checks,
  copy,
}: FieldsProps & { readonly unit: Unit }) {
  const check = checks.get(unit.id);
  const isWarned =
    check !== undefined &&
    check.isChanged &&
    check.problem === undefined &&
    wouldFlagOtherLanguage(unit.keyWire, unit.locale, check.text);
  return (
    <>
      {check?.problem?.kind === "refused" ? (
        <p
          role="alert"
          className={styles.refusal}
          data-testid="translation-field-alert"
        >
          {refusalWordsOf(check.problem.code, copy.row)}
        </p>
      ) : null}
      <OtherLanguageWarning
        isShown={isWarned}
        languageOn={copy.language.languageOn[otherLocaleThan(unit.locale)]}
        words={copy.row}
      />
    </>
  );
}

function mailFieldName(part: string, copy: StaffTranslationsCopy): string {
  const names: Readonly<Record<string, string>> = copy.panel.mailFields;
  return Object.hasOwn(names, part) ? (names[part] ?? part) : part;
}

function tokenOf(unit: Unit, epoch: number): string {
  return `${unit.text}#${String(epoch)}`;
}

function unitsOf(row: PanelRowWire): readonly Unit[] {
  return row.keys.flatMap((keyWire) =>
    LOCALES.flatMap((locale): readonly Unit[] => {
      // A Catalog row's Russian has no text and no deployed text, and is written here from empty (M14 W6).
      const isRaw = keyWire.reading === "raw";
      const text = keyWire.texts[locale] ?? (isRaw ? "" : null);
      const deployedText = keyWire.deployed[locale] ?? (isRaw ? "" : null);
      if (text === null || deployedText === null) return [];
      try {
        return [
          {
            id: `${keyWire.key}|${locale}`,
            key: keyWire.key,
            keyWire,
            locale,
            text,
            deployedText,
            fielded: fieldedTextOf(text, locale, keyWire.reading),
            mailField:
              row.kind === "mail" ? (keyWire.key.split(".").at(-1) ?? "") : "",
          },
        ];
      } catch {
        return [];
      }
    }),
  );
}

function writesOf(
  rowId: string,
  units: readonly Unit[],
  checks: ReadonlyMap<string, FieldCheck>,
): readonly TextWrite[] {
  return units.flatMap((unit): readonly TextWrite[] => {
    const check = checks.get(unit.id);
    if (!check?.isChanged) return [];
    return [
      {
        rowId,
        key: unit.key,
        locale: unit.locale,
        change: { kind: "set", text: check.text },
      },
    ];
  });
}

/** The e-mail's parts as typed in the language the preview is in: only those that changed and would be admitted. */
function previewFieldsOf(
  units: readonly Unit[],
  checks: ReadonlyMap<string, FieldCheck>,
  locale: AppLocale,
): Readonly<Record<string, string>> {
  return Object.fromEntries(
    units.flatMap((unit) => {
      const check = checks.get(unit.id);
      const isPreviewable =
        unit.locale === locale &&
        check !== undefined &&
        check.isChanged &&
        check.problem === undefined;
      return isPreviewable ? [[unit.mailField, check.text] as const] : [];
    }),
  );
}
