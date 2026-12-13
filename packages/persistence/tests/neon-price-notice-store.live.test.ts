import { nanoid } from "nanoid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { NEVER_RECORDED, UNKNOWN_VERSION } from "../src/m10-ports.js";
import { runMigrations } from "../src/migrate.js";
import { NeonCatalogueAvailabilityStore } from "../src/neon-catalogue-availability-store.js";
import { NeonPriceBookStore } from "../src/neon-price-book-store.js";
import { NeonPriceNoticeStore } from "../src/neon-price-notice-store.js";
import type { OrganizationId } from "../src/organization-directory.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import { LEMNARIA_ORGANIZATION } from "./support/lemnaria-organization.js";
import {
  dashboardFailureOf,
  publishNextVersion,
} from "./support/dashboard-contract-support.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { createNeonDashboardStaffWorld } from "./support/neon-dashboard-world.js";
import { describePriceNoticeStoreContract } from "./support/price-notice-store-contract.js";
import type { NoticeWorld } from "./support/price-notice-store-contract.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { holdExclusiveTestSchemaLock } from "./support/test-schema-lock.js";
import { removeEveryW6aVersionPlant } from "./support/w6a-version-plants.js";

// Exclusive: the contract publishes versions and switches an item off, which moves the availability head, and a version
// and a log row are append-only, so no other run may read the newest version or the head meanwhile.
holdExclusiveTestSchemaLock();

const SUITE_NAME = "NeonPriceNoticeStore (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * `NeonPriceNoticeStore` against the test database, with the contract the fake also passes, and what only a database can
 * show: one row per design however the writes interleave, a first open racing an acknowledgement ending at the
 * acknowledgement, a refused acknowledgement leaving the row's instant alone, and the table's own checks. The store runs
 * over the test database's **owner** credential, which holds every privilege; the privilege test reads what the
 * application role is granted from the catalog.
 *
 * Every marker names a design id this file minted at random, with no design row behind it (the table has no foreign
 * key), and `afterAll` deletes by those ids only (ADR 0151). The versions the contract publishes and the log rows it
 * writes are append-only and stay: a later reader of this database seeds its own active book.
 */
describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  const staff = createNeonDashboardStaffWorld(liveTestDatabaseUrl);
  const designIds: string[] = [];

  // The table of 0028 must exist: nothing else in a run of this file migrates the test database first.
  beforeAll(async () => {
    await runMigrations(liveTestDatabaseUrl);
    await removeEveryW6aVersionPlant(liveTestDatabaseUrl);
  });

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    await staff.sql()`delete from design_price_notices where design_id = any(${designIds})`;
    await staff.removeTheRowsItMinted();
  });

  function noticeStoreOf(organization: OrganizationId) {
    return new NeonPriceNoticeStore(
      openScopedExecutor(organization, liveTestDatabaseUrl),
    );
  }

  function aDesignId(): Promise<string> {
    const designId = nanoid();
    designIds.push(designId);
    return Promise.resolve(designId);
  }

  function newWorld(): Promise<NoticeWorld> {
    return Promise.resolve({
      ...staff.world,
      store: noticeStoreOf(LEMNARIA_ORGANIZATION),
      priceBook: new NeonPriceBookStore(
        openScopedExecutor(LEMNARIA_ORGANIZATION, liveTestDatabaseUrl),
      ),
      availability: new NeonCatalogueAvailabilityStore(
        openScopedExecutor(LEMNARIA_ORGANIZATION, liveTestDatabaseUrl),
      ),
      aDesignId,
    });
  }

  describePriceNoticeStoreContract("NeonPriceNoticeStore", newWorld);

  describe("what only the database can show", () => {
    /** The active version and the head, publishing the first version when the database has none. */
    async function currentPair(world: NoticeWorld) {
      if ((await world.priceBook.readActive()).kind !== "found") {
        await publishNextVersion(
          world.priceBook,
          world.availability,
          await world.aStaffMember(),
        );
      }
      const active = await world.priceBook.readActive();
      if (active.kind !== "found") throw new Error("no version is active");
      const { revision } = await world.availability.readCurrent();
      return {
        versionId: active.version.versionId,
        availabilityRevision: revision,
      };
    }

    async function rowsOf(designId: string) {
      return staff.sql()`
        select acknowledged_version_id, acknowledged_availability_revision::text as availability_revision,
          (extract(epoch from acknowledged_at) * 1000)::double precision as at_ms
        from design_price_notices where design_id = ${designId}
      `;
    }

    it("keeps one row for a design however many first opens and acknowledgements it has", async () => {
      const world = await newWorld();
      const designId = await aDesignId();
      const pair = await currentPair(world);

      await world.store.recordIfAbsent(designId, pair);
      await world.store.recordAcknowledged(designId, pair);
      await world.store.recordIfAbsent(designId, pair);
      await world.store.recordAcknowledged(designId, pair);

      expect(await rowsOf(designId)).toHaveLength(1);
    });

    it("ends at the acknowledgement when a first open and an acknowledgement for the same design race", async () => {
      const world = await newWorld();
      const staffMember = await world.aStaffMember();
      const first = await publishNextVersion(
        world.priceBook,
        world.availability,
        staffMember,
      );
      const second = await publishNextVersion(
        world.priceBook,
        world.availability,
        staffMember,
      );
      const acknowledged = {
        versionId: second.versionId,
        availabilityRevision: second.availabilityRevision,
      };

      for (let attempt = 0; attempt < 5; attempt += 1) {
        const designId = await aDesignId();
        await Promise.all([
          world.store.recordIfAbsent(designId, {
            versionId: first.versionId,
            availabilityRevision: first.availabilityRevision,
          }),
          world.store.recordAcknowledged(designId, acknowledged),
        ]);

        expect(await world.store.readAcknowledged(designId)).toEqual({
          kind: "recorded",
          acknowledged,
        });
      }
    });

    it("leaves the row's instant alone when an acknowledgement is refused", async () => {
      const world = await newWorld();
      const designId = await aDesignId();
      const pair = await currentPair(world);
      await world.store.recordIfAbsent(designId, pair);
      const before = await rowsOf(designId);

      await world.store.recordAcknowledged(designId, {
        versionId: "A".repeat(21),
        availabilityRevision: pair.availabilityRevision,
      });

      expect(await rowsOf(designId)).toEqual(before);
    });

    it("restamps the row's instant when an acknowledgement is accepted", async () => {
      const world = await newWorld();
      const designId = await aDesignId();
      const pair = await currentPair(world);
      await world.store.recordIfAbsent(designId, pair);
      await staff.sql()`
        update design_price_notices set acknowledged_at = acknowledged_at - interval '1 hour' where design_id = ${designId}
      `;
      const [before] = await rowsOf(designId);

      await world.store.recordAcknowledged(designId, pair);
      const [after] = await rowsOf(designId);

      expect(Number(after?.["at_ms"])).toBeGreaterThan(
        Number(before?.["at_ms"]),
      );
    });

    it("refuses at the table a version id that is not a version id's shape and a negative revision", async () => {
      const designId = await aDesignId();
      const pair = await currentPair(await newWorld());
      const insertOf = (versionId: string, revision: string) => staff.sql()`
        insert into design_price_notices (design_id, acknowledged_version_id, acknowledged_availability_revision)
        values (${designId}, ${versionId}, ${revision}::bigint)
      `;

      await expect(insertOf("not a version id", "0")).rejects.toMatchObject({
        constraint: "design_price_notices_acknowledged_version_id_shape",
      });
      await expect(insertOf(pair.versionId, "-1")).rejects.toMatchObject({
        constraint: "design_price_notices_availability_revision_not_negative",
      });
      expect(await rowsOf(designId)).toEqual([]);
    });
  });
  describe("two organizations, one global design id (F-8, W6a-8, W6a-10)", () => {
    const SLUG_MARKER = "w6a-notice-live-";
    const NOTICES = "design_price_notices";
    const PLANTED_VERSION = "B".repeat(21);
    const PLANTED_REVISION = "0";
    let organizations: TestOrganizationPair;

    // Organization B's marker is planted as the owner under a design id this file minted, so that A's statements meet it
    // on the table's one unique key, which is still global. A test organization holds no version and no head before
    // 0049, so the acknowledgement that reaches the conflict is Lemnaria's (the Lemnaria arm, plan section 5.9).
    beforeAll(async () => {
      await removeMarkedOrganizations(liveTestDatabaseUrl, SLUG_MARKER, [
        NOTICES,
      ]);
      organizations = await createTestOrganizations(
        liveTestDatabaseUrl,
        SLUG_MARKER,
      );
    });

    afterAll(async () => {
      if (!isLiveTestDatabaseConfigured) return;
      await removeMarkedOrganizations(liveTestDatabaseUrl, SLUG_MARKER, [
        NOTICES,
      ]);
    });

    async function plantMarkerOfB(): Promise<string> {
      const designId = await aDesignId();
      await staff.sql()`
        insert into design_price_notices
          (organization_id, design_id, acknowledged_version_id, acknowledged_availability_revision)
        values (${organizations.b}::bigint, ${designId}, ${PLANTED_VERSION}, ${PLANTED_REVISION}::bigint)
      `;
      return designId;
    }

    /** Every row the design id has, as `row_to_json` writes it: equal exactly when no statement changed it. */
    async function rowsAsJson(designId: string): Promise<string[]> {
      const rows = (await staff.sql()`
        select row_to_json(t)::text as row from design_price_notices t where design_id = ${designId} order by organization_id
      `) as { row: string }[];
      return rows.map(({ row }) => row);
    }

    async function plantedMarkerOfB() {
      const designId = await plantMarkerOfB();
      const before = await rowsAsJson(designId);
      expect(before, "organization B's planted marker").toHaveLength(1);
      expect(before[0]).toContain(
        `"organization_id":${String(organizations.b)}`,
      );
      return { designId, before };
    }

    async function lemnariasCurrentPair() {
      const world = await newWorld();
      const { versionId } = await publishedVersionOf(world);
      const { revision } = await world.availability.readCurrent();
      return { versionId, availabilityRevision: revision };
    }

    async function publishedVersionOf(world: NoticeWorld) {
      if ((await world.priceBook.readActive()).kind !== "found") {
        await publishNextVersion(
          world.priceBook,
          world.availability,
          await world.aStaffMember(),
        );
      }
      const active = await world.priceBook.readActive();
      if (active.kind !== "found") throw new Error("no version is active");
      return active.version;
    }

    it("writes a test organization's first open under that organization, and reads it back for it alone", async () => {
      const designId = await aDesignId();
      const pair = { versionId: PLANTED_VERSION, availabilityRevision: "0" };

      await noticeStoreOf(organizations.a).recordIfAbsent(designId, pair);

      expect(await rowsAsJson(designId)).toEqual([
        expect.stringContaining(`"organization_id":${String(organizations.a)}`),
      ]);
      expect(
        await noticeStoreOf(organizations.a).readAcknowledged(designId),
      ).toEqual({
        kind: "recorded",
        acknowledged: pair,
      });
      expect(
        await noticeStoreOf(organizations.b).readAcknowledged(designId),
      ).toBe(NEVER_RECORDED);
      expect(
        await noticeStoreOf(LEMNARIA_ORGANIZATION).readAcknowledged(designId),
      ).toBe(NEVER_RECORDED);
    });

    it("reads a design B holds a marker for as never recorded for A and for Lemnaria, and leaves B's row alone", async () => {
      const { designId, before } = await plantedMarkerOfB();

      for (const organization of [organizations.a, LEMNARIA_ORGANIZATION]) {
        expect(
          await noticeStoreOf(organization).readAcknowledged(designId),
        ).toBe(NEVER_RECORDED);
      }
      expect(
        await noticeStoreOf(organizations.b).readAcknowledged(designId),
      ).toEqual({
        kind: "recorded",
        acknowledged: {
          versionId: PLANTED_VERSION,
          availabilityRevision: PLANTED_REVISION,
        },
      });
      expect(await rowsAsJson(designId)).toEqual(before);
    });

    it.each([
      ["a test organization's", () => organizations.a],
      ["Lemnaria's", () => LEMNARIA_ORGANIZATION],
    ])(
      "leaves B's marker byte-identical when %s first open names B's design id, records nothing for it, and answers the unexpected-answer of a first open that wrote nothing (the do nothing)",
      async (_name, organizationOf) => {
        const { designId, before } = await plantedMarkerOfB();
        const store = noticeStoreOf(organizationOf());

        await dashboardFailureOf(
          store.recordIfAbsent(designId, await lemnariasCurrentPair()),
          "unexpected-answer",
        );

        expect(await rowsAsJson(designId)).toEqual(before);
        expect(await store.readAcknowledged(designId)).toBe(NEVER_RECORDED);
      },
    );

    it("leaves B's marker byte-identical when Lemnaria acknowledges B's design id, and answers the unexpected-answer of a write that landed no row (the do update guard; pending Q8)", async () => {
      const { designId, before } = await plantedMarkerOfB();
      const store = noticeStoreOf(LEMNARIA_ORGANIZATION);

      await dashboardFailureOf(
        store.recordAcknowledged(designId, await lemnariasCurrentPair()),
        "unexpected-answer",
      );

      expect(await rowsAsJson(designId)).toEqual(before);
      expect(await store.readAcknowledged(designId)).toBe(NEVER_RECORDED);
    });

    it("refuses a test organization's acknowledgement of B's design id as an unknown version, before the conflict, and writes nothing (a success is W8a's)", async () => {
      const { designId, before } = await plantedMarkerOfB();
      const pair = await lemnariasCurrentPair();

      expect(
        await noticeStoreOf(organizations.a).recordAcknowledged(designId, pair),
      ).toBe(UNKNOWN_VERSION);

      expect(await rowsAsJson(designId)).toEqual(before);
    });
  });
});
