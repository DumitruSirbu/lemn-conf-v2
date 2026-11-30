import ro from "@/messages/ro.json";
import ru from "@/messages/ru.json";

import type { AppLocale } from "@/i18n/routing";
import {
  createdRowKeyOf,
  editableFieldsOf,
  parseCreatedRowKey,
  type CreatedRow,
  type CreatedRowField,
} from "@/translations/created-row-keys";
import { createdRowBaseOf } from "@/translations/created-row-overlay";
import { DEPLOYED_KEYS, flattenMessages } from "@/translations/text-admission";
import type { TextReading } from "@/translations/text-overlay";
import type { TextsByLocale } from "@/translations/text-status";

import type { DeployedMessages } from "./effective-messages";

// What the running deploy says for each key: the files' own leaves, flattened once. Every panel rule is judged against
// these (M14 section 4, *F*), so this is the one place that reads the two catalogues for the panel.

const LEAVES_BY_LOCALE: Readonly<
  Record<AppLocale, ReadonlyMap<string, unknown>>
> = {
  ro: flattenMessages(ro),
  ru: flattenMessages(ru),
};

/** The deploy's keys in the Romanian file's order: the only keys the panel lists and the only keys a text may be stored under. */
export const DEPLOYED_KEY_LIST: readonly string[] = [...DEPLOYED_KEYS];

// The type of every message is derived from the Romanian source literals (`global.d.ts`); the parity gate keeps the
// Russian file's shape equal.
const CATALOGUES_BY_LOCALE: Readonly<Record<AppLocale, DeployedMessages>> = {
  ro,
  ru: ru as DeployedMessages,
};

/** The deploy's own catalogue of a language, the baseline every merge starts from. */
export function deployedCatalogueOf(locale: AppLocale): DeployedMessages {
  return CATALOGUES_BY_LOCALE[locale];
}

/** The file text of a key in a language; `null` for none (a key the file lacks, or a leaf that is not a string). */
export function deployedTextOf(locale: AppLocale, key: string): string | null {
  const leaf = LEAVES_BY_LOCALE[locale].get(key);
  return typeof leaf === "string" ? leaf : null;
}

export function deployedTextsOf(key: string): TextsByLocale {
  return { ro: deployedTextOf("ro", key), ru: deployedTextOf("ru", key) };
}

/**
 * Whether a key is a deployed key with a text in both files (the parity gate keeps the files complete, so this is the
 * deployed set). A Catalog row's key is judged by `KeyCatalogue.isEditableKey`, which needs the active book.
 */
export function isEditableKey(key: unknown): key is string {
  return (
    typeof key === "string" &&
    DEPLOYED_KEYS.has(key) &&
    deployedTextOf("ro", key) !== null &&
    deployedTextOf("ru", key) !== null
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The keys of the active book's created rows join the deploy's (M14 W6)

/**
 * Every key the panel may list and write for one request: the deploy's, and the created rows of the **active** book
 * (ADR 0188 R6, security read N3). A created row's text is read raw; its Romanian is based on the row's authored word and
 * its Russian on none.
 */
export interface KeyCatalogue {
  readonly createdRows: readonly CreatedRow[];
  isEditableKey(key: unknown): key is string;
  /** *F* of a key in a language: the file's text, a created row's authored word, or `null` for none. */
  baseTextOf(locale: AppLocale, key: string): string | null;
  baseTextsOf(key: string): TextsByLocale;
  readingOf(key: string): TextReading;
}

export function keyCatalogueOf(
  createdRows: readonly CreatedRow[],
): KeyCatalogue {
  const fields = createdFieldsOf(createdRows);
  const baseTextOf = (locale: AppLocale, key: string): string | null => {
    const created = fields.get(key);
    if (created === undefined) return deployedTextOf(locale, key);
    return createdRowBaseOf(created.row, created.field, locale);
  };
  return {
    createdRows,
    isEditableKey: (key): key is string =>
      isEditableKey(key) || (typeof key === "string" && fields.has(key)),
    baseTextOf,
    baseTextsOf: (key) => ({
      ro: baseTextOf("ro", key),
      ru: baseTextOf("ru", key),
    }),
    // Raw for every key of the namespace, a deleted row's included: its entry is never read as ICU.
    readingOf: (key) => (parseCreatedRowKey(key) === undefined ? "icu" : "raw"),
  };
}

/** The catalogue of a deploy with no created row. */
export const DEPLOYED_ONLY_CATALOGUE: KeyCatalogue = keyCatalogueOf([]);

function createdFieldsOf(
  rows: readonly CreatedRow[],
): ReadonlyMap<string, { row: CreatedRow; field: CreatedRowField }> {
  return new Map(
    rows.flatMap((row) =>
      editableFieldsOf(row).map(
        (field) => [createdRowKeyOf(row.id, field), { row, field }] as const,
      ),
    ),
  );
}
