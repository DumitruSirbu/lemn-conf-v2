import "server-only";

import type {
  OrganizationId,
  OrganizationSettings,
} from "@lemnaria/persistence";

import { localeOfferOf } from "@/i18n/locale-offer";
import { routing, type AppLocale } from "@/i18n/routing";
import { readOrganizationSettings } from "@/lib/server/organization/organization-settings-reader";
import { resolveRequestOrganizationOrOutage } from "@/lib/server/organization/require-organization-or-outage";
import type { OrganizationPresentation } from "@/organization/organization-presentation";

/** What a page or a handler learned of its organization's settings, and whether it learned it: only a reading that was
 *  read may refuse a locale, because settings that could not be read enforce nothing. */
export interface PresentationReading {
  readonly areSettingsRead: boolean;
  readonly presentation: OrganizationPresentation;
}

/** Every language the platform serves and no phone: what an organization whose settings cannot be read is shown. */
const UNREADABLE: PresentationReading = Object.freeze({
  areSettingsRead: false,
  presentation: Object.freeze({
    offeredLocales: routing.locales,
    defaultLocale: routing.defaultLocale,
    isShopPhoneShown: false,
  }),
});

/**
 * The presentation of the request's own organization, for a layout. A directory that cannot answer is an outage that
 * leaves the page its files' words (ADR 0188, dated note of 2026-12-23), so it reads as unreadable settings;
 * `notFound()`, a suspended organization, a misconfigured host source and a row the directory cannot read end the
 * request as they would anywhere else.
 */
export async function presentationOfRequest(): Promise<PresentationReading> {
  const organization = await resolveRequestOrganizationOrOutage();
  if (organization === undefined) return UNREADABLE;
  return presentationOfOrganization(organization.id);
}

/** For a handler that already holds the organization's id. Never throws: whatever the reader does, unreadable is the
 *  answer, so a settings fault cannot fail a page. */
export async function presentationOfOrganization(
  organization: OrganizationId,
): Promise<PresentationReading> {
  const reading = await readOrganizationSettings(organization);
  return reading.status === "read"
    ? presentationOfSettings(reading.settings)
    : UNREADABLE;
}

/** A locale the organization does not offer, and only when its settings were read. */
export function isLocaleRefused(
  reading: PresentationReading,
  locale: AppLocale,
): boolean {
  return (
    reading.areSettingsRead &&
    !reading.presentation.offeredLocales.includes(locale)
  );
}

/**
 * Exactly three fields, named one by one: the settings row is never spread into what a client receives. The offer is
 * checked here again, so whatever a shared slot holds, settings that are no offer enforce nothing.
 */
function presentationOfSettings(
  settings: OrganizationSettings,
): PresentationReading {
  const answer = localeOfferOf(settings);
  if ("refusal" in answer) return UNREADABLE;
  return {
    areSettingsRead: true,
    presentation: {
      offeredLocales: answer.offer.locales,
      defaultLocale: answer.offer.defaultLocale,
      isShopPhoneShown: settings.usesDeploymentShopPhone,
    },
  };
}
