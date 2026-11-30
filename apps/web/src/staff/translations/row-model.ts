import { routing, type AppLocale } from "@/i18n/routing";
import type { PanelKeyWire, PanelRowWire } from "@/translations/panel-wire";
import {
  applyReviewRule,
  isFlaggedByOtherLanguage,
  type TextsByLocale,
} from "@/translations/text-status";

import { fieldedTextOf, type FieldSegment } from "./field-model";
import type { TextWrite } from "./use-text-save";

// **What a row lets a person do, and what an edit of it would cause** (M14 W5), decided from the row the read model sent
// and from nothing else. Pure: no DOM, no React.

/** A text longer than this, or with a line break, is edited in the side panel (the plan's „peste 140 de caractere”). */
export const INLINE_EDIT_MAX_CHARACTERS = 140;

const LOCALES: readonly AppLocale[] = routing.locales;

export function otherLocaleThan(locale: AppLocale): AppLocale {
  return LOCALES.find((candidate) => candidate !== locale) ?? locale;
}

/** The text a language of a key shows: its effective text, or the deployed one where there is none yet. */
export function shownTextOf(
  key: PanelKeyWire,
  locale: AppLocale,
): string | null {
  return key.texts[locale] ?? null;
}

/**
 * Whether a row's texts are edited in its cells. An account e-mail and a text with plural or select branches open the
 * side panel, as does a long text or one with a line break, in either language.
 */
export function isEditedInline(row: PanelRowWire): boolean {
  const [only, ...others] = row.keys;
  if (row.kind !== "text" || only === undefined || others.length > 0) {
    return false;
  }
  return LOCALES.every((locale) => isShortPlainText(only, locale));
}

function isShortPlainText(key: PanelKeyWire, locale: AppLocale): boolean {
  const text = shownTextOf(key, locale) ?? key.deployed[locale];
  if (text === null) return true;
  return (
    Array.from(text).length <= INLINE_EDIT_MAX_CHARACTERS &&
    !text.includes("\n") &&
    !hasBranches(text, locale)
  );
}

function hasBranches(text: string, locale: AppLocale): boolean {
  const readable = readableFieldsOf(text, locale);
  return readable.length > 1 || (readable[0]?.some(isBranchesChip) ?? false);
}

function isBranchesChip(segment: FieldSegment): boolean {
  return segment.kind === "chip" && segment.chip.kind === "branches";
}

function readableFieldsOf(
  text: string,
  locale: AppLocale,
): readonly (readonly FieldSegment[])[] {
  try {
    return fieldedTextOf(text, locale).fields.map((field) => field.segments);
  } catch {
    return [[{ kind: "words", text }]];
  }
}

/** The fields of a text with plural or select branches, one per branch, in source order; none for a text without. */
export function branchFieldsOf(
  text: string,
  locale: AppLocale,
): readonly (readonly FieldSegment[])[] {
  const [, ...arms] = readableFieldsOf(text, locale);
  return arms;
}

/** A text drawn where it is only read: its words and chips if it is one line of them, else the text as it is written. */
export function readableSegmentsOf(
  text: string,
  locale: AppLocale,
): readonly FieldSegment[] {
  const fields = readableFieldsOf(text, locale);
  const [first] = fields;
  const isPlain =
    fields.length === 1 && !(first?.some(isBranchesChip) ?? false);
  return isPlain && first !== undefined ? first : [{ kind: "words", text }];
}

/**
 * Whether saving `typedText` for `locale` would leave the other language „De revizuit”, by the reference rule itself
 * (`applyReviewRule`, §4 rule 5) and the flag rule on its result, so the warning before a save is never a second reading of
 * the rule.
 */
export function wouldFlagOtherLanguage(
  key: PanelKeyWire,
  locale: AppLocale,
  typedText: string,
): boolean {
  const effective: TextsByLocale = key.texts;
  const reference = applyReviewRule(
    { effective, reference: key.reference },
    { kind: "edit", locale, textAfter: typedText },
  );
  const after: TextsByLocale = { ...effective, [locale]: typedText };
  return isFlaggedByOtherLanguage({
    locale: otherLocaleThan(locale),
    effective: after,
    reference,
  });
}

/** A `reset` for every language of every key of the row whose shown text is not the file's. */
export function resetWritesOf(row: PanelRowWire): readonly TextWrite[] {
  return row.keys.flatMap((keyWire) =>
    LOCALES.filter(
      (locale) =>
        keyWire.deployed[locale] !== null &&
        keyWire.texts[locale] !== keyWire.deployed[locale],
    ).map(
      (locale): TextWrite => ({
        rowId: row.id,
        key: keyWire.key,
        locale,
        change: { kind: "reset" },
      }),
    ),
  );
}
