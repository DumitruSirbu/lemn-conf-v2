import type { Row } from "./neon-row-guards.js";
import {
  RateLimitStoreError,
  identityFor,
  identityOf,
} from "./rate-limit-store.js";
import type { RateLimitBucket, WindowTotals } from "./rate-limit-store.js";
import type { HitColumns } from "./rate-limit-statements.js";

/**
 * What both Neon rate-limit stores (an organization's, and the platform's) send and read, written once: the columns of
 * a request's buckets, and the readers that turn a statement's rows into counts. A reply that is not a count is the
 * typed error, never a number.
 */

/** A hit that was just counted is at least 1, and a prune may remove none: a fraction or a text is no count. */
const FIRST_HIT = 1;
const NONE_REMOVED = 0;

export function columnsOf(buckets: readonly RateLimitBucket[]): HitColumns {
  return {
    keys: buckets.map((bucket) => bucket.key),
    starts: buckets.map((bucket) => bucket.window.startsAt.toISOString()),
    ends: buckets.map((bucket) => bucket.window.endsAt.toISOString()),
  };
}

export function countsInRequestOrder(
  buckets: readonly RateLimitBucket[],
  rows: readonly Row[],
): number[] {
  const hitsByIdentity = new Map(
    rows.map((row) => [
      identityFor(
        String(row["bucket_key"]),
        new Date(row["window_start"] as Date | string).getTime(),
      ),
      row["hits"],
    ]),
  );
  return buckets.map((bucket) => {
    const hits = hitsByIdentity.get(identityOf(bucket));
    if (!isCountOfAtLeast(FIRST_HIT, hits)) {
      throw new RateLimitStoreError("record hits");
    }
    return hits;
  });
}

export function removedCountOf(rows: readonly Row[]): number {
  const removed = rows[0]?.["removed"];
  if (!isCountOfAtLeast(NONE_REMOVED, removed)) {
    throw new RateLimitStoreError("prune expired windows");
  }
  return removed;
}

export function totalsFrom(rows: readonly Row[]): WindowTotals {
  const row = rows[0];
  const buckets = row?.["buckets"];
  const aboveFigure = row?.["above_figure"];
  const largestCount = row?.["largest_count"];
  if (
    rows.length !== 1 ||
    !isCountOfAtLeast(NONE_REMOVED, buckets) ||
    !isCountOfAtLeast(NONE_REMOVED, aboveFigure) ||
    !isCountOfAtLeast(NONE_REMOVED, largestCount) ||
    aboveFigure > buckets
  ) {
    throw new RateLimitStoreError("total a window");
  }
  return { buckets, aboveFigure, largestCount };
}

function isCountOfAtLeast(minimum: number, value: unknown): value is number {
  return (
    typeof value === "number" && Number.isInteger(value) && value >= minimum
  );
}
