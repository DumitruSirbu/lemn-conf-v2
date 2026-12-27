/**
 * What the scheduled backup reads out of the price dashboard's tables, as the text that leaves for the database, with no
 * database. A restore can only bring back what was exported, so each column list is the contract: the `*_by_account_id`
 * columns are `not null` with no default, and the timestamps are history. The live test beside this one compares the same
 * lists with the deployed columns, so a column added by a later migration cannot stay out of an export unnoticed. Every
 * list carries `organization_id` (M18 W7 D4): a file says whose rows it holds.
 */
export const VERSION_COLUMNS = [
  "id",
  "organization_id",
  "sequence_number",
  "label",
  "note",
  "book",
  "change_summary",
  "change_count",
  "published_at",
  "published_by_account_id",
];
export const CHANGE_COLUMNS = [
  "organization_id",
  "revision",
  "item_kind",
  "item_id",
  "active",
  "changed_at",
  "changed_by_account_id",
];
export const HEAD_COLUMNS = ["organization_id", "revision"];
/** `organization_settings` (`0057`), every column: the one row a restore of the organization's settings reads. */
export const SETTINGS_COLUMNS = [
  "organization_id",
  "locales",
  "default_locale",
  "display_name",
  "notification_address",
  "uses_deployment_notification_address",
  "uses_deployment_shop_phone",
  "uses_deployment_origin",
];
export const DEFAULTS_COLUMNS = [
  "organization_id",
  "revision",
  "defaults",
  "saved_at",
  "saved_by_account_id",
];
