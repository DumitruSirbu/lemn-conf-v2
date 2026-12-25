import type { Organization } from "@lemnaria/persistence";
import { hasLocale } from "next-intl";
import { getRequestConfig, type RequestConfig } from "next-intl/server";
import { notFound } from "next/navigation";
import { locale as getRootLocale } from "next/root-params";

import type { AppLocale } from "@/i18n/routing";
import { resolveRequestOrganization } from "@/lib/server/organization/request-organization";
import {
  isDirectoryOutage,
  loadDeployedMessagesAfterDirectoryFailure,
  loadEffectiveMessagesForRequest,
  type DeployedMessages,
} from "@/lib/server/translations/effective-messages";
import { withoutSignUpNamespace } from "@/translations/text-admission";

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

  // This function serves shop hosts only: the sign-up words never reach a page of an organization.
  const messages = withoutSignUpNamespace(await messagesOfRequest(locale));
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
 * The published texts over the deploy's files, or the files alone when the directory cannot say which organization the
 * request's host names (ADR 0188 D3 step 4, ADR 0197 decision 6). Only an outage of the directory falls back
 * (`isDirectoryOutage`): an unmapped host (`notFound()`), a suspended organization, a row the directory cannot read
 * (`unexpected-answer`), a misconfigured host source and Next's own control flow (all rethrown as they are) end the
 * request as they would anywhere else. During an outage no organization is known, so no name can be used: the files'
 * own `brand` shows, as it does today.
 */
async function messagesOfRequest(locale: AppLocale): Promise<DeployedMessages> {
  let organization: Organization;
  try {
    organization = await resolveRequestOrganization();
  } catch (failure) {
    if (isDirectoryOutage(failure)) {
      return loadDeployedMessagesAfterDirectoryFailure(failure, locale);
    }
    throw failure;
  }
  return loadEffectiveMessagesForRequest(
    organization.id,
    locale,
    organization.displayName,
  );
}
