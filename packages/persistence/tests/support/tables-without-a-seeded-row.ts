/**
 * The tenant tables a new organization needs no row in, each with why. A tenant table (a not-null `organization_id`)
 * that a migration after M18 adds is, by default, one the provisioning batch must seed: a table that nobody seeds is red.
 * These two are the named exceptions, because a missing row is already their answer, and a seeded one would be wrong.
 *
 * - `daily_allowance_usage` (0061): one row per account and UTC day, made by the first spend of a day. `usedOn` reads no row
 *   as 0 used (`usedFrom`), `spendOne` inserts the day's first row itself, and `used >= 1` is a check, so a row of a new
 *   organization seeded at 0 would be refused by the table.
 * - `account_premium_passes` (0062): one row per account that holds a pass. `readingFrom` reads no row as no pass, so a
 *   seeded row would grant one. No row is the only right start.
 *
 * Neither is reachable by `app_provisioning`: the runbook's grants for 0061 and 0062 name `app_designs` only, and its
 * section for them says "nothing to `app_provisioning`" (the role's grants are an exact owner-issued list, with no
 * default privileges). An exception that a migration later seeds, or that the batch writes, is stale and the
 * provisioning test turns red. Adding a table here is a decision about its reader, and needs a reason like these.
 */
export const TABLES_A_NEW_ORGANIZATION_HOLDS_NO_ROW_IN: Readonly<
  Record<string, string>
> = {
  daily_allowance_usage:
    "its first spend of a day inserts the row; no row reads as 0 used, and a seeded row of 0 breaks `used >= 1`",
  account_premium_passes:
    "no row reads as no pass; a seeded row would grant one",
};

export function needsASeededRow(table: string): boolean {
  return !Object.hasOwn(TABLES_A_NEW_ORGANIZATION_HOLDS_NO_ROW_IN, table);
}
