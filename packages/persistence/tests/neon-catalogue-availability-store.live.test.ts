import { nanoid } from "nanoid";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  AVAILABILITY_REVISION_NOT_FOUND,
  CHANGED_MEANWHILE,
} from "../src/m10-ports.js";
import { runMigrations } from "../src/migrate.js";
import { NeonCatalogueAvailabilityStore } from "../src/neon-catalogue-availability-store.js";
import type { OrganizationId } from "../src/organization-directory.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import {
  aNewItem,
  activationEntryFor,
  auditRecordOf,
  dashboardFailureOf,
} from "./support/dashboard-contract-support.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { describeCatalogueAvailabilityStoreContract } from "./support/catalogue-availability-store-contract.js";
import type { AvailabilityWorld } from "./support/catalogue-availability-store-contract.js";
import { LEMNARIA_ORGANIZATION } from "./support/lemnaria-organization.js";
import { createNeonDashboardStaffWorld } from "./support/neon-dashboard-world.js";
import type { NeonDashboardStaffWorld } from "./support/neon-dashboard-world.js";
import {
  freeRevisionsBelowLemnariasHead,
  lemnariaHeadRevision,
  plantSwitchedOffMaterials,
  rowCountOfOrganization,
  rowsOfOrganizationAsJson,
} from "./support/neon-singleton-rows.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { holdExclusiveTestSchemaLock } from "./support/test-schema-lock.js";

// Exclusive: the contract asserts over a global singleton (the availability head, which every write moves by exactly one)
// and the log is append-only (plan S2, ex-S2b, recorded choice).
holdExclusiveTestSchemaLock();

const SUITE_NAME = "NeonCatalogueAvailabilityStore (live test database)";
const SLUG_MARKER = "w6a-availability-live-";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

// Ids the store is to mint next, then the real `nanoid`: a test queues an id already taken in `staff_audit_events`, so the
// audit insert of the write under test fails at the primary key, which injects the fault without altering any table.
const minted = vi.hoisted(() => ({ queue: [] as string[] }));
vi.mock("nanoid", async (importOriginal) => {
  const actual = await importOriginal<typeof import("nanoid")>();
  return {
    ...actual,
    nanoid: (size?: number) => minted.queue.shift() ?? actual.nanoid(size),
  };
});

/**
 * `NeonCatalogueAvailabilityStore` against the test database, with the contract the fake also passes, and what only a
 * database can show: the log's revision always the head's, the audit row refused with the write, and the log read only up
 * to the head. The store runs over the test database's **owner** credential, which holds every privilege; the privilege
 * test reads what the application role is granted from the catalog.
 *
 * Every account names an id this file minted at random and `afterAll` deletes by those ids only (ADR 0151). The log is
 * append-only and keeps every row, so each arm switches only items it minted: a real item switched here would stay
 * switched for every later reader of this database.
 */
describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  const staff = createNeonDashboardStaffWorld(liveTestDatabaseUrl);

  // The tables of 0023 to 0025 must exist: nothing else in a run of this file migrates the test database first.
  beforeAll(async () => {
    await runMigrations(liveTestDatabaseUrl);
  });

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    await staff.removeTheRowsItMinted();
  });

  function storeOf(organization: OrganizationId) {
    return new NeonCatalogueAvailabilityStore(
      openScopedExecutor(organization, liveTestDatabaseUrl),
    );
  }

  // The Lemnaria arm: the single-organization contract keeps running as organization 2, with no expectation edited.
  function newWorld(): Promise<AvailabilityWorld> {
    return Promise.resolve({
      ...staff.world,
      store: storeOf(LEMNARIA_ORGANIZATION),
    });
  }

  describeCatalogueAvailabilityStoreContract(
    "NeonCatalogueAvailabilityStore",
    newWorld,
  );

  describe("what only the database can show", () => {
    async function logAndHead() {
      const rows = await staff.sql()`
        select (select revision::text from catalogue_availability_head) as head,
          (select coalesce(max(revision), 0)::text from catalogue_availability_changes) as newest_logged,
          (select count(*)::int from catalogue_availability_changes) as log_rows
      `;
      return rows[0];
    }

    /** The log rows one account wrote: the table holds every organization's and every run's, so only these are this test's. */
    async function logRowsWrittenBy(accountId: string): Promise<number> {
      const rows = await staff.sql()`
        select count(*)::int as log_rows from catalogue_availability_changes
        where changed_by_account_id = ${accountId}
      `;
      return Number(rows[0]?.["log_rows"]);
    }

    it("writes the log row at the revision the head reached, so no logged revision is above the head and the audit row names the same one", async () => {
      const world = await newWorld();
      const member = await world.aStaffMember();
      const item = aNewItem("hardware");
      const head = (await world.store.readCurrent()).revision;

      const result = await world.store.setActive({
        item,
        active: false,
        expectedRevision: head,
        audit: auditRecordOf(member, activationEntryFor(item, false)),
      });

      expect(result.kind).toBe("ok");
      const revision = result.kind === "ok" ? result.revision : "";
      const rows = await staff.sql()`
        select (select count(*)::int from catalogue_availability_changes where revision = ${revision}::bigint) as rows_at_the_head,
          (select revision::text from catalogue_availability_head) as head,
          (select coalesce(max(revision), 0)::text from catalogue_availability_changes) as newest_logged
      `;
      expect(rows).toEqual([
        { rows_at_the_head: 1, head: revision, newest_logged: revision },
      ]);
      expect(await world.auditEventsOf(member.accountId)).toMatchObject([
        { detail: { availabilityRevision: revision } },
      ]);
    });

    it("rolls a write back whole when its audit row cannot be inserted: no log row, no head move", async () => {
      const world = await newWorld();
      const member = await world.aStaffMember();
      const item = aNewItem("material");
      const request = {
        item,
        active: false,
        expectedRevision: (await world.store.readCurrent()).revision,
        audit: auditRecordOf(member, activationEntryFor(item, false)),
      };
      const before = await logAndHead();
      const takenAuditId = nanoid();
      await staff.sql()`
        insert into staff_audit_events (id, actor_account_id, action) values (${takenAuditId}, ${member.accountId}, 'audit-viewed')
      `;
      minted.queue.push(takenAuditId);

      try {
        const failure = await dashboardFailureOf(
          world.store.setActive(request),
          "database",
        );
        expect(failure.cause).toMatchObject({
          code: "23505",
          constraint: "staff_audit_events_pkey",
        });
        expect(minted.queue).toEqual([]);
      } finally {
        minted.queue.length = 0;
      }

      expect(await logAndHead()).toEqual(before);
      expect(
        (await world.auditEventsOf(member.accountId)).map(
          (event) => event.action,
        ),
      ).toEqual(["audit-viewed"]);
    });

    it("lets exactly one of five writes racing at one revision win, and moves the head by one", async () => {
      const world = await newWorld();
      const member = await world.aStaffMember();
      const expectedRevision = (await world.store.readCurrent()).revision;

      const answers = await Promise.all(
        Array.from({ length: 5 }, () => {
          const item = aNewItem("accessory");
          return world.store.setActive({
            item,
            active: false,
            expectedRevision,
            audit: auditRecordOf(member, activationEntryFor(item, false)),
          });
        }),
      );

      expect(answers.filter((answer) => answer.kind === "ok")).toHaveLength(1);
      expect(await logRowsWrittenBy(member.accountId)).toBe(1);
      expect((await logAndHead())?.["head"]).toBe(
        await world.aRevisionAfter(expectedRevision, 1),
      );
      expect(await world.auditEventsOf(member.accountId)).toHaveLength(1);
    });

    it("stamps a log row with the database's clock", async () => {
      const world = await newWorld();
      const member = await world.aStaffMember();
      const item = aNewItem("finish");
      await world.store.setActive({
        item,
        active: false,
        expectedRevision: (await world.store.readCurrent()).revision,
        audit: auditRecordOf(member, activationEntryFor(item, false)),
      });

      const rows = await staff.sql()`
        select changed_at between now() - interval '2 minutes' and now() as is_just_now
        from catalogue_availability_changes order by revision desc limit 1
      `;

      expect(rows).toEqual([{ is_just_now: true }]);
    });
  });
  describe("two organizations, beside Lemnaria's rows and a second test organization's log rows (W6a-8, W6a-9, W6a-12)", () => {
    const CHANGES = "catalogue_availability_changes";
    let organizations: TestOrganizationPair;
    let staffOfA: NeonDashboardStaffWorld;
    let staffOfB: NeonDashboardStaffWorld;
    let plantedRevisions: string[];
    let plantedItemIds: string[];

    // B has no head before 0049, so B holds what an owner can plant: log rows at revisions no row holds, at or below
    // Lemnaria's head, which an unscoped read of Lemnaria's log would show as switched off.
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
      plantedRevisions =
        await freeRevisionsBelowLemnariasHead(liveTestDatabaseUrl);
      plantedItemIds = await plantSwitchedOffMaterials(
        liveTestDatabaseUrl,
        organizations.b,
        plantedRevisions,
      );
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

    function changesOfB(): Promise<string> {
      return rowsOfOrganizationAsJson(
        liveTestDatabaseUrl,
        CHANGES,
        organizations.b,
      );
    }

    async function expectBHoldsPlantedRows(): Promise<void> {
      expect(plantedItemIds.length).toBeGreaterThan(0);
      expect(
        await rowCountOfOrganization(
          liveTestDatabaseUrl,
          CHANGES,
          organizations.b,
        ),
      ).toBe(plantedItemIds.length);
    }

    it("answers a test organization with no head as it answers a missing row, and shows it none of B's log rows", async () => {
      await expectBHoldsPlantedRows();
      const storeOfA = storeOf(organizations.a);

      await dashboardFailureOf(storeOfA.readCurrent(), "unexpected-answer");

      expect(await storeOfA.readAt(plantedRevisions[0] ?? "")).toBe(
        AVAILABILITY_REVISION_NOT_FOUND,
      );
    });

    it("refuses A's write made at Lemnaria's current revision as changed-meanwhile, and leaves Lemnaria's head, B's rows and A's tables as they were", async () => {
      await expectBHoldsPlantedRows();
      const member = await staffOfA.world.aStaffMember();
      const item = aNewItem("material");
      const head = await lemnariaHeadRevision(liveTestDatabaseUrl);
      const headRows = () =>
        rowsOfOrganizationAsJson(
          liveTestDatabaseUrl,
          "catalogue_availability_head",
          LEMNARIA_ORGANIZATION,
        );
      const [headBefore, bBefore] = [await headRows(), await changesOfB()];

      const result = await storeOf(organizations.a).setActive({
        item,
        active: false,
        expectedRevision: head,
        audit: auditRecordOf(member, activationEntryFor(item, false)),
      });

      expect(result).toBe(CHANGED_MEANWHILE);
      expect(await headRows()).toBe(headBefore);
      expect(await changesOfB()).toBe(bBefore);
      expect(
        await rowCountOfOrganization(
          liveTestDatabaseUrl,
          CHANGES,
          organizations.a,
        ),
      ).toBe(0);
      expect(await staffOfA.world.auditEventsOf(member.accountId)).toEqual([]);
    });

    it.each([
      ["a test organization's", () => organizations.a],
      ["Lemnaria's", () => LEMNARIA_ORGANIZATION],
    ])(
      "finds no actor in B's live administrator's session under %s executor: not-recorded, nothing written and no audit row",
      async (_name, organizationOf) => {
        await expectBHoldsPlantedRows();
        const administratorOfB = await staffOfB.world.aStaffMember();
        const item = aNewItem("hardware");
        const head = await lemnariaHeadRevision(liveTestDatabaseUrl);
        const headBefore = await rowsOfOrganizationAsJson(
          liveTestDatabaseUrl,
          "catalogue_availability_head",
          LEMNARIA_ORGANIZATION,
        );
        const bBefore = await changesOfB();

        await dashboardFailureOf(
          storeOf(organizationOf()).setActive({
            item,
            active: false,
            expectedRevision: head,
            audit: auditRecordOf(
              administratorOfB,
              activationEntryFor(item, false),
            ),
          }),
          "not-recorded",
        );

        expect(
          await rowsOfOrganizationAsJson(
            liveTestDatabaseUrl,
            "catalogue_availability_head",
            LEMNARIA_ORGANIZATION,
          ),
        ).toBe(headBefore);
        expect(await changesOfB()).toBe(bBefore);
        expect(
          await staffOfB.world.auditEventsOf(administratorOfB.accountId),
        ).toEqual([]);
      },
    );

    it("keeps Lemnaria's reads free of B's log rows at free revisions at or below its head, which an unscoped read would show", async () => {
      await expectBHoldsPlantedRows();
      const lemnaria = storeOf(LEMNARIA_ORGANIZATION);
      const switchedOffForLemnaria = (
        await lemnaria.readCurrent()
      ).disabled.map((item) => JSON.stringify(item));
      const atPlanted = await lemnaria.readAt(plantedRevisions[0] ?? "");

      for (const itemId of plantedItemIds) {
        const planted = JSON.stringify({ kind: "material", tierId: itemId });
        expect(switchedOffForLemnaria).not.toContain(planted);
      }
      expect(atPlanted).toMatchObject({ kind: "found" });
      const disabledAtPlanted =
        atPlanted.kind === "found" ? atPlanted.availability.disabled : [];
      expect(disabledAtPlanted).not.toContainEqual({
        kind: "material",
        tierId: plantedItemIds[0],
      });
    });

    it("leaves B's log rows byte-identical when Lemnaria writes its own", async () => {
      await expectBHoldsPlantedRows();
      const member = await staff.world.aStaffMember();
      const lemnaria = storeOf(LEMNARIA_ORGANIZATION);
      const item = aNewItem("accessory");
      const bBefore = await changesOfB();

      const result = await lemnaria.setActive({
        item,
        active: false,
        expectedRevision: (await lemnaria.readCurrent()).revision,
        audit: auditRecordOf(member, activationEntryFor(item, false)),
      });

      expect(result.kind).toBe("ok");
      expect(await changesOfB()).toBe(bBefore);
    });
  });
});
