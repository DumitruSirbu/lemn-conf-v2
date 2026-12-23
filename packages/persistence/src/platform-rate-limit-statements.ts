import type { StatementTag } from "./preset-statements.js";
import type { HitColumns, TotalsRequest } from "./rate-limit-statements.js";

/**
 * `NeonPlatformRateLimitStore`'s statements on `platform_rate_limit_counters` (migration `0058`, written by the
 * integration slice), the counter for what every organization shares. They are `rate-limit-statements.ts` without its
 * organization: the table has no `organization_id`, no row security and no context, so nothing here is bound to an
 * organization and nothing can be (ADR 0197 decisions 9 and 13). The primary key stays `(bucket_key, window_start)`
 * and `window_end` stays, because windows differ in length and the prune reads it.
 */

/** The constraint a hit stating a different end trips, and the store reads as `RateLimitWindowConflictError`. */
export const PLATFORM_WINDOW_CHECK_NAME =
  "platform_rate_limit_counters_window_is_not_empty";

/**
 * The upsert of one request's buckets. A hit stating an end other than the stored one sets that row's end to its
 * start, which the table's own window check refuses, so the whole statement fails and nothing of the request counts.
 * The rows are taken in key order, which keeps a hit and a prune from waiting on each other in a cycle (ADR 0149).
 */
export function upsertPlatformHitsStatement<Statement>(
  sql: StatementTag<Statement>,
  { keys, starts, ends }: HitColumns,
): Statement {
  return sql`
    insert into platform_rate_limit_counters as counter (bucket_key, window_start, window_end, hits)
    select hit.bucket_key, hit.window_start, hit.window_end, 1
    from unnest(${keys}::text[], ${starts}::timestamptz[], ${ends}::timestamptz[])
      as hit (bucket_key, window_start, window_end)
    order by hit.bucket_key, hit.window_start
    on conflict (bucket_key, window_start)
    do update set
      hits = counter.hits + 1,
      window_end = case
        when counter.window_end = excluded.window_end then counter.window_end
        else counter.window_start
      end
    returning counter.bucket_key, counter.window_start, counter.hits
  `;
}

/** Locks the expired rows by key, then start, as a hit does, and deletes exactly those. */
export function prunePlatformExpiredStatement<Statement>(
  sql: StatementTag<Statement>,
  now: string,
): Statement {
  return sql`
    with expired as (
      select bucket_key, window_start from platform_rate_limit_counters
      where window_end <= ${now}::timestamptz
      order by bucket_key, window_start
      for update
    ), removed as (
      delete from platform_rate_limit_counters as counter
      using expired
      where counter.bucket_key = expired.bucket_key
        and counter.window_start = expired.window_start
      returning 1
    )
    select count(*)::int as removed from removed
  `;
}

/** Three numbers over the rows of one window, chosen by its exact start and end. */
export function totalsOfPlatformWindowStatement<Statement>(
  sql: StatementTag<Statement>,
  { startsAt, endsAt, figure }: TotalsRequest,
): Statement {
  return sql`
    select
      count(*)::int as buckets,
      (count(*) filter (where hits > ${figure}))::int as above_figure,
      coalesce(max(hits), 0)::int as largest_count
    from platform_rate_limit_counters
    where window_start = ${startsAt}::timestamptz
      and window_end = ${endsAt}::timestamptz
  `;
}
