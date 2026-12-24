import { fc } from "@fast-check/vitest";
import { nanoid } from "nanoid";
import { describe, expect, it } from "vitest";

import type { ItemRef } from "@lemnaria/configurator-domain";

import {
  A_BOOK,
  DRAFT_CHANGED,
  activationEntryFor,
  aNewItem,
  auditRecordOf,
  publishRequestFor,
} from "./support/dashboard-contract-support.js";
import type { DashboardStaffMember } from "./support/dashboard-contract-support.js";
import { newFakeDashboardWorld } from "./support/fake-dashboard-world.js";
import type { FakeDashboardWorld } from "./support/fake-dashboard-world.js";

/**
 * F-1 on the fakes, swept over shuffled sequences (W6a-7): two organizations over one database, each operation sent to a
 * random one of them, and after every operation the OTHER organization's observable state is byte-identical to before
 * it, and this one's sequence numbers are 1..n, whatever the other has published. The contracts plant B once and run one
 * write; a leak that needs an earlier write of B's (a counter, a lock, a log row) is what a sequence finds.
 */
interface Side {
  readonly world: FakeDashboardWorld;
  readonly staff: DashboardStaffMember;
  publishedCount: number;
}

type Operation =
  | { readonly kind: "publish"; readonly onB: boolean }
  | { readonly kind: "write-draft"; readonly onB: boolean }
  | { readonly kind: "switch-off"; readonly onB: boolean }
  | { readonly kind: "plant-design"; readonly onB: boolean }
  | { readonly kind: "first-open"; readonly onB: boolean };

const operations = fc.array(
  fc.record({
    kind: fc.constantFrom(
      "publish",
      "write-draft",
      "switch-off",
      "plant-design",
      "first-open",
    ),
    onB: fc.boolean(),
  }),
  { minLength: 1, maxLength: 30 },
) as fc.Arbitrary<Operation[]>;

async function sideOf(world: FakeDashboardWorld): Promise<Side> {
  return { world, staff: await world.aStaffMember(), publishedCount: 0 };
}

async function snapshotOf(side: Side, designIds: readonly string[]) {
  const { priceBook, availability, defaults, notice } = side.world;
  return JSON.stringify({
    active: await priceBook.readActive(),
    versions: await priceBook.listVersions({ page: 1 }),
    draft: await priceBook.readDraft(),
    availability: await availability.readCurrent(),
    defaults: await defaults.read(),
    notices: await Promise.all(
      designIds.map((id) => notice.readAcknowledged(id)),
    ),
  });
}

async function applyTo(
  side: Side,
  operation: Operation,
  ownDesigns: string[],
): Promise<void> {
  const { priceBook, availability, notice } = side.world;
  switch (operation.kind) {
    case "publish": {
      const result = await priceBook.publish(
        await publishRequestFor(priceBook, availability, side.staff, {
          book: A_BOOK,
        }),
      );
      expect(result).toMatchObject({ kind: "ok" });
      side.publishedCount += 1;
      expect(result).toMatchObject({ sequenceNumber: side.publishedCount });
      return;
    }
    case "write-draft": {
      const draft = await priceBook.readDraft();
      const result = await priceBook.writeDraft({
        expectedDraftRevision: draft.draftRevision,
        changes: [],
        audit: auditRecordOf(side.staff, DRAFT_CHANGED),
      });
      expect(result).toMatchObject({ kind: "ok" });
      return;
    }
    case "switch-off": {
      const item: ItemRef = aNewItem("finish");
      const head = await availability.readCurrent();
      const result = await availability.setActive({
        item,
        active: false,
        expectedRevision: head.revision,
        audit: auditRecordOf(side.staff, activationEntryFor(item, false)),
      });
      expect(result).toMatchObject({ kind: "ok" });
      return;
    }
    case "plant-design": {
      await side.world.aDesignNaming(aNewItem("material"));
      return;
    }
    case "first-open": {
      if (side.publishedCount === 0) return;
      const active = await priceBook.readActive();
      if (active.kind !== "found") throw new Error("a published book is gone");
      const designId = nanoid();
      ownDesigns.push(designId);
      await notice.recordIfAbsent(designId, {
        versionId: active.version.versionId,
        availabilityRevision: (await availability.readCurrent()).revision,
      });
    }
  }
}

describe("two fake organizations over one database, under a random sequence of writes", () => {
  it("never lets one organization's write change what the other reads, and numbers each organization's versions from 1", async () => {
    await fc.assert(
      fc.asyncProperty(operations, async (sequence) => {
        const a = await sideOf(newFakeDashboardWorld());
        const b = await sideOf(a.world.secondOrganization());
        const designsOf = new Map<Side, string[]>([
          [a, []],
          [b, []],
        ]);

        for (const operation of sequence) {
          const [actor, other] = operation.onB ? [b, a] : [a, b];
          const otherDesigns = designsOf.get(other) ?? [];
          const before = await snapshotOf(other, otherDesigns);

          await applyTo(actor, operation, designsOf.get(actor) ?? []);

          expect(await snapshotOf(other, otherDesigns)).toBe(before);
          // The actor's own design markers stay invisible to the other, and a marker of the other's design id is not
          // the actor's.
          for (const id of designsOf.get(actor) ?? []) {
            expect(await other.world.notice.readAcknowledged(id)).toEqual({
              kind: "never-recorded",
            });
          }
        }
      }),
      { numRuns: 60 },
    );
  });

  it("answers a first open of another organization's design id as an unexpected answer and leaves its marker alone, whatever has been published since", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: 4 }),
        async (laterPublishes) => {
          const a = await sideOf(newFakeDashboardWorld());
          const b = await sideOf(a.world.secondOrganization());
          for (const side of [a, b]) {
            await side.world.priceBook.publish(
              await publishRequestFor(
                side.world.priceBook,
                side.world.availability,
                side.staff,
              ),
            );
          }
          const designId = nanoid();
          const activeOfB = await b.world.priceBook.readActive();
          if (activeOfB.kind !== "found") throw new Error("B has no book");
          const markedPair = {
            versionId: activeOfB.version.versionId,
            availabilityRevision: (await b.world.availability.readCurrent())
              .revision,
          };
          await b.world.notice.recordIfAbsent(designId, markedPair);
          for (let n = 0; n < laterPublishes; n += 1) {
            await b.world.priceBook.publish(
              await publishRequestFor(
                b.world.priceBook,
                b.world.availability,
                b.staff,
              ),
            );
          }
          const activeOfA = await a.world.priceBook.readActive();
          if (activeOfA.kind !== "found") throw new Error("A has no book");

          await expect(
            a.world.notice.recordIfAbsent(designId, {
              versionId: activeOfA.version.versionId,
              availabilityRevision: "0",
            }),
          ).rejects.toMatchObject({ failure: "unexpected-answer" });

          expect(await b.world.notice.readAcknowledged(designId)).toEqual({
            kind: "recorded",
            acknowledged: markedPair,
          });
          expect(await a.world.notice.readAcknowledged(designId)).toEqual({
            kind: "never-recorded",
          });
        },
      ),
      { numRuns: 15 },
    );
  });
});

describe("the actor of a write belongs to the organization of the store (W6a-12, on the fakes)", () => {
  const DEFAULTS = {
    materialTierId: "mdf",
    hardwareTierId: "premium",
    cabinetDepthMm: 560,
    finish: "walnut",
    handle: "steel",
    topRowHandle: "push",
  };

  async function aWorldWhereBHoldsTheOnlyAdministratorOfThePair() {
    const a = await sideOf(newFakeDashboardWorld());
    const b = await sideOf(a.world.secondOrganization());
    return { a, b };
  }

  it.each([
    [
      "writeDraft",
      async (a: Side, intruder: DashboardStaffMember) =>
        a.world.priceBook.writeDraft({
          expectedDraftRevision: (await a.world.priceBook.readDraft())
            .draftRevision,
          changes: [],
          audit: auditRecordOf(intruder, DRAFT_CHANGED),
        }),
    ],
    [
      "publish",
      async (a: Side, intruder: DashboardStaffMember) =>
        a.world.priceBook.publish(
          await publishRequestFor(
            a.world.priceBook,
            a.world.availability,
            intruder,
          ),
        ),
    ],
    [
      "setActive",
      async (a: Side, intruder: DashboardStaffMember) => {
        const item = aNewItem("finish");
        return a.world.availability.setActive({
          item,
          active: false,
          expectedRevision: (await a.world.availability.readCurrent()).revision,
          audit: auditRecordOf(intruder, activationEntryFor(item, false)),
        });
      },
    ],
    [
      "defaults.save",
      async (a: Side, intruder: DashboardStaffMember) =>
        a.world.defaults.save({
          expectedRevision: "0",
          expectedAvailabilityRevision: (
            await a.world.availability.readCurrent()
          ).revision,
          defaults: DEFAULTS,
          audit: auditRecordOf(intruder, {
            action: "kitchen-defaults-saved",
            detail: { changedFields: ["material"] },
          } as never),
        }),
    ],
  ])(
    "%s finds no actor in the session of an administrator of the other organization, and writes and logs nothing",
    async (_name, write) => {
      const { a, b } = await aWorldWhereBHoldsTheOnlyAdministratorOfThePair();
      const [before, auditBefore] = [
        await snapshotOf(a, []),
        a.world.ledger.heldEvents().length,
      ];

      await expect(write(a, b.staff)).rejects.toMatchObject({
        failure: "not-recorded",
      });

      expect(await snapshotOf(a, [])).toBe(before);
      expect(a.world.ledger.heldEvents()).toHaveLength(auditBefore);
    },
  );
});
