import "server-only";

import type {
  OrganizationId,
  OrganizationSettings,
} from "@lemnaria/persistence";
import { hasLocale } from "next-intl";

import { routing, type AppLocale } from "@/i18n/routing";
import { readOrganizationSettings } from "@/lib/server/organization/organization-settings-reader";
import type { SettingsReading } from "@/lib/server/organization/organization-settings-reader";
import { resolveRequestOrganization } from "@/lib/server/organization/request-organization";
import { isDirectoryOutage } from "@/lib/server/translations/effective-messages";
import type { OrganizationPresentation } from "@/organization/organization-presentation";

/** What a page or a handler learned of its organization's settings, and whether it learned it: only a reading that was
 *  read may refuse a locale, because settings that could not be read enforce nothing (D4). */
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
 * leaves the page its files' words (ADR 0188 R2), so it reads as unreadable settings; `notFound()`, a suspended
 * organization, a misconfigured host source and a row the directory cannot read end the request as they would anywhere
 * else.
 */
export async function presentationOfRequest(): Promise<PresentationReading> {
  const organization = await organizationOrUndefinedInOutage();
  if (organization === undefined) return UNREADABLE;
  return presentationOfOrganization(organization);
}

/** For a handler that already holds the organization's id. Never throws: whatever the reader does, unreadable is the
 *  answer, so a settings fault cannot fail a page. */
export async function presentationOfOrganization(
  organization: OrganizationId,
): Promise<PresentationReading> {
  const reading = await settingsReadingOf(organization);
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

async function organizationOrUndefinedInOutage(): Promise<
  OrganizationId | undefined
> {
  try {
    return (await resolveRequestOrganization()).id;
  } catch (failure) {
    if (isDirectoryOutage(failure)) return undefined;
    throw failure;
  }
}

/** The reader promises never to reject; a slot holding what it did not write can still make it throw before it returns
 *  a promise, which is the one thing it does not promise. */
async function settingsReadingOf(
  organization: OrganizationId,
): Promise<SettingsReading> {
  try {
    return await readOrganizationSettings(organization);
  } catch {
    return { status: "unreadable" };
  }
}

/**
 * Exactly three fields, named one by one: the settings row is never spread into what a client receives. The list is
 * re-read against the platform's, so whatever a shared slot holds, a default that is not offered, which a visitor could
 * be sent round in circles by, is no presentation at all.
 */
function presentationOfSettings(
  settings: OrganizationSettings,
): PresentationReading {
  const offeredLocales = routing.locales.filter((locale) =>
    settings.locales.includes(locale),
  );
  const { defaultLocale } = settings;
  if (!hasLocale(offeredLocales, defaultLocale)) return UNREADABLE;
  return {
    areSettingsRead: true,
    presentation: {
      offeredLocales,
      defaultLocale,
      isShopPhoneShown: settings.usesDeploymentShopPhone,
    },
  };
}
