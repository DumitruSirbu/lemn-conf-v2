import { neon } from "@neondatabase/serverless";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { openJobScopedExecutor } from "../src/job-scoped-executor.js";
import { runMigrations } from "../src/migrate.js";
import { NeonDailyAllowanceStore } from "../src/neon-daily-allowance-store.js";
import {
  lemnariaEntitlementRowCounts,
  newTestAccountId,
  plantAllowanceUsage,
  removeEntitlementTestOrganizations,
  requireCount,
} from "./support/entitlement-test-rows.js";
import type { EntitlementRowCounts } from "./support/entitlement-test-rows.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { createTestOrganizations } from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { holdExclusiveTestSchemaLock } from "./support/test-schema-lock.js";

// Exclusive, as the census requires of a file that asserts a count: the counts here are of its own two organizations'
// rows and never of the whole table, but a prune is a delete and the file reads the counts it compares against.
holdExclusiveTestSchemaLock();

const SUITE_NAME =
  "the daily allowance's prune over the job executor, two organizations (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * M21 W3 (criteria W3-8 and W3-11), in the shape of `qa-m18-w7-prune-job-counts.live.test.ts`. Rows are planted for
 * two test organizations on days 40 and 1 before the cutoff, on the cutoff and 1 after it, with different counts for the
 * two. `pruneDaysBefore(cutoff)` over `openJobScopedExecutor`, as the nightly job sends it, must remove exactly the
 * organization's own rows before the cutoff, the count the owner read before and more than 0, keep the cutoff day and
 * every later one, leave the other organization's rows as they were, and remove nothing on a second run. The two
 * controls turn the comparison red for a store wired to the wrong organization and for a cutoff one day too early.
 * The organizations are this file's own (ids from 3, never 1 or 2); `afterAll` removes their rows and then them, and
 * shows none is left (ADR 0151).
 */
const SLUG_MARKER = "m21-allowance-prune-live-";
const SETUP_TIMEOUT_MS = 120_000;
const CUTOFF = "2001-08-15";
const DAYS_BEFORE_THE_CUTOFF = [40, 1] as const;
const DAYS_FROM_THE_CUTOFF = [0, 1] as const;
const DAY_MS = 86_400_000;
type Which = keyof TestOrganizationPair;

/** The accounts of each organization on each planted day: different numbers, so the two removed counts differ. */
const ACCOUNTS_PER_DAY = { a: 2, b: 3 } as const satisfies Record<
  Which,
  number
>;

interface OwnerCounts {
  readonly before: number;
  readonly kept: number;
}

function dayAt(offsetFromTheCutoff: number): string {
  const cutoffMs = Date.parse(`${CUTOFF}T00:00:00.000Z`);
  return new Date(cutoffMs + offsetFromTheCutoff * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let organizations: TestOrganizationPair;
  let lemnariaBefore: EntitlementRowCounts;
  const owner = () => neon(liveTestDatabaseUrl);

  const jobStoreOf = (organization: Which) =>
    new NeonDailyAllowanceStore(
      openJobScopedExecutor(organizations[organization], liveTestDatabaseUrl),
    );

  async function plantFor(organization: Which): Promise<void> {
    const offsets = [
      ...DAYS_BEFORE_THE_CUTOFF.map((days) => -days),
      ...DAYS_FROM_THE_CUTOFF,
    ];
    for (const offset of offsets) {
      for (
        let account = 0;
        account < ACCOUNTS_PER_DAY[organization];
        account += 1
      ) {
        await plantAllowanceUsage(liveTestDatabaseUrl, {
          organizationId: organizations[organization],
          accountId: newTestAccountId(),
          day: dayAt(offset),
          used: 1 + account,
        });
      }
    }
  }

  async function clearBoth(): Promise<void> {
    await owner().query(
      "delete from daily_allowance_usage where organization_id in ($1::bigint, $2::bigint)",
      [organizations.a, organizations.b],
    );
  }

  /** The owner's counts of one organization's rows: the oracle, read outside any job executor. */
  async function ownerCountsOf(organization: Which): Promise<OwnerCounts> {
    const [row] = (await owner().query(
      `select
         (count(*) filter (where day < $2::date))::int as before,
         (count(*) filter (where day >= $2::date))::int as kept
       from daily_allowance_usage where organization_id = $1::bigint`,
      [organizations[organization], CUTOFF],
    )) as { before: number; kept: number }[];
    return {
      before: requireCount(row?.before, "rows before the cutoff"),
      kept: requireCount(row?.kept, "rows from the cutoff on"),
    };
  }

  async function ownerRowsOnTheCutoffDay(organization: Which): Promise<number> {
    const [row] = (await owner().query(
      `select count(*)::int as n from daily_allowance_usage where organization_id = $1::bigint and day = $2::date`,
      [organizations[organization], CUTOFF],
    )) as { n: number }[];
    return requireCount(row?.n, "rows on the cutoff day");
  }

  beforeAll(async () => {
    await runMigrations(liveTestDatabaseUrl);
    organizations = await createTestOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
    );
    lemnariaBefore = await lemnariaEntitlementRowCounts(liveTestDatabaseUrl);
  }, SETUP_TIMEOUT_MS);

  beforeEach(async () => {
    await clearBoth();
    await plantFor("a");
    await plantFor("b");
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await removeEntitlementTestOrganizations(liveTestDatabaseUrl, SLUG_MARKER);
  }, SETUP_TIMEOUT_MS);

  it("plants a non-zero count of old and of kept rows for each organization, and different ones for the two", async () => {
    const [first, second] = [
      await ownerCountsOf("a"),
      await ownerCountsOf("b"),
    ];

    expect(first.before).toBeGreaterThan(0);
    expect(first.kept).toBeGreaterThan(0);
    expect(second.before).toBeGreaterThan(0);
    expect(second.kept).toBeGreaterThan(0);
    expect(first).not.toEqual(second);
    expect(await ownerRowsOnTheCutoffDay("a")).toBeGreaterThan(0);
  });

  it("removes exactly the first organization's rows before the cutoff, keeps the cutoff day and later ones, and leaves the second's as they were", async () => {
    const [first, second] = [
      await ownerCountsOf("a"),
      await ownerCountsOf("b"),
    ];
    const cutoffRowsBefore = await ownerRowsOnTheCutoffDay("a");
    expect(first.before).toBeGreaterThan(0);

    const removed = await jobStoreOf("a").pruneDaysBefore(CUTOFF);

    expect(removed).toBe(first.before);
    expect(await ownerCountsOf("a")).toEqual({
      before: 0,
      kept: first.kept,
    });
    expect(await ownerRowsOnTheCutoffDay("a")).toBe(cutoffRowsBefore);
    expect(await ownerCountsOf("b")).toEqual(second);
  });

  it("then removes exactly the second organization's, whichever of the two runs first", async () => {
    const [first, second] = [
      await ownerCountsOf("a"),
      await ownerCountsOf("b"),
    ];
    expect(second.before).toBeGreaterThan(0);

    const removed = await jobStoreOf("b").pruneDaysBefore(CUTOFF);

    expect(removed).toBe(second.before);
    expect(await ownerCountsOf("b")).toEqual({
      before: 0,
      kept: second.kept,
    });
    expect(await ownerCountsOf("a")).toEqual(first);
  });

  it("removes nothing on a second run: what the first removed is gone and no kept row goes", async () => {
    await jobStoreOf("a").pruneDaysBefore(CUTOFF);
    const afterTheFirstRun = await ownerCountsOf("a");

    const removedAgain = await jobStoreOf("a").pruneDaysBefore(CUTOFF);

    expect(removedAgain).toBe(0);
    expect(await ownerCountsOf("a")).toEqual(afterTheFirstRun);
  });

  describe("the comparison turns red for a prune that is wrong", () => {
    it("a store wired to the other organization removes that organization's count, not the one asked for", async () => {
      const first = await ownerCountsOf("a");
      expect(first.before).toBeGreaterThan(0);

      const removedByTheSecondsStore =
        await jobStoreOf("b").pruneDaysBefore(CUTOFF);

      expect(removedByTheSecondsStore).not.toBe(first.before);
      expect((await ownerCountsOf("a")).before).toBe(first.before);
    });

    it("a cutoff one day too early leaves the day before it behind, so the organization still holds old rows", async () => {
      const first = await ownerCountsOf("a");

      const removed = await jobStoreOf("a").pruneDaysBefore(dayAt(-1));

      expect(removed).toBeLessThan(first.before);
      expect((await ownerCountsOf("a")).before).toBeGreaterThan(0);
    });
  });

  it("left Lemnaria's and the platform's rows in both tables as it found them", async () => {
    expect(await lemnariaEntitlementRowCounts(liveTestDatabaseUrl)).toEqual(
      lemnariaBefore,
    );
  });
});
