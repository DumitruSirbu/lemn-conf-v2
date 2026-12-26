import type { NeonQueryFunction } from "@neondatabase/serverless";

import { reducedCauseOf } from "./migration-errors.js";
import { isRecord } from "./neon-row-guards.js";
import type { Row } from "./neon-row-guards.js";
import { openApplicationDatabase } from "./open-application-database.js";
import { isNeonDbError } from "./open-database.js";
import {
  PLATFORM_WINDOW_CHECK_NAME,
  prunePlatformExpiredStatement,
  totalsOfPlatformWindowStatement,
  upsertPlatformHitsStatement,
} from "./platform-rate-limit-statements.js";
import {
  columnsOf,
  countsInRequestOrder,
  removedCountOf,
  totalsFrom,
} from "./rate-limit-replies.js";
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
import { sendRepeatedUnder } from "./repeat-policy.js";
import type { RepeatPolicy } from "./repeat-policy.js";

type ApplicationSql = NeonQueryFunction<false, false>;

const WINDOW_CHECK_VIOLATION = "23514";

/**
 * `RateLimitStore` on Neon Postgres, counting in `platform_rate_limit_counters` (migration `0058`) what every
 * organization shares. It runs organization-free statements over a raw application connection, as the host directory
 * does: the table holds no organization, so there is no context to set and no organization a hit could belong to.
 *
 * The connection is opened on the first call and inside the failure handling, so a missing or refused `DATABASE_URL`
 * is the typed store error of that call and never a throw at construction: a caller that reads a store error as "no
 * answer" (the mail ceiling does) meets one error type.
 */
export class NeonPlatformRateLimitStore implements RateLimitStore {
  private readonly connectionUrl: string | undefined;
  private sql: ApplicationSql | undefined;

  /** `connectionUrl` defaults to `DATABASE_URL`; only the live tests pass it, to target their own database. */
  constructor(connectionUrl?: string) {
    this.connectionUrl = connectionUrl;
  }

  /**
   * One statement for every bucket, as the organizations' store sends it, without the organization guard. A hit
   * stating a different end than the stored row sets that row's end to its start, which the table's own window check
   * refuses: the whole statement fails and no bucket of the request is counted.
   *
   * Repeated after a cold-start refusal and never after an empty reply, which follows a reply that began well, so the
   * hit most likely landed: a count may err high and never low (ADR 0149).
   */
  async recordHits(
    buckets: readonly RateLimitBucket[],
  ): Promise<readonly number[]> {
    requireValidBuckets(buckets);
    const columns = columnsOf(buckets);

    const rows = await this.rowsOf("record hits", "cold-start-only", (sql) =>
      upsertPlatformHitsStatement(sql, columns),
    );

    return countsInRequestOrder(buckets, rows);
  }

  /** Locks the expired rows by key, then start, as a hit does. Repeating a delete is harmless, so any transient
   *  failure is repeated. */
  async pruneExpired(now: Date): Promise<number> {
    requireValidInstant(now);

    const rows = await this.rowsOf(
      "prune expired windows",
      "any-transient",
      (sql) => prunePlatformExpiredStatement(sql, now.toISOString()),
    );

    return removedCountOf(rows);
  }

  /** Three numbers over the rows of one window, chosen by its exact start and end. A read, so any transient failure
   *  is repeated. */
  async totalsOfWindow(
    window: RateLimitWindow,
    figure: number,
  ): Promise<WindowTotals> {
    requireValidTotalsRequest(window, figure);

    const rows = await this.rowsOf("total a window", "any-transient", (sql) =>
      totalsOfPlatformWindowStatement(sql, {
        startsAt: window.startsAt.toISOString(),
        endsAt: window.endsAt.toISOString(),
        figure,
      }),
    );

    return totalsFrom(rows);
  }

  /** The rows of a statement, or the typed error: every failure leaves as a store error holding a built cause (ADR 0146). */
  private async rowsOf(
    operation: RateLimitOperation,
    policy: RepeatPolicy,
    build: (sql: ApplicationTag) => PromiseLike<unknown>,
  ): Promise<readonly Row[]> {
    try {
      const tag = this.tag();
      const reply = await sendRepeatedUnder(
        { policy, signal: undefined },
        async () => build(tag),
      );
      return rowsOfReply(operation, reply);
    } catch (failure) {
      throw storeFailureFrom(operation, failure);
    }
  }

  private tag(): ApplicationTag {
    this.sql ??= openApplicationDatabase(this.connectionUrl);
    const sql = this.sql;
    return (strings, ...values) => sql(strings, ...values);
  }
}

type ApplicationTag = (
  strings: TemplateStringsArray,
  ...values: unknown[]
) => PromiseLike<unknown>;

function rowsOfReply(
  operation: RateLimitOperation,
  reply: unknown,
): readonly Row[] {
  if (!Array.isArray(reply) || !reply.every(isRecord)) {
    throw new RateLimitStoreError(operation);
  }
  return Array.from(reply, (row) => ({ ...row }));
}

function storeFailureFrom(
  operation: RateLimitOperation,
  failure: unknown,
): Error {
  if (failure instanceof RateLimitStoreError) return failure;
  if (isWindowEndConflict(failure)) return new RateLimitWindowConflictError();
  return new RateLimitStoreError(operation, reducedCauseOf(failure));
}

function isWindowEndConflict(failure: unknown): boolean {
  return (
    isNeonDbError(failure) &&
    failure.code === WINDOW_CHECK_VIOLATION &&
    failure.constraint === PLATFORM_WINDOW_CHECK_NAME
  );
}
