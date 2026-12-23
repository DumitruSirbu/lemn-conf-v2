import { neon } from "@neondatabase/serverless";
import type { NeonQueryFunction } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { runMigrations } from "../src/migrate.js";
import { NeonPlatformRateLimitStore } from "../src/neon-platform-rate-limit-store.js";
import { NeonRateLimitStore } from "../src/neon-rate-limit-store.js";
import type { RateLimitBucket } from "../src/rate-limit-store.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import {
  HOUR_MS,
  randomBucketKey,
} from "./support/rate-limit-store-contract.js";
import { PLATFORM_PRUNE_SUITE_ERA } from "./support/rate-limit-test-eras.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { holdExclusiveTestSchemaLock } from "./support/test-schema-lock.js";

// Exclusive: a prune removes every expired row of the platform table, whoever wrote it, and the file asserts what it
// removed. No other file of this table runs beside it.
holdExclusiveTestSchemaLock();

const SUITE_NAME =
  "the platform counter's prune, beside the organizations' (live test database)";
const SLUG_MARKER = "m23w3-prune-live-";
const NOW = new Date(PLATFORM_PRUNE_SUITE_ERA.startsAtMs + 100 * HOUR_MS);

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * W3-5 on Postgres (M23 W3, the plan's section 10): what the nightly prune's platform step does to the real table, which
 * the offline route tests cannot show. The step is `NeonPlatformRateLimitStore.pruneExpired`; persistence cannot import
 * the route, so the route's own answers (`503` with the code, the other side still pruned) stay with its tests on fakes.
 *
 * Rows are planted through the store's own hit path, then counted **as the owner**, before and after, and every count
 * is asserted non-zero first, so a prune that removed nothing, or everything, cannot read as success. The instant is in
 * this file's era, later than every era another file of the table writes in, so it also reaches what an interrupted run
 * of those left; the file counts those rows before it prunes and asserts the removed number against them.
 *
 * The second half shows the platform step and an organization's step each remove their own table's rows and nothing of
 * the other's, and that one organization's prune never reaches a second organization's expired row.
 */
const keysWritten: string[] = [];

function newKey(): string {
  const key = randomBucketKey();
  keysWritten.push(key);
  return key;
}

const window = (startsAtMs: number, endsAtMs: number) => ({
  startsAt: new Date(startsAtMs),
  endsAt: new Date(endsAtMs),
});

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let sql: NeonQueryFunction<false, false>;
  let organizations: TestOrganizationPair;
  const platform = () => new NeonPlatformRateLimitStore(liveTestDatabaseUrl);
  const organizationsStore = (organization: TestOrganizationPair["a"]) =>
    new NeonRateLimitStore(
      openScopedExecutor(organization, liveTestDatabaseUrl),
    );

  async function platformRowsOf(keys: readonly string[]): Promise<number> {
    const [row] = (await sql`
      select count(*)::int as n from platform_rate_limit_counters where bucket_key = any(${keys}::text[])
    `) as { n: number }[];
    return row?.n ?? Number.NaN;
  }

  async function organizationRowsOf(keys: readonly string[]): Promise<number> {
    const [row] = (await sql`
      select count(*)::int as n from rate_limit_counters where bucket_key = any(${keys}::text[])
    `) as { n: number }[];
    return row?.n ?? Number.NaN;
  }

  /** Rows of the platform table that ended by `NOW` and are none of this file's: what an interrupted run left. */
  async function strangersExpiredAtNow(): Promise<number> {
    const [row] = (await sql`
      select count(*)::int as n from platform_rate_limit_counters
      where window_end <= ${NOW.toISOString()}::timestamptz and bucket_key <> all(${keysWritten}::text[])
    `) as { n: number }[];
    return row?.n ?? Number.NaN;
  }

  async function sweep(): Promise<void> {
    await sql`delete from platform_rate_limit_counters where bucket_key = any(${keysWritten}::text[])`;
    await sql`delete from rate_limit_counters where bucket_key = any(${keysWritten}::text[])`;
  }

  beforeAll(async () => {
    sql = neon(liveTestDatabaseUrl);
    await runMigrations(liveTestDatabaseUrl);
    organizations = await createTestOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
    );
  });

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    await sweep();
    await removeMarkedOrganizations(liveTestDatabaseUrl, SLUG_MARKER, [
      "rate_limit_counters",
    ]);
  });

  describe("the platform step", () => {
    it("removes the windows that ended at or before the instant, the one that ends at it included, and no later one, and answers how many", async () => {
      const nowMs = NOW.getTime();
      const endingAtNow: RateLimitBucket = {
        key: newKey(),
        window: window(nowMs - HOUR_MS, nowMs),
      };
      const endedEarlier: RateLimitBucket = {
        key: newKey(),
        window: window(nowMs - 3 * HOUR_MS, nowMs - 2 * HOUR_MS),
      };
      const longDayAgo: RateLimitBucket = {
        key: newKey(),
        window: window(nowMs - 48 * HOUR_MS, nowMs - 24 * HOUR_MS),
      };
      const endingOneMillisecondLater: RateLimitBucket = {
        key: newKey(),
        window: window(nowMs - HOUR_MS + 1, nowMs + 1),
      };
      const stillRunning: RateLimitBucket = {
        key: newKey(),
        window: window(nowMs, nowMs + HOUR_MS),
      };
      const expired = [endingAtNow, endedEarlier, longDayAgo];
      const kept = [endingOneMillisecondLater, stillRunning];
      await platform().recordHits([...expired, ...kept]);
      await platform().recordHits([endedEarlier]);
      const expiredKeys = expired.map(({ key }) => key);
      const keptKeys = kept.map(({ key }) => key);
      const strangers = await strangersExpiredAtNow();

      const before = {
        expired: await platformRowsOf(expiredKeys),
        kept: await platformRowsOf(keptKeys),
      };
      const removed = await platform().pruneExpired(NOW);
      const after = {
        expired: await platformRowsOf(expiredKeys),
        kept: await platformRowsOf(keptKeys),
      };

      expect(before).toEqual({ expired: 3, kept: 2 });
      expect(removed).toBe(3 + strangers);
      expect(after).toEqual({ expired: 0, kept: 2 });
      expect(await platform().pruneExpired(NOW)).toBe(0);
      expect(await platformRowsOf(keptKeys)).toBe(2);
    });

    it("counts a kept window on from where it was, and starts a pruned bucket again at 1", async () => {
      const nowMs = NOW.getTime();
      const gone: RateLimitBucket = {
        key: newKey(),
        window: window(nowMs - 10 * HOUR_MS, nowMs - 9 * HOUR_MS),
      };
      const running: RateLimitBucket = {
        key: newKey(),
        window: window(nowMs, nowMs + HOUR_MS),
      };
      await platform().recordHits([gone]);
      await platform().recordHits([gone]);
      await platform().recordHits([running]);
      await platform().pruneExpired(NOW);

      expect(await platform().recordHits([running])).toEqual([2]);
      expect(await platform().recordHits([gone])).toEqual([1]);
    });
  });

  describe("the platform step and an organization's step", () => {
    it("each remove their own table's expired rows and nothing of the other's, and an organization's never reaches another's", async () => {
      const nowMs = NOW.getTime();
      const expiredWindow = window(nowMs - 6 * HOUR_MS, nowMs - 5 * HOUR_MS);
      const platformKey = newKey();
      const ownOfA = newKey();
      const ownOfB = newKey();
      await platform().recordHits([
        { key: platformKey, window: expiredWindow },
      ]);
      await organizationsStore(organizations.a).recordHits([
        { key: ownOfA, window: expiredWindow },
      ]);
      await organizationsStore(organizations.b).recordHits([
        { key: ownOfB, window: expiredWindow },
      ]);
      const before = {
        platform: await platformRowsOf([platformKey]),
        organizations: await organizationRowsOf([ownOfA, ownOfB]),
      };

      await platform().pruneExpired(NOW);
      const afterPlatformStep = {
        platform: await platformRowsOf([platformKey]),
        organizations: await organizationRowsOf([ownOfA, ownOfB]),
      };
      const removedForA = await organizationsStore(
        organizations.a,
      ).pruneExpired(NOW);
      const afterOrganizationAStep = {
        ownOfA: await organizationRowsOf([ownOfA]),
        ownOfB: await organizationRowsOf([ownOfB]),
      };

      expect(before).toEqual({ platform: 1, organizations: 2 });
      expect(afterPlatformStep).toEqual({ platform: 0, organizations: 2 });
      expect(removedForA).toBe(1);
      expect(afterOrganizationAStep).toEqual({ ownOfA: 0, ownOfB: 1 });
    });

    it("leaves the platform row in place when only an organization's step runs", async () => {
      const nowMs = NOW.getTime();
      const expiredWindow = window(nowMs - 8 * HOUR_MS, nowMs - 7 * HOUR_MS);
      const platformKey = newKey();
      const ownOfB = newKey();
      await platform().recordHits([
        { key: platformKey, window: expiredWindow },
      ]);
      await organizationsStore(organizations.b).recordHits([
        { key: ownOfB, window: expiredWindow },
      ]);

      await organizationsStore(organizations.b).pruneExpired(NOW);

      expect(await platformRowsOf([platformKey])).toBe(1);
      expect(await organizationRowsOf([ownOfB])).toBe(0);
    });
  });
});
