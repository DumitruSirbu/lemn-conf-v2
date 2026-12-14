import { hasLocale } from "next-intl";
import { getRequestConfig, type RequestConfig } from "next-intl/server";
import { notFound, unstable_rethrow } from "next/navigation";
import { locale as getRootLocale } from "next/root-params";

import type { AppLocale } from "@/i18n/routing";
import {
  HostSourceMisconfiguredError,
  resolveRequestOrganization,
} from "@/lib/server/organization/request-organization";
import {
  loadDeployedMessages,
  loadEffectiveMessagesForRequest,
  type DeployedMessages,
} from "@/lib/server/translations/effective-messages";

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

  const messages = await messagesOfRequest(locale);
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

/**
 * The published texts over the deploy's files, or the files alone when the overlay cannot be had: a translation failure
 * never changes what a page's status is (`effective-messages.ts`). The overlay is the one of the organization the
 * request's host names, resolved here once (ADR 0197 decision 6). A directory that cannot answer is such a failure, so
 * the files are served under no organization; an unmapped host (`notFound()`) and a misconfigured host source still end
 * the request as they would anywhere else.
 */
async function messagesOfRequest(locale: AppLocale): Promise<DeployedMessages> {
  try {
    const { id: organization } = await resolveRequestOrganization();
    return await loadEffectiveMessagesForRequest(organization, locale);
  } catch (failure) {
    unstable_rethrow(failure);
    if (failure instanceof HostSourceMisconfiguredError) throw failure;
    return loadDeployedMessages(locale);
  }
}
