/**
 * The length of an organization's display name, in characters as Postgres's `char_length` counts them: code points, not
 * UTF-16 units. It is the bound of `organizations_display_name_length` and of `organization_settings_display_name_length`,
 * which a test in the persistence package compares with the migrations' text. The sign-up form, the settings reader and
 * the sign-up row's rules read it from here.
 */
export const ORGANIZATION_DISPLAY_NAME_MIN_LENGTH = 1;
export const ORGANIZATION_DISPLAY_NAME_MAX_LENGTH = 120;
