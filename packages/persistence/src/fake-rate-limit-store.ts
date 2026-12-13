import type { OrganizationId } from "./organization-directory.js";
import {
  RateLimitStoreError,
  RateLimitWindowConflictError,
  identityOf,
  requireValidBuckets,
  requireValidInstant,
  requireValidTotalsRequest,
} from "./rate-limit-store.js";
import type {
  RateLimitBucket,
  RateLimitStore,
  RateLimitWindow,
  WindowTotals,
} from "./rate-limit-store.js";

interface CountedWindow {
  readonly organizationId: OrganizationId;
  readonly startsAtMs: number;
  readonly endsAtMs: number;
  hits: number;
}

/**
 * `rate_limit_counters`: one row per bucket key and window start across every organization, as the table's primary key
 * has it. Stores over one instance share one database.
 */
export class FakeRateLimitTables {
  readonly windowsByIdentity = new Map<string, CountedWindow>();
}

/**
 * In-memory `RateLimitStore` for tests that need the port's contract without a database, for one organization. It keys a
 * count by bucket and window start and expires a window at its end, as `NeonRateLimitStore` does, and it refuses a
 * bucket another organization holds as the table's guard does: no count for it, and the other organization's row as it
 * was.
 */
export class FakeRateLimitStore implements RateLimitStore {
  readonly organizationId: OrganizationId;
  private readonly tables: FakeRateLimitTables;

  /** Pass another store's `tables` to be a second organization of the same database. */
  constructor(
    organizationId: OrganizationId,
    tables: FakeRateLimitTables = new FakeRateLimitTables(),
  ) {
    this.organizationId = organizationId;
    this.tables = tables;
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- a rejected promise for a refusal, as the Neon store gives.
  async recordHits(
    buckets: readonly RateLimitBucket[],
  ): Promise<readonly number[]> {
    requireValidBuckets(buckets);
    this.requireStoredEndsToAgree(buckets);
    const counts = buckets.map((bucket) => this.addHit(bucket));
    return requireEveryBucketCounted(counts);
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- see recordHits.
  async pruneExpired(now: Date): Promise<number> {
    requireValidInstant(now);
    const expired = this.windowsOfThisOrganization().filter(
      ([, window]) => window.endsAtMs <= now.getTime(),
    );
    for (const [identity] of expired) {
      this.tables.windowsByIdentity.delete(identity);
    }
    return expired.length;
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- see recordHits.
  async totalsOfWindow(
    window: RateLimitWindow,
    figure: number,
  ): Promise<WindowTotals> {
    requireValidTotalsRequest(window, figure);
    const held = this.windowsOfThisOrganization()
      .map(([, counted]) => counted)
      .filter(
        (counted) =>
          counted.startsAtMs === window.startsAt.getTime() &&
          counted.endsAtMs === window.endsAt.getTime(),
      );
    return {
      buckets: held.length,
      aboveFigure: held.filter((counted) => counted.hits > figure).length,
      largestCount: held.reduce(
        (largest, counted) => Math.max(largest, counted.hits),
        0,
      ),
    };
  }

  private windowsOfThisOrganization(): [string, CountedWindow][] {
    return [...this.tables.windowsByIdentity].filter(
      ([, window]) => window.organizationId === this.organizationId,
    );
  }

  private requireStoredEndsToAgree(buckets: readonly RateLimitBucket[]): void {
    const disagrees = buckets.some((bucket) => {
      const stored = this.tables.windowsByIdentity.get(identityOf(bucket));
      return (
        stored?.organizationId === this.organizationId &&
        stored.endsAtMs !== bucket.window.endsAt.getTime()
      );
    });
    if (disagrees) throw new RateLimitWindowConflictError();
  }

  /** The count after this hit, or `undefined` for a bucket another organization holds, which nothing was added to. */
  private addHit(bucket: RateLimitBucket): number | undefined {
    const identity = identityOf(bucket);
    const held = this.tables.windowsByIdentity.get(identity);
    if (held !== undefined && held.organizationId !== this.organizationId) {
      return undefined;
    }
    const counted = held ?? {
      organizationId: this.organizationId,
      startsAtMs: bucket.window.startsAt.getTime(),
      endsAtMs: bucket.window.endsAt.getTime(),
      hits: 0,
    };
    counted.hits += 1;
    this.tables.windowsByIdentity.set(identity, counted);
    return counted.hits;
  }
}

function requireEveryBucketCounted(
  counts: readonly (number | undefined)[],
): number[] {
  const counted = counts.filter((count) => count !== undefined);
  if (counted.length !== counts.length) {
    throw new RateLimitStoreError("record hits");
  }
  return counted;
}
