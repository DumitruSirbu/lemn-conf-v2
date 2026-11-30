// **The merge: published texts over the deploy's own files, and which of them are allowed to show.**
//
// Pure and client-safe. The files are the baseline and the database holds only what the panel changed, so every stored
// entry is judged against the running deploy's text for its key (M14 §4 rule 1, ADR 0188 R2):
//
//  - **inert**: the entry's text *is* the file text (a pull landed it). It renders the file text, which is the same words.
//  - **applies**: the entry was written over this very file text and passes admission again (a defence against a corrupt
//    row). It renders the entry.
//  - **stale**: anything else, a changed base or a removed key included. It renders the file text.
//
// **The merge iterates the deploy's keys and never the stored ones** (security read B2): a stored key can only ever
// *select* a deployed key, so a hostile document can neither add a key nor reach a prototype. The stored document is
// read through `Object.hasOwn` and nothing is ever assigned under a stored name.
import type { AppLocale } from "@/i18n/routing";

import {
  admitRawText,
  admitTextAgainstBase,
  flattenMessages,
} from "./text-admission";

/** A published text and the deployed text it was written against; `base` is `null` only for a Catalog row's Russian
 *  written over no text. */
export interface StoredText {
  readonly text: string;
  readonly base: string | null;
}

export type EntryState = "applies" | "inert" | "stale";

/** How an entry's text is read: a deployed message is ICU; a Catalog row's word is raw (ADR 0188 R6). */
export type TextReading = "icu" | "raw";

export interface MergeResult {
  /** The deploy's catalogue with every applying entry's text in place of the file text. */
  readonly messages: Readonly<Record<string, unknown>>;
  /** The state of the stored entry of every deployed key that has one, keyed by dotted path. An entry for a key the
   *  deploy no longer has is never read: it is `stale` by `classifyEntry`, and shows nowhere. */
  readonly stateByKey: ReadonlyMap<string, EntryState>;
}

/**
 * The state of one entry against the deploy's text for its key. `deployedText` is `null` for a Catalog row's Russian;
 * a deployed value that is not a string never applies.
 */
export function classifyEntry(input: {
  readonly locale: AppLocale;
  readonly deployedText: unknown;
  readonly entry: StoredText;
  readonly reading: TextReading;
}): EntryState {
  const { locale, deployedText, entry, reading } = input;
  if (deployedText !== null && typeof deployedText !== "string") return "stale";
  if (entry.text === deployedText) return "inert";
  if (entry.base !== deployedText) return "stale";
  const baseText = deployedText ?? "";
  const admission =
    reading === "raw"
      ? admitRawText({ text: entry.text, baseText })
      : admitTextAgainstBase({ locale, text: entry.text, baseText });
  return admission.ok ? "applies" : "stale";
}

/** The text a language shows for a key: the entry's where it applies, the deployed one otherwise (`null` for none). */
export function effectiveText(
  deployedText: string | null,
  entry: StoredText | null,
  state: EntryState | null,
): string | null {
  return entry !== null && state === "applies" ? entry.text : deployedText;
}

/**
 * `files` is one locale's deployed catalogue; `storedTexts` is the whole stored `texts` document, `{ro: {...}, ru:
 * {...}}`, read as untrusted JSON.
 */
export function mergeTexts(
  files: Readonly<Record<string, unknown>>,
  storedTexts: unknown,
  locale: AppLocale,
): MergeResult {
  const stored = storedEntriesOf(storedTexts, locale);
  const deployed = flattenMessages(files);
  const stateByKey = new Map<string, EntryState>();
  const appliedByKey = new Map<string, string>();

  for (const [key, deployedText] of deployed) {
    const entry = stored.get(key);
    if (entry === undefined) continue;
    const state = classifyEntry({
      locale,
      deployedText,
      entry,
      reading: "icu",
    });
    stateByKey.set(key, state);
    if (state === "applies") appliedByKey.set(key, entry.text);
  }

  return {
    messages: withAppliedTexts(files, appliedByKey),
    stateByKey,
  };
}

/** The stored entries of one locale, validated one by one into a `Map`: a malformed entry or a hostile name is skipped,
 *  never thrown on, and nothing is ever assigned to an object under a stored name. */
export function storedEntriesOf(
  storedTexts: unknown,
  locale: AppLocale,
): ReadonlyMap<string, StoredText> {
  const entries = new Map<string, StoredText>();
  const ofLocale = ownValueOf(storedTexts, locale);
  if (!isRecord(ofLocale)) return entries;
  for (const key of Object.keys(ofLocale)) {
    const entry = storedTextOf(ownValueOf(ofLocale, key));
    if (entry !== undefined) entries.set(key, entry);
  }
  return entries;
}

function storedTextOf(value: unknown): StoredText | undefined {
  if (!isRecord(value)) return undefined;
  const text = ownValueOf(value, "text");
  const base = ownValueOf(value, "base");
  if (typeof text !== "string") return undefined;
  if (base !== null && typeof base !== "string") return undefined;
  return { text, base };
}

function ownValueOf(container: unknown, name: string): unknown {
  if (!isRecord(container) || !Object.hasOwn(container, name)) return undefined;
  return container[name];
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A copy of the catalogue with some leaves replaced; every other leaf and every name is the file's own. */
function withAppliedTexts(
  files: Readonly<Record<string, unknown>>,
  appliedByKey: ReadonlyMap<string, string>,
  prefix = "",
): Readonly<Record<string, unknown>> {
  return Object.fromEntries(
    Object.entries(files).map(([name, value]) => {
      const path = prefix === "" ? name : `${prefix}.${name}`;
      if (isRecord(value))
        return [name, withAppliedTexts(value, appliedByKey, path)];
      return [name, appliedByKey.get(path) ?? value];
    }),
  );
}
