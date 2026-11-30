import ro from "@/messages/ro.json";
import ru from "@/messages/ru.json";

import type { AppLocale } from "@/i18n/routing";
import { DEPLOYED_KEYS, flattenMessages } from "@/translations/text-admission";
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
 * Whether a key may be written: a deployed key with a text in both files (the parity gate keeps the files complete, so
 * this is the deployed set). A Catalog row's key joins here when those rows do (M14 W6).
 */
export function isEditableKey(key: unknown): key is string {
  return (
    typeof key === "string" &&
    DEPLOYED_KEYS.has(key) &&
    deployedTextOf("ro", key) !== null &&
    deployedTextOf("ru", key) !== null
  );
}
