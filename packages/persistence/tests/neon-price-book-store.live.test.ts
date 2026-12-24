import { migrateDesign, usesItem } from "@lemnaria/configurator-domain";
import type { DraftChange, ItemRef } from "@lemnaria/configurator-domain";
import { Client } from "@neondatabase/serverless";
import { nanoid } from "nanoid";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { appendPriceVersionForTests } from "../src/append-price-version-for-tests.js";
import { usageProbesFor } from "../src/item-usage-probes.js";
import {
  AVAILABILITY_CHANGED_MEANWHILE,
  CHANGED_MEANWHILE,
  INITIAL_REVISION,
  NO_ACTIVE_VERSION,
  VERSION_NOT_FOUND,
} from "../src/m10-ports.js";
import type {
  CatalogueAvailabilityStore,
  ItemUsageProbe,
  PriceBookStore,
} from "../src/m10-ports.js";
import { runMigrations } from "../src/migrate.js";
import { NeonCatalogueAvailabilityStore } from "../src/neon-catalogue-availability-store.js";
import { NeonKitchenDefaultsStore } from "../src/neon-kitchen-defaults-store.js";
import { NeonKitchenUsageReader } from "../src/neon-kitchen-usage-reader.js";
import { NeonPriceBookStore } from "../src/neon-price-book-store.js";
import type { OrganizationId } from "../src/organization-directory.js";
import { ORGANIZATION_SEQUENCE_NUMBER_IS_UNIQUE } from "../src/price-book-statements.js";
import { seedPriceBook } from "../src/seed-price-book.js";
import {
  ScopedExecutorError,
  openScopedExecutor,
} from "../src/scoped-executor.js";
import { LEMNARIA_ORGANIZATION } from "./support/lemnaria-organization.js";
import {
  A_BOOK,
  DRAFT_CHANGED,
  aNewItemPair,
  auditRecordOf,
  dashboardFailureOf,
  newestSequenceOf,
  publishNextVersion,
  publishRequestFor,
} from "./support/dashboard-contract-support.js";
import type { DashboardStaffMember } from "./support/dashboard-contract-support.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { createNeonDashboardStaffWorld } from "./support/neon-dashboard-world.js";
import type { NeonDashboardStaffWorld } from "./support/neon-dashboard-world.js";
import {
  lemnariaHoldsSequenceNumberOne,
  lemnariaNewestSequence,
  plantDesignNaming,
  plantVersions,
  plantVersionsFromOne,
  slugOfOrganization,
} from "./support/neon-price-book-rows.js";
import {
  plantSingletonRows,
  rowCountOfOrganization,
  rowsOfOrganizationAsJson,
} from "./support/neon-singleton-rows.js";
import { createNeonSavedDesigns } from "./support/neon-saved-designs.js";
import {
  countPlantedDesignsUsing,
  expectGuardVerdict,
} from "./support/planted-design-usage.js";
import { describePriceBookStoreContract } from "./support/price-book-store-contract.js";
import type { PriceBookWorld } from "./support/price-book-store-contract.js";
import { rejectionOf } from "./support/rejection-of.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { holdExclusiveTestSchemaLock } from "./support/test-schema-lock.js";
import { PRICE_BOOK_LIVE_MARKER } from "./support/w6a-planting-markers.js";
import {
  removeEveryW6aVersionPlant,
  W6A_PLANTED_TABLES,
} from "./support/w6a-version-plants.js";
import {
  USAGE_BASIS,
  USAGE_FIXTURES,
  USAGE_ITEMS,
} from "./support/usage-fixture-designs.js";

// Exclusive: the contract asserts over Lemnaria's singletons (the draft, the newest version and the availability head), and
// every publish leaves a version that no test can remove (plan S2, recorded choice a).
holdExclusiveTestSchemaLock();

const SUITE_NAME = "NeonPriceBookStore (live test database)";
const SLUG_MARKER = PRICE_BOOK_LIVE_MARKER;
// The markers differ and none is a prefix of another: a marker removes every organization whose slug starts with it.
const RIVAL_MARKER = "w8a-price-book-rival-";
const SEEDED_MARKER = "w8a-price-book-seeded-";
const NO_DRAFT_MARKER = "w8a-price-book-nodraft-";
const APPENDED_MARKER = "w8a-price-book-appended-";
const LEMNARIA_SLUG = "lemnaria";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

// Ids the stores are to mint next, in order, then the real `nanoid`. A test that queues an id which is already taken in
// `staff_audit_events` makes the audit insert of the write under test fail at the primary key, which is how this file
// injects the fault the plan's S-b asks for without altering any table.
const minted = vi.hoisted(() => ({ queue: [] as string[] }));
vi.mock("nanoid", async (importOriginal) => {
  const actual = await importOriginal<typeof import("nanoid")>();
  return {
    ...actual,
    nanoid: (size?: number) => minted.queue.shift() ?? actual.nanoid(size),
  };
});

/**
 * `NeonPriceBookStore` against the test database, with the contract the fake also passes, and what only a database can
 * show: the constraint a second publish meets, the lock a publish waits at, the audit row's refusal rolling the publish
 * back, the owner-run seed refusing, and the test-only appender. The stores run over the test database's **owner**
 * credential, which holds every privilege; the privilege test reads what the application role is granted from the
 * catalog.
 *
 * A Neon HTTP statement commits, so nothing here can be rolled back by the file. Every account names an id this file
 * minted at random and `afterAll` deletes by those ids only, on the test database alone (ADR 0151). The versions and the
 * log are append-only and stay, as does the draft's revision, which only ever grows: a later reader of this database
 * seeds its own active book.
 */
describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  const staff = createNeonDashboardStaffWorld(liveTestDatabaseUrl);
  const designs = createNeonSavedDesigns(
    staff.sql,
    liveTestDatabaseUrl,
    LEMNARIA_ORGANIZATION,
  );
  let rival: RivalOrganization;

  // The tables of 0023 to 0025 must exist: nothing else in a run of this file migrates the test database first. What a
  // killed run planted for a second organization is removed first, and the rival of the contract's F-1 cases is made:
  // a test organization holding its own draft, head and defaults for the whole of the file (W8a-18).
  beforeAll(async () => {
    await runMigrations(liveTestDatabaseUrl);
    await removeEveryW6aVersionPlant(liveTestDatabaseUrl);
    rival = await makeRivalOrganization();
  });

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    await staff.removeTheRowsItMinted();
    await designs.removeTheRowsItPlanted();
    await rival.staff.removeTheRowsItMinted();
    await removeMarkedOrganizations(liveTestDatabaseUrl, RIVAL_MARKER);
  });

  interface RivalOrganization {
    readonly organization: OrganizationId;
    readonly staff: NeonDashboardStaffWorld;
    readonly designs: ReturnType<typeof createNeonSavedDesigns>;
  }

  async function makeRivalOrganization(): Promise<RivalOrganization> {
    const { a: organization } = await createTestOrganizations(
      liveTestDatabaseUrl,
      RIVAL_MARKER,
    );
    await plantSingletonRows(liveTestDatabaseUrl, organization);
    return {
      organization,
      staff: createNeonDashboardStaffWorld(liveTestDatabaseUrl, organization),
      designs: createNeonSavedDesigns(
        staff.sql,
        liveTestDatabaseUrl,
        organization,
      ),
    };
  }

  function rivalWorld(): PriceBookWorld {
    return {
      ...rival.staff.world,
      ...rival.designs.world,
      store: priceBookOf(rival.organization),
      availability: new NeonCatalogueAvailabilityStore(
        openScopedExecutor(rival.organization, liveTestDatabaseUrl),
      ),
    };
  }

  function priceBookOf(organization: OrganizationId) {
    return new NeonPriceBookStore(
      openScopedExecutor(organization, liveTestDatabaseUrl),
    );
  }

  // The Lemnaria arm: the single-organization contract keeps running as organization 2, with no expectation edited, and
  // its F-1 cases meet a rival that holds its own draft, head and defaults.
  function newWorld(): Promise<PriceBookWorld> {
    return Promise.resolve({
      ...staff.world,
      ...designs.world,
      store: priceBookOf(LEMNARIA_ORGANIZATION),
      availability: new NeonCatalogueAvailabilityStore(
        openScopedExecutor(LEMNARIA_ORGANIZATION, liveTestDatabaseUrl),
      ),
      rival: () => Promise.resolve(rivalWorld()),
    });
  }

  describePriceBookStoreContract("NeonPriceBookStore", newWorld);

  describe("the publish's guard over the usage fixture designs", () => {
    type GuardableProbe = Exclude<ItemUsageProbe, { via: "migrated-design" }>;

    /**
     * What a publish can delete and the guard can answer for: a tier, or a linked accessory the book states whose build
     * ids hold its own row. The fixture that links to a row the catalogue prices as another has none, and the store
     * refuses it as it refuses any accessory sent without its row.
     */
    function isGuardable(probe: ItemUsageProbe): probe is GuardableProbe {
      if (probe.via === "migrated-design") return false;
      if (probe.via === "settings-tier") return true;
      const rule = USAGE_BASIS.book.linkedAccessories.find(
        ({ accessoryId }) => accessoryId === probe.item.accessoryId,
      );
      return rule !== undefined && probe.buildIds.includes(rule.linkedBuildId);
    }
    const probes = usageProbesFor(
      USAGE_ITEMS.filter(
        (item) =>
          item.kind === "material" ||
          item.kind === "hardware" ||
          item.kind === "accessory",
      ),
      USAGE_BASIS,
    ).filter(isGuardable);

    function readerOfLemnaria() {
      return new NeonKitchenUsageReader(
        openScopedExecutor(LEMNARIA_ORGANIZATION, liveTestDatabaseUrl),
      );
    }

    /** The reader's count over every design Lemnaria holds, which no one test owns: other writers move it. */
    function organizationWideCountOf(probe: GuardableProbe): Promise<number> {
      return readerOfLemnaria()
        .countEach([probe])
        .then(({ counts }) => counts[0]?.designCount ?? NaN);
    }

    function fixtureDesignsUsing(item: ItemRef): number {
      return USAGE_FIXTURES.filter(
        ({ isDeletedByClient }) => !isDeletedByClient,
      ).filter(({ schemaVersion, document }) =>
        usesItem({
          design: migrateDesign(schemaVersion, document),
          item,
          ...USAGE_BASIS,
        }),
      ).length;
    }

    /** The guard's verdict, read from a publish made at a head that is stale, so that nothing is ever appended. */
    async function isInUse(
      world: PriceBookWorld,
      member: DashboardStaffMember,
      probe: GuardableProbe,
    ): Promise<boolean> {
      const head = await world.availability.readCurrent();
      const result = await world.store.publish(
        await publishRequestFor(world.store, world.availability, member, {
          expectedAvailabilityRevision: await world.aRevisionAfter(
            head.revision,
            1,
          ),
          changeSummary: [
            {
              address: { kind: "item-deleted", item: probe.item },
              value: true,
            },
          ] as DraftChange[],
          deletedItems: [
            probe.via === "placed-bodies"
              ? { item: probe.item, buildIds: probe.buildIds }
              : { item: probe.item },
          ] as never,
        }),
      );
      expect(result.kind).not.toBe("ok");
      return result.kind === "item-in-use";
    }

    it("finds each deletable item in use exactly when usesItem says a fixture design this test planted uses it, or a design the table held does, and the usage reader's count is no lower", async () => {
      const world = await newWorld();
      const member = await world.aStaffMember();
      await publishNextVersion(
        world.store,
        world.availability,
        member,
        USAGE_BASIS.book,
      );
      const plantedIds: string[] = [];
      for (const fixture of USAGE_FIXTURES)
        plantedIds.push(await designs.plantStoredDesign(fixture));

      for (const probe of probes) {
        const label = JSON.stringify(probe.item);
        const plantedUsing = await countPlantedDesignsUsing(
          liveTestDatabaseUrl,
          probe,
          plantedIds,
        );
        const countBeforeVerdict = await organizationWideCountOf(probe);
        const verdict = await isInUse(world, member, probe);
        const countAfterVerdict = await organizationWideCountOf(probe);

        expect(plantedUsing, label).toBe(fixtureDesignsUsing(probe.item));
        expect(countBeforeVerdict, label).toBeGreaterThanOrEqual(plantedUsing);
        expectGuardVerdict(
          verdict,
          { plantedUsing, countBeforeVerdict, countAfterVerdict },
          label,
        );
      }
    });

    it("counts a design that places a body of the accessory's set, and none that places a body of another row", async () => {
      const world = await newWorld();
      const member = await world.aStaffMember();
      const accessory = {
        kind: "accessory",
        accessoryId: `item-${nanoid(10)}`,
      } as const;
      await publishNextVersion(world.store, world.availability, member, {
        ...A_BOOK,
        linkedAccessories: [
          {
            accessoryId: accessory.accessoryId,
            linkedBuildId: "row-in-the-set",
          },
        ],
      });
      const probe = {
        via: "placed-bodies",
        item: accessory,
        buildIds: ["row-in-the-set", "its-seeded-equivalent"],
      } as GuardableProbe;
      await world.aDesignNaming(accessory, { viaBuildId: "another-row" });

      expect(await isInUse(world, member, probe)).toBe(false);

      await world.aDesignNaming(accessory, {
        viaBuildId: "its-seeded-equivalent",
      });

      expect(await isInUse(world, member, probe)).toBe(true);
    });
  });

  describe("what only the database can show", () => {
    /**
     * Everything a refused or rolled-back publish must leave as it found it, read straight from the tables: Lemnaria's
     * rows, because the rival holds a draft and a head of its own beside them.
     */
    async function tablesOf() {
      const rows = await staff.sql()`
        select (select count(*)::int from price_book_versions
            where organization_id = ${LEMNARIA_ORGANIZATION}::bigint) as versions,
          (select coalesce(max(sequence_number), 0)::text from price_book_versions
            where organization_id = ${LEMNARIA_ORGANIZATION}::bigint) as newest,
          (select revision::text from price_book_draft
            where organization_id = ${LEMNARIA_ORGANIZATION}::bigint) as draft_revision,
          (select changes from price_book_draft
            where organization_id = ${LEMNARIA_ORGANIZATION}::bigint) as draft_changes,
          (select revision::text from catalogue_availability_head
            where organization_id = ${LEMNARIA_ORGANIZATION}::bigint) as head,
          (select count(*)::int from catalogue_availability_changes
            where organization_id = ${LEMNARIA_ORGANIZATION}::bigint) as log_rows
      `;
      return rows[0];
    }

    async function nowAWriterHasChangedTheDraft(
      world: PriceBookWorld,
      member: DashboardStaffMember,
    ) {
      const draft = await world.store.readDraft();
      const written = await world.store.writeDraft({
        expectedDraftRevision: draft.draftRevision,
        changes: [{ address: { kind: "depth-rule" }, value: 40 }],
        audit: auditRecordOf(member, DRAFT_CHANGED),
      });
      if (written.kind !== "ok") throw new Error("the draft write was refused");
    }

    it("appends a version through the test-only helper at the next sequence number, and reads it back as the active one", async () => {
      const world = await newWorld();
      const member = await world.aStaffMember();
      const newestBefore = await newestSequenceOf(world.store);

      const appended = await appendPriceVersionForTests(
        LEMNARIA_ORGANIZATION,
        { ...A_BOOK, version: "appended" },
        member.accountId,
      );

      expect(appended.sequenceNumber).toBe(newestBefore + 1);
      expect(await world.store.readActive()).toMatchObject({
        kind: "found",
        version: {
          versionId: appended.versionId,
          sequenceNumber: newestBefore + 1,
          book: { version: appended.versionId },
        },
      });
      expect(await world.store.readVersion(appended.versionId)).toMatchObject({
        version: { state: "active", changeSummary: [] },
      });
      const listed = await world.store.listVersions({ page: 1 });
      expect(listed.versions[0]).toMatchObject({
        versionId: appended.versionId,
        changeCount: 0,
      });
    });

    it("refuses to seed while any version exists, leaving the table byte-identical and writing no audit row", async () => {
      const world = await newWorld();
      const owner = await world.aStaffMember();
      await appendPriceVersionForTests(
        LEMNARIA_ORGANIZATION,
        A_BOOK,
        owner.accountId,
      );
      const versionsAsText = () =>
        staff.sql()`
          select id, sequence_number::text, label, note, book::text, change_summary::text, published_at::text,
            published_by_account_id
          from price_book_versions where organization_id = ${LEMNARIA_ORGANIZATION}::bigint order by sequence_number
        `;
      const before = await versionsAsText();

      const result = await seedPriceBook({
        connectionUrl: liveTestDatabaseUrl,
        organizationSlug: LEMNARIA_SLUG,
        ownerAccountId: owner.accountId,
        book: A_BOOK,
      });

      expect(result).toEqual({ kind: "refused", reason: "versions-exist" });
      expect(await versionsAsText()).toEqual(before);
      expect(await world.auditEventsOf(owner.accountId)).toEqual([]);
    });

    it("holds the constraint the store reads as changed-meanwhile: a second version at one sequence number is a unique violation by that name", async () => {
      const world = await newWorld();
      const member = await world.aStaffMember();
      const { sequenceNumber } = await appendPriceVersionForTests(
        LEMNARIA_ORGANIZATION,
        A_BOOK,
        member.accountId,
      );
      const before = await tablesOf();

      const failure = await rejectionOf(
        staff.sql()`
          insert into price_book_versions
            (organization_id, id, sequence_number, label, note, book, change_summary, change_count, published_by_account_id)
          values (${LEMNARIA_ORGANIZATION}::bigint, ${"d".repeat(21)}, ${sequenceNumber}, 'twin', '', '{}'::jsonb,
            '[]'::jsonb, 0, ${member.accountId})
        `,
      );

      expect(failure).toMatchObject({
        code: "23505",
        constraint: ORGANIZATION_SEQUENCE_NUMBER_IS_UNIQUE,
      });
      expect(await tablesOf()).toEqual(before);
    });

    it("holds no default for the stored change count: an insert that omits it fails not null, and a negative one fails its check", async () => {
      const world = await newWorld();
      const member = await world.aStaffMember();
      const { sequenceNumber } = await appendPriceVersionForTests(
        LEMNARIA_ORGANIZATION,
        A_BOOK,
        member.accountId,
      );
      const before = await tablesOf();

      // A taken sequence number: were a default ever added, the insert would meet the unique constraint instead of
      // not null, and in a good state it would be a new row that no one can delete.
      const withoutCount = await rejectionOf(
        staff.sql()`
          insert into price_book_versions
            (organization_id, id, sequence_number, label, note, book, change_summary, published_by_account_id)
          values (${LEMNARIA_ORGANIZATION}::bigint, ${"e".repeat(21)}, ${sequenceNumber}, 'no count', '', '{}'::jsonb,
            '[]'::jsonb, ${member.accountId})
        `,
      );
      const negativeCount = await rejectionOf(
        staff.sql()`
          insert into price_book_versions
            (organization_id, id, sequence_number, label, note, book, change_summary, change_count, published_by_account_id)
          values (${LEMNARIA_ORGANIZATION}::bigint, ${"f".repeat(21)}, ${sequenceNumber}, 'negative', '', '{}'::jsonb,
            '[]'::jsonb, -1, ${member.accountId})
        `,
      );

      expect(withoutCount).toMatchObject({
        code: "23502",
        column: "change_count",
      });
      expect(negativeCount).toMatchObject({
        code: "23514",
        constraint: "price_book_versions_change_count_is_a_count",
      });
      expect(await tablesOf()).toEqual(before);
    });

    it("stamps a version and a draft write with the database's clock", async () => {
      const world = await newWorld();
      const member = await world.aStaffMember();
      await nowAWriterHasChangedTheDraft(world, member);
      const published = await world.store.publish(
        await publishRequestFor(world.store, world.availability, member),
      );
      expect(published.kind).toBe("ok");

      const rows = await staff.sql()`
        select
          (select published_at between now() - interval '2 minutes' and now()
            from price_book_versions where organization_id = ${LEMNARIA_ORGANIZATION}::bigint
            order by sequence_number desc limit 1) as is_version_just_now,
          (select updated_at between now() - interval '2 minutes' and now() from price_book_draft
            where organization_id = ${LEMNARIA_ORGANIZATION}::bigint) as is_draft_just_now
      `;

      expect(rows).toEqual([
        { is_version_just_now: true, is_draft_just_now: true },
      ]);
    });

    /**
     * Takes `auditId` in the audit log under `member`'s account, so a write that mints it next fails at the primary key of
     * its audit insert, and queues the ids the write will mint (a publish mints its version's first). The row goes with
     * the member's other rows when the file finishes.
     */
    async function withAuditIdTaken(
      member: DashboardStaffMember,
      mintsBeforeTheAudit: number,
      run: () => Promise<void>,
    ) {
      const auditId = nanoid();
      await staff.sql()`
        insert into staff_audit_events (organization_id, id, actor_account_id, action)
        values (${LEMNARIA_ORGANIZATION}::bigint, ${auditId}, ${member.accountId}, 'audit-viewed')
      `;
      minted.queue.push(
        ...Array.from({ length: mintsBeforeTheAudit }, () => nanoid()),
        auditId,
      );
      try {
        await run();
        expect(minted.queue, "the write minted every id queued for it").toEqual(
          [],
        );
      } finally {
        minted.queue.length = 0;
      }
    }

    it("rolls a publish back whole when its audit row cannot be inserted, and writes no version, no log row, no head move and no draft reset", async () => {
      const world = await newWorld();
      const member = await world.aStaffMember();
      await nowAWriterHasChangedTheDraft(world, member);
      const before = await tablesOf();
      const request = await publishRequestFor(
        world.store,
        world.availability,
        member,
        { createdItems: aNewItemPair() },
      );

      await withAuditIdTaken(member, 1, async () => {
        const failure = await dashboardFailureOf(
          world.store.publish(request),
          "database",
        );
        expect(failure.cause).toMatchObject({
          code: "23505",
          constraint: "staff_audit_events_pkey",
        });
      });

      expect(await tablesOf()).toEqual(before);
      expect(
        (await world.auditEventsOf(member.accountId)).map(
          (event) => event.action,
        ),
      ).toEqual(["price-draft-changed", "audit-viewed"]);
    });

    it("rolls a draft write back whole when its audit row cannot be inserted", async () => {
      const world = await newWorld();
      const member = await world.aStaffMember();
      const before = await tablesOf();
      const request = {
        expectedDraftRevision: (await world.store.readDraft()).draftRevision,
        changes: [],
        audit: auditRecordOf(member, DRAFT_CHANGED),
      };

      await withAuditIdTaken(member, 0, async () => {
        await dashboardFailureOf(world.store.writeDraft(request), "database");
      });

      expect(await tablesOf()).toEqual(before);
    });

    it("lets exactly one of five publishes racing at one draft revision win, and leaves the state of one publish", async () => {
      const world = await newWorld();
      const member = await world.aStaffMember();
      await nowAWriterHasChangedTheDraft(world, member);
      const before = await tablesOf();
      const items = aNewItemPair();
      const request = await publishRequestFor(
        world.store,
        world.availability,
        member,
        {
          createdItems: items,
          label: "Five",
          note: "",
        },
      );

      const answers = await Promise.all(
        Array.from({ length: 5 }, () => world.store.publish(request)),
      );

      expect(answers.map((answer) => answer.kind).sort()).toEqual([
        "changed-meanwhile",
        "changed-meanwhile",
        "changed-meanwhile",
        "changed-meanwhile",
        "ok",
      ]);
      const after = await tablesOf();
      expect(after).toMatchObject({
        versions: (before?.["versions"] as number) + 1,
        log_rows: (before?.["log_rows"] as number) + items.length,
        draft_changes: [],
      });
      expect(after?.["head"]).toBe(
        await world.aRevisionAfter(before?.["head"] as string, items.length),
      );
      expect(
        (await world.auditEventsOf(member.accountId)).filter(
          (event) => event.action === "price-published",
        ),
      ).toHaveLength(1);
    });

    it("lets exactly one of a draft write and a publish racing at one draft revision succeed, with no state between the two", async () => {
      const world = await newWorld();
      const member = await world.aStaffMember();

      for (let attempt = 0; attempt < 4; attempt += 1) {
        const before = await tablesOf();
        const request = await publishRequestFor(
          world.store,
          world.availability,
          member,
          {
            label: "Race",
            note: "",
          },
        );

        const [written, published] = await Promise.all([
          world.store.writeDraft({
            expectedDraftRevision: request.expectedDraftRevision,
            changes: [{ address: { kind: "depth-rule" }, value: 41 }],
            audit: auditRecordOf(member, DRAFT_CHANGED),
          }),
          world.store.publish(request),
        ]);

        const after = await tablesOf();
        expect(
          [written.kind === "ok", published.kind === "ok"].filter(Boolean),
        ).toHaveLength(1);
        const didPublish = published.kind === "ok";
        expect(after?.["versions"]).toBe(
          (before?.["versions"] as number) + (didPublish ? 1 : 0),
        );
        expect(after?.["draft_revision"]).toBe(
          await world.aRevisionAfter(before?.["draft_revision"] as string, 1),
        );
        expect(after?.["head"]).toBe(
          await world.aRevisionAfter(
            before?.["head"] as string,
            didPublish ? 1 : 0,
          ),
        );
      }
    });

    it("waits at the draft lock of a writer in progress and then answers changed-meanwhile, writing nothing", async () => {
      const world = await newWorld();
      const member = await world.aStaffMember();
      const request = await publishRequestFor(
        world.store,
        world.availability,
        member,
        {
          createdItems: aNewItemPair(),
        },
      );

      const answer = await publishWhileAnotherWriterHolds(
        `update price_book_draft set revision = revision + 1 where organization_id = ${String(LEMNARIA_ORGANIZATION)}`,
        () => world.store.publish(request),
      );

      expect(answer).toBe(CHANGED_MEANWHILE);
    });

    it("waits at the head lock of a writer in progress and then answers availability-changed-meanwhile, writing nothing", async () => {
      const world = await newWorld();
      const member = await world.aStaffMember();
      const request = await publishRequestFor(
        world.store,
        world.availability,
        member,
        {
          createdItems: aNewItemPair(),
        },
      );

      const answer = await publishWhileAnotherWriterHolds(
        `update catalogue_availability_head set revision = revision + 1 where organization_id = ${String(LEMNARIA_ORGANIZATION)}`,
        () => world.store.publish(request),
      );

      expect(answer).toBe(AVAILABILITY_CHANGED_MEANWHILE);
    });

    /**
     * Holds `lockingStatement` in an open transaction on a connection of its own, starts the publish, gives it time to
     * reach the lock, commits, and answers what the publish answered. The tables must be as the other writer left them.
     */
    async function publishWhileAnotherWriterHolds(
      lockingStatement: string,
      publish: () => Promise<{ kind: string }>,
    ) {
      const before = await tablesOf();
      const other = new Client(liveTestDatabaseUrl);
      await other.connect();
      try {
        await other.query("begin");
        await other.query(lockingStatement);
        let isSettled = false;
        const pending = publish().finally(() => {
          isSettled = true;
        });
        await new Promise((resolve) => setTimeout(resolve, 1_500));
        expect(isSettled, "the publish waits at the lock").toBe(false);
        await other.query("commit");
        const answer = await pending;
        const after = await tablesOf();
        expect(after?.["versions"]).toBe(before?.["versions"]);
        expect(after?.["log_rows"]).toBe(before?.["log_rows"]);
        return answer;
      } finally {
        await other.end();
      }
    }

    it("lets exactly one of a publish and a defaults save racing at one availability revision succeed", async () => {
      const world = await newWorld();
      const member = await world.aStaffMember();
      const defaults = new NeonKitchenDefaultsStore(
        openScopedExecutor(LEMNARIA_ORGANIZATION, liveTestDatabaseUrl),
      );
      const head = (await world.availability.readCurrent()).revision;
      const saved = await defaults.read();
      const request = await publishRequestFor(
        world.store,
        world.availability,
        member,
        { expectedAvailabilityRevision: head },
      );

      const [published, savedDefaults] = await Promise.all([
        world.store.publish(request),
        defaults.save({
          expectedRevision:
            saved.kind === "saved" ? saved.saved.revision : INITIAL_REVISION,
          expectedAvailabilityRevision: head,
          defaults: { handle: "steel" },
          audit: auditRecordOf(member, {
            action: "kitchen-defaults-saved",
            detail: { changedFields: ["handle"] },
          }),
        }),
      ]);

      expect(
        [published.kind, savedDefaults.kind].filter((kind) => kind === "ok"),
      ).toHaveLength(1);
      expect(
        [published.kind, savedDefaults.kind].filter(
          (kind) => kind === "availability-changed-meanwhile",
        ),
      ).toHaveLength(1);
      expect((await world.availability.readCurrent()).revision).toBe(
        await world.aRevisionAfter(head, 1),
      );
    });
  });
  // Test organizations that hold no draft, no head and no defaults (P2's onboarding has not seeded them), beside
  // Lemnaria's rows and a second one's versions. B's versions are planted a billion above Lemnaria's newest, so that a
  // read of Lemnaria's newest that ignored the organization would answer a number no version of Lemnaria's holds.
  describe("two organizations, beside Lemnaria's versions and a second test organization's, far above them (W6a-3, W6a-8, W6a-9, W6a-11, W6a-12)", () => {
    const PLANTED_VERSIONS = 3;
    const TIER_OF_B = {
      kind: "material",
      tierId: `item-${nanoid(10)}`,
    } as const;
    const TIER_OF_A = {
      kind: "material",
      tierId: `item-${nanoid(10)}`,
    } as const;
    const ACCESSORY_OF_B = {
      kind: "accessory",
      accessoryId: `item-${nanoid(10)}`,
    } as const;
    let organizations: TestOrganizationPair;
    let staffOfA: NeonDashboardStaffWorld;
    let staffOfB: NeonDashboardStaffWorld;
    let administratorOfB: DashboardStaffMember;
    let planted: { ids: string[]; sequenceNumbers: number[] };

    beforeAll(async () => {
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
      administratorOfB = await staffOfB.world.aStaffMember();
      planted = await plantVersions(
        liveTestDatabaseUrl,
        organizations.b,
        PLANTED_VERSIONS,
        administratorOfB.accountId,
      );
      await plantDesignNaming(liveTestDatabaseUrl, organizations.b, TIER_OF_B);
      await plantDesignNaming(
        liveTestDatabaseUrl,
        organizations.b,
        ACCESSORY_OF_B,
        "row-of-b",
      );
    });

    afterAll(async () => {
      await staffOfA.removeTheRowsItMinted();
      await staffOfB.removeTheRowsItMinted();
      await removeMarkedOrganizations(
        liveTestDatabaseUrl,
        SLUG_MARKER,
        W6A_PLANTED_TABLES,
      );
    });

    const versionsOfB = () =>
      rowsOfOrganizationAsJson(
        liveTestDatabaseUrl,
        "price_book_versions",
        organizations.b,
      );

    async function expectBHoldsPlantedVersions(): Promise<void> {
      expect(
        await rowCountOfOrganization(
          liveTestDatabaseUrl,
          "price_book_versions",
          organizations.b,
        ),
      ).toBe(PLANTED_VERSIONS);
      expect(planted.ids).toHaveLength(PLANTED_VERSIONS);
    }

    /** A publish of `item`'s deletion at a stale head, so that nothing is ever appended: the guard's verdict is the answer. */
    async function deletionAnswerOf(
      store: PriceBookStore,
      availability: CatalogueAvailabilityStore,
      member: DashboardStaffMember,
      item: typeof TIER_OF_B | typeof TIER_OF_A,
    ) {
      const head = await availability.readCurrent();
      return store.publish(
        await publishRequestFor(store, availability, member, {
          expectedAvailabilityRevision: staleOf(head.revision),
          changeSummary: [
            { address: { kind: "item-deleted", item }, value: true },
          ] as DraftChange[],
          deletedItems: [{ item }] as never,
        }),
      );
    }

    const staleOf = (revision: string) => (BigInt(revision) + 1n).toString();

    it("answers a test organization that holds no version as one that never published, and shows it none of B's versions or Lemnaria's", async () => {
      await expectBHoldsPlantedVersions();
      const storeOfA = priceBookOf(organizations.a);
      const lemnariasNewest = await priceBookOf(
        LEMNARIA_ORGANIZATION,
      ).readActive();
      const bBefore = await versionsOfB();

      expect(await storeOfA.readActive()).toBe(NO_ACTIVE_VERSION);
      expect(await storeOfA.listVersions({ page: 1 })).toMatchObject({
        total: 0,
        versions: [],
      });
      expect(await storeOfA.readVersion(planted.ids[0] ?? "")).toBe(
        VERSION_NOT_FOUND,
      );
      expect(lemnariasNewest.kind).toBe("found");
      expect(
        await storeOfA.readVersion(
          lemnariasNewest.kind === "found"
            ? lemnariasNewest.version.versionId
            : "",
        ),
      ).toBe(VERSION_NOT_FOUND);
      await dashboardFailureOf(storeOfA.readDraft(), "unexpected-answer");
      expect(await versionsOfB()).toBe(bBefore);
    });

    it("keeps Lemnaria's active version, its list's total and its newest version's state as they are, though B's versions sit above its newest, and publishes its next version at its own sequence number", async () => {
      await expectBHoldsPlantedVersions();
      const world = await newWorld();
      const member = await world.aStaffMember();
      const newest = await lemnariaNewestSequence(liveTestDatabaseUrl);
      const own = await rowCountOfOrganization(
        liveTestDatabaseUrl,
        "price_book_versions",
        LEMNARIA_ORGANIZATION,
      );
      expect(Math.min(...planted.sequenceNumbers)).toBeGreaterThan(
        newest + 100_000_000,
      );
      const bBefore = await versionsOfB();

      const active = await world.store.readActive();
      expect(active).toMatchObject({
        kind: "found",
        version: { sequenceNumber: newest },
      });
      expect((await world.store.listVersions({ page: 1 })).total).toBe(own);
      expect(
        await world.store.readVersion(
          active.kind === "found" ? active.version.versionId : "",
        ),
      ).toMatchObject({ version: { state: "active" } });
      expect(await world.store.readVersion(planted.ids[0] ?? "")).toBe(
        VERSION_NOT_FOUND,
      );
      // The publish compares the newest version of the organization alone: a whole-table maximum would be B's, and the
      // publish would answer a head that moved.
      const published = await world.store.publish(
        await publishRequestFor(world.store, world.availability, member),
      );

      expect(published).toMatchObject({
        kind: "ok",
        sequenceNumber: newest + 1,
      });
      expect(await versionsOfB()).toBe(bBefore);
    });

    it("leaves a deleted item in use only by the organization's own designs: B's design never makes an item look in use to Lemnaria or to a test organization", async () => {
      await expectBHoldsPlantedVersions();
      const world = await newWorld();
      const member = await world.aStaffMember();
      const memberOfA = await staffOfA.world.aStaffMember();
      const storeOfA = priceBookOf(organizations.a);
      // The same request, Lemnaria's revisions and sequence, under A's executor: nothing of A's can be right in it, so
      // the one thing that can differ between the two answers is whether a design of A's names the item.
      const asAnswerOfA = async (item: typeof TIER_OF_B | typeof TIER_OF_A) => {
        const request = await publishRequestFor(
          world.store,
          world.availability,
          memberOfA,
          {
            expectedAvailabilityRevision: staleOf(
              (await world.availability.readCurrent()).revision,
            ),
            changeSummary: [
              { address: { kind: "item-deleted", item }, value: true },
            ] as DraftChange[],
            deletedItems: [{ item }] as never,
          },
        );
        return storeOfA.publish(request);
      };

      expect(
        await deletionAnswerOf(
          world.store,
          world.availability,
          member,
          TIER_OF_B,
        ),
      ).toBe(AVAILABILITY_CHANGED_MEANWHILE);
      expect(await asAnswerOfA(TIER_OF_B)).toBe(CHANGED_MEANWHILE);

      // Each answer changes when a design of the organization itself names the item: the check can fail.
      await world.aDesignNaming(TIER_OF_B);
      await plantDesignNaming(liveTestDatabaseUrl, organizations.a, TIER_OF_A);
      expect(
        await deletionAnswerOf(
          world.store,
          world.availability,
          member,
          TIER_OF_B,
        ),
      ).toMatchObject({ kind: "item-in-use", items: [TIER_OF_B] });
      expect(await asAnswerOfA(TIER_OF_A)).toMatchObject({
        kind: "item-in-use",
        items: [TIER_OF_A],
      });
    });

    it("refuses a test organization's draft write and publish made at Lemnaria's current revisions, and leaves Lemnaria's draft, head and versions, B's versions and A's tables as they were", async () => {
      await expectBHoldsPlantedVersions();
      const world = await newWorld();
      const memberOfA = await staffOfA.world.aStaffMember();
      const draft = await world.store.readDraft();
      const request = await publishRequestFor(
        world.store,
        world.availability,
        memberOfA,
      );
      const [lemnariaBefore, bBefore] = [
        await singletonRowsOfLemnaria(),
        await versionsOfB(),
      ];
      const storeOfA = priceBookOf(organizations.a);

      const written = await storeOfA.writeDraft({
        expectedDraftRevision: draft.draftRevision,
        changes: [],
        audit: auditRecordOf(memberOfA, DRAFT_CHANGED),
      });
      const published = await storeOfA.publish(request);

      expect(written).toBe(CHANGED_MEANWHILE);
      expect(published).toBe(CHANGED_MEANWHILE);
      expect(await singletonRowsOfLemnaria()).toEqual(lemnariaBefore);
      expect(await versionsOfB()).toBe(bBefore);
      expect(
        await rowCountOfOrganization(
          liveTestDatabaseUrl,
          "price_book_versions",
          organizations.a,
        ),
      ).toBe(0);
      expect(await staffOfA.world.auditEventsOf(memberOfA.accountId)).toEqual(
        [],
      );
    });

    it.each([
      ["a test organization's", () => organizations.a],
      ["Lemnaria's", () => LEMNARIA_ORGANIZATION],
    ])(
      "finds no actor in B's live administrator's session under %s executor: not-recorded for a draft write and for a publish, nothing written and no audit row",
      async (_name, organizationOf) => {
        await expectBHoldsPlantedVersions();
        const world = await newWorld();
        const store = priceBookOf(organizationOf());
        const draft = await world.store.readDraft();
        const request = await publishRequestFor(
          world.store,
          world.availability,
          administratorOfB,
        );
        const [lemnariaBefore, bBefore] = [
          await singletonRowsOfLemnaria(),
          await versionsOfB(),
        ];

        await dashboardFailureOf(
          store.writeDraft({
            expectedDraftRevision: draft.draftRevision,
            changes: [],
            audit: auditRecordOf(administratorOfB, DRAFT_CHANGED),
          }),
          "not-recorded",
        );
        await dashboardFailureOf(store.publish(request), "not-recorded");

        expect(await singletonRowsOfLemnaria()).toEqual(lemnariaBefore);
        expect(await versionsOfB()).toBe(bBefore);
        expect(
          await staffOfB.world.auditEventsOf(administratorOfB.accountId),
        ).toEqual([]);
      },
    );

    describe("the owner-run seed's refusals, beside B's versions", () => {
      async function seedAs(slug: string, ownerAccountId: string) {
        return seedPriceBook({
          connectionUrl: liveTestDatabaseUrl,
          organizationSlug: slug,
          ownerAccountId,
          book: A_BOOK,
        });
      }

      it("refuses an organization that holds versions as versions-exist, and leaves its versions byte-identical", async () => {
        await expectBHoldsPlantedVersions();
        const slugOfB = await slugOfOrganization(
          liveTestDatabaseUrl,
          organizations.b,
        );
        const bBefore = await versionsOfB();

        expect(await seedAs(slugOfB, administratorOfB.accountId)).toEqual({
          kind: "refused",
          reason: "versions-exist",
        });
        expect(await versionsOfB()).toBe(bBefore);
      });

      it("refuses an owner account of another organization as unknown, and a slug no manufacturer holds as an unknown organization, writing nothing", async () => {
        await expectBHoldsPlantedVersions();
        const slugOfA = await slugOfOrganization(
          liveTestDatabaseUrl,
          organizations.a,
        );
        const bBefore = await versionsOfB();

        expect(await seedAs(slugOfA, administratorOfB.accountId)).toEqual({
          kind: "refused",
          reason: "unknown-owner-account",
        });
        expect(
          await seedAs(
            `no-such-slug-${nanoid(8).toLowerCase()}`,
            administratorOfB.accountId,
          ),
        ).toEqual({ kind: "refused", reason: "unknown-organization" });
        expect(await versionsOfB()).toBe(bBefore);
        expect(
          await rowCountOfOrganization(
            liveTestDatabaseUrl,
            "price_book_versions",
            organizations.a,
          ),
        ).toBe(0);
      });
    });
  });

  /** Lemnaria's draft and head as text, and how many versions it holds: equal exactly when nothing of Lemnaria's moved. */
  const singletonRowsOfLemnaria = async () => ({
    draft: await rowsOfOrganizationAsJson(
      liveTestDatabaseUrl,
      "price_book_draft",
      LEMNARIA_ORGANIZATION,
    ),
    head: await rowsOfOrganizationAsJson(
      liveTestDatabaseUrl,
      "catalogue_availability_head",
      LEMNARIA_ORGANIZATION,
    ),
    versions: await rowCountOfOrganization(
      liveTestDatabaseUrl,
      "price_book_versions",
      LEMNARIA_ORGANIZATION,
    ),
  });

  /** An organization's three singleton rows, as text: equal exactly when no statement of another's changed one. */
  async function singletonRowsOf(organization: OrganizationId) {
    const [draft, head, defaults] = await Promise.all(
      (
        [
          "price_book_draft",
          "catalogue_availability_head",
          "kitchen_defaults",
        ] as const
      ).map((table) =>
        rowsOfOrganizationAsJson(liveTestDatabaseUrl, table, organization),
      ),
    );
    return { draft, head, defaults };
  }

  describe("the owner-run seed of an organization whose own draft is planted, beside another that holds versions and a draft (W8a-17, W8a-18)", () => {
    const VERSIONS_OF_B = 3;
    const DRAFT_REVISION_OF_B = "7";
    // The owner's transaction holds a version uncommitted for this long; the publish starts after the head start, so its
    // snapshot cannot see that version and only the key stops it.
    const HOLD_SECONDS = 4;
    const HEAD_START_MS = 1_000;
    let organizations: TestOrganizationPair;
    let staffOfA: NeonDashboardStaffWorld;
    let staffOfB: NeonDashboardStaffWorld;
    let ownerOfA: DashboardStaffMember;
    let versionIdsOfB: string[];
    let seeded: Awaited<ReturnType<typeof seedPriceBook>>;
    let before: Awaited<ReturnType<typeof stateAroundTheSeed>>;

    async function stateAroundTheSeed() {
      return {
        draftOfB: await rowsOfOrganizationAsJson(
          liveTestDatabaseUrl,
          "price_book_draft",
          organizations.b,
        ),
        versionsOfB: await rowsOfOrganizationAsJson(
          liveTestDatabaseUrl,
          "price_book_versions",
          organizations.b,
        ),
        lemnaria: await singletonRowsOfLemnaria(),
      };
    }

    // A's draft is planted as P2's onboarding will plant it, before the seed: the seed's `based` statement updates the
    // draft row of the organization, so with no row it would point nothing at version 1.
    beforeAll(async () => {
      organizations = await createTestOrganizations(
        liveTestDatabaseUrl,
        SEEDED_MARKER,
      );
      staffOfA = createNeonDashboardStaffWorld(
        liveTestDatabaseUrl,
        organizations.a,
      );
      staffOfB = createNeonDashboardStaffWorld(
        liveTestDatabaseUrl,
        organizations.b,
      );
      await plantSingletonRows(liveTestDatabaseUrl, organizations.a);
      await plantSingletonRows(liveTestDatabaseUrl, organizations.b);
      const administratorOfB = await staffOfB.world.aStaffMember();
      versionIdsOfB = await plantVersionsFromOne(
        liveTestDatabaseUrl,
        organizations.b,
        VERSIONS_OF_B,
        administratorOfB.accountId,
      );
      await staff.sql()`
        update price_book_draft
        set revision = ${DRAFT_REVISION_OF_B}::bigint, base_version_id = ${versionIdsOfB.at(-1) ?? ""}
        where organization_id = ${organizations.b}::bigint
      `;
      ownerOfA = await staffOfA.world.aStaffMember();
      before = await stateAroundTheSeed();
      seeded = await seedPriceBook({
        connectionUrl: liveTestDatabaseUrl,
        organizationSlug: await slugOfOrganization(
          liveTestDatabaseUrl,
          organizations.a,
        ),
        ownerAccountId: ownerOfA.accountId,
        book: A_BOOK,
      });
    });

    afterAll(async () => {
      await staffOfA.removeTheRowsItMinted();
      await staffOfB.removeTheRowsItMinted();
      await removeMarkedOrganizations(liveTestDatabaseUrl, SEEDED_MARKER);
    });

    function seededVersionId(): string {
      if (seeded.kind !== "seeded") {
        throw new Error(`the seed answered ${JSON.stringify(seeded)}`);
      }
      return seeded.versionId;
    }

    it("seeds version 1 at sequence 1 for A while Lemnaria and B both hold sequence 1, and A reads it back as its own", async () => {
      expect(await lemnariaHoldsSequenceNumberOne(liveTestDatabaseUrl)).toBe(
        true,
      );
      expect(
        await rowCountOfOrganization(
          liveTestDatabaseUrl,
          "price_book_versions",
          organizations.b,
        ),
      ).toBe(VERSIONS_OF_B);
      expect(versionIdsOfB).toHaveLength(VERSIONS_OF_B);

      const rowsOfA = await staff.sql()`
        select organization_id::text as organization_id, id, sequence_number::text as sequence_number,
          published_by_account_id
        from price_book_versions where organization_id = ${organizations.a}::bigint
      `;
      expect(seeded.kind).toBe("seeded");
      expect(seededVersionId()).toMatch(/^[A-Za-z0-9_-]{21}$/);
      expect(rowsOfA).toEqual([
        {
          organization_id: String(organizations.a),
          id: seededVersionId(),
          sequence_number: "1",
          published_by_account_id: ownerOfA.accountId,
        },
      ]);
      expect(await priceBookOf(organizations.a).readActive()).toMatchObject({
        kind: "found",
        version: { versionId: seededVersionId(), sequenceNumber: 1 },
      });
    });

    it("points A's draft at version 1, and leaves B's draft and versions and Lemnaria's singletons byte-identical", async () => {
      expect(before.draftOfB).toContain(DRAFT_REVISION_OF_B);
      expect(before.draftOfB).toContain(versionIdsOfB.at(-1));
      expect(
        await rowCountOfOrganization(
          liveTestDatabaseUrl,
          "price_book_draft",
          organizations.a,
        ),
      ).toBe(1);

      const draftOfA = await staff.sql()`
        select base_version_id from price_book_draft where organization_id = ${organizations.a}::bigint
      `;

      expect(draftOfA).toEqual([{ base_version_id: seededVersionId() }]);
      expect(await stateAroundTheSeed()).toEqual(before);
    });

    it("numbers A's next version from A's own sequence when A writes its draft and publishes, and leaves B's three singleton rows byte-identical", async () => {
      const storeOfA = priceBookOf(organizations.a);
      const availabilityOfA = new NeonCatalogueAvailabilityStore(
        openScopedExecutor(organizations.a, liveTestDatabaseUrl),
      );
      const singletonsOfB = await singletonRowsOf(organizations.b);
      for (const rows of Object.values(singletonsOfB)) {
        expect(rows).not.toBe("[]");
      }
      const newestBefore = await newestSequenceOf(storeOfA);

      const written = await storeOfA.writeDraft({
        expectedDraftRevision: (await storeOfA.readDraft()).draftRevision,
        changes: [{ address: { kind: "depth-rule" }, value: 40 }],
        audit: auditRecordOf(ownerOfA, DRAFT_CHANGED),
      });
      const published = await storeOfA.publish(
        await publishRequestFor(storeOfA, availabilityOfA, ownerOfA),
      );

      expect(written.kind).toBe("ok");
      expect(published).toMatchObject({
        kind: "ok",
        sequenceNumber: newestBefore + 1,
      });
      expect(await singletonRowsOf(organizations.b)).toEqual(singletonsOfB);
      expect((await stateAroundTheSeed()).versionsOfB).toBe(before.versionsOfB);
      expect(await singletonRowsOfLemnaria()).toEqual(before.lemnaria);
    });

    it("is stopped by the database on the organization's one sequence key when another writer of A took the next number first, and answers changed-meanwhile after exactly one send (W8a-13)", async () => {
      const member = await staffOfA.world.aStaffMember();
      const executor = openScopedExecutor(organizations.a, liveTestDatabaseUrl);
      const store = new NeonPriceBookStore(executor);
      const availability = new NeonCatalogueAvailabilityStore(
        openScopedExecutor(organizations.a, liveTestDatabaseUrl),
      );
      const request = await publishRequestFor(store, availability, member);
      const draftBefore = await store.readDraft();
      const contested = request.expectedActiveSequence + 1;
      const sent = vi.spyOn(executor, "queryOne");
      const owner = staff.sql();

      const taking = owner.transaction([
        owner`insert into price_book_versions
          (organization_id, id, sequence_number, label, note, book, change_summary, change_count, published_by_account_id)
          values (${organizations.a}::bigint, ${nanoid()}, ${contested}::bigint, 'held', '', '{}'::jsonb, '[]'::jsonb, 0,
            ${member.accountId})`,
        owner`select pg_sleep(${HOLD_SECONDS})`,
      ]);
      await new Promise((resolve) => setTimeout(resolve, HEAD_START_MS));
      const answer = await store.publish(request);
      await taking;

      const raised = await (
        sent.mock.results[0]?.value as Promise<unknown>
      ).then(
        () => undefined,
        (failure: unknown) => failure,
      );
      expect(sent).toHaveBeenCalledTimes(1);
      expect(raised).toBeInstanceOf(ScopedExecutorError);
      expect(raised).toMatchObject({
        constraint: ORGANIZATION_SEQUENCE_NUMBER_IS_UNIQUE,
      });
      expect(answer).toBe(CHANGED_MEANWHILE);
      expect(await store.readDraft()).toEqual(draftBefore);
      expect(await newestSequenceOf(store)).toBe(contested);
      expect(
        (await staffOfA.world.auditEventsOf(member.accountId)).filter(
          (event) => event.action === "price-published",
        ),
      ).toEqual([]);
    });
  });

  describe("the owner-run seed of an organization whose onboarding planted no draft (W8a-17)", () => {
    let organizations: TestOrganizationPair;
    let staffOfA: NeonDashboardStaffWorld;

    beforeAll(async () => {
      organizations = await createTestOrganizations(
        liveTestDatabaseUrl,
        NO_DRAFT_MARKER,
      );
      staffOfA = createNeonDashboardStaffWorld(
        liveTestDatabaseUrl,
        organizations.a,
      );
    });

    afterAll(async () => {
      await staffOfA.removeTheRowsItMinted();
      await removeMarkedOrganizations(liveTestDatabaseUrl, NO_DRAFT_MARKER);
    });

    it("seeds version 1 and points no draft at it, because the draft statement updates the rows the organization holds and there are none", async () => {
      const owner = await staffOfA.world.aStaffMember();
      expect(
        await rowCountOfOrganization(
          liveTestDatabaseUrl,
          "price_book_draft",
          organizations.a,
        ),
      ).toBe(0);

      const result = await seedPriceBook({
        connectionUrl: liveTestDatabaseUrl,
        organizationSlug: await slugOfOrganization(
          liveTestDatabaseUrl,
          organizations.a,
        ),
        ownerAccountId: owner.accountId,
        book: A_BOOK,
      });

      expect(result).toMatchObject({ kind: "seeded" });
      const versions = await staff.sql()`
        select sequence_number::text as sequence_number from price_book_versions
        where organization_id = ${organizations.a}::bigint
      `;
      expect(versions).toEqual([{ sequence_number: "1" }]);
      expect(
        await rowCountOfOrganization(
          liveTestDatabaseUrl,
          "price_book_draft",
          organizations.a,
        ),
      ).toBe(0);
      await dashboardFailureOf(
        priceBookOf(organizations.a).readDraft(),
        "unexpected-answer",
      );
    });
  });

  describe("appendPriceVersionForTests numbers per organization (W8a-17)", () => {
    let organizations: TestOrganizationPair;
    let staffOfA: NeonDashboardStaffWorld;
    let staffOfB: NeonDashboardStaffWorld;

    beforeAll(async () => {
      organizations = await createTestOrganizations(
        liveTestDatabaseUrl,
        APPENDED_MARKER,
      );
      staffOfA = createNeonDashboardStaffWorld(
        liveTestDatabaseUrl,
        organizations.a,
      );
      staffOfB = createNeonDashboardStaffWorld(
        liveTestDatabaseUrl,
        organizations.b,
      );
    });

    afterAll(async () => {
      await staffOfA.removeTheRowsItMinted();
      await staffOfB.removeTheRowsItMinted();
      await removeMarkedOrganizations(liveTestDatabaseUrl, APPENDED_MARKER);
    });

    it("lets two organizations both hold sequence 1, and numbers each one's next from its own newest", async () => {
      const ownerOfA = await staffOfA.world.aStaffMember();
      const ownerOfB = await staffOfB.world.aStaffMember();

      const firstOfA = await appendPriceVersionForTests(
        organizations.a,
        A_BOOK,
        ownerOfA.accountId,
      );
      const firstOfB = await appendPriceVersionForTests(
        organizations.b,
        A_BOOK,
        ownerOfB.accountId,
      );
      const secondOfA = await appendPriceVersionForTests(
        organizations.a,
        A_BOOK,
        ownerOfA.accountId,
      );

      expect([
        firstOfA.sequenceNumber,
        firstOfB.sequenceNumber,
        secondOfA.sequenceNumber,
      ]).toEqual([1, 1, 2]);
      const rows = await staff.sql()`
        select organization_id::text as organization_id, array_agg(sequence_number order by sequence_number) as numbers
        from price_book_versions
        where organization_id in (${organizations.a}::bigint, ${organizations.b}::bigint)
        group by organization_id
      `;
      // Keyed by organization, not by position: the pair is created concurrently, so A's id may be the higher one.
      expect(
        Object.fromEntries(
          rows.map((row) => [String(row["organization_id"]), row["numbers"]]),
        ),
      ).toEqual({
        [String(organizations.a)]: ["1", "2"],
        [String(organizations.b)]: ["1"],
      });
    });
  });
});
