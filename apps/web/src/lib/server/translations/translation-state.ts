import { routing, type AppLocale } from "@/i18n/routing";
import { isRecord } from "@/translations/is-record";
import { storedEntriesOf, type StoredText } from "@/translations/text-overlay";
import type {
  ConfirmMarker,
  DraftChanges,
  DraftReviewChange,
  DraftTextChange,
  ReviewReference,
} from "@/translations/text-status";

// **The two documents the store keeps, read into `Map`s and written back out**.
//
// A stored document is untrusted JSON: it is read through `Object.hasOwn` into a `Map` of validated entries (a malformed
// entry is skipped, never thrown on) and never assigned to under a stored name; a document is written with
// `Object.fromEntries`, which defines an own property even for `__proto__`. Pure: no store, no clock.

/** What the newest version holds: its texts per language, and its review references per key. `by` and `at` are the draft's. */
export interface PublishedState {
  readonly texts: Readonly<Record<AppLocale, ReadonlyMap<string, StoredText>>>;
  readonly reviews: ReadonlyMap<string, ReviewReference>;
}

/** The pending changes, per language and per key. */
export interface DraftState {
  readonly texts: Readonly<
    Record<AppLocale, ReadonlyMap<string, DraftTextChange>>
  >;
  readonly reviews: ReadonlyMap<string, DraftReviewChange>;
}

export function emptyDraftState(): DraftState {
  return {
    texts: { ro: new Map(), ru: new Map() },
    reviews: new Map(),
  };
}

export function publishedStateOf(
  textsDocument: unknown,
  reviewsDocument: unknown,
): PublishedState {
  return {
    texts: {
      ro: storedEntriesOf(textsDocument, "ro"),
      ru: storedEntriesOf(textsDocument, "ru"),
    },
    reviews: referencesOf(reviewsDocument),
  };
}

export function draftStateOf(changesDocument: unknown): DraftState {
  const texts = ownValueOf(changesDocument, "texts");
  return {
    texts: {
      ro: draftTextChangesOf(ownValueOf(texts, "ro")),
      ru: draftTextChangesOf(ownValueOf(texts, "ru")),
    },
    reviews: draftReviewChangesOf(ownValueOf(changesDocument, "reviews")),
  };
}

/** The draft as the store keeps it. */
export function draftDocumentOf(draft: DraftState): Record<string, unknown> {
  return {
    texts: {
      ro: Object.fromEntries(draft.texts.ro),
      ru: Object.fromEntries(draft.texts.ru),
    },
    reviews: Object.fromEntries(draft.reviews),
  };
}

/** The draft without its changes to keys `isKept` refuses (a key a deploy removed, a created row no longer active). */
export function draftOfKeys(
  draft: DraftState,
  isKept: (key: string) => boolean,
): DraftState {
  const kept = <Change>(changes: ReadonlyMap<string, Change>) =>
    new Map([...changes].filter(([key]) => isKept(key)));
  return {
    texts: { ro: kept(draft.texts.ro), ru: kept(draft.texts.ru) },
    reviews: kept(draft.reviews),
  };
}

export function isDraftEmpty(draft: DraftState): boolean {
  return (
    draft.texts.ro.size === 0 &&
    draft.texts.ru.size === 0 &&
    draft.reviews.size === 0
  );
}

/** The draft as the pure status code counts it (`countPublishableChanges`). */
export function draftChangesOf(draft: DraftState): DraftChanges {
  return {
    texts: {
      ro: Object.fromEntries(draft.texts.ro),
      ru: Object.fromEntries(draft.texts.ru),
    },
    reviews: Object.fromEntries(draft.reviews),
  };
}

export function cloneDraft(draft: DraftState): {
  readonly texts: Record<AppLocale, Map<string, DraftTextChange>>;
  readonly reviews: Map<string, DraftReviewChange>;
} {
  return {
    texts: { ro: new Map(draft.texts.ro), ru: new Map(draft.texts.ru) },
    reviews: new Map(draft.reviews),
  };
}

/**
 * The complete documents of the version a publish makes: the newest version's entries with the draft laid over them, a
 * `reset` or a `clear` removing its key. Each entry holds `{text, base}` and each reference `{ro, ru}` only: who and when
 * stay in the draft. A stale entry is carried as it is (R5): it renders the file text and shows „De revizuit".
 */
export function documentsAfterPublish(
  published: PublishedState,
  draft: DraftState,
): {
  readonly texts: Record<string, unknown>;
  readonly reviews: Record<string, unknown>;
} {
  const textsOf = (locale: AppLocale) => {
    const entries = new Map(published.texts[locale]);
    for (const [key, change] of draft.texts[locale]) {
      if (change.kind === "set") {
        entries.set(key, { text: change.text, base: change.base });
      } else {
        entries.delete(key);
      }
    }
    return Object.fromEntries(entries);
  };
  const references = new Map(published.reviews);
  for (const [key, change] of draft.reviews) {
    if ("kind" in change) {
      references.delete(key);
    } else {
      references.set(key, { ro: change.ro, ru: change.ru });
    }
  }
  return {
    texts: { ro: textsOf("ro"), ru: textsOf("ru") },
    reviews: Object.fromEntries(references),
  };
}

export function referencesEqual(
  first: ReviewReference | null,
  second: ReviewReference | null,
): boolean {
  if (first === null || second === null) return first === second;
  return first.ro === second.ro && first.ru === second.ru;
}

function referencesOf(document: unknown): ReadonlyMap<string, ReviewReference> {
  const references = new Map<string, ReviewReference>();
  if (!isRecord(document)) return references;
  for (const key of Object.keys(document)) {
    const reference = referenceOf(ownValueOf(document, key));
    if (reference !== undefined) references.set(key, reference);
  }
  return references;
}

function referenceOf(value: unknown): ReviewReference | undefined {
  const ro = textOrNullOf(value, "ro");
  const ru = textOrNullOf(value, "ru");
  return ro === undefined || ru === undefined ? undefined : { ro, ru };
}

function draftTextChangesOf(
  document: unknown,
): ReadonlyMap<string, DraftTextChange> {
  const changes = new Map<string, DraftTextChange>();
  if (!isRecord(document)) return changes;
  for (const key of Object.keys(document)) {
    const change = draftTextChangeOf(ownValueOf(document, key));
    if (change !== undefined) changes.set(key, change);
  }
  return changes;
}

function draftTextChangeOf(value: unknown): DraftTextChange | undefined {
  const by = ownValueOf(value, "by");
  const at = ownValueOf(value, "at");
  if (typeof by !== "string" || typeof at !== "string") return undefined;
  const kind = ownValueOf(value, "kind");
  if (kind === "reset") return { kind, by, at };
  const text = ownValueOf(value, "text");
  const base = ownValueOf(value, "base");
  const isBase = base === null || typeof base === "string";
  if (kind !== "set" || typeof text !== "string" || !isBase) return undefined;
  return { kind, text, base, by, at };
}

function draftReviewChangesOf(
  document: unknown,
): ReadonlyMap<string, DraftReviewChange> {
  const changes = new Map<string, DraftReviewChange>();
  if (!isRecord(document)) return changes;
  for (const key of Object.keys(document)) {
    const change = draftReviewChangeOf(ownValueOf(document, key));
    if (change !== undefined) changes.set(key, change);
  }
  return changes;
}

function draftReviewChangeOf(value: unknown): DraftReviewChange | undefined {
  const by = ownValueOf(value, "by");
  const at = ownValueOf(value, "at");
  if (typeof by !== "string" || typeof at !== "string") return undefined;
  if (ownValueOf(value, "kind") === "clear") return { kind: "clear", by, at };
  const reference = referenceOf(value);
  if (reference === undefined) return undefined;
  if (!Object.hasOwn(value as object, "confirm")) {
    return { ...reference, by, at };
  }
  const confirm = confirmMarkerOf(ownValueOf(value, "confirm"));
  return confirm === undefined ? undefined : { ...reference, by, at, confirm };
}

function confirmMarkerOf(value: unknown): ConfirmMarker | undefined {
  const locale = ownValueOf(value, "locale");
  const at = ownValueOf(value, "at");
  if (typeof at !== "string") return undefined;
  const isDeclared = routing.locales.some((declared) => declared === locale);
  return isDeclared ? { locale: locale as AppLocale, at } : undefined;
}

function textOrNullOf(
  container: unknown,
  name: string,
): string | null | undefined {
  const value = ownValueOf(container, name);
  return value === null || typeof value === "string" ? value : undefined;
}

function ownValueOf(container: unknown, name: string): unknown {
  if (!isRecord(container) || !Object.hasOwn(container, name)) return undefined;
  return container[name];
}
