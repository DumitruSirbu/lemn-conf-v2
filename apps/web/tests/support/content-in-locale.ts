import { createTranslator } from "next-intl";

import { resolveContent, type Content } from "../../src/i18n/content";
import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";

const CATALOGUE_OF = {
  ro: roMessages,
  // `Messages` is typed from the Romanian catalogue, whose literal strings the Russian one cannot match.
  ru: ruMessages as typeof roMessages,
} as const;

export type ContentLocale = keyof typeof CATALOGUE_OF;

/** The content a screen resolves in this locale, for a test that reads the same words in both. */
export function contentIn(locale: ContentLocale): Content {
  return resolveContent(
    createTranslator({ locale, messages: CATALOGUE_OF[locale] }),
  );
}
