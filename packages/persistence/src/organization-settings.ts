import {
  ORGANIZATION_DISPLAY_NAME_MAX_LENGTH,
  ORGANIZATION_DISPLAY_NAME_MIN_LENGTH,
} from "@lemnaria/configurator-domain";

/**
 * One organization's settings as `organization_settings` holds them (migration `0057`), read through
 * the organization's own executor. Plain data: no class instance, so a reader may keep it in a shared slot.
 */
export interface OrganizationSettings {
  /** The languages the organization offers: 1 to 8 distinct two-letter codes. */
  readonly locales: readonly string[];
  /** One of `locales`. */
  readonly defaultLocale: string;
  readonly displayName: string;
  readonly notificationAddress: string | null;
  readonly usesDeploymentNotificationAddress: boolean;
  readonly usesDeploymentShopPhone: boolean;
  readonly usesDeploymentOrigin: boolean;
}

export interface OrganizationSettingsStore {
  /**
   * The settings of the organization the store is bound to. Never answers `null`: an organization with no row, and a
   * row that breaks the table's rules or cannot be read at all, reject with `OrganizationSettingsStoreError`. Writes
   * nothing, and a transient failure is repeated.
   */
  read(): Promise<OrganizationSettings>;
}

/**
 * `no-row`: the organization has no settings row. `unreadable`: the database refused or did not answer (a missing
 * table or grant included), or answered with something that is not one row the table could hold.
 */
export type OrganizationSettingsFailure = "no-row" | "unreadable";

/** Fixed text: it names the failure and holds no row, no organization and no driver text. A `cause`, when present, is a
 *  `ReducedCause`, never the driver's own error. */
export class OrganizationSettingsStoreError extends Error {
  readonly failure: OrganizationSettingsFailure;

  constructor(failure: OrganizationSettingsFailure, options?: ErrorOptions) {
    super(
      `The organization settings store could not read the settings: ${failure}.`,
      options,
    );
    this.name = "OrganizationSettingsStoreError";
    this.failure = failure;
  }
}

/** The fields of one `organization_settings` row as a reader holds them, before any of them is checked. */
export interface UncheckedOrganizationSettings {
  readonly locales: unknown;
  readonly defaultLocale: unknown;
  readonly displayName: unknown;
  readonly notificationAddress: unknown;
  readonly usesDeploymentNotificationAddress: unknown;
  readonly usesDeploymentShopPhone: unknown;
  readonly usesDeploymentOrigin: unknown;
}

const LOCALE_SHAPE = /^[a-z]{2}$/;
const MOST_LOCALES = 8;
const DISPLAY_NAME_LENGTH = {
  least: ORGANIZATION_DISPLAY_NAME_MIN_LENGTH,
  most: ORGANIZATION_DISPLAY_NAME_MAX_LENGTH,
} as const;
const NOTIFICATION_ADDRESS_LENGTH = { least: 3, most: 254 } as const;

interface LengthRange {
  readonly least: number;
  readonly most: number;
}

function characterRangeText({ least, most }: LengthRange): string {
  return `${String(least)} to ${String(most)} characters`;
}

/** One check of the table, in the order they are made: the field it guards and the rule it states. */
interface SettingsCheck {
  readonly field: string;
  readonly rule: string;
  readonly isMet: (fields: UncheckedOrganizationSettings) => boolean;
}

const SETTINGS_CHECKS: readonly SettingsCheck[] = [
  {
    field: "locales",
    rule: `1 to ${String(MOST_LOCALES)} distinct two-letter lower-case codes`,
    isMet: ({ locales }) => isLocaleList(locales),
  },
  {
    field: "default locale",
    rule: "one of its locales",
    isMet: ({ locales, defaultLocale }) =>
      isLocaleList(locales) &&
      typeof defaultLocale === "string" &&
      locales.includes(defaultLocale),
  },
  {
    field: "display name",
    rule: characterRangeText(DISPLAY_NAME_LENGTH),
    isMet: ({ displayName }) =>
      isTextOfLength(displayName, DISPLAY_NAME_LENGTH),
  },
  {
    field: "notification address",
    rule: `absent or ${characterRangeText(NOTIFICATION_ADDRESS_LENGTH)}`,
    isMet: ({ notificationAddress }) =>
      notificationAddress === null ||
      isTextOfLength(notificationAddress, NOTIFICATION_ADDRESS_LENGTH),
  },
  {
    field: "deployment notification address flag",
    rule: "true or false",
    isMet: ({ usesDeploymentNotificationAddress }) =>
      typeof usesDeploymentNotificationAddress === "boolean",
  },
  {
    field: "deployment shop phone flag",
    rule: "true or false",
    isMet: ({ usesDeploymentShopPhone }) =>
      typeof usesDeploymentShopPhone === "boolean",
  },
  {
    field: "deployment origin flag",
    rule: "true or false",
    isMet: ({ usesDeploymentOrigin }) =>
      typeof usesDeploymentOrigin === "boolean",
  },
];

/**
 * The settings the fields describe, as a copy, or `"unreadable"` when any of them breaks a rule the table checks, or
 * the one rule it cannot: a locale named twice (a check cannot hold a subquery). One rule for the Neon store, the fake
 * and the fake's seeding, so a row one of them cannot hold the other cannot hold either.
 */
export function readableSettingsOf(
  fields: UncheckedOrganizationSettings,
): OrganizationSettings | "unreadable" {
  const snapshot = snapshotOf(fields);
  return isOrganizationSettings(snapshot) ? snapshot : "unreadable";
}

/** The settings as a copy, once every check `0057` makes on a row, and the duplicate rule, has passed; refused in code
 *  first (ADR 0153). A message names the field, never its value. */
export function requireValidOrganizationSettings(
  settings: UncheckedOrganizationSettings,
): OrganizationSettings {
  const snapshot = snapshotOf(settings);
  assertEveryCheckMet(snapshot);
  return snapshot;
}

function assertEveryCheckMet(
  fields: UncheckedOrganizationSettings,
): asserts fields is OrganizationSettings {
  const broken = firstBrokenCheckOf(fields);
  if (broken === undefined) return;
  throw new Error(
    `Refusing to hold organization settings: their ${broken.field} must be ${broken.rule}. The table would refuse the row.`,
  );
}

/** Whether every check has passed, which is what makes the unchecked fields the settings they claim to be. */
function isOrganizationSettings(
  fields: UncheckedOrganizationSettings,
): fields is OrganizationSettings {
  return firstBrokenCheckOf(fields) === undefined;
}

/** Each field read one time, so that what is checked is what is kept. Copying the list also turns a hole into an
 *  `undefined` element, which the checks refuse and an array method would skip. */
function snapshotOf({
  locales,
  defaultLocale,
  displayName,
  notificationAddress,
  usesDeploymentNotificationAddress,
  usesDeploymentShopPhone,
  usesDeploymentOrigin,
}: UncheckedOrganizationSettings): UncheckedOrganizationSettings {
  return {
    locales: Array.isArray(locales) ? Array.from<unknown>(locales) : locales,
    defaultLocale,
    displayName,
    notificationAddress,
    usesDeploymentNotificationAddress,
    usesDeploymentShopPhone,
    usesDeploymentOrigin,
  };
}

function firstBrokenCheckOf(
  fields: UncheckedOrganizationSettings,
): SettingsCheck | undefined {
  return SETTINGS_CHECKS.find((check) => !check.isMet(fields));
}

function isLocaleList(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) &&
    value.length >= 1 &&
    value.length <= MOST_LOCALES &&
    value.every(
      (locale) => typeof locale === "string" && LOCALE_SHAPE.test(locale),
    ) &&
    new Set(value).size === value.length
  );
}

/** The table's `char_length` counts characters, not UTF-16 units. */
function isTextOfLength(value: unknown, { least, most }: LengthRange): boolean {
  if (typeof value !== "string") return false;
  const characters = Array.from(value).length;
  return characters >= least && characters <= most;
}
