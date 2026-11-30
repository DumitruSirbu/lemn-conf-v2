import { routing, type AppLocale } from "@/i18n/routing";
import type { StoredText } from "@/translations/text-overlay";
import {
  effectiveTextsOf,
  isFlaggedByOtherLanguage,
  type ReviewReference,
  type RowStatusInput,
  type TextsByLocale,
} from "@/translations/text-status";

import type { KeyCatalogue } from "./translation-deployed";
import {
  emptyDraftState,
  referencesEqual,
  type DraftState,
  type PublishedState,
} from "./translation-state";

// **One key, as the panel sees it after the draft** (M14 section 4): the entry of each language with the draft laid over
// the published one (*T*), the texts it renders (*E*), and the review reference (*V*). Everything that judges a key, the
// draft service and the read model alike, starts from this one reading.

const LOCALES: readonly AppLocale[] = routing.locales;

/** The status inputs of a key: the published state with `draft` laid over it, judged against the catalogue's base texts. */
export function rowStatusInputOf(
  key: string,
  published: PublishedState,
  draft: DraftState,
  catalogue: KeyCatalogue,
): RowStatusInput {
  const hasDraftTextChange = {
    ro: draft.texts.ro.has(key),
    ru: draft.texts.ru.has(key),
  };
  return {
    deployed: catalogue.baseTextsOf(key),
    entries: {
      ro: entryOf(key, "ro", published, draft),
      ru: entryOf(key, "ru", published, draft),
    },
    reading: catalogue.readingOf(key),
    reference: referenceOf(key, published, draft),
    hasDraftTextChange,
    confirmedLocale: confirmedLocaleOf(key, published, draft, catalogue),
  };
}

/** *E(L)* per language and *V(K)*, after the draft: what a save's expectation names (ADR 0188 S9). */
export interface KeySnapshot {
  readonly ro: string | null;
  readonly ru: string | null;
  readonly reference: ReviewReference | null;
}

export function snapshotOf(input: RowStatusInput): KeySnapshot {
  const effective = effectiveTextsOf(input);
  return { ro: effective.ro, ru: effective.ru, reference: input.reference };
}

export function isSameSnapshot(
  first: KeySnapshot,
  second: KeySnapshot,
): boolean {
  return (
    first.ro === second.ro &&
    first.ru === second.ru &&
    referencesEqual(first.reference, second.reference)
  );
}

export function effectiveOf(input: RowStatusInput): TextsByLocale {
  return effectiveTextsOf(input);
}

function entryOf(
  key: string,
  locale: AppLocale,
  published: PublishedState,
  draft: DraftState,
): StoredText | null {
  const change = draft.texts[locale].get(key);
  if (change === undefined) return published.texts[locale].get(key) ?? null;
  return change.kind === "set"
    ? { text: change.text, base: change.base }
    : null;
}

function referenceOf(
  key: string,
  published: PublishedState,
  draft: DraftState,
): ReviewReference | null {
  const change = draft.reviews.get(key);
  if (change === undefined) return published.reviews.get(key) ?? null;
  return "kind" in change ? null : { ro: change.ro, ru: change.ru };
}

/**
 * The language on whose row a draft `confirm` of this key shows: the language the published state flags. A reference in
 * the draft with a text change beside it is a side effect of that change and shows no confirm.
 */
function confirmedLocaleOf(
  key: string,
  published: PublishedState,
  draft: DraftState,
  catalogue: KeyCatalogue,
): AppLocale | null {
  const change = draft.reviews.get(key);
  const isConfirm =
    change !== undefined &&
    !("kind" in change) &&
    !draft.texts.ro.has(key) &&
    !draft.texts.ru.has(key);
  if (!isConfirm) return null;
  const before = rowStatusInputOf(key, published, emptyDraftState(), catalogue);
  const effective = effectiveTextsOf(before);
  const flagged = LOCALES.find((locale) =>
    isFlaggedByOtherLanguage({
      locale,
      effective,
      reference: before.reference,
    }),
  );
  return flagged ?? LOCALES[0] ?? null;
}
