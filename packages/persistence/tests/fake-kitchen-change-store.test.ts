import { nanoid } from "nanoid";
import { describe, expect, it } from "vitest";

import {
  FakeKitchenChangeStore,
  FakeKitchenChangeTables,
} from "../src/fake-kitchen-change-store.js";
import type { HeldChangeKitchen } from "../src/fake-kitchen-change-store.js";
import type { OrganizationId } from "../src/organization-directory.js";
import {
  KITCHEN_SEEN,
  auditRecordOf,
} from "./support/dashboard-contract-support.js";
import { newFakeDashboardWorld } from "./support/fake-dashboard-world.js";
import {
  FAKE_ORGANIZATION_A,
  FAKE_ORGANIZATION_B,
} from "./support/fake-organizations.js";
import {
  describeKitchenChangeStoreContract,
  describeKitchenChangeStoreTwoOrganizationContract,
} from "./support/kitchen-change-store-contract.js";
import type { OrganizationChangeWorld } from "./support/kitchen-change-store-contract.js";

/** The store's clock moves one second each time it is read, so the order of two writes is visible. */
const CLOCK_START_MS = Date.UTC(2026, 9, 25);
const CLOCK_STEP_MS = 1_000;

/**
 * The fake with the shared audit log behind it, as the contract's world, for one organization of a database whose
 * tables are `tables`. The staff, their sessions and the audit log are the organization's own world's, so a session of
 * the other organization is not live here. The same contract runs against the Neon store (`NeonKitchenChangeStore`) in
 * its live file.
 */
function newChangeWorld(
  organizationId: OrganizationId = FAKE_ORGANIZATION_A,
  tables = new FakeKitchenChangeTables(),
): OrganizationChangeWorld & ReturnType<typeof newFakeDashboardWorld> {
  const dashboardWorld = newFakeDashboardWorld();
  let tick = 0;
  const changes = new FakeKitchenChangeStore(
    organizationId,
    {
      now: () => new Date(CLOCK_START_MS + CLOCK_STEP_MS * tick++),
      ledger: dashboardWorld.ledger,
    },
    tables,
  );
  const world = { ...dashboardWorld, changes };
  const revisions = new Map<string, number>();
  const planted = new Map<string, Omit<HeldChangeKitchen, "revision">>();

  function replant(designId: string, revision: number): void {
    const kitchen = planted.get(designId);
    if (kitchen === undefined) throw new Error("no such kitchen was planted");
    revisions.set(designId, revision);
    world.changes.plantKitchen({ ...kitchen, revision: String(revision) });
  }

  return {
    ...world,
    store: world.changes,
    everyStoredRow() {
      return Promise.resolve({
        marks: [...planted.keys()].map((designId) =>
          world.changes.heldSeenMark(designId),
        ),
        rounds: world.changes.heldRounds(),
        entries: world.changes.heldDigestEntries(),
        audit: world.ledger.heldEvents(),
        revisions: Object.fromEntries(revisions),
      });
    },
    aKitchen(spec) {
      const designId = nanoid();
      const hasAccount = spec.hasAccount ?? true;
      planted.set(designId, {
        designId,
        ...(hasAccount ? { accountId: nanoid() } : {}),
        ...(spec.sentAt === undefined ? {} : { sentAt: spec.sentAt }),
        updatedAt: new Date("2026-10-20T09:00:00.000Z"),
        isDeletedByClient: spec.isDeletedByClient ?? false,
        ...(spec.kitchenName === undefined
          ? {}
          : { kitchenName: spec.kitchenName }),
        ...(spec.customerName === undefined
          ? {}
          : { customerName: spec.customerName }),
        ...(spec.hasNoRequest === true ? {} : { reference: `REF-${designId}` }),
        ...(spec.status === undefined ? {} : { status: spec.status }),
        ...(spec.hasNoRequest === true
          ? {}
          : { latestSubmissionRevision: "1" }),
      });
      replant(designId, 1);
      return Promise.resolve({ designId, revision: "1" });
    },
    saveKitchen(designId) {
      replant(designId, (revisions.get(designId) ?? 0) + 1);
      return Promise.resolve(String(revisions.get(designId)));
    },
    resendKitchen(designId) {
      const kitchen = planted.get(designId);
      const revision = revisions.get(designId);
      if (kitchen === undefined || revision === undefined) {
        throw new Error("no such kitchen was planted");
      }
      planted.set(designId, {
        ...kitchen,
        latestSubmissionRevision: String(revision),
      });
      replant(designId, revision);
      return Promise.resolve();
    },
    aRevisionAheadOf: (designId) =>
      Promise.resolve(String((revisions.get(designId) ?? 0) + 1)),
    plantSeenMark(designId, revision) {
      world.changes.plantSeenMark(designId, revision, nanoid());
      return Promise.resolve();
    },
    seenRevisionOf: (designId) =>
      Promise.resolve(world.changes.heldSeenRevision(designId)),
    seenMarkOf(designId) {
      const mark = world.changes.heldSeenMark(designId);
      return Promise.resolve(
        mark === undefined
          ? undefined
          : {
              revision: mark.seenRevision,
              byAccountId: mark.seenByAccountId,
              atMs: mark.seenAt.getTime(),
            },
      );
    },
  };
}

describeKitchenChangeStoreContract("FakeKitchenChangeStore", () =>
  Promise.resolve(newChangeWorld()),
);

describeKitchenChangeStoreTwoOrganizationContract(
  "FakeKitchenChangeStore",
  () => {
    const tables = new FakeKitchenChangeTables();
    return Promise.resolve({
      a: newChangeWorld(FAKE_ORGANIZATION_A, tables),
      b: newChangeWorld(FAKE_ORGANIZATION_B, tables),
    });
  },
);

describe("FakeKitchenChangeStore, two organizations of one database", () => {
  function newPair() {
    const tables = new FakeKitchenChangeTables();
    return {
      a: newChangeWorld(FAKE_ORGANIZATION_A, tables),
      b: newChangeWorld(FAKE_ORGANIZATION_B, tables),
    };
  }

  it("gives each organization its own round for the same day, and each is claimed once", async () => {
    const { a, b } = newPair();

    const first = await a.store.claimDigestDay("2026-10-26");
    const second = await b.store.claimDigestDay("2026-10-26");
    const again = await b.store.claimDigestDay("2026-10-26");

    expect(first).toEqual({ kind: "claimed", roundId: "2026-10-26" });
    expect(second).toEqual({ kind: "claimed", roundId: "2026-10-26" });
    expect(again.kind).toBe("already-claimed");
    expect(a.changes.heldRounds()).toHaveLength(1);
    expect(b.changes.heldRounds()).toHaveLength(1);
  });

  it("records the same kitchen of each organization under the same day without one touching the other's entries", async () => {
    const { a, b } = newPair();
    const kitchenOfA = await a.aKitchen({
      sentAt: new Date("2026-10-24T09:00:00.000Z"),
    });
    const kitchenOfB = await b.aKitchen({
      sentAt: new Date("2026-10-24T09:00:00.000Z"),
    });
    await a.store.claimDigestDay("2026-10-26");
    await b.store.claimDigestDay("2026-10-26");

    await a.store.recordDigested("2026-10-26", [kitchenOfA]);
    await b.store.recordDigested("2026-10-26", [kitchenOfB]);

    expect(a.changes.heldDigestEntries()).toEqual([kitchenOfA]);
    expect(b.changes.heldDigestEntries()).toEqual([kitchenOfB]);
  });

  it("holds a seen mark for the organization that made it only, which the reader's source relies on", async () => {
    const { a, b } = newPair();
    const staff = await a.aStaffMember();
    const kitchen = await a.aKitchen({
      sentAt: new Date("2026-10-24T09:00:00.000Z"),
    });

    await a.store.markSeen({
      designId: kitchen.designId,
      displayedRevision: kitchen.revision,
      audit: auditRecordOf(staff, KITCHEN_SEEN),
      visibility: "sent-or-owned",
    });

    expect(a.changes.heldSeenRevision(kitchen.designId)).toBe(kitchen.revision);
    expect(b.changes.heldSeenRevision(kitchen.designId)).toBeUndefined();
    expect(b.changes.heldSeenAt(kitchen.designId)).toBeUndefined();
  });

  it("refuses to plant a seen mark under a design id the other organization has marked, as the table's design_id key would", () => {
    const { a, b } = newPair();
    b.changes.plantSeenMark("D".repeat(21), "1", nanoid());

    expect(() => {
      a.changes.plantSeenMark("D".repeat(21), "1", nanoid());
    }).toThrow(/another organization/);
    expect(a.changes.heldSeenRevision("D".repeat(21))).toBeUndefined();
    expect(b.changes.heldSeenRevision("D".repeat(21))).toBe("1");
  });

  it("refuses to plant a design id the other organization holds, as the designs key would", () => {
    const { a, b } = newPair();
    const kitchen = {
      designId: "D".repeat(21),
      updatedAt: new Date("2026-10-20T09:00:00.000Z"),
      revision: "1",
      isDeletedByClient: false,
    };
    a.changes.plantKitchen(kitchen);

    expect(() => {
      b.changes.plantKitchen(kitchen);
    }).toThrow(/another organization/);
  });
});

describe("FakeKitchenChangeStore, beyond what the Neon store must also do", () => {
  it("accepts a round's entries again without a second row or a failure, as a retry may send them", async () => {
    const world = newChangeWorld();
    const kitchen = await world.aKitchen({
      sentAt: new Date("2026-10-24T09:00:00.000Z"),
    });
    const claim = await world.store.claimDigestDay("2026-10-26");
    if (claim.kind !== "claimed") throw new Error("the day was not claimed");
    const entries = [
      { designId: kitchen.designId, revision: kitchen.revision },
    ];

    await world.store.recordDigested(claim.roundId, entries);
    await world.store.recordDigested(claim.roundId, entries);

    expect(world.changes.heldDigestEntries()).toEqual(entries);
  });

  it("holds the rounds and entries a claim and a record made, and nothing a claim did not", async () => {
    const world = newChangeWorld();
    const kitchen = await world.aKitchen({
      sentAt: new Date("2026-10-24T09:00:00.000Z"),
    });
    const claim = await world.store.claimDigestDay("2026-10-26");
    if (claim.kind !== "claimed") throw new Error("the day was not claimed");

    expect(world.changes.heldRounds()).toEqual([
      { dayKey: claim.roundId, claimedAt: expect.any(Date) as Date },
    ]);
    expect(claim.roundId).toBe("2026-10-26");
    expect(world.changes.heldDigestEntries()).toEqual([]);

    await world.store.recordDigested(claim.roundId, [
      { designId: kitchen.designId, revision: kitchen.revision },
    ]);

    expect(world.changes.heldDigestEntries()).toEqual([
      { designId: kitchen.designId, revision: kitchen.revision },
    ]);
  });

  it("compares revisions of different lengths by their value, as bigint does", async () => {
    const world = newChangeWorld();
    const staff = await world.aStaffMember();
    const kitchen = await world.aKitchen({
      sentAt: new Date("2026-10-24T09:00:00.000Z"),
    });
    const markDisplaying = async (displayedRevision: string) =>
      (
        await world.store.markSeen({
          designId: kitchen.designId,
          displayedRevision,
          audit: auditRecordOf(staff, KITCHEN_SEEN),
          visibility: "sent-or-owned",
        })
      ).kind;
    for (let save = 0; save < 8; save += 1)
      await world.saveKitchen(kitchen.designId);

    const whileNinth = [await markDisplaying("10"), await markDisplaying("9")];
    await world.saveKitchen(kitchen.designId);
    const whileTenth = [
      await markDisplaying("10"),
      await markDisplaying("9"),
      await markDisplaying("11"),
    ];

    expect(whileNinth).toEqual(["displayed-revision-ahead", "ok"]);
    expect(whileTenth).toEqual(["ok", "ok", "displayed-revision-ahead"]);
  });
});
