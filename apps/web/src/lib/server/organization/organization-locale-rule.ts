import { hasLocale } from "next-intl";
import createMiddleware from "next-intl/middleware";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import type { LocaleOffer } from "@/i18n/locale-offer";
import { routing, type AppLocale } from "@/i18n/routing";

// The proxy's language rule for one organization. It imports nothing but next-intl, Next and the routing table, so the
// proxy may import it statically: the proxy reaches no persistence code, store or message file that way.

const LOCALE_REDIRECT_STATUS = 307;

/** A path whose first segment is a platform locale the organization does not offer; `/api`, `/internal` and cron paths
 *  begin with none, so the rule never touches them. */
export function isLocaleNotOffered(
  pathname: string,
  offer: LocaleOffer,
): boolean {
  const [firstSegment] = pathname.split("/").filter(Boolean);
  return (
    hasLocale(routing.locales, firstSegment) &&
    !offer.locales.includes(firstSegment)
  );
}

/** The same path and query, in the default locale. The path is rebuilt from its segments, so its first is the default
 *  whatever slashes preceded it, and the redirect cannot meet itself. The query is the request's own, re-serialized by
 *  the framework. */
export function redirectToDefaultLocale(
  request: NextRequest,
  defaultLocale: AppLocale,
): NextResponse {
  const url = request.nextUrl.clone();
  const [, ...rest] = url.pathname.split("/").filter(Boolean);
  url.pathname = `/${[defaultLocale, ...rest].join("/")}`;
  return NextResponse.redirect(url, LOCALE_REDIRECT_STATUS);
}

const platformLocaleMiddleware = createMiddleware(routing);

/** One per distinct offer, which is a subset of the platform's locales and a default among them, so the map is as small
 *  as that. Holds code and no organization: one entry serves every organization that offers the same list. */
const localeMiddlewareByOffer = new Map<
  string,
  ReturnType<typeof createMiddleware>
>();

/**
 * Locale middleware for an offer, made on first use and kept. The platform's own list, and every request with no rule,
 * take the platform's middleware, which is what Lemnaria's row names. It runs only after the redirect above: narrowed
 * first, it would not know a dropped prefix for one (`/ro/plain` would become `/ru/ro/plain`).
 */
export function localeMiddlewareOf(offer: LocaleOffer | undefined) {
  if (offer === undefined || isPlatformOffer(offer)) {
    return platformLocaleMiddleware;
  }
  const key = `${offer.defaultLocale}:${offer.locales.join(",")}`;
  const kept = localeMiddlewareByOffer.get(key);
  if (kept !== undefined) return kept;
  const made = createMiddleware<readonly AppLocale[]>({
    ...routing,
    locales: offer.locales,
    defaultLocale: offer.defaultLocale,
  });
  localeMiddlewareByOffer.set(key, made);
  return made;
}

function isPlatformOffer({ locales, defaultLocale }: LocaleOffer): boolean {
  return (
    defaultLocale === routing.defaultLocale &&
    locales.length === routing.locales.length
  );
}
