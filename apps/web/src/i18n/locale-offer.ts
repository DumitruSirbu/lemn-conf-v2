import { routing, type AppLocale } from "@/i18n/routing";

/** The languages an organization offers and the one its visitors are sent to, both among the platform's own. */
export interface LocaleOffer {
  /** In the platform's own order; never empty. */
  readonly locales: readonly AppLocale[];
  /** One of `locales`. */
  readonly defaultLocale: AppLocale;
}

/** Why settings name no offer a visitor could be served from. */
export type LocaleOfferRefusal =
  | "no-platform-locale"
  | "default-outside-platform";

export type LocaleOfferAnswer =
  | { readonly offer: LocaleOffer }
  | { readonly refusal: LocaleOfferRefusal };

/**
 * What an offer is, spelled once. The stored languages the platform does not serve are dropped and the rest are put in
 * the platform's order; a row left with no language, or whose default was one of those dropped, is no offer. A default
 * outside the offered languages is refused because a redirect to it would be sent back by the next request, in a loop.
 * Pure, so that the reader, the proxy and the pages each check what they were handed and answer a failure their own
 * way.
 */
export function localeOfferOf(settings: {
  readonly locales: readonly string[];
  readonly defaultLocale: string;
}): LocaleOfferAnswer {
  const locales = routing.locales.filter((locale) =>
    settings.locales.includes(locale),
  );
  const { defaultLocale } = settings;
  if (locales.length === 0) return { refusal: "no-platform-locale" };
  if (!isAmong(locales, defaultLocale)) {
    return { refusal: "default-outside-platform" };
  }
  return { offer: { locales, defaultLocale } };
}

function isAmong(
  locales: readonly AppLocale[],
  candidate: string,
): candidate is AppLocale {
  return (locales as readonly string[]).includes(candidate);
}

/** The organization's other languages: those it offers, and no language it does not. */
export function otherLocalesThan(
  locale: AppLocale,
  offeredLocales: readonly AppLocale[],
): readonly AppLocale[] {
  return offeredLocales.filter((candidate) => candidate !== locale);
}
