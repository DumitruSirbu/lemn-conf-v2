import { neon } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { runMigrations } from "../src/migrate.js";
import { NeonPremiumPassStore } from "../src/neon-premium-pass-store.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import { LEMNARIA_ORGANIZATION } from "./support/lemnaria-organization.js";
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
import { plantPremiumPass } from "./support/plant-premium-pass.js";
import { describePremiumPassStoreContract } from "./support/premium-pass-store-contract.js";
import { createTestOrganizations } from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: this file writes pass rows only for the two organizations it creates, asserts no whole-table figure and needs
// the schema intact.
holdSharedTestSchemaLock();

const SUITE_NAME =
  "NeonPremiumPassStore over the scoped executor, two organizations (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * M21 W3 (criterion W3-3 Neon arm): the pass contract the fake also passes, run against Postgres for two
 * `manufacturer` test organizations this file creates (ids from 3, never organizations 1 and 2). Passes are planted by
 * `support/plant-premium-pass.ts` as the owner, which bypasses row security, so the store's own organization predicate is
 * all that keeps the two apart: the contract's two-organization cases turn red without it, and the control below shows
 * the planted rows really are two. Row security itself is `daily-allowance-store.application-role.test.ts`'s.
 * `afterAll` removes the rows and the organizations, then shows none is left (ADR 0151).
 */
const SLUG_MARKER = "m21-pass-store-live-";
const SETUP_TIMEOUT_MS = 120_000;
const PLATFORM_ORGANIZATION = 1;
const FIRST_INSTANT_OF_THE_RANGE = new Date("2000-01-01T00:00:00.000Z");
const LAST_WHOLE_SECOND_OF_THE_RANGE = new Date("9999-12-31T23:59:59.000Z");

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let organizations: TestOrganizationPair;
  let lemnariaBefore: EntitlementRowCounts;

  const storeOf = (organization: keyof TestOrganizationPair) =>
    new NeonPremiumPassStore(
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

  describePremiumPassStoreContract({
    createStore: () => storeOf("a"),
    createRivalStore: () => storeOf("b"),
    newAccountId: newTestAccountId,
    plant: (holder, accountId, expiresAt) =>
      plantPremiumPass(liveTestDatabaseUrl, {
        organizationId: organizations[holder === "own" ? "a" : "b"],
        accountId: accountId,
        expiresAt: expiresAt,
      }),
  });

  describe("what the database adds to the contract", () => {
    it.each([
      ["the first instant the range check admits", FIRST_INSTANT_OF_THE_RANGE],
      [
        "the last whole second before year 10000",
        LAST_WHOLE_SECOND_OF_THE_RANGE,
      ],
    ])(
      "reads %s back as a valid Date holding the stored instant",
      async (_label, instant) => {
        const accountId = newTestAccountId();
        await plantPremiumPass(liveTestDatabaseUrl, {
          organizationId: organizations.a,
          accountId: accountId,
          expiresAt: instant,
        });

        const reading = await storeOf("a").expiryOf(accountId);

        expect(reading.kind).toBe("expires");
        if (reading.kind !== "expires") return;
        expect(reading.expiresAt).toBeInstanceOf(Date);
        expect(Number.isNaN(reading.expiresAt.getTime())).toBe(false);
        expect(reading.expiresAt.getTime()).toBe(instant.getTime());
      },
    );

    it("holds two rows for one account id when each organization has planted a pass, which the owner reads side by side", async () => {
      const accountId = newTestAccountId();
      await plantPremiumPass(liveTestDatabaseUrl, {
        organizationId: organizations.a,
        accountId: accountId,
        expiresAt: FIRST_INSTANT_OF_THE_RANGE,
      });
      await plantPremiumPass(liveTestDatabaseUrl, {
        organizationId: organizations.b,
        accountId: accountId,
        expiresAt: LAST_WHOLE_SECOND_OF_THE_RANGE,
      });

      const rows = await neon(liveTestDatabaseUrl).query(
        `select organization_id::int as organization_id from account_premium_passes
         where account_id = $1 order by organization_id`,
        [accountId],
      );

      expect(rows).toEqual([
        { organization_id: organizations.a },
        { organization_id: organizations.b },
      ]);
    });

    it.each([
      ["the platform", PLATFORM_ORGANIZATION],
      ["Lemnaria", LEMNARIA_ORGANIZATION],
    ])(
      "refuses to plant a pass for %s, before anything is sent",
      async (_label, organizationId) => {
        const accountId = newTestAccountId();

        await expect(
          plantPremiumPass(liveTestDatabaseUrl, {
            organizationId: organizationId,
            accountId: accountId,
            expiresAt: FIRST_INSTANT_OF_THE_RANGE,
          }),
        ).rejects.toThrow(/test organization/);

        expect(await lemnariaEntitlementRowCounts(liveTestDatabaseUrl)).toEqual(
          lemnariaBefore,
        );
      },
    );
  });

  it("left Lemnaria's and the platform's rows in both tables as it found them", async () => {
    expect(await lemnariaEntitlementRowCounts(liveTestDatabaseUrl)).toEqual(
      lemnariaBefore,
    );
  });
});
