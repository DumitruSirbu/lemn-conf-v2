import { nanoid } from "nanoid";
import { describe, expect, it } from "vitest";

import { FakeHeldDesigns } from "../src/fake-held-designs.js";
import { FakeKitchenDefaultsStore } from "../src/fake-kitchen-defaults-store.js";
import { INITIAL_REVISION, NONE_SAVED } from "../src/m10-ports.js";
import { auditRecordOf } from "./support/dashboard-contract-support.js";
import type { DashboardStaffMember } from "./support/dashboard-contract-support.js";
import type { FakeDashboardWorld } from "./support/fake-dashboard-world.js";
import {
  newFakeDashboardWorld,
  probeTheFakeAccepts,
} from "./support/fake-dashboard-world.js";
import { describeKitchenDefaultsStoreContract } from "./support/kitchen-defaults-store-contract.js";
import type { DefaultsWorld } from "./support/kitchen-defaults-store-contract.js";

/**
 * The fake, which is also the usage reader, with the fake availability log behind it, as the contract's world. The same
 * contract runs against `NeonKitchenDefaultsStore` and `NeonKitchenUsageReader` in
 * `neon-kitchen-defaults-store.live.test.ts`.
 */
function newDefaultsWorld(
  world: FakeDashboardWorld = newFakeDashboardWorld(),
): DefaultsWorld {
  return {
    ...world,
    rival: () => Promise.resolve(newDefaultsWorld(world.secondOrganization())),
    store: world.defaults,
    usage: world.defaults,
    probeFor: probeTheFakeAccepts,
    anUnreadableDesign({ isDeletedByClient = false } = {}) {
      world.defaults.plantDesign({
        designId: nanoid(),
        uses: [],
        isDeletedByClient,
        isUnreadable: true,
      });
      return Promise.resolve();
    },
    aDesignUsing({ uses, isDeletedByClient = false }) {
      world.defaults.plantDesign({
        designId: nanoid(),
        uses,
        isDeletedByClient,
      });
      return Promise.resolve();
    },
  };
}

describeKitchenDefaultsStoreContract("FakeKitchenDefaultsStore", () =>
  Promise.resolve(newDefaultsWorld()),
);

describe("FakeKitchenDefaultsStore, before a first save (a table with no row)", () => {
  it("reads as none saved", async () => {
    const world = newDefaultsWorld();

    expect(await world.store.read()).toBe(NONE_SAVED);
  });
});

describe("FakeKitchenDefaultsStore, asked to count with an aborted signal", () => {
  it("rejects and counts nothing, as the Neon reader does", async () => {
    const world = newDefaultsWorld();
    const item = { kind: "material", tierId: "material.veneer" } as const;
    await world.aDesignUsing({ uses: [item] });
    const controller = new AbortController();
    controller.abort();

    const counting = world.usage.countEach(
      [world.probeFor(item)],
      controller.signal,
    );

    await expect(counting).rejects.toBeInstanceOf(Error);
    expect(
      (await world.usage.countEach([world.probeFor(item)])).counts,
    ).toEqual([{ item, designCount: 1 }]);
  });
});

describe("FakeKitchenDefaultsStore, partitioned by organization", () => {
  const SAVED_ENTRY = {
    action: "kitchen-defaults-saved",
    detail: { changedFields: ["material"] },
  } as const;

  function saveFor(world: FakeDashboardWorld, staff: DashboardStaffMember) {
    return world.defaults.save({
      expectedRevision: INITIAL_REVISION,
      expectedAvailabilityRevision: INITIAL_REVISION,
      defaults: { finish: "oak" },
      audit: auditRecordOf(staff, SAVED_ENTRY),
    });
  }

  it("holds one defaults row per organization: B's save leaves A as no row saved", async () => {
    const worldA = newFakeDashboardWorld();
    const worldB = worldA.secondOrganization();

    const saved = await saveFor(worldB, await worldB.aStaffMember());

    expect(saved.kind).toBe("ok");
    expect(await worldB.defaults.read()).toMatchObject({ kind: "saved" });
    expect(await worldA.defaults.read()).toBe(NONE_SAVED);
  });

  it("moves only its own organization's availability head, and stamps its audit row", async () => {
    const worldA = newFakeDashboardWorld();
    const worldB = worldA.secondOrganization();

    await saveFor(worldA, await worldA.aStaffMember());

    expect(worldA.availability.head.current()).toBe("1");
    expect(worldB.availability.head.current()).toBe(INITIAL_REVISION);
    expect(
      worldA.ledger.heldEvents().map((event) => event.organizationId),
    ).toEqual([worldA.organizationId]);
  });

  it("plants a design for its own organization, so the other's usage counts none of it", async () => {
    const worldA = newFakeDashboardWorld();
    const worldB = worldA.secondOrganization();
    const item = { kind: "material", tierId: "material.veneer" } as const;

    worldB.defaults.plantDesign({
      designId: nanoid(),
      uses: [item],
      isDeletedByClient: false,
    });

    expect(
      (await worldB.defaults.countEach([probeTheFakeAccepts(item)])).counts,
    ).toEqual([{ item, designCount: 1 }]);
    expect(
      (await worldA.defaults.countEach([probeTheFakeAccepts(item)])).counts,
    ).toEqual([{ item, designCount: 0 }]);
  });

  it("refuses to be wired to an availability log or designs of another organization", () => {
    const worldA = newFakeDashboardWorld();
    const worldB = worldA.secondOrganization();

    expect(
      () =>
        new FakeKitchenDefaultsStore(worldA.organizationId, {
          ledger: worldA.ledger,
          availability: worldB.availability,
        }),
    ).toThrow("another organization");
    expect(
      () =>
        new FakeKitchenDefaultsStore(worldA.organizationId, {
          ledger: worldA.ledger,
          availability: worldA.availability,
          designs: new FakeHeldDesigns(worldB.organizationId),
        }),
    ).toThrow("another organization");
  });
});
