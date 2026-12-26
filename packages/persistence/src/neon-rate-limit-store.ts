import { reducedCauseOf } from "./migration-errors.js";
import type { Row } from "./neon-row-guards.js";
import {
  RateLimitStoreError,
  RateLimitWindowConflictError,
  requireValidBuckets,
  requireValidInstant,
  requireValidTotalsRequest,
} from "./rate-limit-store.js";
import type {
  RateLimitBucket,
  RateLimitOperation,
  RateLimitStore,
  RateLimitWindow,
  WindowTotals,
} from "./rate-limit-store.js";
import {
  pruneExpiredStatement,
  totalsOfWindowStatement,
  upsertHitsStatement,
} from "./rate-limit-statements.js";
import {
  columnsOf,
  countsInRequestOrder,
  removedCountOf,
  totalsFrom,
} from "./rate-limit-replies.js";
import { ScopedExecutorError } from "./scoped-executor.js";
import type { NeonStatement, ScopedExecutor } from "./scoped-executor.js";

const WINDOW_CHECK_VIOLATION = "23514";
const WINDOW_CHECK_NAME = "rate_limit_counters_window_is_not_empty";

/**
 * `RateLimitStore` on Neon Postgres, counting in `rate_limit_counters` (migration `0007`) for the one organization its
 * executor is bound to: its hits, its totals and its prune never read or change another organization's row.
 */
export class NeonRateLimitStore implements RateLimitStore {
  private readonly executor: ScopedExecutor<NeonStatement>;

  constructor(executor: ScopedExecutor<NeonStatement>) {
    this.executor = executor;
  }

  /**
   * One statement for every bucket: an upsert is atomic per row, so N concurrent hits on one bucket and window return
   * 1…N once each. The prune's locking read under `order by` takes its rows in that order, which Postgres documents;
   * that an insert takes its select's rows in the select's order is observed, not documented (see ADR 0149), and it
   * is what keeps a hit and a prune from waiting on each other in a cycle.
   *
   * A hit stating a different end than the stored row sets that row's end to its start, which the table's own window
   * check refuses: the whole statement fails and no bucket of the request is counted. A hit on a key another
   * organization holds updates nothing and gets no count back, so the request is refused as having no trustworthy one.
   *
   * Repeated after a cold-start refusal and never after an empty reply, which follows a reply that began well, so the
   * hit most likely landed (ADR 0149).
   */
  async recordHits(
    buckets: readonly RateLimitBucket[],
  ): Promise<readonly number[]> {
    requireValidBuckets(buckets);
    const columns = columnsOf(buckets);

    const rows = await this.rowsOf("record hits", () =>
      this.executor.queryOne((scope) => upsertHitsStatement(scope, columns), {
        repeat: "cold-start-only",
      }),
    );

    return countsInRequestOrder(buckets, rows);
  }

  /** Locks the expired rows by key, then start, as a hit does: two statements locking shared rows in different orders
   *  deadlock. Repeating a delete is harmless, so any transient failure is repeated. */
  async pruneExpired(now: Date): Promise<number> {
    requireValidInstant(now);

    const rows = await this.rowsOf("prune expired windows", () =>
      this.executor.queryOne((scope) =>
        pruneExpiredStatement(scope, now.toISOString()),
      ),
    );

    return removedCountOf(rows);
  }

  /**
   * Three numbers over the rows of one window, chosen by its exact start and end: hour rows and day rows share the
   * table, and a day's totals must not hold an hour's. A read, so any transient failure is repeated.
   */
  async totalsOfWindow(
    window: RateLimitWindow,
    figure: number,
  ): Promise<WindowTotals> {
    requireValidTotalsRequest(window, figure);

    const rows = await this.rowsOf("total a window", () =>
      this.executor.queryOne((scope) =>
        totalsOfWindowStatement(scope, {
          startsAt: window.startsAt.toISOString(),
          endsAt: window.endsAt.toISOString(),
          figure,
        }),
      ),
    );

    return totalsFrom(rows);
  }

  /** The rows of a statement, or the typed error: every failure leaves as a store error holding a built cause (ADR 0146). */
  private async rowsOf(
    operation: RateLimitOperation,
    send: () => Promise<readonly Row[]>,
  ): Promise<readonly Row[]> {
    try {
      return await send();
    } catch (failure) {
      throw storeFailureFrom(operation, failure);
    }
  }
}

function storeFailureFrom(
  operation: RateLimitOperation,
  failure: unknown,
): Error {
  if (isWindowEndConflict(failure)) return new RateLimitWindowConflictError();
  if (failure instanceof ScopedExecutorError) {
    const options = failure.cause === undefined ? {} : { cause: failure.cause };
    return new RateLimitStoreError(operation, options);
  }
  return new RateLimitStoreError(operation, reducedCauseOf(failure));
}

function isWindowEndConflict(failure: unknown): boolean {
  return (
    failure instanceof ScopedExecutorError &&
    failure.constraint === WINDOW_CHECK_NAME &&
    (failure.cause as { code?: unknown } | undefined)?.code ===
      WINDOW_CHECK_VIOLATION
  );
}
