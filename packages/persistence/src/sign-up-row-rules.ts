import {
  ORGANIZATION_DISPLAY_NAME_MAX_LENGTH,
  ORGANIZATION_DISPLAY_NAME_MIN_LENGTH,
} from "@lemnaria/configurator-domain";

import { isMintedId } from "./dashboard-store-shapes.js";
import type { NewSignUp } from "./provisioning-sign-up-store.js";

/**
 * What a sign-up row must be for the batch to turn it into an organization, written once. The batch copies the row's
 * values into `organizations`, `accounts` and `organization_settings`, and each of those tables refuses what its own
 * checks refuse; a row that breaks one would be held, mailed, and then abort the batch at every attempt until its day
 * ends. So the sign-up table must refuse the same rows when they are held, and a fake of the table must too.
 *
 * Each rule names the check it is taken from, and its figures are exported so that a test reads the same check from the
 * migrations' text and compares: a check that changes turns that test red (`sign-up-row-rules.test.ts`). The password
 * hash is not here: `accounts_password_hash_is_phc` would refuse a hash that is not a PHC string, but the fakes' fixtures
 * hold sentinels that are not one, so that check is owed to the table's own migration and the Neon store.
 */

export interface ValueRange {
  readonly least: number;
  readonly most: number;
}

/** `organizations_slug_is_a_dns_label`. */
export const SLUG_PATTERN = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
/** `organizations_display_name_length` and `organization_settings_display_name_length`, in characters. */
export const DISPLAY_NAME_LENGTH: ValueRange = {
  least: ORGANIZATION_DISPLAY_NAME_MIN_LENGTH,
  most: ORGANIZATION_DISPLAY_NAME_MAX_LENGTH,
};
/** Half of a surrogate pair: PostgreSQL cannot store one, so no name that holds one reaches a table. */
const LONE_SURROGATE = /\p{Cs}/u;
/** `accounts_email_length`, `accounts_email_normal_form_length` and `organization_settings_notification_address_length`. */
export const ADDRESS_LENGTH: ValueRange = { least: 3, most: 254 };
/** `accounts_locale_shape`. */
export const LOCALE_PATTERN = /^[a-z]{2}(-[a-z]{2})?$/;
/** `accounts_privacy_notice_version_shape`. */
export const CONSENT_VERSION_PATTERN = /^[a-z0-9.-]{1,32}$/;
/** `organization_settings_locales_shape`: how many languages. */
export const LOCALE_COUNT: ValueRange = { least: 1, most: 8 };
/** `organization_settings_locales_shape`: the languages joined by commas. */
export const LOCALES_JOINED_PATTERN = /^[a-z]{2}(,[a-z]{2})*$/;

export interface SignUpRowRule {
  /** The check of the target table this rule is taken from (or, for the id, the shape the process mints). */
  readonly source: string;
  readonly isMetBy: (row: NewSignUp) => boolean;
}

const ID_RULE = "the id the process mints: 21 URL-safe characters";

function charactersIn(text: string): number {
  return Array.from(text).length;
}

function isWithin(range: ValueRange, count: number): boolean {
  return count >= range.least && count <= range.most;
}

function joinedLocalesOf(row: NewSignUp): string {
  return row.locales.join(",");
}

export const SIGN_UP_ROW_RULES: readonly SignUpRowRule[] = [
  { source: ID_RULE, isMetBy: ({ id }) => isMintedId(id) },
  {
    source: "organizations_slug_is_a_dns_label",
    isMetBy: ({ slug }) => SLUG_PATTERN.test(slug),
  },
  {
    source: "organizations_display_name_length",
    isMetBy: ({ displayName }) =>
      isWithin(DISPLAY_NAME_LENGTH, charactersIn(displayName)) &&
      !LONE_SURROGATE.test(displayName),
  },
  {
    source: "organization_settings_display_name_length",
    isMetBy: ({ displayName }) =>
      isWithin(DISPLAY_NAME_LENGTH, charactersIn(displayName)) &&
      !LONE_SURROGATE.test(displayName),
  },
  {
    source: "accounts_email_length",
    isMetBy: ({ email }) => isWithin(ADDRESS_LENGTH, charactersIn(email)),
  },
  {
    source: "accounts_email_normal_form_length",
    isMetBy: ({ emailNormalForm }) =>
      isWithin(ADDRESS_LENGTH, charactersIn(emailNormalForm)),
  },
  {
    source: "organization_settings_notification_address_length",
    isMetBy: ({ email }) => isWithin(ADDRESS_LENGTH, charactersIn(email)),
  },
  {
    source: "accounts_locale_shape",
    isMetBy: ({ defaultLocale }) => LOCALE_PATTERN.test(defaultLocale),
  },
  {
    source: "accounts_privacy_notice_version_shape",
    isMetBy: ({ consentVersion }) =>
      CONSENT_VERSION_PATTERN.test(consentVersion),
  },
  {
    source: "organization_settings_locales_shape",
    isMetBy: (row) =>
      isWithin(LOCALE_COUNT, row.locales.length) &&
      LOCALES_JOINED_PATTERN.test(joinedLocalesOf(row)) &&
      joinedLocalesOf(row).length === 3 * row.locales.length - 1,
  },
  {
    source: "organization_settings_default_is_offered",
    isMetBy: ({ locales, defaultLocale }) => locales.includes(defaultLocale),
  },
];

/** The sources of the rules a row breaks, in the order of `SIGN_UP_ROW_RULES`. Empty for a row the table would accept. */
export function rulesBrokenBy(row: NewSignUp): readonly string[] {
  return SIGN_UP_ROW_RULES.filter((rule) => !rule.isMetBy(row)).map(
    ({ source }) => source,
  );
}
