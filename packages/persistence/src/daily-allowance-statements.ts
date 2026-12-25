import type {
  AllowanceDay,
  AllowanceSpendRequest,
} from "./daily-allowance-store.js";
import type { StatementScope } from "./scoped-executor.js";

// `NeonDailyAllowanceStore`'s statements on `daily_allowance_usage`, written once so the privilege test plans what the
// store sends. `day` is bound as `YYYY-MM-DD` text and cast, and never selected back, so the driver never turns it into
// a `Date`.

/**
 * Judges and counts in one statement. The insert arm has its own `where figure >= 1`, since the `do update`'s guard
 * covers only the arm that updates: without it a figure of 0 would admit the day's first spend. A refusal returns no
 * row and writes nothing.
 */
export function spendOneStatement<Statement>(
  scope: StatementScope<Statement>,
  { accountId, day, figure }: AllowanceSpendRequest,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    insert into daily_allowance_usage as allowance (organization_id, account_id, day, used)
    select ${organizationId}::bigint, ${accountId}::text, ${day}::date, 1
    where ${figure}::int >= 1
    on conflict (organization_id, account_id, day)
    do update set used = allowance.used + 1
    where allowance.used < ${figure}::int and allowance.organization_id = excluded.organization_id
    returning allowance.used
  `;
}

/** The day's count, or no row for a day with none. */
export function usedOnStatement<Statement>(
  scope: StatementScope<Statement>,
  { accountId, day }: AllowanceDay,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select used from daily_allowance_usage
    where organization_id = ${organizationId}::bigint and account_id = ${accountId}::text and day = ${day}::date
  `;
}

/** Deletes this organization's rows of days before the first kept one and counts them. */
export function pruneDaysBeforeStatement<Statement>(
  scope: StatementScope<Statement>,
  firstKeptDay: string,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    with removed as (
      delete from daily_allowance_usage
      where organization_id = ${organizationId}::bigint and day < ${firstKeptDay}::date
      returning 1
    )
    select count(*)::int as removed from removed
  `;
}
