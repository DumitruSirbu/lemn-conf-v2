import { describe, expect, it } from "vitest";

import {
  AVAILABILITY_REVISION_NOT_FOUND,
  INITIAL_REVISION,
} from "../src/m10-ports.js";
import { describeCatalogueAvailabilityStoreContract } from "./support/catalogue-availability-store-contract.js";
import type { AvailabilityWorld } from "./support/catalogue-availability-store-contract.js";
import {
  aNewItem,
  activationEntryFor,
  auditRecordOf,
} from "./support/dashboard-contract-support.js";
import type { FakeDashboardWorld } from "./support/fake-dashboard-world.js";
import { newFakeDashboardWorld } from "./support/fake-dashboard-world.js";

/** The fake with the shared audit log behind it, as the contract's world; its rival is the other organization's. */
function newAvailabilityWorld(
  world: FakeDashboardWorld = newFakeDashboardWorld(),
): AvailabilityWorld & FakeDashboardWorld {
  return {
    ...world,
    store: world.availability,
    rival: () =>
      Promise.resolve(newAvailabilityWorld(world.secondOrganization())),
  };
}

describeCatalogueAvailabilityStoreContract(
  "FakeCatalogueAvailabilityStore",
  () => Promise.resolve(newAvailabilityWorld()),
);

describe("FakeCatalogueAvailabilityStore, with an empty log", () => {
  it("reads nothing switched off, at the revision a table with no row has", async () => {
    const world = newAvailabilityWorld();

    expect(await world.store.readCurrent()).toEqual({
      revision: INITIAL_REVISION,
      disabled: [],
    });
  });
});

describe("FakeCatalogueAvailabilityStore, beyond what the Neon store must also do", () => {
  it("compares revisions of different lengths by their value, as bigint does", async () => {
    const world = newAvailabilityWorld();
    const staff = await world.aStaffMember();
    for (let write = 0; write < 10; write += 1) {
      const item = {
        kind: "accessory",
        accessoryId: `extra-${String(write)}`,
      } as const;
      await world.store.setActive({
        item,
        active: false,
        expectedRevision: (await world.store.readCurrent()).revision,
        audit: auditRecordOf(staff, activationEntryFor(item, false)),
      });
    }

    const [ninth, tenth, eleventh] = [
      await world.store.readAt("9"),
      await world.store.readAt("10"),
      await world.store.readAt("11"),
    ];

    expect(ninth).toMatchObject({
      kind: "found",
      availability: { revision: "9" },
    });
    expect(tenth).toMatchObject({
      kind: "found",
      availability: { revision: "10" },
    });
    expect(eleventh.kind).toBe("availability-revision-not-found");
  });

  it("knows no revision a digit longer than the head, which a text comparison would put before it", async () => {
    const world = newAvailabilityWorld();
    for (let write = 0; write < 9; write += 1)
      world.availability.head.advance();

    expect((await world.store.readAt("10")).kind).toBe(
      "availability-revision-not-found",
    );
    expect((await world.store.readAt("9")).kind).toBe("found");
  });

  it("answers a revision a defaults save advanced without a row as the state before it", async () => {
    const world = newAvailabilityWorld();
    world.availability.head.advance();

    expect(await world.store.readAt("1")).toEqual({
      kind: "found",
      availability: { revision: "1", disabled: [] },
    });
  });

  it("hands out copies, so a caller changing what it read changes nothing held", async () => {
    const world = newAvailabilityWorld();
    const staff = await world.aStaffMember();
    const item = { kind: "material", tierId: "mdf" } as const;
    await world.store.setActive({
      item,
      active: false,
      expectedRevision: "0",
      audit: auditRecordOf(staff, activationEntryFor(item, false)),
    });

    const read = await world.store.readCurrent();
    (read.disabled as unknown[]).length = 0;

    expect((await world.store.readCurrent()).disabled).toEqual([item]);
  });
});

describe("FakeCatalogueAvailabilityStore, partitioned by organization", () => {
  it("stamps each logged change with the organization that wrote it, and keeps one head per organization", async () => {
    const worldA = newAvailabilityWorld();
    const worldB = newAvailabilityWorld(worldA.secondOrganization());
    const itemOfB = aNewItem("material");
    const itemOfA = aNewItem("hardware");

    await worldB.store.setActive({
      item: itemOfB,
      active: false,
      expectedRevision: INITIAL_REVISION,
      audit: auditRecordOf(
        await worldB.aStaffMember(),
        activationEntryFor(itemOfB, false),
      ),
    });
    await worldA.store.setActive({
      item: itemOfA,
      active: false,
      expectedRevision: INITIAL_REVISION,
      audit: auditRecordOf(
        await worldA.aStaffMember(),
        activationEntryFor(itemOfA, false),
      ),
    });

    expect(
      worldA.database.availability
        .rawChanges()
        .map(({ organizationId, revision, item }) => [
          organizationId,
          revision,
          item,
        ]),
    ).toEqual([
      [worldB.organizationId, "1", itemOfB],
      [worldA.organizationId, "1", itemOfA],
    ]);
    expect(worldA.availability.head.current()).toBe("1");
    expect(worldB.availability.head.current()).toBe("1");
  });

  it("answers a head another organization advanced as no revision of its own", async () => {
    const worldA = newAvailabilityWorld();
    const worldB = newAvailabilityWorld(worldA.secondOrganization());
    worldB.availability.head.advance();

    expect(worldB.availability.head.current()).toBe("1");
    expect(worldA.availability.head.current()).toBe(INITIAL_REVISION);
    expect(await worldA.store.readAt("1")).toBe(
      AVAILABILITY_REVISION_NOT_FOUND,
    );
  });

  it("stamps the audit row of an availability write with its own organization", async () => {
    const world = newAvailabilityWorld(
      newFakeDashboardWorld().secondOrganization(),
    );
    const item = aNewItem("finish");

    await world.store.setActive({
      item,
      active: false,
      expectedRevision: INITIAL_REVISION,
      audit: auditRecordOf(
        await world.aStaffMember(),
        activationEntryFor(item, false),
      ),
    });

    expect(
      world.ledger.heldEvents().map((event) => event.organizationId),
    ).toEqual([world.organizationId]);
  });
});
