/**
 * The one place the live rate-limit suites are given the years their windows lie in. `pruneExpired` deletes every row
 * that ended at or before its instant, whoever wrote it, so a suite that asserts an exact prune count, or deletes what
 * an interrupted run left, relies on no other writer using its era. A new live suite takes a new era here.
 *
 * The eras are ordered by year, because a prune reaches every era up to its own instant: a suite that prunes takes an era
 * later than the suites whose rows it may remove and earlier than those it must leave alone.
 */
export interface RateLimitTestEra {
  readonly startsAtMs: number;
  readonly endsAtMs: number;
}

/** `qa-8e-rate-limit-live.adversarial.test.ts`. */
export const QA_8E_ERA: RateLimitTestEra = {
  startsAtMs: Date.UTC(1990, 0, 1),
  endsAtMs: Date.UTC(1991, 0, 1),
};

/** `delete-rate-limit-counters-for-tests.live.test.ts`. */
export const COUNTER_DELETE_SUITE_ERA: RateLimitTestEra = {
  startsAtMs: Date.UTC(2010, 0, 1),
  endsAtMs: Date.UTC(2011, 0, 1),
};

/** `neon-rate-limit-store.test.ts` and the contract suite it runs, `rate-limit-store-contract.ts`. */
export const CONTRACT_SUITE_ERA: RateLimitTestEra = {
  startsAtMs: Date.UTC(2001, 0, 1),
  endsAtMs: Date.UTC(2002, 0, 1),
};

/** `neon-rate-limit-totals.live.test.ts`. */
export const TOTALS_SUITE_ERA: RateLimitTestEra = {
  startsAtMs: Date.UTC(2015, 0, 1),
  endsAtMs: Date.UTC(2016, 0, 1),
};

/**
 * `qa-m18-w7-prune-job-counts.live.test.ts`. The latest era, so a prune of another suite never reaches it; its own prunes
 * are scoped to organizations it creates, so they reach no other suite's rows either.
 */
export const W7_PRUNE_JOB_COUNTS_ERA: RateLimitTestEra = {
  startsAtMs: Date.UTC(2020, 0, 1),
  endsAtMs: Date.UTC(2021, 0, 1),
};

/**
 * `neon-platform-rate-limit-store.live.test.ts`, on `platform_rate_limit_counters`: the counter of the whole platform,
 * which no organization's suite writes. Its own windows lie here and it never prunes past this era. (The contract it runs
 * keeps its own, `CONTRACT_SUITE_ERA`'s, on the same table.)
 */
export const PLATFORM_COUNTER_SUITE_ERA: RateLimitTestEra = {
  startsAtMs: Date.UTC(2005, 0, 1),
  endsAtMs: Date.UTC(2006, 0, 1),
};

/**
 * `platform-rate-limit-prune.live.test.ts`. Later than every era a platform suite writes in, so its prune instants reach
 * what an interrupted run of the others left, which the file counts before it asserts a number.
 */
export const PLATFORM_PRUNE_SUITE_ERA: RateLimitTestEra = {
  startsAtMs: Date.UTC(2012, 0, 1),
  endsAtMs: Date.UTC(2013, 0, 1),
};
