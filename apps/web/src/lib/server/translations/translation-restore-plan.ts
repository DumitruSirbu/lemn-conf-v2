import { routing, type AppLocale } from "@/i18n/routing";
import type { StoredText } from "@/translations/text-overlay";
import type {
  Authorship,
  DraftReviewChange,
  DraftTextChange,
} from "@/translations/text-status";

import type { KeyCatalogue } from "./translation-deployed";
import {
  publishedStateOf,
  referencesEqual,
  type DraftState,
  type PublishedState,
} from "./translation-state";

// **The draft that turns the newest version into an older one** (ADR 0188 R4): a `set` where the target has an
// entry the newest lacks or holds differently, a `reset` where the newest has one and the target none, and the same for the
// references (a `clear` for one the target lacks). Version 1, the empty document, puts every text back to the files.
// Pure. Two kinds of change are left out because they change nothing a person can see:
//  - a key the catalogue no longer holds (a deploy removed it, or its created row is no longer active);
//  - a change between "no entry" and an entry that says what the file says (an inert entry), in either direction.
// A kept entry still says the file's words, so it renders them and shows no badge, which is what the removed change
// would have produced; the version history is where a person sees what was stored.

const LOCALES: readonly AppLocale[] = routing.locales;

export interface RestorePlanInput {
  readonly newest: PublishedState;
  readonly target: { readonly texts: unknown; readonly reviews: unknown };
  readonly catalogue: KeyCatalogue;
  readonly authorship: Authorship;
}

export function changesTurning(input: RestorePlanInput): DraftState {
  const wanted = publishedStateOf(input.target.texts, input.target.reviews);
  const texts = Object.fromEntries(
    LOCALES.map((locale) => [
      locale,
      textChangesTurning({ ...input, locale, wanted: wanted.texts[locale] }),
    ]),
  ) as Record<AppLocale, ReadonlyMap<string, DraftTextChange>>;
  return {
    texts,
    reviews: reviewChangesTurning(input, wanted.reviews),
  };
}

function textChangesTurning(
  input: RestorePlanInput & {
    readonly locale: AppLocale;
    readonly wanted: ReadonlyMap<string, StoredText>;
  },
): ReadonlyMap<string, DraftTextChange> {
  const { newest, catalogue, authorship, locale, wanted } = input;
  const held = newest.texts[locale];
  const changes = new Map<string, DraftTextChange>();
  const keys = new Set([...held.keys(), ...wanted.keys()]);
  for (const key of keys) {
    if (!catalogue.isEditableKey(key)) continue;
    const before = held.get(key);
    const after = wanted.get(key);
    const fileText = catalogue.baseTextOf(locale, key);
    if (isSameEntry(before, after)) continue;
    if (rendersTheFile(before, fileText) && rendersTheFile(after, fileText)) {
      continue;
    }
    changes.set(
      key,
      after === undefined
        ? { kind: "reset", ...authorship }
        : { kind: "set", text: after.text, base: after.base, ...authorship },
    );
  }
  return changes;
}

function isSameEntry(
  first: StoredText | undefined,
  second: StoredText | undefined,
): boolean {
  if (first === undefined || second === undefined) return first === second;
  return first.text === second.text && first.base === second.base;
}

/** An absent entry and an inert one both show the file's text, and neither can be flagged. */
function rendersTheFile(
  entry: StoredText | undefined,
  fileText: string | null,
): boolean {
  return entry === undefined || entry.text === fileText;
}

function reviewChangesTurning(
  input: RestorePlanInput,
  wanted: PublishedState["reviews"],
): ReadonlyMap<string, DraftReviewChange> {
  const { newest, catalogue, authorship } = input;
  const changes = new Map<string, DraftReviewChange>();
  const keys = new Set([...newest.reviews.keys(), ...wanted.keys()]);
  for (const key of keys) {
    if (!catalogue.isEditableKey(key)) continue;
    const reference = wanted.get(key) ?? null;
    if (referencesEqual(newest.reviews.get(key) ?? null, reference)) continue;
    changes.set(
      key,
      reference === null
        ? { kind: "clear", ...authorship }
        : { ro: reference.ro, ru: reference.ru, ...authorship },
    );
  }
  return changes;
}
