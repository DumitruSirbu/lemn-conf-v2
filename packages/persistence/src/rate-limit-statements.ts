import type { StatementScope } from "./scoped-executor.js";

/**
 * `NeonRateLimitStore`'s statements on `rate_limit_counters` (migration `0007`, `organization_id` from `0042`), written
 * once so the privilege test plans what the store sends. The primary key stays `(bucket_key, window_start)`: a bucket
 * key is one organization's by its digest, and the guard below makes a key another organization holds a refusal, never
 * a count of that organization's row (ADR 0197 decision 9).
 */

export interface HitColumns {
  readonly keys: readonly string[];
  readonly starts: readonly string[];
  readonly ends: readonly string[];
}

/**
 * The upsert of one request's buckets. The `do update` carries the organization guard: a conflict with a row another
 * organization holds updates nothing and returns nothing for that bucket, which the store reads as no trustworthy count.
 * The rows are taken in key order, which keeps a hit and a prune from waiting on each other in a cycle (ADR 0149).
 */
export function upsertHitsStatement<Statement>(
  scope: StatementScope<Statement>,
  { keys, starts, ends }: HitColumns,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    insert into rate_limit_counters as counter (organization_id, bucket_key, window_start, window_end, hits)
    select ${organizationId}::bigint, hit.bucket_key, hit.window_start, hit.window_end, 1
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
    where counter.organization_id = excluded.organization_id
    returning counter.bucket_key, counter.window_start, counter.hits
  `;
}

/** Locks this organization's expired rows by key, then start, as a hit does, and deletes exactly those. */
export function pruneExpiredStatement<Statement>(
  scope: StatementScope<Statement>,
  now: string,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    with expired as (
      select bucket_key, window_start from rate_limit_counters
      where organization_id = ${organizationId}::bigint and window_end <= ${now}::timestamptz
      order by bucket_key, window_start
      for update
    ), removed as (
      delete from rate_limit_counters as counter
      using expired
      where counter.organization_id = ${organizationId}::bigint
        and counter.bucket_key = expired.bucket_key
        and counter.window_start = expired.window_start
      returning 1
    )
    select count(*)::int as removed from removed
  `;
}

export interface TotalsRequest {
  readonly startsAt: string;
  readonly endsAt: string;
  readonly figure: number;
}

/** Three numbers over this organization's rows of one window, chosen by its exact start and end. */
export function totalsOfWindowStatement<Statement>(
  scope: StatementScope<Statement>,
  { startsAt, endsAt, figure }: TotalsRequest,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select
      count(*)::int as buckets,
      (count(*) filter (where hits > ${figure}))::int as above_figure,
      coalesce(max(hits), 0)::int as largest_count
    from rate_limit_counters
    where organization_id = ${organizationId}::bigint
      and window_start = ${startsAt}::timestamptz
      and window_end = ${endsAt}::timestamptz
  `;
}
