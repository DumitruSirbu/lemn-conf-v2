import { createElement, type ReactElement } from "react";

import {
  OrganizationPresentationProvider,
  type OrganizationPresentation,
} from "@/organization/organization-presentation";
import { routing } from "@/i18n/routing";

/** What the layout provides for an organization whose settings were read and say the deployment's shop phone is its own:
 *  the one that sees today's pages with the number, the link and the WhatsApp action. */
export const SHOP_PHONE_SHOWN: OrganizationPresentation = Object.freeze({
  offeredLocales: routing.locales,
  defaultLocale: routing.defaultLocale,
  isShopPhoneShown: true,
});

/** A settings row that says it is not: the same, with the phone hidden. Equal to what an unreadable row gets. */
export const SHOP_PHONE_HIDDEN: OrganizationPresentation = Object.freeze({
  ...SHOP_PHONE_SHOWN,
  isShopPhoneShown: false,
});

/** The element under a provider that shows the phone, as the layout provides it for such an organization. */
export function withShopPhone(element: ReactElement): ReactElement {
  return underPresentation(SHOP_PHONE_SHOWN, element);
}

export function underPresentation(
  value: OrganizationPresentation,
  element: ReactElement,
): ReactElement {
  return createElement(OrganizationPresentationProvider, {
    value,
    children: element,
  });
}
