import { isStorableText } from "./storable-text.js";

/**
 * The length of an organization's display name in code points, as Postgres's `char_length` counts them: the bound of
 * the checks on `organizations.display_name` and `organization_settings.display_name`.
 */
export const ORGANIZATION_DISPLAY_NAME_MIN_LENGTH = 1;
export const ORGANIZATION_DISPLAY_NAME_MAX_LENGTH = 120;

/** Whether a name can be stored as an organization's display name: storable text whose length in code points is within
 *  the bounds. Nothing else is judged here (a name may hold any character a table can store). */
export function isStorableOrganizationName(candidate: unknown): boolean {
  if (!isStorableText(candidate)) return false;
  const characters = Array.from(candidate).length;
  return (
    characters >= ORGANIZATION_DISPLAY_NAME_MIN_LENGTH &&
    characters <= ORGANIZATION_DISPLAY_NAME_MAX_LENGTH
  );
}
