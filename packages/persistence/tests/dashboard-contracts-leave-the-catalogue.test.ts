import type { ItemRef } from "@lemnaria/configurator-domain";
import { nanoid } from "nanoid";
import { describe, expect, it } from "vitest";

import { itemKeyOf } from "../src/fake-dashboard-support.js";
import { describeCatalogueAvailabilityStoreContract } from "./support/catalogue-availability-store-contract.js";
import type { AvailabilityWorld } from "./support/catalogue-availability-store-contract.js";
import {
  activationEntryFor,
  auditRecordOf,
} from "./support/dashboard-contract-support.js";
import type { FakeDashboardWorld } from "./support/fake-dashboard-world.js";
import {
  newFakeDashboardWorld,
  probeTheFakeAccepts,
} from "./support/fake-dashboard-world.js";
import { describeKitchenDefaultsStoreContract } from "./support/kitchen-defaults-store-contract.js";
import type { DefaultsWorld } from "./support/kitchen-defaults-store-contract.js";
import { describePriceBookStoreContract } from "./support/price-book-store-contract.js";
import type { PriceBookWorld } from "./support/price-book-store-contract.js";
import { describePriceNoticeStoreContract } from "./support/price-notice-store-contract.js";
import type { NoticeWorld } from "./support/price-notice-store-contract.js";

// The contracts also run against a shared test database whose catalogue log is append-only and holds the real items
// (ADR 0151). A contract that switches a real item off, or back on, changes what every later reader of that database
// sees. So every contract may switch only items it minted. This file lets the contracts run against one world whose real
// items already stand in a known state, and then reads every one of them again.

const REAL_ITEMS: readonly ItemRef[] = [
  { kind: "material", tierId: "pal" },
  { kind: "material", tierId: "mdf" },
  { kind: "material", tierId: "fenix" },
  { kind: "hardware", tierId: "standard" },
  { kind: "hardware", tierId: "premium" },
  { kind: "finish", finishId: "walnut" },
  { kind: "handle", handle: "steel" },
  { kind: "accessory", accessoryId: "plinth-light" },
  { kind: "accessory", accessoryId: "sinkProtectiveCover" },
  { kind: "accessory", accessoryId: "dishDryingRack" },
];

/** Switched off before the contracts run; every other real item is on. */
const REAL_ITEMS_SWITCHED_OFF: readonly ItemRef[] = [
  { kind: "material", tierId: "fenix" },
  { kind: "handle", handle: "steel" },
];

const world = newFakeDashboardWorld();

async function realItemsSwitchedOff(): Promise<string[]> {
  const { disabled } = await world.availability.readCurrent();
  const off = new Set(disabled.map(itemKeyOf));
  return REAL_ITEMS.map(itemKeyOf).filter((key) => off.has(key));
}

describe("the dashboard contracts, run against a world whose real catalogue items already stand", () => {
  it("starts with the real items in the state the contracts must leave them in", async () => {
    const staff = await world.aStaffMember();
    for (const item of REAL_ITEMS_SWITCHED_OFF) {
      const result = await world.availability.setActive({
        item,
        active: false,
        expectedRevision: (await world.availability.readCurrent()).revision,
        audit: auditRecordOf(staff, activationEntryFor(item, false)),
      });
      expect(result.kind).toBe("ok");
    }

    expect(await realItemsSwitchedOff()).toEqual(
      REAL_ITEMS_SWITCHED_OFF.map(itemKeyOf),
    );
  });
});

// Each contract's world, built over one world of organization A and, as its rival, over a world of organization B on the
// same tables: F-1's cases run here as they do against each fake alone, beside the real items this file keeps standing.

function availabilityWorldOf(
  shared: FakeDashboardWorld,
): AvailabilityWorld & FakeDashboardWorld {
  return {
    ...shared,
    store: shared.availability,
    rival: () =>
      Promise.resolve(availabilityWorldOf(shared.secondOrganization())),
  };
}

function priceBookWorldOf(
  shared: FakeDashboardWorld,
): PriceBookWorld & FakeDashboardWorld {
  return {
    ...shared,
    store: shared.priceBook,
    rival: () => Promise.resolve(priceBookWorldOf(shared.secondOrganization())),
  };
}

function defaultsWorldOf(shared: FakeDashboardWorld): DefaultsWorld {
  return {
    ...shared,
    store: shared.defaults,
    usage: shared.defaults,
    probeFor: probeTheFakeAccepts,
    rival: () => Promise.resolve(defaultsWorldOf(shared.secondOrganization())),
    anUnreadableDesign({ isDeletedByClient = false } = {}) {
      shared.defaults.plantDesign({
        designId: nanoid(),
        uses: [],
        isDeletedByClient,
        isUnreadable: true,
      });
      return Promise.resolve();
    },
    aDesignUsing({ uses, isDeletedByClient = false }) {
      shared.defaults.plantDesign({
        designId: nanoid(),
        uses,
        isDeletedByClient,
      });
      return Promise.resolve();
    },
  };
}

function noticeWorldOf(
  shared: FakeDashboardWorld,
): NoticeWorld & FakeDashboardWorld {
  return {
    ...shared,
    store: shared.notice,
    aDesignId: () => Promise.resolve(nanoid()),
    rival: () => Promise.resolve(noticeWorldOf(shared.secondOrganization())),
  };
}

describeCatalogueAvailabilityStoreContract("on a shared catalogue", () =>
  Promise.resolve(availabilityWorldOf(world)),
);
describePriceBookStoreContract("on a shared catalogue", () =>
  Promise.resolve(priceBookWorldOf(world)),
);
describeKitchenDefaultsStoreContract("on a shared catalogue", () =>
  Promise.resolve(defaultsWorldOf(world)),
);
describePriceNoticeStoreContract("on a shared catalogue", () =>
  Promise.resolve(noticeWorldOf(world)),
);

describe("after the contracts have run", () => {
  it("leaves every real catalogue item as it stood: no contract switched one it did not mint", async () => {
    expect(await realItemsSwitchedOff()).toEqual(
      REAL_ITEMS_SWITCHED_OFF.map(itemKeyOf),
    );
  });
});
