import { neon } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { runMigrations } from "../src/migrate.js";
import { NeonDailyAllowanceStore } from "../src/neon-daily-allowance-store.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import { describeDailyAllowanceStoreContract } from "./support/daily-allowance-store-contract.js";
import {
  lemnariaEntitlementRowCounts,
  newTestAccountId,
  removeEntitlementTestOrganizations,
} from "./support/entitlement-test-rows.js";
import type { EntitlementRowCounts } from "./support/entitlement-test-rows.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";
import { createTestOrganizations } from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";

// Shared: this file spends and prunes rows only for the two organizations it creates, asserts no whole-table figure and
// needs the schema intact.
holdSharedTestSchemaLock();

const SUITE_NAME =
  "NeonDailyAllowanceStore over the scoped executor, two organizations (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * M21 W3 (criteria W3-3 Neon arm and W3-4): the allowance contract the fake also passes, run against Postgres for two
 * `manufacturer` test organizations this file creates (ids from 3, never organizations 1 and 2). The store is sent as
 * the owner here, which bypasses row security, so the store's own organization predicate is all that keeps the two
 * apart: the contract's two-organization cases turn red without it, and the control below shows the two organizations
 * really hold separate rows. Row security itself is `daily-allowance-store.application-role.test.ts`'s.
 * `afterAll` removes the rows and the organizations, then shows none is left (ADR 0151).
 */
const SLUG_MARKER = "m21-allowance-store-live-";
const SETUP_TIMEOUT_MS = 120_000;
const PROPERTY_RUNS = 5;
/** The property makes up to 8 spends a run, one HTTP round trip each: about 40 calls. */
const PROPERTY_TIMEOUT_MS = 120_000;
const CONTROL_DAY = "2001-05-06";

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let organizations: TestOrganizationPair;
  let lemnariaBefore: EntitlementRowCounts;

  const storeOf = (organization: keyof TestOrganizationPair) =>
    new NeonDailyAllowanceStore(
      openScopedExecutor(organizations[organization], liveTestDatabaseUrl),
    );

  beforeAll(async () => {
    await runMigrations(liveTestDatabaseUrl);
    organizations = await createTestOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
    );
    lemnariaBefore = await lemnariaEntitlementRowCounts(liveTestDatabaseUrl);
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await removeEntitlementTestOrganizations(liveTestDatabaseUrl, SLUG_MARKER);
  }, SETUP_TIMEOUT_MS);

  describeDailyAllowanceStoreContract({
    createStore: () => storeOf("a"),
    createRivalStore: () => storeOf("b"),
    newAccountId: newTestAccountId,
    propertyRuns: PROPERTY_RUNS,
    propertyTimeoutMs: PROPERTY_TIMEOUT_MS,
  });

  describe("what the database adds to the contract", () => {
    it("hands the count back as a JavaScript number, in a spend, a read and a prune", async () => {
      const store = storeOf("a");
      const accountId = newTestAccountId();

      const spent = await store.spendOne({
        accountId,
        day: CONTROL_DAY,
        figure: 2,
      });
      const used = await store.usedOn({ accountId, day: CONTROL_DAY });
      const removed = await store.pruneDaysBefore("2001-05-07");

      expect(spent.kind === "spent" && typeof spent.usedToday).toBe("number");
      expect(typeof used).toBe("number");
      expect(typeof removed).toBe("number");
      expect(Number.isInteger(removed)).toBe(true);
    });

    it("holds one row for each organization when both spend the same account and day, which the owner reads side by side", async () => {
      const accountId = newTestAccountId();
      await storeOf("a").spendOne({
        accountId,
        day: CONTROL_DAY,
        figure: 3,
      });
      await storeOf("a").spendOne({
        accountId,
        day: CONTROL_DAY,
        figure: 3,
      });
      await storeOf("b").spendOne({
        accountId,
        day: CONTROL_DAY,
        figure: 3,
      });

      const rows = await neon(liveTestDatabaseUrl).query(
        `select organization_id::int as organization_id, used from daily_allowance_usage
         where account_id = $1 and day = $2::date order by used desc`,
        [accountId, CONTROL_DAY],
      );

      expect(rows).toEqual([
        { organization_id: organizations.a, used: 2 },
        { organization_id: organizations.b, used: 1 },
      ]);
    });
  });

  it("left Lemnaria's and the platform's rows in both tables as it found them", async () => {
    expect(await lemnariaEntitlementRowCounts(liveTestDatabaseUrl)).toEqual(
      lemnariaBefore,
    );
  });
});
