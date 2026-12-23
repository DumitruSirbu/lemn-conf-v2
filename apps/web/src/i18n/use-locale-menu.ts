"use client";

import { useLocale } from "next-intl";
import { useMemo } from "react";

import { useOrganizationPresentation } from "@/organization/organization-presentation";

import { endonymOf } from "./locale-endonyms";
import { usePathname } from "./navigation";
import { routing, type AppLocale } from "./routing";

/** One language the top bar offers, named in its own language. */
export interface LocaleChoice {
  readonly locale: AppLocale;
  readonly endonym: string;
  readonly isCurrent: boolean;
}

/** Everything the locale menu draws, as a value. */
export interface LocaleMenuModel {
  /** The locale-free path of the page the customer is on (`/d/{id}`, the only route that renders this menu). Every
   *  choice points at it, so the menu changes language and not place. */
  readonly pathname: string;
  /** The locales the organization offers, in the order the platform declares them. */
  readonly choices: readonly LocaleChoice[];
  /** Where focus lands when the menu opens: the language the customer is already reading. */
  readonly currentIndex: number;
}

/**
 * The locale switcher's whole decision, as a value: a menu of every locale the organization offers (all of
 * `routing.locales` when its settings are unreadable), not a two-locale toggle. `locale-endonyms.ts`'s
 * `Record<AppLocale, string>` fails at build time for a locale with no endonym.
 * Switching changes the language and not the place: every choice's href is this page's own locale-free path, so
 * `/d/{id}` stays `/d/{id}` and a shared link survives the switch.
 */
export function useLocaleMenu(): LocaleMenuModel {
  const currentLocale = useLocale();
  const pathname = usePathname();
  const { offeredLocales } = useOrganizationPresentation();
  return useMemo(
    () => describeLocaleMenu(currentLocale, pathname, offeredLocales),
    [currentLocale, pathname, offeredLocales],
  );
}

/** The model without React around it — the offered list read straight through (`routing.locales` unless a caller says
 *  otherwise), so a locale added there is a menu item here and no component is edited. */
export function describeLocaleMenu(
  currentLocale: string,
  pathname: string,
  offeredLocales: readonly AppLocale[] = routing.locales,
): LocaleMenuModel {
  const choices = offeredLocales.map((locale) => ({
    locale,
    endonym: endonymOf(locale),
    isCurrent: locale === currentLocale,
  }));
  const currentIndex = choices.findIndex((choice) => choice.isCurrent);
  return { pathname, choices, currentIndex: Math.max(currentIndex, 0) };
}

/** Where focus sits in an open menu of `count` items. */
export interface MenuFocus {
  readonly index: number;
  readonly count: number;
}

/**
 * Where a key press moves focus inside the open menu, or `undefined` where the key is not a move. Arithmetic that
 * wraps at both ends, so the walk is the same at two locales and at six.
 */
export function focusIndexAfter(
  key: string,
  focus: MenuFocus,
): number | undefined {
  const lastIndex = focus.count - 1;
  switch (key) {
    case "ArrowDown":
      return focus.index === lastIndex ? 0 : focus.index + 1;
    case "ArrowUp":
      return focus.index === 0 ? lastIndex : focus.index - 1;
    case "Home":
      return 0;
    case "End":
      return lastIndex;
    default:
      return undefined;
  }
}
