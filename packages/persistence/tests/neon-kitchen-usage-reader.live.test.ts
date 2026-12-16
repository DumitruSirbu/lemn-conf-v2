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
import {
  aRunUniqueCreatedAt,
  countPlantedDesignsUsing,
} from "./support/planted-design-usage.js";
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

// Exclusive: the walk reads every design of Lemnaria across pages, and this file plants more than a page of them. No
// reading below depends on the organization being quiet: a count is taken over the designs this file planted alone,
// by their ids or by a `createdAt` mark no other run uses.
holdExclusiveTestSchemaLock();

const SUITE_NAME = "NeonKitchenUsageReader (live test database)";
const SLUG_MARKER = "w6a-usage-live-";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/** Marks the designs planted to read the walk across pages, so a predicate can pick out exactly those. Unique to the
 *  run: a design of another run or wave, which the shared organization may hold, never carries it. */
const PLANTED_MARK = aRunUniqueCreatedAt();

/**
 * `NeonKitchenUsageReader` against the test database: the SQL counts and the walk, each over the shared fixture designs
 * written as stored rows, against `usesItem` over the migrated designs. This is the half of the parity the offline test
 * (`neon-kitchen-usage-reader.parity.test.ts`) cannot run: the statements themselves, the exclusion of a design its client
 * deleted, and the keyset walk over real ids. Lemnaria's designs are shared with every other suite and wave, so no
 * reading is a difference of an organization-wide count: a count in SQL is taken over the ids this file planted (the
 * reader's own count is asserted no lower), and a walk counts the designs that carry a mark unique to the run.
 *
 * Every planted design names an id this file minted at random, and `afterAll` deletes by those ids alone (ADR 0151).
 */
describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  const staff = createNeonDashboardStaffWorld(liveTestDatabaseUrl);
  const plantedIds: string[] = [];
  // The designs the fixtures plant name Lemnaria, the organization the single-organization arms run as.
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
  ): Promise<string> {
    const designId = nanoid();
    plantedIds.push(designId);
    await staff.sql()`
      insert into designs (organization_id, id, schema_version, document, deleted_by_client_at)
      values (${LEMNARIA_ORGANIZATION}::bigint, ${designId}, ${schemaVersion}, ${JSON.stringify(document)}::jsonb,
        case when ${isDeletedByClient}::boolean then now() end)
    `;
    return designId;
  }

  /**
   * Plants each fixture under a mark of its own and answers the ids and the mark: a count tells these designs from
   * every other by one or the other. The mark is new for each planting, so a test never counts another's copies.
   */
  async function plantEveryFixture(): Promise<{
    readonly ids: string[];
    readonly mark: string;
  }> {
    const ids: string[] = [];
    const mark = aRunUniqueCreatedAt();
    for (const fixture of USAGE_FIXTURES) {
      ids.push(
        await plant(
          fixture.schemaVersion,
          { ...(fixture.document as object), createdAt: mark },
          fixture.isDeletedByClient,
        ),
      );
    }
    return { ids, mark };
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

  /** A walk probe that holds of the designs planted under `mark` only, whatever else Lemnaria's designs hold. */
  function limitedToMark(mark: string, probe: ItemUsageProbe): ItemUsageProbe {
    if (probe.via !== "migrated-design") return probe;
    return {
      ...probe,
      isUsedBy: (design: Design) =>
        design.createdAt === mark && probe.isUsedBy(design),
    };
  }

  async function expectPlantingCountsEachItemByWhatUsesItemSays(
    items: readonly ItemRef[],
  ): Promise<void> {
    const { ids: plantedIds, mark } = await plantEveryFixture();
    const probes = usageProbesFor(items, USAGE_BASIS).map((probe) =>
      limitedToMark(mark, probe),
    );
    const { counts } = await reader().countEach(probes);

    for (const probe of probes) {
      const label = JSON.stringify(probe.item);
      const readerCount = counts.find((count) =>
        isSameItem(count.item, probe.item),
      )?.designCount;
      if (probe.via === "migrated-design") {
        expect(readerCount, label).toBe(designsUsing(probe.item));
      } else {
        const plantedCount = await countPlantedDesignsUsing(
          liveTestDatabaseUrl,
          probe,
          plantedIds,
        );
        expect(plantedCount, label).toBe(designsUsing(probe.item));
        expect(readerCount, label).toBeGreaterThanOrEqual(plantedCount);
      }
    }
  }

  it("counts the tiers and the linked accessories in SQL as usesItem counts them over the fixture designs, leaving out a deleted design", async () => {
    await expectPlantingCountsEachItemByWhatUsesItemSays(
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
    await expectPlantingCountsEachItemByWhatUsesItemSays(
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

    for (let planted = 0; planted < USAGE_DESIGN_PAGE_SIZE + 5; planted += 1) {
      await plant(5, markedKitchen, false);
    }
    const [after] = (await reader().countEach([probe])).counts;

    expect(after?.designCount).toBe(USAGE_DESIGN_PAGE_SIZE + 5);
  });
  describe("two organizations, beside Lemnaria's designs (W6a-8, W6a-9)", () => {
    const MARK = aRunUniqueCreatedAt();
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
    const ROW_OF_B = `row-of-b-${nanoid(10)}`;
    const DESIGNS_OF_A = 2;
    const DESIGNS_OF_B = USAGE_DESIGN_PAGE_SIZE + 5;
    let organizations: TestOrganizationPair;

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
        ROW_OF_B,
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
        buildIds: [ROW_OF_B],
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

    it("finds none of the planted designs, which carry a mark no other run uses, in Lemnaria's walk", async () => {
      expect(await designCountsOf(LEMNARIA_ORGANIZATION, [walkProbe])).toEqual([
        0,
      ]);
    });
  });
});
