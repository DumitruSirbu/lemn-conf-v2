// **The published words of the created rows of the active book, laid into a merged catalogue** (M14 W6; ADR 0188 R6, N3).
//
// The files' merge (`mergeTexts`) iterates the deploy's keys. This one iterates the **active book's created rows** and
// never the stored keys, so a stored entry for a row the book no longer holds is read by nothing: it is inert, it throws
// nothing and it renders nothing. Each entry is judged against the row's authored Romanian, read raw:
//
//  - Romanian applies when it was written over the row's authored word and passes raw admission; an entry that equals
//    the authored word is inert; one written over another word (the row was renamed) is stale and renders the authored.
//  - Russian has no deployed text, so its base is `null`: it applies when it was written over no text.
//
// Only an entry that applies is injected, so a row with nothing published has no message and renders its authored word.
import type { AppLocale } from "@/i18n/routing";

import {
  authoredTextOf,
  CREATED_ROW_NAMESPACE,
  createdRowKeyOf,
  editableFieldsOf,
  type CreatedRow,
} from "./created-row-keys";
import {
  classifyEntry,
  storedEntriesOf,
  type EntryState,
  type StoredText,
} from "./text-overlay";

export interface CreatedRowMerge {
  /** `files` with an `createdRow` namespace added where some created row has a published text that applies. */
  readonly messages: Readonly<Record<string, unknown>>;
  /** The state of the stored entry of every key of an active created row that has one. */
  readonly stateByKey: ReadonlyMap<string, EntryState>;
}

/** The text a created row's field is written over: the authored word for Romanian, none for Russian. */
export function createdRowBaseOf(
  row: CreatedRow,
  field: "name" | "description",
  locale: AppLocale,
): string | null {
  return locale === "ro" ? authoredTextOf(row, field) : null;
}

export function mergeCreatedRowTexts(input: {
  readonly messages: Readonly<Record<string, unknown>>;
  readonly storedTexts: unknown;
  readonly locale: AppLocale;
  readonly rows: readonly CreatedRow[];
}): CreatedRowMerge {
  const { messages, storedTexts, locale, rows } = input;
  const stored = storedEntriesOf(storedTexts, locale);
  const stateByKey = new Map<string, EntryState>();
  const injected: [string, Record<string, string>][] = [];

  for (const row of rows) {
    const texts: Record<string, string> = {};
    for (const field of editableFieldsOf(row)) {
      const key = createdRowKeyOf(row.id, field);
      const entry = stored.get(key);
      if (entry === undefined) continue;
      const state = stateOf(
        entry,
        createdRowBaseOf(row, field, locale),
        locale,
      );
      stateByKey.set(key, state);
      if (state === "applies") texts[field] = entry.text;
    }
    if (Object.keys(texts).length > 0) injected.push([row.id, texts]);
  }

  if (injected.length === 0) return { messages, stateByKey };
  return {
    messages: {
      ...messages,
      [CREATED_ROW_NAMESPACE]: Object.fromEntries(injected),
    },
    stateByKey,
  };
}

function stateOf(
  entry: StoredText,
  deployedText: string | null,
  locale: AppLocale,
): EntryState {
  return classifyEntry({ locale, deployedText, entry, reading: "raw" });
}
