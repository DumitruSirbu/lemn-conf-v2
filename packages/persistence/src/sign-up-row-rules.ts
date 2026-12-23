import {
  isStorableOrganizationName,
  isStorableText,
  judgeSubdomain,
} from "@lemnaria/configurator-domain";

import { isMintedId } from "./dashboard-store-shapes.js";
import { ADDRESS_LENGTH, LOCALE_COUNT } from "./organization-field-bounds.js";
import type { ValueRange } from "./organization-field-bounds.js";
import type { NewSignUp } from "./provisioning-sign-up-store.js";

/**
 * What a sign-up row must be to become an organization: the process's own rules, and the checks of the tables the batch
 * copies it into. A row that breaks one would abort the batch at every attempt, so it is refused when it is held.
 */
export interface SignUpRowRule {
  /** The check of the target table the rule is taken from, or the process rule it states. */
  readonly source: string;
  readonly isMetBy: (row: NewSignUp) => boolean;
}

/** `organizations_slug_is_a_dns_label`. */
export const SLUG_PATTERN = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
/** `accounts_locale_shape`. */
export const LOCALE_PATTERN = /^[a-z]{2}(-[a-z]{2})?$/;
/** `accounts_privacy_notice_version_shape`. */
export const CONSENT_VERSION_PATTERN = /^[a-z0-9.-]{1,32}$/;
/** `organization_settings_locales_shape`: the languages joined by commas. */
export const LOCALES_JOINED_PATTERN = /^[a-z]{2}(,[a-z]{2})*$/;
/** `accounts_password_hash_is_phc`. */
export const PASSWORD_HASH_PATTERN =
  /^[$][a-z0-9-]{1,32}([$]v=[0-9]+)?[$][^$]+[$][A-Za-z0-9+/]{16,}[$][A-Za-z0-9+/]{16,}$/;
/** The hash of a link's token: SHA-256, as 64 lower-case hex characters. */
export const TOKEN_HASH_PATTERN = /^[0-9a-f]{64}$/;

export const MINTED_ID_SOURCE =
  "the id the process mints: 21 URL-safe characters";
export const TOKEN_HASH_SOURCE = "the token hash: 64 lower-case hex characters";
export const SLUG_JUDGEMENT_SOURCE =
  "the sign-up form's slug rule (`judgeSubdomain`)";
export const STORABLE_TEXT_SOURCE =
  "every text a column of the row holds: no NUL and no half of a surrogate pair";
export const LANGUAGES_ONCE_SOURCE =
  "each language named once (the settings reader refuses a repeat)";

function charactersIn(text: string): number {
  return Array.from(text).length;
}

function isWithin(range: ValueRange, count: number): boolean {
  return count >= range.least && count <= range.most;
}

function textsOf(row: NewSignUp): readonly string[] {
  return [
    row.id,
    row.tokenHash,
    row.slug,
    row.displayName,
    row.email,
    row.emailNormalForm,
    row.passwordHash,
    row.defaultLocale,
    row.consentVersion,
    ...row.locales,
  ];
}

function joinedLocalesOf(row: NewSignUp): string {
  return row.locales.join(",");
}

/** Rules the process keeps itself: a row that breaks one is refused before any statement is sent. */
export const PROCESS_ROW_RULES: readonly SignUpRowRule[] = [
  { source: MINTED_ID_SOURCE, isMetBy: ({ id }) => isMintedId(id) },
  {
    source: TOKEN_HASH_SOURCE,
    isMetBy: ({ tokenHash }) => TOKEN_HASH_PATTERN.test(tokenHash),
  },
  {
    source: SLUG_JUDGEMENT_SOURCE,
    isMetBy: ({ slug }) => judgeSubdomain(slug).ok,
  },
  {
    source: STORABLE_TEXT_SOURCE,
    isMetBy: (row) => textsOf(row).every(isStorableText),
  },
  {
    source: LANGUAGES_ONCE_SOURCE,
    isMetBy: ({ locales }) => new Set(locales).size === locales.length,
  },
];

/** The checks of the tables the batch copies a row into. They bind a row only when it is inserted. */
export const TABLE_ROW_RULES: readonly SignUpRowRule[] = [
  {
    source: "organizations_slug_is_a_dns_label",
    isMetBy: ({ slug }) => SLUG_PATTERN.test(slug),
  },
  {
    source: "organizations_display_name_length",
    isMetBy: ({ displayName }) => isStorableOrganizationName(displayName),
  },
  {
    source: "organization_settings_display_name_length",
    isMetBy: ({ displayName }) => isStorableOrganizationName(displayName),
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
    source: "accounts_password_hash_is_phc",
    isMetBy: ({ passwordHash }) => PASSWORD_HASH_PATTERN.test(passwordHash),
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

/** The sources of the rules a row breaks among `rules`, in their order. Empty for a row they all accept. */
function brokenAmong(
  rules: readonly SignUpRowRule[],
  row: NewSignUp,
): readonly string[] {
  return rules.filter((rule) => !rule.isMetBy(row)).map(({ source }) => source);
}

export function processRulesBrokenBy(row: NewSignUp): readonly string[] {
  return brokenAmong(PROCESS_ROW_RULES, row);
}

export function tableRulesBrokenBy(row: NewSignUp): readonly string[] {
  return brokenAmong(TABLE_ROW_RULES, row);
}

/** Every rule a row is held to, the process's first. */
export const SIGN_UP_ROW_RULES: readonly SignUpRowRule[] = [
  ...PROCESS_ROW_RULES,
  ...TABLE_ROW_RULES,
];

/** Every rule a row breaks: the process's, then the tables'. */
export function rulesBrokenBy(row: NewSignUp): readonly string[] {
  return [...processRulesBrokenBy(row), ...tableRulesBrokenBy(row)];
}
