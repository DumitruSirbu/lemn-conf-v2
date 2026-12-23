import { randomBytes } from "node:crypto";

import { NeonDbError, neon } from "@neondatabase/serverless";
import type { NeonQueryFunction } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { runMigrations } from "../src/migrate.js";
import { NeonPlatformRateLimitStore } from "../src/neon-platform-rate-limit-store.js";
import { NeonRateLimitStore } from "../src/neon-rate-limit-store.js";
import {
  PLATFORM_WINDOW_CHECK_NAME,
  upsertPlatformHitsStatement,
} from "../src/platform-rate-limit-statements.js";
import { RateLimitWindowConflictError } from "../src/rate-limit-store.js";
import type { RateLimitBucket } from "../src/rate-limit-store.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import {
  describeSingleStoreRateLimitContract,
  hourWindowContaining,
} from "./support/rate-limit-store-contract.js";
import {
  CONTRACT_SUITE_ERA,
  PLATFORM_COUNTER_SUITE_ERA,
} from "./support/rate-limit-test-eras.js";
import type { RateLimitTestEra } from "./support/rate-limit-test-eras.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { holdExclusiveTestSchemaLock } from "./support/test-schema-lock.js";

// Exclusive: the contract prunes at instants of its own era and the prune file's reach later ones, on one table that no
// other suite writes, so two files of this table never run beside each other.
holdExclusiveTestSchemaLock();

const SUITE_NAME = "NeonPlatformRateLimitStore (live test database)";
const SLUG_MARKER = "m23w3-platform-live-";
const HOUR_MS = 3_600_000;

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * `NeonPlatformRateLimitStore` against the test database (M23 W3, the plan's section 10, W3-2, and I's item 7). The
 * platform counter's statements are proved by their text and by a model the statements' own text drives; that Postgres
 * answers them this way is shown here and nowhere else. The store runs over the test database's **owner** credential;
 * what the application role may do is `application-role-privileges.test.ts`'s.
 *
 * **What this file shows that the model cannot:** the contract of a counter on the real table (counts, windows, prunes,
 * totals); the window check firing **through `do update`**, as the constraint the store reads; a refused request counting
 * **nothing** of its other buckets (one statement, its own transaction, no savepoint to hide behind); **concurrent hits
 * on one bucket** answering each count once; hits listing the same buckets in **opposite orders**, with a prune
 * running beside them, never deadlocking (ADR 0149's lock order); and the platform bucket and an organization's counting
 * apart in their own tables.
 *
 * Every key is a random digest this file mints, and `afterAll` deletes the rows by those keys and by the two eras the
 * file writes in (`rate-limit-test-eras.ts`), which no other suite uses on this table. Nothing else is written.
 */
const keysWritten: string[] = [];

function newKey(): string {
  const key = randomBytes(32).toString("hex");
  keysWritten.push(key);
  return key;
}

function windowOf(era: RateLimitTestEra, hourIndex: number) {
  return hourWindowContaining(era.startsAtMs + hourIndex * HOUR_MS);
}

function dayWindowFrom(startsAt: Date) {
  return { startsAt, endsAt: new Date(startsAt.getTime() + 24 * HOUR_MS) };
}

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let sql: NeonQueryFunction<false, false>;
  let organizations: TestOrganizationPair;
  const store = () => new NeonPlatformRateLimitStore(liveTestDatabaseUrl);

  async function sweep(): Promise<void> {
    for (const era of [CONTRACT_SUITE_ERA, PLATFORM_COUNTER_SUITE_ERA]) {
      await sql`
        delete from platform_rate_limit_counters
        where window_start >= ${new Date(era.startsAtMs).toISOString()}::timestamptz
          and window_end <= ${new Date(era.endsAtMs).toISOString()}::timestamptz
      `;
    }
    await sql`delete from platform_rate_limit_counters where bucket_key = any(${keysWritten}::text[])`;
  }

  async function rowsOf(key: string) {
    return (await sql`
      select hits, window_end from platform_rate_limit_counters where bucket_key = ${key} order by window_start
    `) as { hits: number; window_end: Date }[];
  }

  beforeAll(async () => {
    sql = neon(liveTestDatabaseUrl);
    await runMigrations(liveTestDatabaseUrl);
    organizations = await createTestOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
    );
    await sweep();
  });

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    await sweep();
    await removeMarkedOrganizations(liveTestDatabaseUrl, SLUG_MARKER);
  });

  describe("the counter's contract, on the real table", () => {
    describeSingleStoreRateLimitContract({ createStore: store, newKey });
  });

  describe("a hit that states another end than the stored one", () => {
    it("is refused by the window check through do update, and the row is as it was", async () => {
      const startsAt = windowOf(PLATFORM_COUNTER_SUITE_ERA, 1).startsAt;
      const hour = { startsAt, endsAt: new Date(startsAt.getTime() + HOUR_MS) };
      const key = newKey();
      await store().recordHits([{ key, window: hour }]);

      const refusal = await store()
        .recordHits([{ key, window: dayWindowFrom(startsAt) }])
        .catch((failure: unknown) => failure);

      expect(refusal).toBeInstanceOf(RateLimitWindowConflictError);
      expect(await rowsOf(key)).toEqual([{ hits: 1, window_end: hour.endsAt }]);
    });

    it("is refused by the database under the constraint the store reads, as the driver reports it", async () => {
      const startsAt = windowOf(PLATFORM_COUNTER_SUITE_ERA, 2).startsAt;
      const hour = { startsAt, endsAt: new Date(startsAt.getTime() + HOUR_MS) };
      const day = dayWindowFrom(startsAt);
      const key = newKey();
      await store().recordHits([{ key, window: hour }]);
      const columns = {
        keys: [key],
        starts: [startsAt.toISOString()],
        ends: [day.endsAt.toISOString()],
      };

      const failure = await Promise.resolve(
        upsertPlatformHitsStatement(
          (strings, ...values) => sql(strings, ...values),
          columns,
        ),
      ).catch((caught: unknown) => caught);

      expect(failure).toBeInstanceOf(NeonDbError);
      expect(failure).toMatchObject({
        code: "23514",
        constraint: PLATFORM_WINDOW_CHECK_NAME,
      });
    });
  });

  describe("a refused request", () => {
    it("counts nothing of its other buckets, and nothing of the buckets it did not name", async () => {
      const window = windowOf(PLATFORM_COUNTER_SUITE_ERA, 3);
      const stored: RateLimitBucket = { key: newKey(), window };
      const bystander: RateLimitBucket = { key: newKey(), window };
      const second: RateLimitBucket = { key: newKey(), window };
      await store().recordHits([stored]);

      const refusal = await store()
        .recordHits([
          bystander,
          { key: stored.key, window: dayWindowFrom(window.startsAt) },
          second,
        ])
        .catch((failure: unknown) => failure);

      expect(refusal).toBeInstanceOf(RateLimitWindowConflictError);
      expect(await rowsOf(bystander.key)).toEqual([]);
      expect(await rowsOf(second.key)).toEqual([]);
      expect(await rowsOf(stored.key)).toEqual([
        { hits: 1, window_end: window.endsAt },
      ]);
    });
  });

  describe("concurrent requests", () => {
    it("answer each count of one bucket exactly once, and the table holds their sum", async () => {
      const bucket: RateLimitBucket = {
        key: newKey(),
        window: windowOf(PLATFORM_COUNTER_SUITE_ERA, 4),
      };
      const hits = 20;

      const answers = await Promise.all(
        Array.from({ length: hits }, () => store().recordHits([bucket])),
      );

      expect(answers.flat().sort((left, right) => left - right)).toEqual(
        Array.from({ length: hits }, (_, index) => index + 1),
      );
      expect((await rowsOf(bucket.key)).map(({ hits: held }) => held)).toEqual([
        hits,
      ]);
    });

    it("listing the same buckets in opposite orders never deadlock, and each bucket's counts are one run of 1 to n", async () => {
      const window = windowOf(PLATFORM_COUNTER_SUITE_ERA, 5);
      const buckets: RateLimitBucket[] = [
        { key: newKey(), window },
        { key: newKey(), window },
        { key: newKey(), window },
      ];
      const requests = 12;

      const answers = await Promise.all(
        Array.from({ length: requests }, (_, index) =>
          store().recordHits(
            index % 2 === 0 ? buckets : [...buckets].reverse(),
          ),
        ),
      );

      for (const [position, bucket] of buckets.entries()) {
        const counts = answers.map((answer, index) =>
          index % 2 === 0
            ? answer[position]
            : answer[buckets.length - 1 - position],
        );
        expect(
          counts.sort((left, right) => (left ?? 0) - (right ?? 0)),
        ).toEqual(Array.from({ length: requests }, (_, index) => index + 1));
        expect((await rowsOf(bucket.key)).map(({ hits }) => hits)).toEqual([
          requests,
        ]);
      }
    });

    it("hits on expired windows and a prune that removes them wait on one another in key order: every request is answered", async () => {
      const expiredWindow = windowOf(PLATFORM_COUNTER_SUITE_ERA, 6);
      const buckets: RateLimitBucket[] = Array.from({ length: 6 }, () => ({
        key: newKey(),
        window: expiredWindow,
      }));
      await store().recordHits(buckets);

      const settled = await Promise.allSettled([
        store().pruneExpired(expiredWindow.endsAt),
        store().recordHits(buckets),
        store().recordHits([...buckets].reverse()),
        store().pruneExpired(expiredWindow.endsAt),
        store().recordHits(buckets.slice(0, 3)),
      ]);

      expect(
        settled.filter((outcome) => outcome.status === "rejected"),
      ).toEqual([]);
    });
  });

  describe("beside an organization's own counter", () => {
    it("holds one bucket for every organization's hits, while each organization's own bucket holds its own, in its own table", async () => {
      const window = windowOf(PLATFORM_COUNTER_SUITE_ERA, 7);
      const shared: RateLimitBucket = { key: newKey(), window };
      const ownOfA: RateLimitBucket = { key: newKey(), window };
      const ownOfB: RateLimitBucket = { key: newKey(), window };
      const organizationsStoreOf = (organization: typeof organizations.a) =>
        new NeonRateLimitStore(
          openScopedExecutor(organization, liveTestDatabaseUrl),
        );

      expect(await store().recordHits([shared])).toEqual([1]);
      expect(await store().recordHits([shared])).toEqual([2]);
      expect(
        await organizationsStoreOf(organizations.a).recordHits([ownOfA]),
      ).toEqual([1]);
      expect(
        await organizationsStoreOf(organizations.b).recordHits([ownOfB]),
      ).toEqual([1]);
      expect(
        await organizationsStoreOf(organizations.a).recordHits([shared]),
      ).toEqual([1]);

      expect(
        await sql`select bucket_key from platform_rate_limit_counters where bucket_key = any(${[ownOfA.key, ownOfB.key]}::text[])`,
      ).toEqual([]);
      expect(
        await sql`select hits from rate_limit_counters where bucket_key = ${shared.key} and organization_id = ${organizations.a}::bigint`,
      ).toEqual([{ hits: 1 }]);
      expect(await rowsOf(shared.key)).toEqual([
        { hits: 2, window_end: window.endsAt },
      ]);
    });
  });
});
