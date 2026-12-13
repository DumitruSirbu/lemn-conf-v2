import { isItemDisabled, usageCountOf } from "@lemnaria/configurator-domain";
import type { ItemRef } from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import {
  AVAILABILITY_CHANGED_MEANWHILE,
  CHANGED_MEANWHILE,
  INITIAL_REVISION,
} from "../../src/m10-ports.js";
import type {
  CatalogueAvailabilityStore,
  ItemUsageProbe,
  KitchenDefaultsStore,
  KitchenUsageReader,
  PriceBookStore,
} from "../../src/m10-ports.js";
import {
  aNewItem,
  activationEntryFor,
  auditRecordOf,
  dashboardFailureOf,
  publishRequestFor,
  rivalOf,
} from "./dashboard-contract-support.js";
import type {
  DashboardStaffMember,
  DashboardStaffWorld,
  SecondOrganizationWorld,
} from "./dashboard-contract-support.js";

// These suites also run against a shared test database that earlier runs have written to (ADR 0151). They therefore
// assert what a step changed, from a read taken before it, and never what the tables held to begin with. What only
// tables with no rows can promise (none saved yet) is asserted in the fake's own test file.

export interface DefaultsWorld
  extends DashboardStaffWorld,
    SecondOrganizationWorld<DefaultsWorld> {
  readonly store: KitchenDefaultsStore;
  readonly usage: KitchenUsageReader;
  /** A saved design the product cannot read, which the walk for a colour, a handle or a built-in accessory leaves out. */
  anUnreadableDesign(spec?: {
    readonly isDeletedByClient?: boolean;
  }): Promise<void>;
  /** How the reader is asked about one item: the world knows the book and catalogue its designs were planted against. */
  probeFor(item: ItemRef): ItemUsageProbe;
  /** The log whose head a save advances. */
  readonly availability: CatalogueAvailabilityStore;
  /** The other writer that takes the head's compare-and-set, for the race between a save and a publish. */
  readonly priceBook: PriceBookStore;
  /** A saved design that uses the items, at any level of its document. */
  aDesignUsing(spec: {
    readonly uses: readonly ItemRef[];
    readonly isDeletedByClient?: boolean;
  }): Promise<void>;
}

const DEFAULTS = {
  materialTierId: "mdf",
  hardwareTierId: "premium",
  cabinetDepthMm: 560,
  finish: "walnut",
  handle: "steel",
  topRowHandle: "push",
};

const SAVED_ENTRY = {
  action: "kitchen-defaults-saved",
  detail: { changedFields: ["material"] },
} as const;

/** The widest revision a `bigint` holds: a valid shape no head has reached. */
const WIDEST_REVISION = "9223372036854775807";

/** A 19-digit run a `bigint` cannot hold: one past the widest revision. */
const PAST_THE_WIDEST_REVISION = "9223372036854775808";

export function describeKitchenDefaultsStoreContract(
  suiteName: string,
  newWorld: () => Promise<DefaultsWorld>,
): void {
  describeSaving(suiteName, newWorld);
  describeSharedHead(suiteName, newWorld);
  describeSharedHeadWithPublish(suiteName, newWorld);
  describeUsage(suiteName, newWorld);
  describeTwoOrganizations(suiteName, newWorld);
}

/** The revision the next save must expect: the saved row's, or the one a row never saved reads as. */
async function savedRevisionOf(world: DefaultsWorld): Promise<string> {
  const saved = await world.store.read();
  return saved.kind === "saved" ? saved.saved.revision : INITIAL_REVISION;
}

async function save(
  world: DefaultsWorld,
  staff: DashboardStaffMember,
  overrides: {
    readonly defaults?: unknown;
    readonly expectedRevision?: string;
    readonly expectedAvailabilityRevision?: string;
  } = {},
) {
  return world.store.save({
    expectedRevision:
      overrides.expectedRevision ?? (await savedRevisionOf(world)),
    expectedAvailabilityRevision:
      overrides.expectedAvailabilityRevision ??
      (await world.availability.readCurrent()).revision,
    defaults: overrides.defaults ?? DEFAULTS,
    audit: auditRecordOf(staff, SAVED_ENTRY),
  });
}

function describeSaving(
  suiteName: string,
  newWorld: () => Promise<DefaultsWorld>,
): void {
  describe(`${suiteName}: save`, () => {
    it("stores the defaults as given at a new revision and writes the audit row for the account of the session", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const revisionBefore = await savedRevisionOf(world);

      const result = await save(world, staff);

      expect(result).toEqual({
        kind: "ok",
        revision: expect.any(String) as string,
        availabilityRevision: (await world.availability.readCurrent()).revision,
      });
      const revision = result.kind === "ok" ? result.revision : "";
      expect(await world.store.read()).toEqual({
        kind: "saved",
        saved: {
          revision,
          defaults: DEFAULTS,
          savedAt: expect.any(Date) as Date,
        },
      });
      expect(revision).not.toBe(revisionBefore);
      expect(await world.auditEventsOf(staff.accountId)).toEqual([
        {
          action: "kitchen-defaults-saved",
          designId: undefined,
          detail: SAVED_ENTRY.detail,
        },
      ]);
    });

    it("keeps defaults of `{}` as saved, with the revision the next save needs, and not as none saved", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();

      const first = await save(world, staff, { defaults: {} });
      const read = await world.store.read();
      const second = await save(world, staff, { defaults: DEFAULTS });

      expect(first.kind).toBe("ok");
      expect(read).toMatchObject({ kind: "saved", saved: { defaults: {} } });
      expect(second.kind).toBe("ok");
    });

    it("refuses a save made against a revision that is not current, changing nothing and writing no audit row", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const stale = await savedRevisionOf(world);
      await save(world, staff, { defaults: {} });
      const before = await world.store.read();
      const availabilityBefore = await world.availability.readCurrent();
      const auditedBefore = await world.auditEventsOf(staff.accountId);

      const result = await save(world, staff, { expectedRevision: stale });

      expect(result).toBe(CHANGED_MEANWHILE);
      expect(await world.store.read()).toEqual(before);
      expect(await world.availability.readCurrent()).toEqual(
        availabilityBefore,
      );
      expect(await world.auditEventsOf(staff.accountId)).toEqual(auditedBefore);
    });

    it("refuses a save made against an availability revision that is not current, changing nothing and writing no audit row for it", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const stale = (await world.availability.readCurrent()).revision;
      await switchOff(world, staff, aNewItem("material"));
      const availabilityMoved = await world.availability.readCurrent();
      const savedBefore = await world.store.read();
      const auditedBefore = await world.auditEventsOf(staff.accountId);

      const result = await save(world, staff, {
        expectedAvailabilityRevision: stale,
      });

      expect(result).toBe(AVAILABILITY_CHANGED_MEANWHILE);
      expect(await world.store.read()).toEqual(savedBefore);
      expect(await world.availability.readCurrent()).toEqual(availabilityMoved);
      expect(await world.auditEventsOf(staff.accountId)).toEqual(auditedBefore);
    });

    it("moves the availability head by exactly one, and returns the head it left and a revision no earlier save held", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const before = (await world.availability.readCurrent()).revision;

      const first = await save(world, staff);
      const second = await save(world, staff, {
        defaults: { handle: "steel" },
      });

      expect(first).toMatchObject({
        kind: "ok",
        availabilityRevision: await world.aRevisionAfter(before, 1),
      });
      expect(second).toMatchObject({
        kind: "ok",
        availabilityRevision: await world.aRevisionAfter(before, 2),
      });
      expect(
        first.kind === "ok" &&
          second.kind === "ok" &&
          first.revision !== second.revision,
      ).toBe(true);
      expect((await world.availability.readCurrent()).revision).toBe(
        await world.aRevisionAfter(before, 2),
      );
    });

    it("refuses a save made against revisions ahead of the current ones, or the widest there is, changing nothing and writing no audit row", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      await save(world, staff, { defaults: {} });
      const saved = await world.store.read();
      const head = await world.availability.readCurrent();
      const savedRevision = await savedRevisionOf(world);
      const auditedBefore = await world.auditEventsOf(staff.accountId);

      for (const expectedRevision of [
        await world.aRevisionAfter(savedRevision, 1),
        WIDEST_REVISION,
      ]) {
        expect(await save(world, staff, { expectedRevision })).toBe(
          CHANGED_MEANWHILE,
        );
      }
      for (const expectedAvailabilityRevision of [
        await world.aRevisionAfter(head.revision, 1),
        WIDEST_REVISION,
      ]) {
        expect(await save(world, staff, { expectedAvailabilityRevision })).toBe(
          AVAILABILITY_CHANGED_MEANWHILE,
        );
      }

      expect(await world.store.read()).toEqual(saved);
      expect(await world.availability.readCurrent()).toEqual(head);
      expect(await world.auditEventsOf(staff.accountId)).toEqual(auditedBefore);
    });

    it("writes nothing when both revisions are stale, answers one of the two refusals, and leaves the revision it refused still the current one", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const staleAvailability = (await world.availability.readCurrent())
        .revision;
      await switchOff(world, staff, aNewItem("material"));
      const head = await world.availability.readCurrent();
      const savedBefore = await world.store.read();

      const result = await save(world, staff, {
        expectedRevision: await world.aRevisionAfter(
          await savedRevisionOf(world),
          1,
        ),
        expectedAvailabilityRevision: staleAvailability,
      });

      expect([CHANGED_MEANWHILE, AVAILABILITY_CHANGED_MEANWHILE]).toContain(
        result,
      );
      expect(await world.store.read()).toEqual(savedBefore);
      expect(await world.availability.readCurrent()).toEqual(head);
      expect((await save(world, staff)).kind).toBe("ok");
    });

    it("does not spend the defaults revision on a save refused for its availability revision", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const stale = (await world.availability.readCurrent()).revision;
      await switchOff(world, staff, aNewItem("material"));
      await save(world, staff, { expectedAvailabilityRevision: stale });

      const retried = await save(world, staff);

      expect(retried.kind).toBe("ok");
    });

    it("refuses defaults larger than a kitchen's settings can be, changing nothing", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const savedBefore = await world.store.read();

      await dashboardFailureOf(
        save(world, staff, { defaults: { handle: "x".repeat(20_000) } }),
        "invalid-request",
      );

      expect(await world.store.read()).toEqual(savedBefore);
    });

    it("writes nothing when no live session stands behind the call", async () => {
      const world = await newWorld();
      const gone = await world.aStaffMemberWhoseSessionIsRevoked();
      const savedBefore = await world.store.read();
      const availabilityBefore = await world.availability.readCurrent();

      await dashboardFailureOf(save(world, gone), "not-recorded");

      expect(await world.store.read()).toEqual(savedBefore);
      expect(await world.availability.readCurrent()).toEqual(
        availabilityBefore,
      );
    });

    it("refuses revisions that are not a revision's shape, defaults that are not an object and an audit entry that is not a defaults entry", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const head = (await world.availability.readCurrent()).revision;
      const savedBefore = await world.store.read();
      const savedRevision = await savedRevisionOf(world);

      for (const expectedRevision of ["01", "", PAST_THE_WIDEST_REVISION]) {
        await dashboardFailureOf(
          save(world, staff, { expectedRevision }),
          "invalid-request",
        );
      }
      for (const expectedAvailabilityRevision of [
        "x",
        PAST_THE_WIDEST_REVISION,
      ]) {
        await dashboardFailureOf(
          save(world, staff, { expectedAvailabilityRevision }),
          "invalid-request",
        );
      }
      for (const defaults of ["defaults", 4, [], undefined]) {
        await dashboardFailureOf(
          world.store.save({
            expectedRevision: savedRevision,
            expectedAvailabilityRevision: head,
            defaults,
            audit: auditRecordOf(staff, SAVED_ENTRY),
          }),
          "invalid-request",
        );
      }
      await dashboardFailureOf(
        world.store.save({
          expectedRevision: savedRevision,
          expectedAvailabilityRevision: head,
          defaults: DEFAULTS,
          audit: auditRecordOf(staff, { action: "kitchen-seen", detail: {} }),
        }),
        "invalid-request",
      );

      expect(await world.store.read()).toEqual(savedBefore);
    });
  });
}

function describeSharedHead(
  suiteName: string,
  newWorld: () => Promise<DefaultsWorld>,
): void {
  describe(`${suiteName}: the availability head it shares`, () => {
    it("advances the availability head by its save, without a row in the log, so an availability write made against the old head is refused", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const before = await world.availability.readCurrent();

      await save(world, staff);

      const after = await world.availability.readCurrent();
      expect(after.revision).not.toBe(before.revision);
      expect(after.disabled).toEqual(before.disabled);
      const item = aNewItem("material");
      const lateWrite = await world.availability.setActive({
        item,
        active: false,
        expectedRevision: before.revision,
        audit: auditRecordOf(staff, activationEntryFor(item, false)),
      });
      expect(lateWrite).toBe(CHANGED_MEANWHILE);
      expect(await world.availability.readAt(after.revision)).toMatchObject({
        kind: "found",
      });
    });

    it("lets exactly one of a defaults save and an availability write racing at one head revision succeed", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const head = (await world.availability.readCurrent()).revision;
      const item = aNewItem("material");

      const [saved, switched] = await Promise.all([
        save(world, staff, {
          defaults: { materialTierId: "mdf" },
          expectedAvailabilityRevision: head,
        }),
        world.availability.setActive({
          item,
          active: false,
          expectedRevision: head,
          audit: auditRecordOf(staff, activationEntryFor(item, false)),
        }),
      ]);

      expect(
        [saved.kind === "ok", switched.kind === "ok"].filter(Boolean),
      ).toHaveLength(1);
      expect((await world.availability.readCurrent()).revision).toBe(
        await world.aRevisionAfter(head, 1),
      );
      expect(await world.auditEventsOf(staff.accountId)).toHaveLength(1);
    });

    it("lets exactly one of a save that makes an item the default and a switch-off of that same item succeed, so the default is never a disabled item", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const head = (await world.availability.readCurrent()).revision;
      const item = aNewItem("material");
      const tierId = item.kind === "material" ? item.tierId : "";
      const defaultsBefore = await world.store.read();

      const [saved, switched] = await Promise.all([
        save(world, staff, {
          defaults: { materialTierId: tierId },
          expectedAvailabilityRevision: head,
        }),
        world.availability.setActive({
          item,
          active: false,
          expectedRevision: head,
          audit: auditRecordOf(staff, activationEntryFor(item, false)),
        }),
      ]);

      expect(
        [saved.kind === "ok", switched.kind === "ok"].filter(Boolean),
      ).toHaveLength(1);
      expect(isItemDisabled(await world.availability.readCurrent(), item)).toBe(
        switched.kind === "ok",
      );
      const defaultsAfter = await world.store.read();
      if (saved.kind === "ok") {
        expect(defaultsAfter).toMatchObject({
          kind: "saved",
          saved: { defaults: { materialTierId: tierId } },
        });
      } else {
        expect(defaultsAfter).toEqual(defaultsBefore);
      }
    });
  });
}

function describeSharedHeadWithPublish(
  suiteName: string,
  newWorld: () => Promise<DefaultsWorld>,
): void {
  describe(`${suiteName}: the availability head it shares with a publish`, () => {
    it("lets exactly one of a defaults save and a publish racing at one head revision succeed", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const head = (await world.availability.readCurrent()).revision;
      const publishRequest = await publishRequestFor(
        world.priceBook,
        world.availability,
        staff,
        { label: "Race", note: "" },
      );

      const [saved, published] = await Promise.all([
        save(world, staff, { expectedAvailabilityRevision: head }),
        world.priceBook.publish(publishRequest),
      ]);

      expect(
        [saved.kind === "ok", published.kind === "ok"].filter(Boolean),
      ).toHaveLength(1);
      expect(
        [saved.kind, published.kind].filter(
          (kind) => kind === "availability-changed-meanwhile",
        ),
      ).toHaveLength(1);
    });
  });
}

/** The count of one item, asked as the dialogs ask it: through the one-count-per-item rule the judgement reads. */
async function countUsing(
  world: DefaultsWorld,
  item: ItemRef,
): Promise<number> {
  return usageCountOf(
    (await world.usage.countEach([world.probeFor(item)])).counts,
    item,
  );
}

function describeUsage(
  suiteName: string,
  newWorld: () => Promise<DefaultsWorld>,
): void {
  describe(`${suiteName}: the usage count`, () => {
    it("counts the designs that use an item and none that do not", async () => {
      const world = await newWorld();
      const item: ItemRef = {
        kind: "accessory",
        accessoryId: "usage-count-light",
      };
      const before = await countUsing(world, item);

      await world.aDesignUsing({ uses: [item, aNewItem("material")] });
      await world.aDesignUsing({ uses: [item] });
      await world.aDesignUsing({ uses: [aNewItem("hardware")] });

      expect(await countUsing(world, item)).toBe(before + 2);
    });

    it("leaves out a design its client deleted", async () => {
      const world = await newWorld();
      const item: ItemRef = {
        kind: "accessory",
        accessoryId: "usage-deleted-light",
      };
      await world.aDesignUsing({ uses: [item] });
      const kept = await countUsing(world, item);

      await world.aDesignUsing({ uses: [item], isDeletedByClient: true });

      expect(await countUsing(world, item)).toBe(kept);
    });

    it("counts a design once, however many of its levels use the item", async () => {
      const world = await newWorld();
      const item: ItemRef = {
        kind: "accessory",
        accessoryId: "usage-twice-light",
      };
      const before = await countUsing(world, item);

      await world.aDesignUsing({ uses: [item, item, item] });

      expect(await countUsing(world, item)).toBe(before + 1);
    });

    it("keeps an item of one kind apart from another kind's of the same id", async () => {
      const world = await newWorld();
      const material: ItemRef = { kind: "material", tierId: "usage-same-id" };
      const hardware: ItemRef = { kind: "hardware", tierId: "usage-same-id" };
      const hardwareBefore = await countUsing(world, hardware);
      const materialBefore = await countUsing(world, material);

      await world.aDesignUsing({ uses: [material] });

      expect(await countUsing(world, hardware)).toBe(hardwareBefore);
      expect(await countUsing(world, material)).toBe(materialBefore + 1);
    });

    it("answers every probe of one call with exactly one count, in the order asked", async () => {
      const world = await newWorld();
      const used: ItemRef = { kind: "material", tierId: "usage-batch-used" };
      const unused: ItemRef = {
        kind: "hardware",
        tierId: "usage-batch-unused",
      };
      await world.aDesignUsing({ uses: [used] });
      await world.aDesignUsing({ uses: [used] });

      const counts = (
        await world.usage.countEach([
          world.probeFor(unused),
          world.probeFor(used),
        ])
      ).counts;

      expect(counts.map(({ item }) => item)).toEqual([unused, used]);
      expect(usageCountOf(counts, used)).toBeGreaterThanOrEqual(2);
    });

    it("counts the designs the walk could not read, beside the counts and only for a call that walks", async () => {
      const world = await newWorld();
      const walked = world.probeFor({ kind: "finish", finishId: "usage-walk" });
      const tier: ItemRef = { kind: "material", tierId: "usage-unwalked" };
      const before = (await world.usage.countEach([walked])).unreadableDesigns;

      await world.anUnreadableDesign();
      await world.anUnreadableDesign({ isDeletedByClient: true });

      const result = await world.usage.countEach([walked]);
      expect(result.unreadableDesigns).toBe(before + 1);
      expect(result.counts).toHaveLength(1);
      expect(
        (await world.usage.countEach([world.probeFor(tier)])).unreadableDesigns,
      ).toBe(0);
    });

    it("answers no counts for no probes", async () => {
      const world = await newWorld();

      const result = await world.usage.countEach([]);

      expect(result).toEqual({ counts: [], unreadableDesigns: 0 });
    });

    it.each([
      ["a material", { kind: "material", tierId: "usage-routing" }],
      ["a colour", { kind: "finish", finishId: "usage-routing" }],
      ["a handle", { kind: "handle", handle: "steel" }],
      [
        "a linked accessory",
        { kind: "accessory", accessoryId: "usage-routing" },
      ],
      [
        "a built-in accessory",
        { kind: "accessory", accessoryId: "dishDryingRack" },
      ],
    ] as const)(
      "refuses a way of reading that does not suit %s",
      async (_name, item) => {
        const world = await newWorld();
        const everyWay: readonly ItemUsageProbe[] = [
          { via: "settings-tier", item, isFallback: false } as never,
          { via: "placed-bodies", item, buildIds: [] } as never,
          { via: "migrated-design", item, isUsedBy: () => false },
        ];
        const suited: Record<string, ItemUsageProbe["via"]> = {
          material: "settings-tier",
          finish: "migrated-design",
          handle: "migrated-design",
          accessory:
            item.kind === "accessory" && item.accessoryId === "dishDryingRack"
              ? "migrated-design"
              : "placed-bodies",
        };

        for (const probe of everyWay) {
          if (probe.via === suited[item.kind]) continue;
          await dashboardFailureOf(
            world.usage.countEach([probe]),
            "invalid-request",
          );
        }
      },
    );

    it("refuses probes that name one item twice, because one of its counts would be the wrong one", async () => {
      const world = await newWorld();
      const item: ItemRef = { kind: "material", tierId: "usage-named-twice" };

      await dashboardFailureOf(
        world.usage.countEach([world.probeFor(item), world.probeFor(item)]),
        "invalid-request",
      );
    });
  });
}

async function switchOff(
  world: DefaultsWorld,
  staff: DashboardStaffMember,
  item: ItemRef,
): Promise<void> {
  const result = await world.availability.setActive({
    item,
    active: false,
    expectedRevision: (await world.availability.readCurrent()).revision,
    audit: auditRecordOf(staff, activationEntryFor(item, false)),
  });
  if (result.kind !== "ok") {
    throw new Error("the availability write was refused");
  }
}

/** M18 F-1: organization B's defaults, head and designs are planted first, then organization A reads and writes. */
function describeTwoOrganizations(
  suiteName: string,
  newWorld: () => Promise<DefaultsWorld>,
): void {
  describe(`${suiteName}: two organizations (F-1)`, () => {
    it("keeps A's defaults and B's apart: B's save shows A none, and A's save leaves B's row and head as they were", async (context) => {
      const worldA = await newWorld();
      const worldB = await rivalOf(worldA, context);
      const rowOfA = await worldA.store.read();
      const headOfA = await worldA.availability.readCurrent();

      const savedByB = await save(worldB, await worldB.aStaffMember());
      const rowOfB = await worldB.store.read();
      const headOfB = await worldB.availability.readCurrent();
      expect(await worldA.store.read()).toEqual(rowOfA);
      expect(await worldA.availability.readCurrent()).toEqual(headOfA);

      const ownDefaults = { ...DEFAULTS, finish: "oak" };
      const savedByA = await save(worldA, await worldA.aStaffMember(), {
        defaults: ownDefaults,
      });

      expect([savedByB.kind, savedByA.kind]).toEqual(["ok", "ok"]);
      expect(await worldB.store.read()).toEqual(rowOfB);
      expect(await worldB.availability.readCurrent()).toEqual(headOfB);
      expect(await worldA.store.read()).toMatchObject({
        kind: "saved",
        saved: { defaults: ownDefaults },
      });
    });

    it("counts only A's designs for A's usage and only B's for B's", async (context) => {
      const worldA = await newWorld();
      const worldB = await rivalOf(worldA, context);
      const item = aNewItem("material");
      await worldB.aDesignUsing({ uses: [item] });
      const countOf = async (world: DefaultsWorld) =>
        (await world.usage.countEach([world.probeFor(item)])).counts[0]
          ?.designCount;

      expect(await countOf(worldA)).toBe(0);
      expect(await countOf(worldB)).toBe(1);
    });
  });
}
