import { randomBytes } from "node:crypto";

import { neon } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { runMigrations } from "../src/migrate.js";
import { NeonCspReportStore } from "../src/neon-csp-report-store.js";
import { NeonRateLimitStore } from "../src/neon-rate-limit-store.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import type { OrganizationId } from "../src/organization-directory.js";
import {
  RateLimitStoreError,
  RateLimitWindowConflictError,
} from "../src/rate-limit-store.js";
import type { RateLimitBucket } from "../src/rate-limit-store.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import { aBareRow } from "./support/csp-report-fixtures.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { rejectionOf } from "./support/rejection-of.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: every row this file writes is under a key it mints and one of two organizations it creates (ids from 3), and
// it asserts no whole-table figure.
holdSharedTestSchemaLock();

const SUITE_NAME =
  "M18 W1b tenant isolation of the counters and the ring (live test database)";
if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * M18 W1b, QA: what the store's own contract suite does not read back as owner. Every claim below is made against rows
 * the owner connection reads directly (with `organization_id` shown), and every read-back first shows a non-empty set,
 * so "nothing changed" is never a statement about an empty table.
 */

const SLUG_MARKER = "qa-m18-w1b-live-";
const HOUR_MS = 3_600_000;
const ERA_START_MS = Date.UTC(2005, 0, 1);
const FAR_FUTURE = new Date(Date.UTC(2100, 0, 1));
const NO_SUCH_ORGANIZATION = parseOrganizationId(999_999_999);
const CONCURRENT_HITS = 12;

function hourWindow(hourNumber: number) {
  const startsAt = new Date(ERA_START_MS + hourNumber * HOUR_MS);
  return { startsAt, endsAt: new Date(startsAt.getTime() + HOUR_MS) };
}

interface CounterRow {
  readonly bucket_key: string;
  readonly organization_id: string;
  readonly hits: number;
  readonly window_end: string;
}

const keysWritten: string[] = [];

function newKey(): string {
  const key = randomBytes(32).toString("hex");
  keysWritten.push(key);
  return key;
}

function bucketIn(hourNumber: number): RateLimitBucket {
  return { key: newKey(), window: hourWindow(hourNumber) };
}

function ascending(counts: readonly number[]): number[] {
  return [...counts].sort((left, right) => left - right);
}

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let organizations: TestOrganizationPair;
  const sql = () => neon(liveTestDatabaseUrl);

  const storeOf = (organization: OrganizationId) =>
    new NeonRateLimitStore(
      openScopedExecutor(organization, liveTestDatabaseUrl),
    );

  async function countersOf(keys: readonly string[]): Promise<CounterRow[]> {
    const rows = (await sql()`
      select bucket_key, organization_id::text as organization_id, hits, window_end::text as window_end
      from rate_limit_counters where bucket_key = any(${keys})
      order by bucket_key
    `) as CounterRow[];
    return rows;
  }

  async function rowsOfOrganization(
    organization: OrganizationId,
  ): Promise<number> {
    const rows = await sql()`
      select bucket_key from rate_limit_counters
      where organization_id = ${organization}::bigint and bucket_key = any(${keysWritten})
    `;
    return rows.length;
  }

  beforeAll(async () => {
    await runMigrations(liveTestDatabaseUrl);
    organizations = await createTestOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
    );
  });

  afterAll(async () => {
    await sql()`delete from rate_limit_counters where bucket_key = any(${keysWritten})`;
    await removeMarkedOrganizations(liveTestDatabaseUrl, SLUG_MARKER, [
      "rate_limit_counters",
      "csp_reports",
    ]);
  });

  it("stamps each counter row with the organization of the store that wrote it, and counts each key in its own row", async () => {
    const [a, b] = [storeOf(organizations.a), storeOf(organizations.b)];
    const [ownBucket, rivalBucket] = [bucketIn(1), bucketIn(1)];

    for (let hit = 0; hit < 3; hit += 1) await a.recordHits([ownBucket]);
    for (let hit = 0; hit < 2; hit += 1) await b.recordHits([rivalBucket]);

    const rows = await countersOf([ownBucket.key, rivalBucket.key]);
    expect(rows).toHaveLength(2);
    expect(
      rows.map(({ bucket_key, organization_id, hits }) => [
        bucket_key,
        organization_id,
        hits,
      ]),
    ).toEqual(
      [
        [ownBucket.key, String(organizations.a), 3],
        [rivalBucket.key, String(organizations.b), 2],
      ].sort(([first], [second]) =>
        String(first).localeCompare(String(second)),
      ),
    );
  });

  it("lets one organization's prune remove none of the other's expired rows, which the owner finds exactly as planted", async () => {
    const [a, b] = [storeOf(organizations.a), storeOf(organizations.b)];
    const expired = hourWindow(2);
    const ownPlanted = [0, 1, 2].map(() => ({
      key: newKey(),
      window: expired,
    }));
    const rivalPlanted = [0, 1].map(() => ({ key: newKey(), window: expired }));
    await a.recordHits(ownPlanted);
    await b.recordHits(rivalPlanted);
    const before = await countersOf(
      [...ownPlanted, ...rivalPlanted].map(({ key }) => key),
    );
    expect(before).toHaveLength(5);

    const removedByRival = await b.pruneExpired(FAR_FUTURE);
    const afterRivalPrune = await countersOf(
      [...ownPlanted, ...rivalPlanted].map(({ key }) => key),
    );

    expect(removedByRival).toBeGreaterThanOrEqual(rivalPlanted.length);
    expect(afterRivalPrune.map(({ bucket_key }) => bucket_key)).toEqual(
      before
        .filter(
          ({ organization_id }) => organization_id === String(organizations.a),
        )
        .map(({ bucket_key }) => bucket_key),
    );
    expect(afterRivalPrune).toHaveLength(ownPlanted.length);
    expect(await a.pruneExpired(FAR_FUTURE)).toBeGreaterThanOrEqual(
      ownPlanted.length,
    );
    expect(await rowsOfOrganization(organizations.a)).toBe(0);
  });

  it("prunes at exactly the window's end and not a millisecond before, for each organization on its own", async () => {
    const [a, b] = [storeOf(organizations.a), storeOf(organizations.b)];
    const window = hourWindow(3);
    const [ownBucket, rivalBucket] = [
      { key: newKey(), window },
      { key: newKey(), window },
    ];
    await a.recordHits([ownBucket]);
    await b.recordHits([rivalBucket]);
    const justBefore = new Date(window.endsAt.getTime() - 1);

    const earlyByOwn = await a.pruneExpired(justBefore);
    const earlyByRival = await b.pruneExpired(justBefore);
    const stillThere = await countersOf([ownBucket.key, rivalBucket.key]);
    const atTheEndByRival = await b.pruneExpired(window.endsAt);
    const afterRivalAtTheEnd = await countersOf([
      ownBucket.key,
      rivalBucket.key,
    ]);

    expect(stillThere).toHaveLength(2);
    expect(earlyByOwn + earlyByRival).toBe(0);
    expect(atTheEndByRival).toBe(1);
    expect(afterRivalAtTheEnd.map(({ bucket_key }) => bucket_key)).toEqual([
      ownBucket.key,
    ]);
    expect(await a.pruneExpired(window.endsAt)).toBe(1);
  });

  it("totals the same window of two organizations apart, with the figure judged against each one's own counts", async () => {
    const [a, b] = [storeOf(organizations.a), storeOf(organizations.b)];
    const window = hourWindow(4);
    const [ownBefore, rivalBefore] = [
      await a.totalsOfWindow(window, 1),
      await b.totalsOfWindow(window, 1),
    ];
    const ownBucket = { key: newKey(), window };
    const rivalBuckets = [0, 1].map(() => ({ key: newKey(), window }));
    for (let hit = 0; hit < 5; hit += 1) await a.recordHits([ownBucket]);
    await b.recordHits(rivalBuckets);

    const [own, rival] = [
      await a.totalsOfWindow(window, 1),
      await b.totalsOfWindow(window, 1),
    ];

    expect(own.buckets - ownBefore.buckets).toBe(1);
    expect(own.aboveFigure - ownBefore.aboveFigure).toBe(1);
    expect(own.largestCount).toBeGreaterThanOrEqual(5);
    expect(rival.buckets - rivalBefore.buckets).toBe(2);
    expect(rival.aboveFigure - rivalBefore.aboveFigure).toBe(0);
    expect(rival.largestCount).toBeLessThan(5);
  });

  it("refuses a rival's hit on a key the owner organization holds even when it states another window end, and leaves that row exactly as it was", async () => {
    const [a, b] = [storeOf(organizations.a), storeOf(organizations.b)];
    const held = bucketIn(5);
    await a.recordHits([held]);
    await a.recordHits([held]);
    const [rowBefore] = await countersOf([held.key]);
    expect(rowBefore).toBeDefined();
    const longerEnd = {
      key: held.key,
      window: {
        startsAt: held.window.startsAt,
        endsAt: new Date(held.window.endsAt.getTime() + HOUR_MS),
      },
    };

    const sameEnd = await rejectionOf(b.recordHits([held]));
    const otherEnd = await rejectionOf(b.recordHits([longerEnd]));

    expect(sameEnd).toBeInstanceOf(RateLimitStoreError);
    expect(otherEnd).not.toBeInstanceOf(RateLimitWindowConflictError);
    expect(otherEnd).toBeInstanceOf(RateLimitStoreError);
    expect(await countersOf([held.key])).toEqual([rowBefore]);
  });

  it("leaves the holder's row as it was when a rival's request lists it beside a bucket of the rival's own", async () => {
    const [a, b] = [storeOf(organizations.a), storeOf(organizations.b)];
    const held = bucketIn(6);
    const own = bucketIn(6);
    await a.recordHits([held]);
    const [rowBefore] = await countersOf([held.key]);
    expect(rowBefore).toBeDefined();

    const refusal = await rejectionOf(b.recordHits([own, held]));

    expect(refusal).toBeInstanceOf(RateLimitStoreError);
    expect(await countersOf([held.key])).toEqual([rowBefore]);
  });

  it("totals and prunes nothing of any other organization for an organization that does not exist, whatever the instant", async () => {
    const [a, ghost] = [
      storeOf(organizations.a),
      storeOf(NO_SUCH_ORGANIZATION),
    ];
    const window = hourWindow(7);
    const planted = { key: newKey(), window };
    await a.recordHits([planted]);
    const before = await countersOf([planted.key]);
    expect(before).toHaveLength(1);

    const totals = await ghost.totalsOfWindow(window, 0);
    const removed = await ghost.pruneExpired(FAR_FUTURE);

    expect(totals).toEqual({ buckets: 0, aboveFigure: 0, largestCount: 0 });
    expect(removed).toBe(0);
    expect(await countersOf([planted.key])).toEqual(before);
  });

  it("returns counts 1 to N once each for each organization's own key under concurrent hits while the other prunes", async () => {
    const [a, b] = [storeOf(organizations.a), storeOf(organizations.b)];
    const window = hourWindow(8);
    const [ownBucket, rivalBucket] = [
      { key: newKey(), window },
      { key: newKey(), window },
    ];
    const counts = Array.from(
      { length: CONCURRENT_HITS },
      (_unused, index) => index + 1,
    );

    const [ownAnswers, rivalAnswers] = await Promise.all([
      Promise.all(counts.map(() => a.recordHits([ownBucket]))),
      Promise.all(counts.map(() => b.recordHits([rivalBucket]))),
      Promise.all(
        counts.map(() => b.pruneExpired(new Date(window.startsAt.getTime()))),
      ),
    ]);

    expect(ascending(ownAnswers.flat())).toEqual(counts);
    expect(ascending(rivalAnswers.flat())).toEqual(counts);
    const rows = await countersOf([ownBucket.key, rivalBucket.key]);
    expect(rows.map(({ hits }) => hits)).toEqual([
      CONCURRENT_HITS,
      CONCURRENT_HITS,
    ]);
  });

  it("stores no report in an organization that owns no cursor, and leaves the owner's read of that organization's ring and cursor empty", async () => {
    const store = new NeonCspReportStore(
      openScopedExecutor(organizations.a, liveTestDatabaseUrl),
    );
    const noMark = "c".repeat(64);

    const refusal = await rejectionOf(store.recordReport(aBareRow(noMark)));

    const reports = await sql()`
      select slot from csp_reports where organization_id = ${organizations.a}::bigint
    `;
    const cursors = await sql()`
      select organization_id from csp_report_cursor where organization_id = ${organizations.a}::bigint
    `;
    expect(refusal).toBeInstanceOf(Error);
    expect([reports.length, cursors.length]).toEqual([0, 0]);
  });
});
