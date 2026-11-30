// **Status is derived, never stored** (ADR 0188 R1, R3; M14 §4 rules 2–11).
//
// A row is in none, one or two of four states: Nepublicat (the draft holds a change for it), De revizuit (a developer
// changed the file text under an edit, or the other language of the key changed and this one did not), Lipsă (no text)
// — and "no badge", which means the row is what the live site shows. Nothing here is stored: the functions take the
// stored texts and the stored review references and answer. Pure and client-safe; it hashes nothing, because it compares
// the texts themselves.
import type { AppLocale } from "@/i18n/routing";

import { routing } from "@/i18n/routing";

import {
  classifyEntry,
  effectiveText,
  type EntryState,
  type StoredText,
  type TextReading,
} from "./text-overlay";

const LOCALES: readonly AppLocale[] = routing.locales;

/** A text per language; `null` is "no text" (Lipsă). */
export type TextsByLocale = Readonly<Record<AppLocale, string | null>>;

/** The two texts last known to agree, per key (§3's `reviews`). */
export type ReviewReference = TextsByLocale;

/** What a draft change did to a key's effective text, or that the administrator marked the other language's text valid. */
export type ReviewChange =
  /** A `set`, `reset` or `keep` that leaves `locale` showing `textAfter`. They all behave as the edit they amount to. */
  | {
      readonly kind: "edit";
      readonly locale: AppLocale;
      readonly textAfter: string | null;
    }
  /** Q-A's „Textul rămâne valabil": the two texts now are accepted as agreeing. */
  | { readonly kind: "confirm" };

export interface ReviewState {
  /** *E(L)* before the change. */
  readonly effective: TextsByLocale;
  /** *V(K)* before the change, `null` when absent. */
  readonly reference: ReviewReference | null;
}

/**
 * The reference rule (§4 rule 5): the new *V(K)* after a change to key *K*. The reference changes only through a draft
 * change to *K*, which is why a flag never appears or clears without one.
 */
export function applyReviewRule(
  before: ReviewState,
  change: ReviewChange,
): ReviewReference | null {
  if (change.kind === "confirm") {
    return before.reference === null ? null : before.effective;
  }
  const { locale: changed, textAfter } = change;
  const other = otherLocaleOf(changed);
  const textBefore = before.effective[changed];
  if (textAfter === textBefore) return before.reference;
  if (before.effective[other] === null) return before.reference;
  const after: TextsByLocale = { ...before.effective, [changed]: textAfter };
  if (textBefore === null) return after;
  if (before.reference === null) return before.effective;
  return before.effective[other] === before.reference[other]
    ? before.reference
    : after;
}

function otherLocaleOf(locale: AppLocale): AppLocale {
  const other = LOCALES.find((candidate) => candidate !== locale);
  if (other === undefined) throw new Error(`no other language than ${locale}`);
  return other;
}

/**
 * Whether the other language's change has left this one unreviewed (§4 rule 4): a pure function of the two effective
 * texts and the stored reference. When neither text equals its reference both are flagged, and the state is reachable
 * with no action on the key (a release changed a file; a restore), so a flag never vanishes silently.
 */
export function isFlaggedByOtherLanguage(input: {
  readonly locale: AppLocale;
  readonly effective: TextsByLocale;
  readonly reference: ReviewReference | null;
}): boolean {
  const { locale, effective, reference } = input;
  if (reference === null || effective[locale] === null) return false;
  const other = otherLocaleOf(locale);
  // The four rows of §4 rule 4 collapse to one question about the *other* language: this one is flagged exactly when the
  // other no longer shows what the reference recorded. (This one changing too flags both; this one changing alone flags
  // the other, whose own row asks the same question about this one.)
  return effective[other] !== reference[other];
}

export type ReviewReason = "file" | "other-language";

/** The badges one language of one row carries; a row may carry several (Nepublicat with De revizuit). */
export interface RowBadges {
  readonly isUnpublished: boolean;
  readonly reviewReasons: readonly ReviewReason[];
  readonly isMissing: boolean;
}

/** One key, both languages, after the draft: the inputs of every badge. *T* and *V* are the entry and the reference
 *  with the draft laid over the published ones. */
export interface RowStatusInput {
  /** *F* per language; `null` for a Catalog row's Russian. */
  readonly deployed: TextsByLocale;
  /** *T* per language; `null` for no entry. */
  readonly entries: Readonly<Record<AppLocale, StoredText | null>>;
  readonly reading: TextReading;
  /** *V(K)* after the draft. */
  readonly reference: ReviewReference | null;
  /** Whether the draft holds a text change for the language. */
  readonly hasDraftTextChange: Readonly<Record<AppLocale, boolean>>;
  /** The language on whose row a draft `confirm` for this key shows (the flagged language), or `null`. */
  readonly confirmedLocale: AppLocale | null;
}

export function entryStatesOf(
  input: RowStatusInput,
): Readonly<Record<AppLocale, EntryState | null>> {
  const stateOf = (locale: AppLocale): EntryState | null => {
    const entry = input.entries[locale];
    if (entry === null) return null;
    return classifyEntry({
      locale,
      deployedText: input.deployed[locale],
      entry,
      reading: input.reading,
    });
  };
  return { ro: stateOf("ro"), ru: stateOf("ru") };
}

/** *E(L)* per language: the entry's text where it applies, the file's otherwise. */
export function effectiveTextsOf(input: RowStatusInput): TextsByLocale {
  const states = entryStatesOf(input);
  const effectiveOf = (locale: AppLocale): string | null =>
    effectiveText(
      input.deployed[locale],
      input.entries[locale],
      states[locale],
    );
  return { ro: effectiveOf("ro"), ru: effectiveOf("ru") };
}

/** The badges of one language of one key (§4 rules 2, 3, 4, 6, 7). */
export function deriveRowStatus(
  input: RowStatusInput,
  locale: AppLocale,
): RowBadges {
  const effective = effectiveTextsOf(input);
  const isMissing = effective[locale] === null;
  return {
    isUnpublished:
      input.hasDraftTextChange[locale] || input.confirmedLocale === locale,
    reviewReasons: isMissing ? [] : reviewReasonsOf(input, locale, effective),
    isMissing,
  };
}

function reviewReasonsOf(
  input: RowStatusInput,
  locale: AppLocale,
  effective: TextsByLocale,
): readonly ReviewReason[] {
  const reasons: ReviewReason[] = [];
  if (entryStatesOf(input)[locale] === "stale") reasons.push("file");
  if (
    isFlaggedByOtherLanguage({ locale, effective, reference: input.reference })
  ) {
    reasons.push("other-language");
  }
  return reasons;
}

/** An e-mail row is several keys: its badges are the union of theirs (§4 rule 7). */
export function unionOfBadges(badges: readonly RowBadges[]): RowBadges {
  const reasons = new Set(badges.flatMap((badge) => badge.reviewReasons));
  return {
    isUnpublished: badges.some((badge) => badge.isUnpublished),
    reviewReasons: [...reasons],
    isMissing: badges.some((badge) => badge.isMissing),
  };
}

/** The status filter's counts: rows carrying each badge; „Toate" counts every row (§4 rule 7). */
export function badgeCountsOf(rows: readonly RowBadges[]): {
  readonly all: number;
  readonly unpublished: number;
  readonly review: number;
  readonly missing: number;
} {
  return {
    all: rows.length,
    unpublished: rows.filter((row) => row.isUnpublished).length,
    review: rows.filter((row) => row.reviewReasons.length > 0).length,
    missing: rows.filter((row) => row.isMissing).length,
  };
}

/** Whether a `set` repeats the published entry exactly: such a change is removed from the draft, so „Publică (N)" never
 *  counts a no-op (§4 rule 2). */
export function isNoOpSet(
  published: StoredText | null,
  change: StoredText,
): boolean {
  return (
    published !== null &&
    published.text === change.text &&
    published.base === change.base
  );
}

/** A draft change to one language of one key. */
export type DraftTextChange =
  | {
      readonly kind: "set";
      readonly text: string;
      readonly base: string | null;
      readonly by: string;
      readonly at: string;
    }
  | { readonly kind: "reset"; readonly by: string; readonly at: string };

/** A draft change to a key's review reference: the two texts to keep, or its removal. */
export type DraftReviewChange =
  | (ReviewReference & { readonly by: string; readonly at: string })
  | { readonly kind: "clear"; readonly by: string; readonly at: string };

/** The draft's pending changes (§3). */
export interface DraftChanges {
  readonly texts: Readonly<
    Partial<Record<AppLocale, Readonly<Record<string, DraftTextChange>>>>
  >;
  readonly reviews: Readonly<Record<string, DraftReviewChange>>;
}

/**
 * „Publică (N)": one per (language, key) text change, plus one per `confirm`. A reference written as a side effect of a
 * text change is not counted, and neither is a `clear`. A reference written for a key with no text change in either
 * language is a confirm (a reference changes only through a draft change to its key).
 */
export function countPublishableChanges(changes: DraftChanges): number {
  const keysWithTextChange = new Set<string>();
  let count = 0;
  for (const locale of LOCALES) {
    for (const key of Object.keys(changes.texts[locale] ?? {})) {
      keysWithTextChange.add(key);
      count += 1;
    }
  }
  for (const [key, change] of Object.entries(changes.reviews)) {
    if (!("kind" in change) && !keysWithTextChange.has(key)) count += 1;
  }
  return count;
}

/** Who and when, for every change a restore writes into the draft. */
export interface Authorship {
  readonly by: string;
  readonly at: string;
}

/**
 * Rule 11: the draft that puts every text back to the files. Restoring version 1 (the empty document) turns the
 * published `texts` and `reviews` into a `reset` for every published entry and a `clear` for every reference.
 */
export function changesRestoringTheFiles(
  published: { readonly texts: unknown; readonly reviews: unknown },
  authorship: Authorship,
): DraftChanges {
  const texts: Partial<Record<AppLocale, Record<string, DraftTextChange>>> = {};
  for (const locale of LOCALES) {
    const ofLocale = ownRecordOf(published.texts, locale);
    texts[locale] = Object.fromEntries(
      Object.keys(ofLocale).map((key) => [
        key,
        { kind: "reset", ...authorship } as const,
      ]),
    );
  }
  const reviews = Object.fromEntries(
    Object.keys(asRecord(published.reviews)).map((key) => [
      key,
      { kind: "clear", ...authorship } as const,
    ]),
  );
  return { texts, reviews };
}

function ownRecordOf(
  container: unknown,
  name: string,
): Readonly<Record<string, unknown>> {
  const record = asRecord(container);
  return Object.hasOwn(record, name) ? asRecord(record[name]) : {};
}

function asRecord(value: unknown): Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Readonly<Record<string, unknown>>)
    : {};
}
