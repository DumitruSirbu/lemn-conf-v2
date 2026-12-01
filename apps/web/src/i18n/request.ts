import { hasLocale } from "next-intl";
import { getRequestConfig, type RequestConfig } from "next-intl/server";
import { notFound } from "next/navigation";
import { locale as getRootLocale } from "next/root-params";

import { loadEffectiveMessagesForRequest } from "@/lib/server/translations/effective-messages";

import {
  isPseudoLocaleEnabled,
  pseudoLocalizeCatalogue,
} from "./pseudo-locale";
import { routing } from "./routing";

export async function createI18nRequestConfig(
  explicitLocale: string | undefined,
): Promise<RequestConfig> {
  // An explicit locale belongs to calls such as `getTranslations({locale})`; otherwise the locale
  // is the validated root segment. Neither path silently substitutes Romanian for a bad boundary.
  const locale = explicitLocale ?? (await getRootLocale());
  if (!hasLocale(routing.locales, locale)) notFound();

  // The published texts over the deploy's files, or the files alone when the overlay cannot be had: a translation
  // failure never changes what a page's status is (`effective-messages.ts`).
  const messages = await loadEffectiveMessagesForRequest(locale);
  return {
    locale,
    // The length-stress catalogue is a transform over a real locale rather than a locale of its own,
    // so it changes what `/ro` and `/ru` say and nothing about where they are (`pseudo-locale.ts`).
    // It runs after the merge, so it stresses what a customer would read. `isPseudoLocaleEnabled` is
    // `false` in production with no opt-in, so this branch cannot be reached by a customer.
    messages: isPseudoLocaleEnabled(process.env)
      ? pseudoLocalizeCatalogue(messages)
      : messages,
  };
}

export default getRequestConfig(({ locale }) =>
  createI18nRequestConfig(locale),
);
