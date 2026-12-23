import {
  FakeOrganizationDirectory,
  FakeOrganizationSettingsStore,
  FakeOrganizationSettingsTables,
  type OrganizationId,
  type OrganizationSettings,
} from "@lemnaria/persistence";

import {
  isUsableMailDisplayName,
  type UsableMailDisplayName,
} from "@/lib/server/mail/mail-identity";

import {
  ACME,
  ACME_HOST,
  BETA,
  BETA_HOST,
  IDN_HOST_STORED,
  LEMNARIA,
  SUSPENDED,
  SUSPENDED_HOST,
} from "../lib/server/organization/directory-for-tests";
import { settingsWithOwnAddress } from "./organization-own-settings";
import { replaceSettingsStore } from "./organization-settings-world";
import { useOrganizationDirectory } from "./request-world";

/** The name Lemnaria's own row carries, which its mail is written under (the fixture's `lemnaria` is its slug). */
export const LEMNARIA_DISPLAY_NAME = "Lemnaria";

function usableNameOf(name: string): UsableMailDisplayName {
  if (!isUsableMailDisplayName(name)) throw new Error("not a usable name");
  return name;
}

/**
 * What an account mail's readiness holds besides its sender, origin and organization, as Lemnaria's identity resolves
 * it: both platform languages, Romanian the default, and Lemnaria's name. For a test that makes a readiness by hand.
 */
export const LEMNARIA_READINESS_WORDING = {
  locales: { locales: ["ro", "ru"], defaultLocale: "ro" },
  displayName: usableNameOf(LEMNARIA_DISPLAY_NAME),
} as const;

/**
 * `directoryWithFallback`'s organizations and hosts as a mail path needs them (M23 W2b D4, D5): each of acme and beta
 * has a settings row and its host as the canonical one, so account mail has an origin to link to, and Lemnaria carries
 * the name its real row does. A test of the account flows on acme's or beta's host, or on the fallback, calls this in
 * its `beforeEach`; one that is about a missing row, host or name builds its own world instead.
 */
export function useMailReadyOrganizations(): void {
  useOrganizationDirectory(
    new FakeOrganizationDirectory({
      organizations: [
        { ...LEMNARIA, displayName: LEMNARIA_DISPLAY_NAME },
        ACME,
        BETA,
        SUSPENDED,
      ],
      domains: [
        { host: ACME_HOST, organizationId: ACME.id, isCanonical: true },
        { host: BETA_HOST, organizationId: BETA.id, isCanonical: true },
        { host: SUSPENDED_HOST, organizationId: SUSPENDED.id },
        { host: IDN_HOST_STORED, organizationId: BETA.id },
      ],
    }),
  );
  replaceSettingsRow(ACME.id, settingsWithOwnAddress());
  replaceSettingsRow(BETA.id, settingsWithOwnAddress());
}

/**
 * The row an organization has from now on, in place of any it had: `seedSettings` refuses a second row for an
 * organization, and a test that calls `useMailReadyOrganizations` again, or needs a row of its own, must not be refused.
 */
export function replaceSettingsRow(
  organization: OrganizationId,
  settings: OrganizationSettings,
): void {
  const tables = new FakeOrganizationSettingsTables();
  tables.seed(organization, settings);
  replaceSettingsStore(
    organization,
    new FakeOrganizationSettingsStore(organization, tables),
  );
}

/** The organization has no row from now on, as one signed up before `0057` would have none. */
export function removeSettingsRow(organization: OrganizationId): void {
  replaceSettingsStore(
    organization,
    new FakeOrganizationSettingsStore(
      organization,
      new FakeOrganizationSettingsTables(),
    ),
  );
}

/**
 * Lemnaria, acme and beta with their rows seeded, and each of acme's and beta's hosts mapped but not canonical: neither
 * has an origin of its own to link to (D4), and neither is Lemnaria, so neither takes the deployment's.
 */
export function useOrganizationsWithoutCanonicalHost(): void {
  useOrganizationDirectory(
    new FakeOrganizationDirectory({
      organizations: [
        { ...LEMNARIA, displayName: LEMNARIA_DISPLAY_NAME },
        ACME,
        BETA,
      ],
      domains: [
        { host: ACME_HOST, organizationId: ACME.id },
        { host: BETA_HOST, organizationId: BETA.id },
      ],
    }),
  );
  replaceSettingsRow(ACME.id, settingsWithOwnAddress());
  replaceSettingsRow(BETA.id, settingsWithOwnAddress());
}

/** Lemnaria and acme under `displayName`, with acme's host canonical and its row seeded, for a name the rule judges. */
export function useAcmeNamed(displayName: string): void {
  useOrganizationDirectory(
    new FakeOrganizationDirectory({
      organizations: [
        { ...LEMNARIA, displayName: LEMNARIA_DISPLAY_NAME },
        { ...ACME, displayName },
      ],
      domains: [
        { host: ACME_HOST, organizationId: ACME.id, isCanonical: true },
      ],
    }),
  );
  replaceSettingsRow(ACME.id, settingsWithOwnAddress());
}
