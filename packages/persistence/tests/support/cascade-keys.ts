/**
 * Every `on delete cascade` foreign key of `public`, as `child -> parent`, sorted. Written out by hand: the offline test
 * compares it with the migrations' text, and the live catalogue test compares it with `pg_constraint`, so a cascade the
 * text parser misses still fails the live arm.
 */
export const EXPECTED_CASCADE_KEYS: readonly string[] = [
  "account_email_tokens -> accounts",
  "account_sessions -> accounts",
  "contact_submission_views -> contact_submissions",
  "design_share_links -> designs",
  "design_thumbnails -> designs",
];
