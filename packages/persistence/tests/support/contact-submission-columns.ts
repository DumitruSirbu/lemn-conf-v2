/**
 * The seven columns the application role may read (the owner's grant, with update narrowed to notified-at), in the
 * table's order.
 */
export const READABLE_COLUMNS: readonly string[] = [
  "client_request_id",
  "reference",
  "design_id",
  "design_revision",
  "payload_digest",
  "created_at",
  "notified_at",
];

/**
 * The one column the owner's grant adds to those seven, in the same step as migration `0026` (ADR 0178 F2, M10 wave S4):
 * `GRANT SELECT (priced) ON TABLE public.contact_submissions TO app_designs;`. `0008`'s header classes it as not
 * personal. The staff kitchen page reads the total and the currency from it, and the store of contact requests reads it
 * nowhere, so `READABLE_COLUMNS` above stays the list of what the contact store's own statements may name.
 */
export const COLUMNS_ADDED_BY_0026: readonly string[] = ["priced"];

/**
 * The one column M18 wave W5's grant adds (`0045` created it): `GRANT SELECT (organization_id) ON TABLE
 * public.contact_submissions TO app_designs;`. The contact statements filter on it and the staff kitchen statements
 * join on it, so the role must read it; it is not personal.
 */
export const COLUMNS_ADDED_BY_M18_W5: readonly string[] = ["organization_id"];

/**
 * What the application role may select once the `0026` and M18 W5 grants are issued: the seven, `priced`, the
 * organization, and nothing wider.
 */
export const READABLE_COLUMNS_GRANTED: readonly string[] = [
  ...READABLE_COLUMNS,
  ...COLUMNS_ADDED_BY_0026,
  ...COLUMNS_ADDED_BY_M18_W5,
];

/** Written once and read by nobody: a person's name and the ways to reach them. */
export const PERSONAL_COLUMNS: readonly string[] = [
  "name",
  "phone",
  "phone_normal_form",
  "locality",
  "channel",
  "email",
];

/** Not personal, and not read by any statement of the contact store. `priced` is the exception since `0026`: the staff
 *  kitchen statement reads it, under `COLUMNS_ADDED_BY_0026`; no statement of the contact store does. */
export const OTHER_UNREAD_COLUMNS: readonly string[] = [
  "consent_text_version",
  "locale",
  "intent",
  "design_document",
  "priced",
];

export const ALL_COLUMNS: readonly string[] = [
  ...READABLE_COLUMNS,
  ...PERSONAL_COLUMNS,
  ...OTHER_UNREAD_COLUMNS,
];

/** The one column the role may update: the mark. */
export const UPDATABLE_COLUMNS: readonly string[] = ["notified_at"];

export const UNREADABLE_COLUMNS: readonly string[] = [
  ...PERSONAL_COLUMNS,
  ...OTHER_UNREAD_COLUMNS,
];
