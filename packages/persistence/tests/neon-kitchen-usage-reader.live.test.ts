import {
  isSameItem,
  migrateDesign,
  usesItem,
} from "@lemnaria/configurator-domain";
import type { Design, ItemRef } from "@lemnaria/configurator-domain";
import { nanoid } from "nanoid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { usageProbesFor } from "../src/item-usage-probes.js";
import type { ItemUsageProbe } from "../src/m10-ports.js";
import { runMigrations } from "../src/migrate.js";
import {
  NeonKitchenUsageReader,
  USAGE_DESIGN_PAGE_SIZE,
} from "../src/neon-kitchen-usage-reader.js";
import type { OrganizationId } from "../src/organization-directory.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { LEMNARIA_ORGANIZATION } from "./support/lemnaria-organization.js";
import { createNeonDashboardStaffWorld } from "./support/neon-dashboard-world.js";
import {
  plantDesignNaming,
  plantStoredDesigns,
} from "./support/neon-price-book-rows.js";
import { rowCountOfOrganization } from "./support/neon-singleton-rows.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { holdExclusiveTestSchemaLock } from "./support/test-schema-lock.js";
import {
  USAGE_BASIS,
  USAGE_FIXTURES,
  USAGE_ITEMS,
} from "./support/usage-fixture-designs.js";

// Exclusive: a count reads the whole `designs` table, so no other run may write designs meanwhile, and the walk's before
// and after readings must differ by the designs this file plants and by nothing else.
holdExclusiveTestSchemaLock();

const SUITE_NAME = "NeonKitchenUsageReader (live test database)";
const SLUG_MARKER = "w6a-usage-live-";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/** Marks the designs planted to read the walk across pages, so a predicate can pick out exactly those. */
const PLANTED_MARK = "2001-01-01T00:00:00.000Z";

/**
 * `NeonKitchenUsageReader` against the test database: the SQL counts and the walk, each over the shared fixture designs
 * written as stored rows, against `usesItem` over the migrated designs. This is the half of the parity the offline test
 * (`neon-kitchen-usage-reader.parity.test.ts`) cannot run: the statements themselves, the exclusion of a design its client
 * deleted, and the keyset walk over real ids. Every reading is a difference from one taken before the rows were planted,
 * so designs the database already holds do not matter, and the walk leaves out any it cannot read.
 *
 * Every planted design names an id this file minted at random, and `afterAll` deletes by those ids alone (ADR 0151).
 */
describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  const staff = createNeonDashboardStaffWorld(liveTestDatabaseUrl);
  const plantedIds: string[] = [];
  // The designs the fixtures plant name no organization, so they are Lemnaria's, the organization the single-organization
  // arms run as.
  const readerOf = (organization: OrganizationId) =>
    new NeonKitchenUsageReader(
      openScopedExecutor(organization, liveTestDatabaseUrl),
    );
  const reader = () => readerOf(LEMNARIA_ORGANIZATION);

  beforeAll(async () => {
    await runMigrations(liveTestDatabaseUrl);
  });

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    if (plantedIds.length > 0) {
      await staff.sql()`delete from designs where id = any(${plantedIds})`;
    }
  });

  async function plant(
    schemaVersion: number,
    document: unknown,
    isDeletedByClient: boolean,
  ): Promise<void> {
    const designId = nanoid();
    plantedIds.push(designId);
    await staff.sql()`
      insert into designs (id, schema_version, document, deleted_by_client_at)
      values (${designId}, ${schemaVersion}, ${JSON.stringify(document)}::jsonb,
        case when ${isDeletedByClient}::boolean then now() end)
    `;
  }

  async function plantEveryFixture(): Promise<void> {
    for (const fixture of USAGE_FIXTURES) {
      await plant(
        fixture.schemaVersion,
        fixture.document,
        fixture.isDeletedByClient,
      );
    }
  }

  function countsOf(items: readonly ItemRef[]) {
    return reader()
      .countEach(usageProbesFor(items, USAGE_BASIS))
      .then(({ counts }) => counts);
  }

  function designsUsing(item: ItemRef): number {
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

  async function expectPlantingMovesEachCountByWhatUsesItemSays(
    items: readonly ItemRef[],
  ): Promise<void> {
    const before = await countsOf(items);
    await plantEveryFixture();
    const after = await countsOf(items);

    for (const item of items) {
      const was = before.find((count) => isSameItem(count.item, item));
      const is = after.find((count) => isSameItem(count.item, item));
      expect(
        (is?.designCount ?? NaN) - (was?.designCount ?? NaN),
        JSON.stringify(item),
      ).toBe(designsUsing(item));
    }
  }

  it("counts the tiers and the linked accessories in SQL as usesItem counts them over the fixture designs, leaving out a deleted design", async () => {
    await expectPlantingMovesEachCountByWhatUsesItemSays(
      USAGE_ITEMS.filter(
        (item) =>
          item.kind === "material" ||
          item.kind === "hardware" ||
          (item.kind === "accessory" &&
            item.accessoryId !== "sinkProtectiveCover" &&
            item.accessoryId !== "dishDryingRack"),
      ),
    );
  });

  it("counts the colours, the handles and the built-in accessories as usesItem counts them over the fixture designs, leaving out a deleted design", async () => {
    await expectPlantingMovesEachCountByWhatUsesItemSays(
      USAGE_ITEMS.filter(
        (item) =>
          item.kind === "finish" ||
          item.kind === "handle" ||
          (item.kind === "accessory" &&
            (item.accessoryId === "sinkProtectiveCover" ||
              item.accessoryId === "dishDryingRack")),
      ),
    );
  });

  it("answers every item of one call in a single reading, each exactly once", async () => {
    const counts = await countsOf(USAGE_ITEMS);

    expect(counts).toHaveLength(USAGE_ITEMS.length);
    for (const item of USAGE_ITEMS) {
      expect(
        counts.filter((count) => isSameItem(count.item, item)),
      ).toHaveLength(1);
    }
  });

  it("walks across pages by id, counting each design once, whatever the number of designs", async () => {
    const isPlanted = (design: Design) => design.createdAt === PLANTED_MARK;
    const probe: ItemUsageProbe = {
      via: "migrated-design",
      item: { kind: "finish", finishId: "veneer.nuc" },
      isUsedBy: isPlanted,
    };
    const markedKitchen = JSON.parse(
      JSON.stringify({
        ...migrateDesign(5, USAGE_FIXTURES[0]?.document),
        createdAt: PLANTED_MARK,
      }),
    ) as unknown;
    const [before] = (await reader().countEach([probe])).counts;

    for (let planted = 0; planted < USAGE_DESIGN_PAGE_SIZE + 5; planted += 1) {
      await plant(5, markedKitchen, false);
    }
    const [after] = (await reader().countEach([probe])).counts;

    expect((after?.designCount ?? NaN) - (before?.designCount ?? NaN)).toBe(
      USAGE_DESIGN_PAGE_SIZE + 5,
    );
  });
  describe("two organizations, beside Lemnaria's designs (W6a-8, W6a-9)", () => {
    const MARK = "2002-02-02T00:00:00.000Z";
    const TIER_OF_A = {
      kind: "material",
      tierId: `item-${nanoid(10)}`,
    } as const;
    const TIER_OF_B = {
      kind: "material",
      tierId: `item-${nanoid(10)}`,
    } as const;
    const ACCESSORY_OF_B = {
      kind: "accessory",
      accessoryId: `item-${nanoid(10)}`,
    } as const;
    const DESIGNS_OF_A = 2;
    const DESIGNS_OF_B = USAGE_DESIGN_PAGE_SIZE + 5;
    let organizations: TestOrganizationPair;
    let lemnariaCountBefore: number;

    const tierProbe = (item: typeof TIER_OF_A | typeof TIER_OF_B) =>
      ({ via: "settings-tier", item, isFallback: false }) as const;
    const walkProbe: ItemUsageProbe = {
      via: "migrated-design",
      item: { kind: "finish", finishId: "veneer.nuc" },
      isUsedBy: (design: Design) => design.createdAt === MARK,
    };

    async function designCountsOf(
      organization: OrganizationId,
      probes: readonly ItemUsageProbe[],
    ) {
      const { counts } = await readerOf(organization).countEach(probes);
      return counts.map(({ designCount }) => designCount);
    }

    // B holds more designs than a page, so a walk that read them would cross a page; A holds a few. An interrupted run
    // of this suite may have left designs under its marked organizations: they go before new ones are made.
    beforeAll(async () => {
      await removeMarkedOrganizations(liveTestDatabaseUrl, SLUG_MARKER, [
        "designs",
      ]);
      organizations = await createTestOrganizations(
        liveTestDatabaseUrl,
        SLUG_MARKER,
      );
      lemnariaCountBefore =
        (await designCountsOf(LEMNARIA_ORGANIZATION, [walkProbe]))[0] ?? NaN;
      const kitchen = JSON.parse(
        JSON.stringify({
          ...migrateDesign(5, USAGE_FIXTURES[0]?.document),
          createdAt: MARK,
        }),
      ) as unknown;
      await plantStoredDesigns(liveTestDatabaseUrl, organizations.a, {
        document: kitchen,
        count: DESIGNS_OF_A,
      });
      await plantStoredDesigns(liveTestDatabaseUrl, organizations.b, {
        document: kitchen,
        count: DESIGNS_OF_B,
      });
      for (const [organization, item] of [
        [organizations.a, TIER_OF_A],
        [organizations.a, TIER_OF_A],
        [organizations.b, TIER_OF_B],
        [organizations.b, TIER_OF_B],
        [organizations.b, TIER_OF_B],
      ] as const) {
        await plantDesignNaming(liveTestDatabaseUrl, organization, item);
      }
      await plantDesignNaming(
        liveTestDatabaseUrl,
        organizations.b,
        ACCESSORY_OF_B,
        "row-of-b",
      );
    });

    afterAll(async () => {
      await removeMarkedOrganizations(liveTestDatabaseUrl, SLUG_MARKER, [
        "designs",
      ]);
    });

    it("plants designs of each organization, so every reading below has designs of the other to ignore", async () => {
      expect(
        await rowCountOfOrganization(
          liveTestDatabaseUrl,
          "designs",
          organizations.a,
        ),
      ).toBe(DESIGNS_OF_A + 2);
      expect(
        await rowCountOfOrganization(
          liveTestDatabaseUrl,
          "designs",
          organizations.b,
        ),
      ).toBe(DESIGNS_OF_B + 4);
    });

    it("counts a tier in SQL among the organization's own designs only", async () => {
      const probes = [tierProbe(TIER_OF_A), tierProbe(TIER_OF_B)];

      expect(await designCountsOf(organizations.a, probes)).toEqual([2, 0]);
      expect(await designCountsOf(organizations.b, probes)).toEqual([0, 3]);
      expect(await designCountsOf(LEMNARIA_ORGANIZATION, probes)).toEqual([
        0, 0,
      ]);
    });

    it("counts the designs that place a body of a linked accessory among the organization's own only", async () => {
      const probe: ItemUsageProbe = {
        via: "placed-bodies",
        item: ACCESSORY_OF_B,
        buildIds: ["row-of-b"],
      };

      expect(await designCountsOf(organizations.b, [probe])).toEqual([1]);
      expect(await designCountsOf(organizations.a, [probe])).toEqual([0]);
      expect(await designCountsOf(LEMNARIA_ORGANIZATION, [probe])).toEqual([0]);
    });

    it("walks only the organization's designs, across pages, and no design of another", async () => {
      expect(await designCountsOf(organizations.a, [walkProbe])).toEqual([
        DESIGNS_OF_A,
      ]);
      expect(await designCountsOf(organizations.b, [walkProbe])).toEqual([
        DESIGNS_OF_B,
      ]);
    });

    it("leaves Lemnaria's walk as it was before either organization planted a design", async () => {
      expect(await designCountsOf(LEMNARIA_ORGANIZATION, [walkProbe])).toEqual([
        lemnariaCountBefore,
      ]);
    });
  });
});
