import {
  CATALOGUE_ACTIVATION_AUDIT_ACTION,
  itemIdOf,
} from "@lemnaria/configurator-domain";
import type { ItemRef } from "@lemnaria/configurator-domain";
import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import {
  AVAILABILITY_REVISION_NOT_FOUND,
  CHANGED_MEANWHILE,
  INITIAL_REVISION,
} from "../../src/m10-ports.js";
import type {
  ActivationAuditRecord,
  CatalogueAvailabilityStore,
} from "../../src/m10-ports.js";
import {
  aNewItem,
  activationEntryFor,
  auditRecordOf,
  dashboardFailureOf,
  itemsSwitchedOffBetween,
  rivalOf,
  sortedItems,
} from "./dashboard-contract-support.js";
import type { MintableItemKind } from "./dashboard-contract-support.js";
import type {
  DashboardStaffMember,
  DashboardStaffWorld,
  SecondOrganizationWorld,
} from "./dashboard-contract-support.js";

// These suites also run against a shared test database whose log earlier runs have written to (ADR 0151, and the log is
// append-only). Each arm therefore switches only items it minted, never a real catalogue item, and asserts what its
// writes changed, from a read taken before them. What only an empty log can promise is asserted in the fake's own test file.

export interface AvailabilityWorld
  extends DashboardStaffWorld,
    SecondOrganizationWorld<AvailabilityWorld> {
  readonly store: CatalogueAvailabilityStore;
}

/** The widest revision a `bigint` holds: a valid shape no head has reached. */
const WIDEST_REVISION = "9223372036854775807";

/** One item of every kind that can be minted (a handle cannot), so the log is held by the kind and the id together. */
const KINDS: readonly MintableItemKind[] = [
  "material",
  "hardware",
  "finish",
  "accessory",
];

export function describeCatalogueAvailabilityStoreContract(
  suiteName: string,
  newWorld: () => Promise<AvailabilityWorld>,
): void {
  describeReading(suiteName, newWorld);
  describeSetActive(suiteName, newWorld);
  describeReplay(suiteName, newWorld);
  describeWhatTheLogCannotKeep(suiteName, newWorld);
  describeTwoOrganizations(suiteName, newWorld);
}

async function setActive(
  world: AvailabilityWorld,
  staff: DashboardStaffMember,
  change: {
    readonly item: ItemRef;
    readonly active: boolean;
    readonly expectedRevision: string;
  },
) {
  return world.store.setActive({
    ...change,
    audit: auditRecordOf(staff, activationEntryFor(change.item, change.active)),
  });
}

async function currentRevision(world: AvailabilityWorld): Promise<string> {
  return (await world.store.readCurrent()).revision;
}

/** Switches the item off at the head, which the arm needs done and does not test. */
async function switchOff(
  world: AvailabilityWorld,
  staff: DashboardStaffMember,
  item: ItemRef,
): Promise<string> {
  const result = await setActive(world, staff, {
    item,
    active: false,
    expectedRevision: await currentRevision(world),
  });
  if (result.kind !== "ok")
    throw new Error("the availability write was refused");
  return result.revision;
}

function describeReading(
  suiteName: string,
  newWorld: () => Promise<AvailabilityWorld>,
): void {
  describe(`${suiteName}: reading`, () => {
    it("answers the state at the initial revision as nothing switched off, whatever the log holds since", async () => {
      const world = await newWorld();

      expect(await world.store.readAt(INITIAL_REVISION)).toEqual({
        kind: "found",
        availability: { revision: INITIAL_REVISION, disabled: [] },
      });
    });

    it("knows no revision beyond the head, and none that is not a revision's shape", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const head = await switchOff(world, staff, aNewItem("material"));

      for (const revision of [
        await world.aRevisionAfter(head, 1),
        "9223372036854775807",
        "9223372036854775808",
        "01",
        "-1",
        "abc",
        "",
        "1e1",
        "1 ",
      ]) {
        expect(await world.store.readAt(revision)).toBe(
          AVAILABILITY_REVISION_NOT_FOUND,
        );
      }
    });
  });
}

function describeSetActive(
  suiteName: string,
  newWorld: () => Promise<AvailabilityWorld>,
): void {
  describe(`${suiteName}: setActive`, () => {
    it("switches an item off at the revision it produced, and writes the audit row with that revision, for the account of the session", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const item = aNewItem("material");
      const before = await world.store.readCurrent();

      const result = await setActive(world, staff, {
        item,
        active: false,
        expectedRevision: before.revision,
      });

      expect(result).toEqual({
        kind: "ok",
        revision: expect.any(String) as string,
      });
      const revision = result.kind === "ok" ? result.revision : "";
      expect(revision).not.toBe(before.revision);
      const after = await world.store.readCurrent();
      expect(after.revision).toBe(revision);
      expect(itemsSwitchedOffBetween(before.disabled, after.disabled)).toEqual([
        item,
      ]);
      expect(await world.auditEventsOf(staff.accountId)).toEqual([
        {
          action: CATALOGUE_ACTIVATION_AUDIT_ACTION,
          designId: undefined,
          detail: {
            itemKind: item.kind,
            itemId: itemIdOf(item),
            active: false,
            availabilityRevision: revision,
          },
        },
      ]);
    });

    it("switches an item back on, which leaves it out of what is off", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const item = aNewItem("material");
      const off = await switchOff(world, staff, item);

      await setActive(world, staff, {
        item,
        active: true,
        expectedRevision: off,
      });

      expect((await world.store.readCurrent()).disabled).not.toContainEqual(
        item,
      );
    });

    it("keeps an item of one kind apart from an item of another that has the same id", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const material = aNewItem("material");
      const sameId: ItemRef = { kind: "hardware", tierId: itemIdOf(material) };
      const before = await world.store.readCurrent();

      await switchOff(world, staff, material);
      await switchOff(world, staff, sameId);
      await setActive(world, staff, {
        item: material,
        active: true,
        expectedRevision: await currentRevision(world),
      });

      const after = await world.store.readCurrent();
      expect(itemsSwitchedOffBetween(before.disabled, after.disabled)).toEqual([
        sameId,
      ]);
    });

    it("refuses a stale expected revision, appending no row, moving no head and writing no audit row", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const stale = await currentRevision(world);
      await switchOff(world, staff, aNewItem("material"));
      const before = await world.store.readCurrent();
      const auditedBefore = await world.auditEventsOf(staff.accountId);

      const result = await setActive(world, staff, {
        item: aNewItem("material"),
        active: false,
        expectedRevision: stale,
      });

      expect(result).toBe(CHANGED_MEANWHILE);
      expect(await world.store.readCurrent()).toEqual(before);
      expect(await world.auditEventsOf(staff.accountId)).toEqual(auditedBefore);
    });

    it("lets exactly one of two writes racing at one revision win, and moves the head by one", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const before = await world.store.readCurrent();
      const expectedRevision = before.revision;

      const answers = await Promise.all([
        setActive(world, staff, {
          item: aNewItem("material"),
          active: false,
          expectedRevision,
        }),
        setActive(world, staff, {
          item: aNewItem("material"),
          active: false,
          expectedRevision,
        }),
      ]);

      expect(answers.map((answer) => answer.kind).sort()).toEqual([
        "changed-meanwhile",
        "ok",
      ]);
      const after = await world.store.readCurrent();
      expect(after.revision).toBe(
        await world.aRevisionAfter(expectedRevision, 1),
      );
      expect(
        itemsSwitchedOffBetween(before.disabled, after.disabled),
      ).toHaveLength(1);
      expect(await world.auditEventsOf(staff.accountId)).toHaveLength(1);
      const next = await setActive(world, staff, {
        item: aNewItem("accessory"),
        active: false,
        expectedRevision: after.revision,
      });
      expect(next.kind).toBe("ok");
    });

    it("moves the head by exactly one for each write, and the audit row of each names the revision its own write produced, never the one it expected", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const items = [
        aNewItem("material"),
        aNewItem("material"),
        aNewItem("hardware"),
      ];
      const produced: string[] = [];
      let head = await currentRevision(world);

      for (const item of items) {
        const expectedProduced = await world.aRevisionAfter(head, 1);
        const result = await setActive(world, staff, {
          item,
          active: false,
          expectedRevision: head,
        });
        expect(result).toEqual({ kind: "ok", revision: expectedProduced });
        head = expectedProduced;
        produced.push(head);
      }

      expect(await currentRevision(world)).toBe(head);
      const audited = (await world.auditEventsOf(staff.accountId)).map(
        (event) =>
          (event.detail as { availabilityRevision: string })
            .availabilityRevision,
      );
      // Two audit rows written in one clock tick have no order the store promises, so the revisions are compared as a set.
      expect([...audited].sort()).toEqual([...produced].sort());
    });

    it("refuses an expected revision ahead of the head, or the widest one there is, appending no row, moving no head and writing no audit row", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const before = await world.store.readCurrent();
      const oneAhead = await world.aRevisionAfter(before.revision, 1);

      for (const expectedRevision of [oneAhead, WIDEST_REVISION]) {
        const result = await setActive(world, staff, {
          item: aNewItem("material"),
          active: false,
          expectedRevision,
        });
        expect(result).toBe(CHANGED_MEANWHILE);
      }

      expect(await world.store.readCurrent()).toEqual(before);
      expect(await world.auditEventsOf(staff.accountId)).toEqual([]);
    });

    it("lets exactly one of three writes racing at one revision win, moving the head by one, with one audit row naming the winner's revision", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const before = await world.store.readCurrent();
      const expectedRevision = before.revision;

      const answers = await Promise.all(
        [aNewItem("material"), aNewItem("material"), aNewItem("hardware")].map(
          (item) =>
            setActive(world, staff, { item, active: false, expectedRevision }),
        ),
      );

      const winners = answers.filter((answer) => answer.kind === "ok");
      expect(winners).toHaveLength(1);
      expect(
        answers.filter((answer) => answer === CHANGED_MEANWHILE),
      ).toHaveLength(2);
      const after = await world.store.readCurrent();
      expect(after.revision).toBe(
        await world.aRevisionAfter(expectedRevision, 1),
      );
      expect(
        itemsSwitchedOffBetween(before.disabled, after.disabled),
      ).toHaveLength(1);
      expect(await world.auditEventsOf(staff.accountId)).toMatchObject([
        { detail: { availabilityRevision: after.revision } },
      ]);
    });

    it("writes nothing when no live session stands behind the call", async () => {
      const world = await newWorld();
      const gone = await world.aStaffMemberWhoseSessionIsRevoked();
      const before = await world.store.readCurrent();

      await dashboardFailureOf(
        setActive(world, gone, {
          item: aNewItem("material"),
          active: false,
          expectedRevision: before.revision,
        }),
        "not-recorded",
      );

      expect(await world.store.readCurrent()).toEqual(before);
      expect(await world.auditEventsOf(gone.accountId)).toEqual([]);
    });

    it("refuses an audit entry that is not about this write", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const expectedRevision = await currentRevision(world);
      const item = aNewItem("material");

      await dashboardFailureOf(
        world.store.setActive({
          item,
          active: false,
          expectedRevision,
          audit: auditRecordOf(
            staff,
            activationEntryFor(aNewItem("material"), false),
          ),
        }),
        "invalid-request",
      );
      await dashboardFailureOf(
        world.store.setActive({
          item,
          active: false,
          expectedRevision,
          audit: auditRecordOf(staff, {
            action: "kitchen-seen",
            detail: {},
          }) as unknown as ActivationAuditRecord,
        }),
        "invalid-request",
      );

      expect(await currentRevision(world)).toBe(expectedRevision);
      expect(await world.auditEventsOf(staff.accountId)).toEqual([]);
    });

    it("refuses an expected revision that is not a revision's shape", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();

      for (const expectedRevision of [
        "",
        "01",
        "x",
        "-1",
        "9223372036854775808",
      ]) {
        await dashboardFailureOf(
          setActive(world, staff, {
            item: aNewItem("material"),
            active: false,
            expectedRevision,
          }),
          "invalid-request",
        );
      }
    });
  });
}

function describeReplay(
  suiteName: string,
  newWorld: () => Promise<AvailabilityWorld>,
): void {
  describe(`${suiteName}: readAt`, () => {
    it("answers the replay of the log up to every revision, for any sequence of switches", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const oneOfEach = KINDS.map(aNewItem);
      const [material] = oneOfEach;
      if (material?.kind !== "material") throw new Error("no material minted");
      const pool: readonly ItemRef[] = [
        ...oneOfEach,
        aNewItem("material"),
        { kind: "hardware", tierId: itemIdOf(material) },
      ];
      const switches = fc.array(
        fc.record({
          item: fc.constantFrom(...pool),
          active: fc.boolean(),
        }),
        { maxLength: 8 },
      );

      await fc.assert(
        fc.asyncProperty(switches, async (sequence) => {
          const start = await world.store.readCurrent();
          const off = new Map(
            start.disabled.map((item) => [JSON.stringify(item), item]),
          );
          const expectedStates = new Map<string, ItemRef[]>([
            [start.revision, [...off.values()]],
          ]);
          for (const { item, active } of sequence) {
            const result = await setActive(world, staff, {
              item,
              active,
              expectedRevision: await currentRevision(world),
            });
            if (result.kind !== "ok") throw new Error("a switch was refused");
            if (active) off.delete(JSON.stringify(item));
            else off.set(JSON.stringify(item), item);
            expectedStates.set(result.revision, [...off.values()]);
          }

          for (const [revision, disabled] of expectedStates) {
            const read = await world.store.readAt(revision);
            expect(read.kind).toBe("found");
            if (read.kind !== "found") continue;
            expect(sortedItems(read.availability.disabled)).toEqual(
              sortedItems(disabled),
            );
          }
        }),
        { numRuns: 12 },
      );
    }, 120_000);
    it("answers, for every revision the head has reached, the replay of the log up to it", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const sequence = replaySequence(KINDS.map(aNewItem));
      const start = await world.store.readCurrent();
      const off = new Map<string, ItemRef>(
        start.disabled.map((item) => [JSON.stringify(item), item]),
      );
      const expectedStates = new Map<string, ItemRef[]>([
        [start.revision, [...off.values()]],
      ]);

      for (const { item, active } of sequence) {
        const result = await setActive(world, staff, {
          item,
          active,
          expectedRevision: await currentRevision(world),
        });
        if (result.kind !== "ok")
          throw new Error("a write of the sequence was refused");
        if (active) off.delete(JSON.stringify(item));
        else off.set(JSON.stringify(item), item);
        expectedStates.set(result.revision, [...off.values()]);
      }

      expect(expectedStates.size).toBe(sequence.length + 1);
      for (const [revision, disabled] of expectedStates) {
        const read = await world.store.readAt(revision);
        expect(read.kind).toBe("found");
        if (read.kind !== "found") continue;
        expect(read.availability.revision).toBe(revision);
        expect(sortedItems(read.availability.disabled)).toEqual(
          sortedItems(disabled),
        );
      }
      const head = await world.store.readCurrent();
      expect(sortedItems(head.disabled)).toEqual(
        sortedItems([...off.values()]),
      );
    });
  });
}

/** Switches of every kind off and on again, one item twice over, in an order that is not the items' own. */
function replaySequence(
  oneOfEach: readonly ItemRef[],
): readonly { readonly item: ItemRef; readonly active: boolean }[] {
  const [material, hardware, finish, accessory] = oneOfEach;
  if (
    material === undefined ||
    hardware === undefined ||
    finish === undefined ||
    accessory === undefined
  ) {
    throw new Error("the replay needs one item of every kind");
  }
  return [
    { item: finish, active: false },
    { item: material, active: false },
    { item: accessory, active: false },
    { item: material, active: true },
    { item: hardware, active: false },
    { item: finish, active: true },
    { item: material, active: false },
    ...oneOfEach.map((item) => ({ item, active: true })),
  ];
}

/** The log is append-only, so an item no reader accepts, or an actor who may not write, is refused before it can be kept. */
function describeWhatTheLogCannotKeep(
  suiteName: string,
  newWorld: () => Promise<AvailabilityWorld>,
): void {
  describe(`${suiteName}: what the log cannot keep`, () => {
    it.each([
      ["a handle the design does not list", { kind: "handle", handle: "gold" }],
      ["an item id with a space", { kind: "material", tierId: "a b" }],
      [
        "an item id of 65 characters",
        { kind: "finish", finishId: "a".repeat(65) },
      ],
      ["an item id that is empty", { kind: "accessory", accessoryId: "" }],
    ])("refuses to switch %s, writing nothing", async (_name, item) => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const before = await world.store.readCurrent();

      await dashboardFailureOf(
        world.store.setActive({
          item: item as ItemRef,
          active: false,
          expectedRevision: before.revision,
          audit: auditRecordOf(
            staff,
            activationEntryFor(item as ItemRef, false),
          ),
        }),
        "invalid-request",
      );

      expect(await world.store.readCurrent()).toEqual(before);
      expect(await world.auditEventsOf(staff.accountId)).toEqual([]);
    });

    it("records nothing for an operator's write, and answers that no live session stood behind the call", async () => {
      const world = await newWorld();
      const operator = await world.aStaffMemberWhoIsNotAnAdministrator();
      const before = await world.store.readCurrent();

      await dashboardFailureOf(
        setActive(world, operator, {
          item: aNewItem("material"),
          active: false,
          expectedRevision: before.revision,
        }),
        "not-recorded",
      );

      expect(await world.store.readCurrent()).toEqual(before);
      expect(await world.auditEventsOf(operator.accountId)).toEqual([]);
    });
  });
}

/** M18 F-1: organization B's log and head are planted first, then organization A reads and writes beside them. */
function describeTwoOrganizations(
  suiteName: string,
  newWorld: () => Promise<AvailabilityWorld>,
): void {
  describe(`${suiteName}: two organizations (F-1)`, () => {
    it("shows A none of the items B switches off, keeps A's head where it was and finds no revision of B's", async (context) => {
      const worldA = await newWorld();
      const worldB = await rivalOf(worldA, context);
      const before = await worldA.store.readCurrent();
      const itemOfB = aNewItem("material");

      const revisionOfB = await switchOff(
        worldB,
        await worldB.aStaffMember(),
        itemOfB,
      );

      expect(await worldA.store.readCurrent()).toEqual(before);
      const atRevisionOfB = await worldA.store.readAt(revisionOfB);
      // A revision number is each organization's own. Beyond A's head the revision names no state for A; at or below
      // it, what A reads is A's own state then, which never holds B's item. Both are canonical digit texts, compared
      // only.
      const isBeyondAsHead = BigInt(revisionOfB) > BigInt(before.revision);
      if (isBeyondAsHead) {
        expect(atRevisionOfB).toBe(AVAILABILITY_REVISION_NOT_FOUND);
      } else {
        expect(atRevisionOfB).toMatchObject({ kind: "found" });
        const disabledForA =
          atRevisionOfB.kind === "found"
            ? atRevisionOfB.availability.disabled
            : [];
        expect(disabledForA).not.toContainEqual(itemOfB);
      }
    });

    it("keeps B's log and head as they were when A switches an item off, and holds only A's item as the one A added", async (context) => {
      const worldA = await newWorld();
      const worldB = await rivalOf(worldA, context);
      const item = aNewItem("hardware");
      await switchOff(
        worldB,
        await worldB.aStaffMember(),
        aNewItem("hardware"),
      );
      const logOfB = await worldB.store.readCurrent();
      const logOfABefore = await worldA.store.readCurrent();

      const revisionOfA = await switchOff(
        worldA,
        await worldA.aStaffMember(),
        item,
      );

      expect(await worldB.store.readCurrent()).toEqual(logOfB);
      expect(await worldA.store.readAt(revisionOfA)).toMatchObject({
        kind: "found",
      });
      expect(
        itemsSwitchedOffBetween(
          logOfABefore.disabled,
          (await worldA.store.readCurrent()).disabled,
        ),
      ).toEqual([item]);
    });
  });
}
