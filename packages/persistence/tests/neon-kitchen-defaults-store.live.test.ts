import { Client } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { runMigrations } from "../src/migrate.js";
import { CHANGED_MEANWHILE, INITIAL_REVISION } from "../src/m10-ports.js";
import { NeonCatalogueAvailabilityStore } from "../src/neon-catalogue-availability-store.js";
import { NeonKitchenDefaultsStore } from "../src/neon-kitchen-defaults-store.js";
import { NeonKitchenUsageReader } from "../src/neon-kitchen-usage-reader.js";
import { NeonPriceBookStore } from "../src/neon-price-book-store.js";
import type { OrganizationId } from "../src/organization-directory.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import {
  auditRecordOf,
  dashboardFailureOf,
} from "./support/dashboard-contract-support.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { describeKitchenDefaultsStoreContract } from "./support/kitchen-defaults-store-contract.js";
import type { DefaultsWorld } from "./support/kitchen-defaults-store-contract.js";
import { LEMNARIA_ORGANIZATION } from "./support/lemnaria-organization.js";
import { createNeonDashboardStaffWorld } from "./support/neon-dashboard-world.js";
import type { NeonDashboardStaffWorld } from "./support/neon-dashboard-world.js";
import {
  freeRevisionsBelowLemnariasHead,
  lemnariaDefaultsRevision,
  lemnariaHeadRevision,
  plantSwitchedOffMaterials,
  rowCountOfOrganization,
  rowsOfOrganizationAsJson,
} from "./support/neon-singleton-rows.js";
import { createNeonUsageWorld } from "./support/neon-usage-world.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { holdExclusiveTestSchemaLock } from "./support/test-schema-lock.js";
import { removeEveryW6aVersionPlant } from "./support/w6a-version-plants.js";

// Exclusive: a save moves the availability head and the one defaults row, which every other dashboard suite reads, and the
// contract's publish arm appends a version that nothing can remove.
holdExclusiveTestSchemaLock();

const SUITE_NAME = "NeonKitchenDefaultsStore (live test database)";
const SLUG_MARKER = "w6a-defaults-live-";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * `NeonKitchenDefaultsStore` and the usage half of `NeonKitchenUsageReader` against the test database, with the contract
 * the fake also passes (which includes the racing saves, the save against an availability write, and the save against a
 * publish, each at one availability revision), and what only a database can show: the table's own checks, a refused save
 * leaving the row's instant and saver alone. The stores run over the test
 * database's **owner** credential, which holds every privilege; the privilege test reads what the application role is
 * granted from the catalog.
 *
 * The designs the usage arms plant name ids this file minted at random and `afterAll` deletes them by those ids alone
 * (ADR 0151). The one defaults row cannot be put back: its revision only grows, so a later reader reads defaults as the
 * last save left them and takes its own revision from a read.
 */
describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  const staff = createNeonDashboardStaffWorld(liveTestDatabaseUrl);
  const usage = createNeonUsageWorld(staff.sql);

  // The table of 0029 must exist: nothing else in a run of this file migrates the test database first.
  beforeAll(async () => {
    await runMigrations(liveTestDatabaseUrl);
    await removeEveryW6aVersionPlant(liveTestDatabaseUrl);
  });

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    await usage.removeTheRowsItPlanted();
    await staff.removeTheRowsItMinted();
  });

  function defaultsStoreOf(organization: OrganizationId) {
    return new NeonKitchenDefaultsStore(
      openScopedExecutor(organization, liveTestDatabaseUrl),
    );
  }

  // The Lemnaria arm: the single-organization contract keeps running as organization 2, with no expectation edited.
  function newWorld(): Promise<DefaultsWorld> {
    return Promise.resolve({
      ...staff.world,
      store: defaultsStoreOf(LEMNARIA_ORGANIZATION),
      usage: new NeonKitchenUsageReader(
        openScopedExecutor(LEMNARIA_ORGANIZATION, liveTestDatabaseUrl),
      ),
      availability: new NeonCatalogueAvailabilityStore(
        openScopedExecutor(LEMNARIA_ORGANIZATION, liveTestDatabaseUrl),
      ),
      priceBook: new NeonPriceBookStore(
        openScopedExecutor(LEMNARIA_ORGANIZATION, liveTestDatabaseUrl),
      ),
      probeFor: (item) => usage.probeFor(item),
      aDesignUsing: (spec) => usage.aDesignUsing(spec),
      anUnreadableDesign: (spec) => usage.anUnreadableDesign(spec),
    });
  }

  describeKitchenDefaultsStoreContract("NeonKitchenDefaultsStore", newWorld);

  describe("what only the database can show", () => {
    async function rowOf() {
      const rows = await staff.sql()`
        select revision::text as revision, defaults, saved_at, saved_by_account_id from kitchen_defaults
      `;
      return rows[0];
    }

    /** Runs a statement the table must refuse inside a transaction that is rolled back, so a check that were missing
     *  would change no row of the one shared defaults row. */
    async function refusalOf(statement: string): Promise<unknown> {
      const client = new Client(liveTestDatabaseUrl);
      await client.connect();
      try {
        await client.query("begin");
        return await client.query(statement).then(
          () => undefined,
          (refusal: unknown) => refusal,
        );
      } finally {
        await client.query("rollback").catch(() => undefined);
        await client.end();
      }
    }

    it("holds exactly one row, and refuses a second", async () => {
      const rows =
        await staff.sql()`select count(*)::int as rows from kitchen_defaults`;
      expect(rows[0]?.["rows"]).toBe(1);

      expect(
        await refusalOf(
          "insert into kitchen_defaults (singleton, revision, defaults) values (false, 0, '{}')",
        ),
      ).toMatchObject({ code: "23514" });
      expect(
        await refusalOf(
          "insert into kitchen_defaults (singleton, revision, defaults) values (true, 0, '{}')",
        ),
      ).toMatchObject({ code: "23505" });
    });

    it("records the saver and the instant of the last save, from the session and the clock", async () => {
      const world = await newWorld();
      const member = await world.aStaffMember();
      const head = (await world.availability.readCurrent()).revision;
      const saved = await world.store.read();

      const result = await world.store.save({
        expectedRevision:
          saved.kind === "saved" ? saved.saved.revision : INITIAL_REVISION,
        expectedAvailabilityRevision: head,
        defaults: { handle: "steel" },
        audit: {
          session: member.session,
          entry: {
            action: "kitchen-defaults-saved",
            detail: { changedFields: ["handle"] },
          },
        },
      });

      const row = await rowOf();
      expect(result.kind).toBe("ok");
      expect(row?.["saved_by_account_id"]).toBe(member.accountId);
      expect(row?.["defaults"]).toEqual({ handle: "steel" });
    });

    it("leaves the saver and the instant as they were when a save is refused", async () => {
      const world = await newWorld();
      const member = await world.aStaffMember();
      const before = await rowOf();
      const staleHead = await world.aRevisionAfter(
        (await world.availability.readCurrent()).revision,
        1,
      );

      const refused = await world.store.save({
        expectedRevision: String(before?.["revision"]),
        expectedAvailabilityRevision: staleHead,
        defaults: { handle: "black" },
        audit: {
          session: member.session,
          entry: {
            action: "kitchen-defaults-saved",
            detail: { changedFields: ["handle"] },
          },
        },
      });

      expect(refused.kind).toBe("availability-changed-meanwhile");
      expect(await rowOf()).toEqual(before);
    });

    it("refuses defaults that are not an object, or hold more than the table's ceiling", async () => {
      expect(
        await refusalOf("update kitchen_defaults set defaults = '[]'::jsonb"),
      ).toMatchObject({ code: "23514" });
      expect(
        await refusalOf(
          "update kitchen_defaults set defaults = jsonb_build_object('x', repeat('x', 65536))",
        ),
      ).toMatchObject({ code: "23514" });
    });

    it("refuses a saver that is not the shape of an account id, and a negative revision", async () => {
      expect(
        await refusalOf(
          "update kitchen_defaults set saved_by_account_id = 'short'",
        ),
      ).toMatchObject({ code: "23514" });
      expect(
        await refusalOf("update kitchen_defaults set revision = -1"),
      ).toMatchObject({ code: "23514" });
    });
  });
  describe("two organizations, beside Lemnaria's rows and a second test organization's log rows (W6a-8, W6a-12)", () => {
    const CHANGES = "catalogue_availability_changes";
    const SAVED_ENTRY = {
      action: "kitchen-defaults-saved",
      detail: { changedFields: ["handle"] },
    } as const;
    let organizations: TestOrganizationPair;
    let staffOfA: NeonDashboardStaffWorld;
    let staffOfB: NeonDashboardStaffWorld;
    let plantedCount: number;

    // No test organization can hold a defaults row or a head before 0049, so B holds what an owner can plant: availability
    // log rows at free revisions at or below Lemnaria's head.
    // An interrupted run of this suite may have left rows under its marked organizations: they go before new ones are made.
    beforeAll(async () => {
      await removeMarkedOrganizations(liveTestDatabaseUrl, SLUG_MARKER, [
        CHANGES,
        "staff_audit_events",
        "account_sessions",
        "accounts",
      ]);
      organizations = await createTestOrganizations(
        liveTestDatabaseUrl,
        SLUG_MARKER,
      );
      staffOfA = createNeonDashboardStaffWorld(
        liveTestDatabaseUrl,
        organizations.a,
      );
      staffOfB = createNeonDashboardStaffWorld(
        liveTestDatabaseUrl,
        organizations.b,
      );
      const revisions =
        await freeRevisionsBelowLemnariasHead(liveTestDatabaseUrl);
      plantedCount = (
        await plantSwitchedOffMaterials(
          liveTestDatabaseUrl,
          organizations.b,
          revisions,
        )
      ).length;
    });

    afterAll(async () => {
      await staffOfA.removeTheRowsItMinted();
      await staffOfB.removeTheRowsItMinted();
      await removeMarkedOrganizations(liveTestDatabaseUrl, SLUG_MARKER, [
        CHANGES,
        "staff_audit_events",
        "account_sessions",
        "accounts",
      ]);
    });

    /** Every row the two singletons and B's log hold, as text: equal exactly when no statement changed one. */
    async function singletonsAndBsLog(): Promise<string[]> {
      return [
        await rowsOfOrganizationAsJson(
          liveTestDatabaseUrl,
          "kitchen_defaults",
          LEMNARIA_ORGANIZATION,
        ),
        await rowsOfOrganizationAsJson(
          liveTestDatabaseUrl,
          "catalogue_availability_head",
          LEMNARIA_ORGANIZATION,
        ),
        await rowsOfOrganizationAsJson(
          liveTestDatabaseUrl,
          CHANGES,
          organizations.b,
        ),
      ];
    }

    async function saveAtLemnariasRevisions(
      store: NeonKitchenDefaultsStore,
      member: Awaited<
        ReturnType<NeonDashboardStaffWorld["world"]["aStaffMember"]>
      >,
    ) {
      return store.save({
        expectedRevision: await lemnariaDefaultsRevision(liveTestDatabaseUrl),
        expectedAvailabilityRevision:
          await lemnariaHeadRevision(liveTestDatabaseUrl),
        defaults: { handle: "steel" },
        audit: auditRecordOf(member, SAVED_ENTRY),
      });
    }

    it("answers a test organization with no defaults row as it answers a missing row, with B's log rows planted", async () => {
      expect(plantedCount).toBeGreaterThan(0);
      expect(
        await rowCountOfOrganization(
          liveTestDatabaseUrl,
          CHANGES,
          organizations.b,
        ),
      ).toBe(plantedCount);

      await dashboardFailureOf(
        defaultsStoreOf(organizations.a).read(),
        "unexpected-answer",
      );
    });

    it("refuses A's save made at Lemnaria's current revisions as changed-meanwhile, and leaves Lemnaria's defaults and head and B's log as they were", async () => {
      const member = await staffOfA.world.aStaffMember();
      const before = await singletonsAndBsLog();
      expect(before.every((rows) => rows !== "[]")).toBe(true);

      const result = await saveAtLemnariasRevisions(
        defaultsStoreOf(organizations.a),
        member,
      );

      expect(result).toBe(CHANGED_MEANWHILE);
      expect(await singletonsAndBsLog()).toEqual(before);
      expect(await staffOfA.world.auditEventsOf(member.accountId)).toEqual([]);
    });

    it.each([
      ["a test organization's", () => organizations.a],
      ["Lemnaria's", () => LEMNARIA_ORGANIZATION],
    ])(
      "finds no actor in B's live administrator's session under %s executor: not-recorded, nothing written and no audit row",
      async (_name, organizationOf) => {
        const administratorOfB = await staffOfB.world.aStaffMember();
        const before = await singletonsAndBsLog();

        await dashboardFailureOf(
          saveAtLemnariasRevisions(
            defaultsStoreOf(organizationOf()),
            administratorOfB,
          ),
          "not-recorded",
        );

        expect(await singletonsAndBsLog()).toEqual(before);
        expect(
          await staffOfB.world.auditEventsOf(administratorOfB.accountId),
        ).toEqual([]);
      },
    );
  });
});
