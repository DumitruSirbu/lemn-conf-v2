import type { RateLimitBucket, RateLimitStore } from "@lemnaria/persistence";

/**
 * A store that counts every hit by its key and window, and remembers each bucket it was asked for. It is the limiter's
 * whole contract of a store (`recordHits`), so a suite that holds the limiter's keys or figures needs no persistence
 * fake and none of its organization scoping: the organization is in the key, and only there.
 */
export class CountingStore implements Pick<RateLimitStore, "recordHits"> {
  readonly asked: RateLimitBucket[] = [];
  private readonly countsByBucket = new Map<string, number>();
  private readonly alreadyCounted: number;

  /** `alreadyCounted` hits are taken to be in every bucket before the first one asked for. */
  constructor(alreadyCounted = 0) {
    this.alreadyCounted = alreadyCounted;
  }

  recordHits(buckets: readonly RateLimitBucket[]): Promise<readonly number[]> {
    const counts = buckets.map((bucket) => {
      this.asked.push(bucket);
      const identity = `${bucket.key}@${String(bucket.window.startsAt.getTime())}`;
      const count =
        (this.countsByBucket.get(identity) ?? this.alreadyCounted) + 1;
      this.countsByBucket.set(identity, count);
      return count;
    });
    return Promise.resolve(counts);
  }
}
