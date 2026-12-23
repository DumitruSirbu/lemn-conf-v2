import {
  ORGANIZATION_DISPLAY_NAME_MAX_LENGTH,
  ORGANIZATION_DISPLAY_NAME_MIN_LENGTH,
} from "@lemnaria/configurator-domain";

/** A count of characters or of items, both ends allowed. */
export interface ValueRange {
  readonly least: number;
  readonly most: number;
}

/** The display name's length in characters, from the domain's one definition. */
export const DISPLAY_NAME_LENGTH: ValueRange = {
  least: ORGANIZATION_DISPLAY_NAME_MIN_LENGTH,
  most: ORGANIZATION_DISPLAY_NAME_MAX_LENGTH,
};

/** The bounds `0057` and the accounts table put on an address (`accounts_email_length` and the settings' notification
 *  address), shared by the settings reader and the sign-up row's rules. */
export const ADDRESS_LENGTH: ValueRange = { least: 3, most: 254 };

/** How many languages an organization offers (`organization_settings_locales_shape`). */
export const LOCALE_COUNT: ValueRange = { least: 1, most: 8 };

/** One offered language: two lower-case letters. */
export const LOCALE_CODE = /^[a-z]{2}$/;
