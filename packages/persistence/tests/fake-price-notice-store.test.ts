import { nanoid } from "nanoid";
import { describe, expect, it } from "vitest";

import { FakePriceNoticeStore } from "../src/fake-price-notice-store.js";
import { REVISION_AHEAD, UNKNOWN_VERSION } from "../src/m10-ports.js";
import { publishNextVersion } from "./support/dashboard-contract-support.js";
import type { FakeDashboardWorld } from "./support/fake-dashboard-world.js";
import { newFakeDashboardWorld } from "./support/fake-dashboard-world.js";
import { describePriceNoticeStoreContract } from "./support/price-notice-store-contract.js";
import type { NoticeWorld } from "./support/price-notice-store-contract.js";

/**
 * The fake with the fake price book and availability log behind it, as the contract's world. The same contract runs
 * against `NeonPriceNoticeStore` in `neon-price-notice-store.live.test.ts`.
 */
function newNoticeWorld(
  world: FakeDashboardWorld = newFakeDashboardWorld(),
): NoticeWorld & FakeDashboardWorld {
  return {
    ...world,
    store: world.notice,
    aDesignId: () => Promise.resolve(nanoid()),
    rival: () => Promise.resolve(newNoticeWorld(world.secondOrganization())),
  };
}

describePriceNoticeStoreContract("FakePriceNoticeStore", () =>
  Promise.resolve(newNoticeWorld()),
);

describe("FakePriceNoticeStore, partitioned by organization over a global design_id key (F-8)", () => {
  const MARKED_BY_B = nanoid();

  async function worldsWithBsMarker() {
    const worldA = newNoticeWorld();
    const worldB = newNoticeWorld(worldA.secondOrganization());
    const staffB = await worldB.aStaffMember();
    const publishedByB = await publishNextVersion(
      worldB.priceBook,
      worldB.availability,
      staffB,
    );
    const pairOfB = {
      versionId: publishedByB.versionId,
      availabilityRevision: publishedByB.availabilityRevision,
    };
    await worldB.store.recordIfAbsent(MARKED_BY_B, pairOfB);
    return { worldA, worldB, pairOfB, noticeTables: worldA.database.notices };
  }

  it("stamps the marker with the organization whose store wrote it", async () => {
    const { worldB, pairOfB, noticeTables } = await worldsWithBsMarker();

    expect(noticeTables.rawMarker(MARKED_BY_B)).toEqual({
      organizationId: worldB.organizationId,
      pair: pairOfB,
    });
  });

  it("leaves B's row, with its stamp, as it was when A opens or acknowledges B's design id", async () => {
    const { worldA, noticeTables } = await worldsWithBsMarker();
    const rowOfB = noticeTables.rawMarker(MARKED_BY_B);
    const publishedByA = await publishNextVersion(
      worldA.priceBook,
      worldA.availability,
      await worldA.aStaffMember(),
    );
    const pairOfA = {
      versionId: publishedByA.versionId,
      availabilityRevision: publishedByA.availabilityRevision,
    };

    const opening = worldA.store.recordIfAbsent(MARKED_BY_B, pairOfA);
    const acknowledging = worldA.store.recordAcknowledged(MARKED_BY_B, pairOfA);

    await expect(opening).rejects.toMatchObject({
      failure: "unexpected-answer",
    });
    await expect(acknowledging).rejects.toMatchObject({
      failure: "unexpected-answer",
    });
    expect(noticeTables.rawMarker(MARKED_BY_B)).toEqual(rowOfB);
  });

  it("judges an acknowledgement against its own organization's versions and head before it meets B's row", async () => {
    const { worldA, worldB, pairOfB } = await worldsWithBsMarker();
    const publishedByA = await publishNextVersion(
      worldA.priceBook,
      worldA.availability,
      await worldA.aStaffMember(),
    );
    const headOfB = (await worldB.availability.readCurrent()).revision;

    const withBsVersion = await worldA.store.recordAcknowledged(MARKED_BY_B, {
      versionId: pairOfB.versionId,
      availabilityRevision: publishedByA.availabilityRevision,
    });
    const withARevisionAheadOfItsHead = await worldA.store.recordAcknowledged(
      MARKED_BY_B,
      {
        versionId: publishedByA.versionId,
        availabilityRevision: await worldA.aRevisionAfter(
          publishedByA.availabilityRevision,
          1,
        ),
      },
    );

    expect(withBsVersion).toBe(UNKNOWN_VERSION);
    expect(withARevisionAheadOfItsHead).toBe(REVISION_AHEAD);
    expect((await worldB.availability.readCurrent()).revision).toBe(headOfB);
  });

  it("refuses to be wired to a price book or availability log of another organization", () => {
    const worldA = newFakeDashboardWorld();
    const worldB = worldA.secondOrganization();

    expect(
      () =>
        new FakePriceNoticeStore(worldA.organizationId, {
          priceBook: worldB.priceBook,
          availability: worldA.availability,
        }),
    ).toThrow("another organization");
    expect(
      () =>
        new FakePriceNoticeStore(worldA.organizationId, {
          priceBook: worldA.priceBook,
          availability: worldB.availability,
        }),
    ).toThrow("another organization");
  });
});
