import { randomBytes } from "node:crypto";

import { neon } from "@neondatabase/serverless";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { openJobScopedExecutor } from "../src/job-scoped-executor.js";
import { runMigrations } from "../src/migrate.js";
import { NeonRateLimitStore } from "../src/neon-rate-limit-store.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { W7_PRUNE_JOB_COUNTS_ERA } from "./support/rate-limit-test-eras.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: this file writes counter rows under random keys for organizations it creates, asserts no whole-table figure and needs the schema intact.
holdSharedTestSchemaLock();

const SUITE_NAME =
  "the rate-limit prune over the job executor (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * M18 W7 C1.4 [N], prune (slice A2). The prune's store is `NeonRateLimitStore` over `openJobScopedExecutor`; this file
 * runs its removal against the test database for two organizations at the cutoffs the nightly job steps through (every
 * hour from 25 hours before the clock to 1 hour before it) and compares what each removed with the owner's count of that
 * organization's expired rows, read before the run and asserted greater than 0. Afterwards the organization has no expired
 * row, every unexpired row of both organizations is still there, and the other organization's expired rows were not
 * touched by this one's run. No transient failure is repeated here, so the removed count is exact, not `removedAtLeast`'s
 * lower bound. **What this does not run:** `pruneEveryOrganization` and the cron route, which are `apps/web` code
 * (`apps/web` has no live harness) and which the web tests cover on fakes and at the job wire. The rows lie in this
 * file's era of `rate-limit-test-eras.ts`, `W7_PRUNE_JOB_COUNTS_ERA`; the organizations are this file's own (ids from 3, never organization 2)
 * and `afterAll` removes their rows and the organizations (ADR 0151).
 */
const SLUG_MARKER = "w7-prune-job-counts-live-";
const HOUR_MS = 3_600_000;
const NOW = new Date(
  W7_PRUNE_JOB_COUNTS_ERA.startsAtMs + 152 * 24 * HOUR_MS + 3.5 * HOUR_MS,
);
const NEWEST_CUTOFF = new Date(NOW.getTime() - HOUR_MS);
const OLDEST_CUTOFF_HOURS_BEFORE_NOW = 25;
const KEY_BYTES = 32;

/** Where a window ends, in hours from the clock; a negative number is in the past. */
const EXPIRED_ENDS = [-40, -26, -3];
const KEPT_ENDS = [-0.5, 0.5];

interface PlantedRows {
  readonly expiredPerWindow: number;
  readonly keptEnds: readonly number[];
}

/** Two expired rows in each expired window for the first organization; one for the second, so the counts differ. */
const PLAN = {
  a: { expiredPerWindow: 2, keptEnds: KEPT_ENDS },
  b: { expiredPerWindow: 1, keptEnds: [-0.5, -0.5, 0.5] },
} as const satisfies Record<keyof TestOrganizationPair, PlantedRows>;
type Which = keyof TestOrganizationPair;

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let organizations: TestOrganizationPair;
  const sql = () => neon(liveTestDatabaseUrl);

  const storeOf = (organization: Which) =>
    new NeonRateLimitStore(
      openJobScopedExecutor(organizations[organization], liveTestDatabaseUrl),
    );

  async function plantWindow(
    organization: Which,
    endsHoursFromNow: number,
  ): Promise<void> {
    const end = new Date(NOW.getTime() + endsHoursFromNow * HOUR_MS);
    const start = new Date(end.getTime() - HOUR_MS);
    await sql()`
      insert into rate_limit_counters (organization_id, bucket_key, window_start, window_end, hits)
      values (${organizations[organization]}::bigint, ${randomBytes(KEY_BYTES).toString("hex")},
        ${start.toISOString()}::timestamptz, ${end.toISOString()}::timestamptz, 1)
    `;
  }

  async function plantFor(organization: Which): Promise<void> {
    const { expiredPerWindow, keptEnds } = PLAN[organization];
    for (const end of EXPIRED_ENDS) {
      for (let row = 0; row < expiredPerWindow; row += 1) {
        await plantWindow(organization, end);
      }
    }
    for (const end of keptEnds) await plantWindow(organization, end);
  }

  async function clearBoth(): Promise<void> {
    await sql()`
      delete from rate_limit_counters
      where organization_id in (${organizations.a}::bigint, ${organizations.b}::bigint)
    `;
  }

  /** The owner's counts of one organization's rows: the oracle, read outside any job executor. */
  async function ownerCountsOf(
    organization: Which,
  ): Promise<{ expired: number; kept: number }> {
    const [row] = (await sql()`
      select
        (count(bucket_key) filter (where window_end <= ${NEWEST_CUTOFF.toISOString()}::timestamptz))::int as expired,
        (count(bucket_key) filter (where window_end > ${NEWEST_CUTOFF.toISOString()}::timestamptz))::int as kept
      from rate_limit_counters where organization_id = ${organizations[organization]}::bigint
    `) as { expired: number; kept: number }[];
    return { expired: row?.expired ?? 0, kept: row?.kept ?? 0 };
  }

  /** The steps of one night: a removal at each hourly cutoff, oldest first; the sum is what the job reports. */
  async function pruneAsTheNightDoes(organization: Which): Promise<number> {
    const store = storeOf(organization);
    let removed = 0;
    for (let hours = OLDEST_CUTOFF_HOURS_BEFORE_NOW; hours >= 1; hours -= 1) {
      removed += await store.pruneExpired(
        new Date(NOW.getTime() - hours * HOUR_MS),
      );
    }
    return removed;
  }

  beforeAll(async () => {
    await runMigrations(liveTestDatabaseUrl);
    organizations = await createTestOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
    );
  });

  beforeEach(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    await clearBoth();
    await plantFor("a");
    await plantFor("b");
  });

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    await removeMarkedOrganizations(liveTestDatabaseUrl, SLUG_MARKER, [
      "rate_limit_counters",
    ]);
  });

  it("plants a non-zero count of expired and of unexpired rows for each organization, and different ones for the two", async () => {
    const [first, second] = [
      await ownerCountsOf("a"),
      await ownerCountsOf("b"),
    ];

    expect(first.expired).toBeGreaterThan(0);
    expect(first.kept).toBeGreaterThan(0);
    expect(second.expired).toBeGreaterThan(0);
    expect(second.kept).toBeGreaterThan(0);
    expect(first).not.toEqual(second);
  });

  it("removes exactly the first organization's expired rows, leaves every unexpired row of both, and does not touch the second's", async () => {
    const [first, second] = [
      await ownerCountsOf("a"),
      await ownerCountsOf("b"),
    ];
    expect(first.expired).toBeGreaterThan(0);

    const removed = await pruneAsTheNightDoes("a");

    expect(removed).toBe(first.expired);
    expect(await ownerCountsOf("a")).toEqual({ expired: 0, kept: first.kept });
    expect(await ownerCountsOf("b")).toEqual(second);
  });

  it("then removes exactly the second organization's, whichever of the two runs first", async () => {
    const [first, second] = [
      await ownerCountsOf("a"),
      await ownerCountsOf("b"),
    ];
    expect(second.expired).toBeGreaterThan(0);

    const removed = await pruneAsTheNightDoes("b");

    expect(removed).toBe(second.expired);
    expect(await ownerCountsOf("b")).toEqual({
      expired: 0,
      kept: second.kept,
    });
    expect(await ownerCountsOf("a")).toEqual(first);
  });

  it("removes nothing on a second night: what the first removed is gone and no unexpired row goes", async () => {
    await pruneAsTheNightDoes("a");
    const afterFirstNight = await ownerCountsOf("a");

    const removedAgain = await pruneAsTheNightDoes("a");

    expect(removedAgain).toBe(0);
    expect(await ownerCountsOf("a")).toEqual(afterFirstNight);
  });

  it("changes both counts, and still removes each organization's own expired count, when one expired row moves from the first organization to the second", async () => {
    const before = [await ownerCountsOf("a"), await ownerCountsOf("b")];
    await sql()`
      update rate_limit_counters set organization_id = ${organizations.b}::bigint
      where ctid = (
        select ctid from rate_limit_counters
        where organization_id = ${organizations.a}::bigint and window_end <= ${NEWEST_CUTOFF.toISOString()}::timestamptz
        limit 1
      )
    `;
    const [first, second] = [
      await ownerCountsOf("a"),
      await ownerCountsOf("b"),
    ];
    expect(first.expired).toBe((before[0]?.expired ?? 0) - 1);
    expect(second.expired).toBe((before[1]?.expired ?? 0) + 1);

    expect(await pruneAsTheNightDoes("a")).toBe(first.expired);
    expect(await pruneAsTheNightDoes("b")).toBe(second.expired);
  });

  describe("the comparison turns red for a prune that is wrong", () => {
    it("a store wired to the other organization removes that organization's count, not the one asked for", async () => {
      const first = await ownerCountsOf("a");
      expect(first.expired).toBeGreaterThan(0);

      const removedByTheSecondsStore = await pruneAsTheNightDoes("b");

      expect(removedByTheSecondsStore).not.toBe(first.expired);
      expect((await ownerCountsOf("a")).expired).toBe(first.expired);
    });

    it("a prune that stops at a cutoff too early leaves expired rows behind, so the organization is not empty", async () => {
      const first = await ownerCountsOf("a");
      const store = storeOf("a");

      const removed = await store.pruneExpired(
        new Date(NOW.getTime() - OLDEST_CUTOFF_HOURS_BEFORE_NOW * HOUR_MS),
      );

      expect(removed).toBeLessThan(first.expired);
      expect((await ownerCountsOf("a")).expired).toBeGreaterThan(0);
    });
  });
});
