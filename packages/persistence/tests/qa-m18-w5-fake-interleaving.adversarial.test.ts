import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  FakeContactSubmissionStore,
  FakeContactSubmissionTables,
} from "../src/fake-contact-submission-store.js";
import {
  FakeKitchenChangeStore,
  FakeKitchenChangeTables,
} from "../src/fake-kitchen-change-store.js";
import type { OrganizationId } from "../src/organization-directory.js";
import {
  KITCHEN_SEEN,
  auditRecordOf,
} from "./support/dashboard-contract-support.js";
import type { DashboardStaffMember } from "./support/dashboard-contract-support.js";
import { newFakeDashboardWorld } from "./support/fake-dashboard-world.js";
import {
  FAKE_ORGANIZATION_A,
  FAKE_ORGANIZATION_B,
} from "./support/fake-organizations.js";
import {
  DIGEST_A,
  DIGEST_B,
  aCallbackSubmission,
  aDesignSubmissionNaming,
} from "./support/contact-submission-fixtures.js";

/**
 * M18 W5, QA (plan F-1.P): for any interleaving of operations by two organizations on one shared fake world, every
 * answer the first organization gets, and every row it holds at the end, equals what the same operations of its own
 * give in a world that holds only them. A write that leaks into the other organization, or a read that picks up its
 * rows, shows as a difference, shrunk to the interleaving.
 */

const SIDES = ["a", "b"] as const;
type Side = (typeof SIDES)[number];
const ORGANIZATION_OF: Record<Side, OrganizationId> = {
  a: FAKE_ORGANIZATION_A,
  b: FAKE_ORGANIZATION_B,
};
const SEEDS = { numRuns: 120, seed: 18_005 } as const;

function otherOf(side: Side): Side {
  return side === "a" ? "b" : "a";
}

/** The side whose id an operation names: its own, or the other's, which it can name but never hold. */
function targetOf(side: Side, isOther: boolean): Side {
  return isOther ? otherOf(side) : side;
}

function idOf(side: Side, name: string, index: number): string {
  return `${name}${side}${String(index).padStart(3, "0")}`.padEnd(21, "x");
}

describe("the fake contact store, over interleavings of two organizations", () => {
  type ContactOperation =
    | {
        kind: "record";
        index: number;
        digest: string;
        designRevision: number | null;
        isOtherDesign: boolean;
      }
    | { kind: "look-up"; index: number; digest: string; isOther: boolean }
    | { kind: "mark"; index: number; isOther: boolean }
    | {
        kind: "sent-reference";
        designIndex: number;
        revision: number;
        isOther: boolean;
      };

  const contactOperation: fc.Arbitrary<ContactOperation> = fc.oneof(
    fc.record({
      kind: fc.constant("record" as const),
      index: fc.integer({ min: 0, max: 3 }),
      digest: fc.constantFrom(DIGEST_A, DIGEST_B),
      designRevision: fc.option(fc.integer({ min: 1, max: 3 }), { nil: null }),
      isOtherDesign: fc.boolean(),
    }),
    fc.record({
      kind: fc.constant("look-up" as const),
      index: fc.integer({ min: 0, max: 3 }),
      digest: fc.constantFrom(DIGEST_A, DIGEST_B),
      isOther: fc.boolean(),
    }),
    fc.record({
      kind: fc.constant("mark" as const),
      index: fc.integer({ min: 0, max: 3 }),
      isOther: fc.boolean(),
    }),
    fc.record({
      kind: fc.constant("sent-reference" as const),
      designIndex: fc.integer({ min: 0, max: 1 }),
      revision: fc.integer({ min: 1, max: 3 }),
      isOther: fc.boolean(),
    }),
  );
  const contactScript = fc.array(
    fc.record({ side: fc.constantFrom(...SIDES), operation: contactOperation }),
    { maxLength: 40 },
  );

  function aCountingProposer(side: Side): () => string {
    let counter = 0;
    return () => {
      counter += 1;
      return `LM-${side === "a" ? "A" : "B"}${counter.toString(10).padStart(7, "0")}`;
    };
  }

  async function answerOf(
    store: FakeContactSubmissionStore,
    side: Side,
    operation: ContactOperation,
  ): Promise<unknown> {
    const attempt = async (): Promise<unknown> => {
      switch (operation.kind) {
        case "record":
          return store.record(
            operation.designRevision === null
              ? {
                  ...aCallbackSubmission(
                    idOf(side, "req", operation.index),
                    operation.digest,
                  ),
                }
              : {
                  ...aDesignSubmissionNaming(
                    idOf(side, "req", operation.index),
                    {
                      id: idOf(
                        targetOf(side, operation.isOtherDesign),
                        "des",
                        operation.index % 2,
                      ),
                      revision: String(operation.designRevision),
                    },
                  ),
                  payloadDigest: operation.digest,
                },
          );
        case "look-up":
          return store.lookUp({
            clientRequestId: idOf(
              targetOf(side, operation.isOther),
              "req",
              operation.index,
            ),
            payloadDigest: operation.digest,
          });
        case "mark":
          await store.markNotified(
            idOf(targetOf(side, operation.isOther), "req", operation.index),
          );
          return "marked";
        case "sent-reference":
          return store.findSentReference({
            designId: idOf(
              targetOf(side, operation.isOther),
              "des",
              operation.designIndex,
            ),
            revision: String(operation.revision),
          });
      }
    };
    return attempt().catch((failure: unknown) => ({
      refused: (failure as Error).name,
    }));
  }

  function newStores(
    tables: FakeContactSubmissionTables,
    sides: readonly Side[],
  ) {
    return Object.fromEntries(
      sides.map((side) => {
        let tick = 0;
        return [
          side,
          new FakeContactSubmissionStore(
            ORGANIZATION_OF[side],
            {
              proposeReference: aCountingProposer(side),
              now: () => new Date(Date.UTC(2026, 9, 1) + 1000 * (tick += 1)),
            },
            tables,
          ),
        ];
      }),
    ) as Record<Side, FakeContactSubmissionStore>;
  }

  it("gives the first organization the answers and rows it would have alone, whatever the other does between", async () => {
    await fc.assert(
      fc.asyncProperty(contactScript, async (script) => {
        const shared = newStores(new FakeContactSubmissionTables(), SIDES);
        const alone = newStores(new FakeContactSubmissionTables(), ["a"]);
        const answersShared: unknown[] = [];
        const answersAlone: unknown[] = [];

        for (const { side, operation } of script) {
          const answer = await answerOf(shared[side], side, operation);
          if (side === "a") answersShared.push(answer);
        }
        for (const { side, operation } of script) {
          if (side === "a")
            answersAlone.push(await answerOf(alone.a, side, operation));
        }

        expect(answersShared).toEqual(answersAlone);
        expect(shared.a.heldSubmissions()).toEqual(alone.a.heldSubmissions());
      }),
      SEEDS,
    );
  });
});

describe("the fake kitchen change store, over interleavings of two organizations", () => {
  const DAYS = ["2026-10-01", "2026-10-02", "2026-10-03"] as const;
  const SENT_AT = new Date("2026-10-20T09:00:00.000Z");
  const LISTED_AT = new Date("2026-10-21T10:00:00.000Z");

  type ChangeOperation =
    | { kind: "plant"; index: number }
    | { kind: "save"; index: number }
    | { kind: "resend"; index: number }
    | { kind: "mark"; index: number; behind: number; isOther: boolean }
    | { kind: "claim"; day: number }
    | {
        kind: "record";
        day: number;
        entries: { index: number; isOther: boolean }[];
      }
    | { kind: "list" };

  const changeOperation: fc.Arbitrary<ChangeOperation> = fc.oneof(
    fc.record({
      kind: fc.constant("plant" as const),
      index: fc.integer({ min: 0, max: 2 }),
    }),
    fc.record({
      kind: fc.constant("save" as const),
      index: fc.integer({ min: 0, max: 2 }),
    }),
    fc.record({
      kind: fc.constant("resend" as const),
      index: fc.integer({ min: 0, max: 2 }),
    }),
    fc.record({
      kind: fc.constant("mark" as const),
      index: fc.integer({ min: 0, max: 2 }),
      behind: fc.integer({ min: 0, max: 2 }),
      isOther: fc.boolean(),
    }),
    fc.record({
      kind: fc.constant("claim" as const),
      day: fc.integer({ min: 0, max: 2 }),
    }),
    fc.record({
      kind: fc.constant("record" as const),
      day: fc.integer({ min: 0, max: 2 }),
      entries: fc.array(
        fc.record({
          index: fc.integer({ min: 0, max: 2 }),
          isOther: fc.boolean(),
        }),
        { maxLength: 3 },
      ),
    }),
    fc.constant({ kind: "list" as const }),
  );
  const changeScript = fc.array(
    fc.record({ side: fc.constantFrom(...SIDES), operation: changeOperation }),
    { maxLength: 45 },
  );

  interface OrganizationWorld {
    readonly store: FakeKitchenChangeStore;
    readonly staff: DashboardStaffMember;
    readonly revisions: Map<number, number>;
    readonly latestRequests: Map<number, number>;
  }

  async function newWorld(
    side: Side,
    tables: FakeKitchenChangeTables,
  ): Promise<OrganizationWorld> {
    const dashboard = newFakeDashboardWorld();
    let tick = 0;
    const store = new FakeKitchenChangeStore(
      ORGANIZATION_OF[side],
      {
        now: () => new Date(Date.UTC(2026, 9, 21, 10) + 1000 * (tick += 1)),
        ledger: dashboard.ledger,
      },
      tables,
    );
    return {
      store,
      staff: await dashboard.aStaffMember(),
      revisions: new Map(),
      latestRequests: new Map(),
    };
  }

  function replant(world: OrganizationWorld, side: Side, index: number): void {
    const revision = world.revisions.get(index);
    if (revision === undefined) return;
    const request = world.latestRequests.get(index);
    world.store.plantKitchen({
      designId: idOf(side, "kit", index),
      accountId: idOf(side, "acc", index),
      sentAt: SENT_AT,
      updatedAt: SENT_AT,
      revision: String(revision),
      isDeletedByClient: false,
      customerName: "Ana",
      reference: `REF-${idOf(side, "kit", index)}`,
      ...(request === undefined
        ? {}
        : { latestSubmissionRevision: String(request) }),
    });
  }

  async function answerOf(
    world: OrganizationWorld,
    side: Side,
    operation: ChangeOperation,
  ): Promise<unknown> {
    const attempt = async (): Promise<unknown> => {
      switch (operation.kind) {
        case "plant":
          world.revisions.set(
            operation.index,
            world.revisions.get(operation.index) ?? 1,
          );
          world.latestRequests.set(
            operation.index,
            world.latestRequests.get(operation.index) ?? 1,
          );
          replant(world, side, operation.index);
          return "planted";
        case "save":
          world.revisions.set(
            operation.index,
            (world.revisions.get(operation.index) ?? 0) + 1,
          );
          replant(world, side, operation.index);
          return world.revisions.get(operation.index);
        case "resend": {
          const revision = world.revisions.get(operation.index);
          if (revision !== undefined)
            world.latestRequests.set(operation.index, revision);
          replant(world, side, operation.index);
          return "resent";
        }
        case "mark": {
          const revision = world.revisions.get(operation.index) ?? 1;
          return world.store.markSeen({
            designId: idOf(
              targetOf(side, operation.isOther),
              "kit",
              operation.index,
            ),
            displayedRevision: String(Math.max(1, revision - operation.behind)),
            audit: auditRecordOf(world.staff, KITCHEN_SEEN),
            visibility: "sent-or-owned",
          });
        }
        case "claim":
          return world.store.claimDigestDay(DAYS[operation.day] as string);
        case "record":
          return world.store.recordDigested(
            DAYS[operation.day] as string,
            operation.entries.map(({ index, isOther }) => ({
              designId: idOf(targetOf(side, isOther), "kit", index),
              revision: String(world.revisions.get(index) ?? 1),
            })),
          );
        case "list":
          return (await world.store.listDigestEligible(LISTED_AT)).map(
            (row) => [row.designId, row.revision],
          );
      }
    };
    return attempt().catch((failure: unknown) => ({
      refused:
        (failure as { failure?: string }).failure ?? (failure as Error).name,
    }));
  }

  function everythingHeld(world: OrganizationWorld, side: Side): unknown {
    return {
      rounds: world.store.heldRounds().map(({ dayKey }) => dayKey),
      entries: world.store.heldDigestEntries(),
      marks: [0, 1, 2].map((index) => {
        const mark = world.store.heldSeenMark(idOf(side, "kit", index));
        return mark === undefined
          ? null
          : [mark.seenRevision, mark.seenByAccountId === world.staff.accountId];
      }),
    };
  }

  it("gives the first organization the answers and rows it would have alone, whatever the other does between", async () => {
    await fc.assert(
      fc.asyncProperty(changeScript, async (script) => {
        const sharedTables = new FakeKitchenChangeTables();
        const shared = {
          a: await newWorld("a", sharedTables),
          b: await newWorld("b", sharedTables),
        };
        const alone = await newWorld("a", new FakeKitchenChangeTables());
        const answersShared: unknown[] = [];
        const answersAlone: unknown[] = [];

        for (const { side, operation } of script) {
          const answer = await answerOf(shared[side], side, operation);
          if (side === "a") answersShared.push(answer);
        }
        for (const { side, operation } of script) {
          if (side === "a")
            answersAlone.push(await answerOf(alone, side, operation));
        }

        expect(answersShared).toEqual(answersAlone);
        expect(everythingHeld(shared.a, "a")).toEqual(
          everythingHeld(alone, "a"),
        );
      }),
      SEEDS,
    );
  });

  it("is not vacuous across organizations: generated scripts have the second organization mark, record and read ids of the first's", () => {
    const scripts = fc.sample(changeScript, { numRuns: 100, seed: 18_005 });
    const namesOthersId = (script: (typeof scripts)[number]): boolean =>
      script.some(
        ({ side, operation }) =>
          side === "b" &&
          ((operation.kind === "mark" && operation.isOther) ||
            (operation.kind === "record" &&
              operation.entries.some(({ isOther }) => isOther))),
      );

    expect(scripts.filter(namesOthersId).length).toBeGreaterThanOrEqual(15);
  });

  it("is not vacuous: a script of the first organization alone claims, records, marks and lists", async () => {
    const world = await newWorld("a", new FakeKitchenChangeTables());
    const answers: unknown[] = [];
    for (const operation of [
      { kind: "plant", index: 0 },
      { kind: "save", index: 0 },
      { kind: "list" },
      { kind: "claim", day: 0 },
      { kind: "record", day: 0, entries: [{ index: 0, isOther: false }] },
      { kind: "mark", index: 0, behind: 0, isOther: false },
      { kind: "claim", day: 0 },
    ] satisfies ChangeOperation[]) {
      answers.push(await answerOf(world, "a", operation));
    }

    expect(answers).toEqual([
      "planted",
      2,
      [[idOf("a", "kit", 0), "2"]],
      { kind: "claimed", roundId: DAYS[0] },
      undefined,
      { kind: "ok", changedAfterSeen: false },
      { kind: "already-claimed" },
    ]);
  });
});
