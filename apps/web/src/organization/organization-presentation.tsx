"use client";

import { createContext, useContext, type ReactNode } from "react";

import { routing, type AppLocale } from "@/i18n/routing";

/**
 * What the client may know of the organization's settings, and all of it: the languages it offers, the one a visitor
 * is sent to, and whether the shop's phone is shown. The settings row has more (a notification address, a display
 * name), and none of that is in this type, so none of it can be handed to a client component by mistake.
 */
export interface OrganizationPresentation {
  /** In the platform's own order; never empty. */
  readonly offeredLocales: readonly AppLocale[];
  readonly defaultLocale: AppLocale;
  readonly isShopPhoneShown: boolean;
}

/**
 * What a component outside the provider, and a page whose settings could not be read, gets: every language the platform
 * serves and no phone. Spelled again on the server (`organization-presentation-of-request.ts`), which cannot take a
 * value from a client module; a test holds the two equal.
 */
const UNREADABLE_PRESENTATION: OrganizationPresentation = Object.freeze({
  offeredLocales: routing.locales,
  defaultLocale: routing.defaultLocale,
  isShopPhoneShown: false,
});

const PresentationContext = createContext<OrganizationPresentation>(
  UNREADABLE_PRESENTATION,
);

/** Provided once, by `[locale]/layout.tsx`, from what the server read for the request's organization. */
export function OrganizationPresentationProvider({
  value,
  children,
}: {
  readonly value: OrganizationPresentation;
  readonly children: ReactNode;
}) {
  return (
    <PresentationContext.Provider value={value}>
      {children}
    </PresentationContext.Provider>
  );
}

export function useOrganizationPresentation(): OrganizationPresentation {
  return useContext(PresentationContext);
}
