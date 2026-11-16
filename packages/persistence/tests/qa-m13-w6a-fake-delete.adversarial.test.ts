import { fc } from "@fast-check/vitest";
import type { Finish } from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import {
  STAFF_PRESET_LIST_CEILING,
  StaffPresetStoreError,
} from "../src/staff-preset-store.js";
import type { StaffPresetStore } from "../src/staff-preset-store.js";
import { newFakeStaffPresetWorld } from "./support/fake-staff-preset-world.js";
import type { DeadSessionKind } from "./support/qa-m13-w1b-attack-contract.js";
import { rejectionOf } from "./support/rejection-of.js";
import {
  A_PNG,
  PLANTED_HEIGHT_MM,
  WALLS_OF,
  createdAtOfRank,
  designInRoomOf,
} from "./support/staff-preset-fixtures.js";

/** What the shared contract's examples and its property do not reach, asked of the fake. */
const NO_SUCH_PRESET_ID = "G".repeat(21);

async function liveOrder(store: StaffPresetStore): Promise<readonly string[]> {
  const listing = await store.listLive();
  if (listing.kind !== "listed") throw new Error("the list was too long");
  return listing.presets.map(({ id }) => id);
}

async function refusalOf(pending: PromiseLike<unknown>): Promise<unknown> {
  const failure = await rejectionOf(pending);
  expect(failure).toBeInstanceOf(StaffPresetStoreError);
  return failure;
}

async function aLibraryOf(
  world: ReturnType<typeof newFakeStaffPresetWorld>,
  size: number,
  placeEveryOther = true,
): Promise<string[]> {
  const ids: string[] = [];
  for (let index = 0; index < size; index += 1) {
    ids.push(
      await world.aPreset({
        ageRank: index,
        sortPosition: placeEveryOther && index % 2 === 0 ? index + 1 : null,
      }),
    );
  }
  return ids;
}

describe("a delete's order, as the fake is asked it with values a type would not allow", () => {
  const presetId = "A".repeat(21);
  const other = "B".repeat(21);

  it.each([
    ["null", null],
    ["undefined", undefined],
    ["a string", presetId],
    ["an object that looks like a list", { length: 1, 0: presetId }],
    ["a sparse list", new Array<string>(2)],
    ["a list of numbers", [1, 2, 3]],
    ["a list holding the preset and a number", [presetId, 7]],
    ["a list holding null", [presetId, null]],
    ["a duplicate that is not the preset", [presetId, other, other]],
    ["a typed array", Uint8Array.of(1, 2)],
  ])(
    "refuses %s as ORDER_NOT_WELL_FORMED, writes nothing, and leaves the session unused",
    async (_name, order) => {
      const world = newFakeStaffPresetWorld();
      const staff = await world.aStaffMember();
      const ids = await aLibraryOf(world, 3);
      const before = await world.storedPositions();

      const failure = await refusalOf(
        world.store.deletePreset({
          session: staff.session,
          presetId: ids[0] ?? presetId,
          expectedOrder: order as unknown as readonly string[],
        }),
      );

      expect(failure).toMatchObject({
        failure: "invalid-request",
        refusal: "ORDER_NOT_WELL_FORMED",
      });
      expect(await world.storedPositions()).toEqual(before);
      expect(await world.auditEventsOf(staff.accountId)).toEqual([]);
    },
  );

  it("reads ids that differ only in case as different ids, so such an order is well formed and merely stale", async () => {
    const world = newFakeStaffPresetWorld();
    const staff = await world.aStaffMember();
    const [first = ""] = await aLibraryOf(world, 1);

    const result = await world.store.deletePreset({
      session: staff.session,
      presetId: first,
      expectedOrder: [first, "a".repeat(21), "A".repeat(21)],
    });

    expect(result).toEqual({ kind: "order-changed" });
    expect(await world.statusOf(first)).toBe("published");
  });
});

describe("a delete at the list's ceiling", () => {
  it("deletes from a library of exactly the ceiling, the order naming all of it, and numbers the other 249 from 1", async () => {
    const world = newFakeStaffPresetWorld();
    const staff = await world.aStaffMember();
    await aLibraryOf(world, STAFF_PRESET_LIST_CEILING);
    const seen = await liveOrder(world.store);
    const target = seen[STAFF_PRESET_LIST_CEILING >> 1] ?? "";

    const result = await world.store.deletePreset({
      session: staff.session,
      presetId: target,
      expectedOrder: seen,
    });

    const remaining = seen.filter((id) => id !== target);
    expect(result).toEqual({ kind: "deleted", order: remaining });
    const stored = await world.storedPositions();
    expect(remaining.map((id) => stored.get(id))).toEqual(
      remaining.map((_id, index) => index + 1),
    );
    expect(stored.size).toBe(STAFF_PRESET_LIST_CEILING - 1);
  }, 30_000);

  it("cannot delete from a library one past the ceiling: an order of 251 is refused, and the 250 first ids are order-changed, with nothing written", async () => {
    const world = newFakeStaffPresetWorld();
    const staff = await world.aStaffMember();
    const ids = await aLibraryOf(world, STAFF_PRESET_LIST_CEILING + 1);
    const everyId = [...ids].sort();
    const before = await world.storedPositions();

    const tooLong = await refusalOf(
      world.store.deletePreset({
        session: staff.session,
        presetId: everyId[0] ?? "",
        expectedOrder: everyId,
      }),
    );
    const justShort = await world.store.deletePreset({
      session: staff.session,
      presetId: everyId[0] ?? "",
      expectedOrder: everyId.slice(0, STAFF_PRESET_LIST_CEILING),
    });

    expect(tooLong).toMatchObject({ refusal: "ORDER_TOO_LONG" });
    expect(justShort).toEqual({ kind: "order-changed" });
    expect(await world.storedPositions()).toEqual(before);
    expect(await world.auditEventsOf(staff.accountId)).toEqual([]);
  }, 30_000);
});

describe("a session that is not live, whichever rule it breaks", () => {
  it.each<DeadSessionKind>(["expired", "idle", "predates-a-password-change"])(
    "answers not-recorded for a session that is %s, whether the delete would have landed, been stale or named nothing, and writes nothing",
    async (kind) => {
      const world = newFakeStaffPresetWorld();
      const dead = await world.aStaffMemberWhoseSessionIs(kind);
      const ids = await aLibraryOf(world, 3);
      const seen = await liveOrder(world.store);
      const before = await world.storedPositions();

      for (const request of [
        { presetId: ids[0] ?? "", expectedOrder: seen },
        { presetId: ids[0] ?? "", expectedOrder: [...seen].reverse() },
        {
          presetId: NO_SUCH_PRESET_ID,
          expectedOrder: [...seen, NO_SUCH_PRESET_ID],
        },
      ]) {
        const failure = await refusalOf(
          world.store.deletePreset({ session: dead.session, ...request }),
        );
        expect(failure).toMatchObject({ failure: "not-recorded" });
      }

      expect(await world.storedPositions()).toEqual(before);
      expect(await world.auditEventsOf(dead.accountId)).toEqual([]);
    },
  );

  it("does not let another member's live session stand in for a revoked one", async () => {
    const world = newFakeStaffPresetWorld();
    const revoked = await world.aStaffMemberWhoseSessionIsRevoked();
    const live = await world.aStaffMember();
    const [only = ""] = await aLibraryOf(world, 1);

    const failure = await refusalOf(
      world.store.deletePreset({
        session: revoked.session,
        presetId: only,
        expectedOrder: [only],
      }),
    );

    expect(failure).toMatchObject({ failure: "not-recorded" });
    expect(await world.auditEventsOf(live.accountId)).toEqual([]);
    expect(await world.statusOf(only)).toBe("published");
  });
});

describe("two writers from one order against the fake (the part a one-at-a-time model can answer)", () => {
  it("lets exactly one of two deletes of different presets land, and answers the other order-changed", async () => {
    const world = newFakeStaffPresetWorld();
    const first = await world.aStaffMember();
    const second = await world.aStaffMember();
    await aLibraryOf(world, 4);
    const seen = await liveOrder(world.store);

    const results = await Promise.all([
      world.store.deletePreset({
        session: first.session,
        presetId: seen[0] ?? "",
        expectedOrder: seen,
      }),
      world.store.deletePreset({
        session: second.session,
        presetId: seen[1] ?? "",
        expectedOrder: seen,
      }),
    ]);

    expect(results.map(({ kind }) => kind).sort()).toEqual([
      "deleted",
      "order-changed",
    ]);
    expect(
      (await world.auditEventsOf(first.accountId)).length +
        (await world.auditEventsOf(second.accountId)).length,
    ).toBe(1);
  });

  it("lets exactly one of two deletes of the same preset land, and answers the other preset-not-found", async () => {
    const world = newFakeStaffPresetWorld();
    const first = await world.aStaffMember();
    const second = await world.aStaffMember();
    await aLibraryOf(world, 3);
    const seen = await liveOrder(world.store);

    const results = await Promise.all(
      [first, second].map((member) =>
        world.store.deletePreset({
          session: member.session,
          presetId: seen[1] ?? "",
          expectedOrder: seen,
        }),
      ),
    );

    expect(results.map(({ kind }) => kind).sort()).toEqual([
      "deleted",
      "preset-not-found",
    ]);
  });

  it.each([
    ["the delete", "deleted", "order-changed"],
    ["the move", "order-changed", "moved"],
  ])(
    "lets the call sent first land and answers the other order-changed when %s is sent first",
    async (_name, ...expectedKindsInSendOrder) => {
      const world = newFakeStaffPresetWorld();
      const first = await world.aStaffMember();
      const second = await world.aStaffMember();
      await aLibraryOf(world, 4);
      const seen = await liveOrder(world.store);
      const deleting = () =>
        world.store.deletePreset({
          session: first.session,
          presetId: seen[0] ?? "",
          expectedOrder: seen,
        });
      const moving = () =>
        world.store.moveTo({
          session: second.session,
          presetId: seen[2] ?? "",
          toPosition: 1,
          expectedOrder: seen,
        });
      const isDeleteFirst = expectedKindsInSendOrder[0] === "deleted";

      const results = await Promise.all(
        isDeleteFirst ? [deleting(), moving()] : [moving(), deleting()],
      );

      expect(results.map(({ kind }) => kind)).toEqual(
        isDeleteFirst
          ? ["deleted", "order-changed"]
          : ["moved", "order-changed"],
      );
    },
  );
});

type Command =
  | { readonly kind: "delete"; readonly at: number }
  | { readonly kind: "delete-again" }
  | { readonly kind: "delete-from-stale"; readonly at: number }
  | { readonly kind: "move"; readonly at: number; readonly to: number }
  | { readonly kind: "hide-or-show"; readonly at: number }
  | { readonly kind: "save-a-preset" };

const anyCommand: fc.Arbitrary<Command> = fc.oneof(
  fc.record({ kind: fc.constant("delete"), at: fc.nat(40) }),
  fc.record({ kind: fc.constant("delete-again") }),
  fc.record({ kind: fc.constant("delete-from-stale"), at: fc.nat(40) }),
  fc.record({
    kind: fc.constant("move"),
    at: fc.nat(40),
    to: fc.integer({ min: 1, max: 40 }),
  }),
  fc.record({ kind: fc.constant("hide-or-show"), at: fc.nat(40) }),
  fc.record({ kind: fc.constant("save-a-preset") }),
) as fc.Arbitrary<Command>;

describe("a swept sequence of deletes between moves, hides and saves", () => {
  it("keeps the live order equal to the order seen minus what was deleted, places everything 1..m after each delete, writes one audit row per landed delete, and never brings a deleted preset back", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 12 }),
        fc.array(anyCommand, { minLength: 1, maxLength: 25 }),
        async (size, commands) => {
          const world = newFakeStaffPresetWorld();
          const staff = await world.aStaffMember();
          await aLibraryOf(world, size);
          const deleted: { id: string; staleOrder: readonly string[] }[] = [];
          let deleteAudits = 0;

          for (const command of commands) {
            const seen = await liveOrder(world.store);
            const pick = (at: number) =>
              seen.length === 0 ? undefined : seen[at % seen.length];

            if (command.kind === "delete") {
              const target = pick(command.at);
              if (target === undefined) continue;
              const result = await world.store.deletePreset({
                session: staff.session,
                presetId: target,
                expectedOrder: seen,
              });
              const remaining = seen.filter((id) => id !== target);
              expect(result).toEqual({ kind: "deleted", order: remaining });
              expect(await liveOrder(world.store)).toEqual(remaining);
              const stored = await world.storedPositions();
              expect(remaining.map((id) => stored.get(id))).toEqual(
                remaining.map((_id, index) => index + 1),
              );
              deleted.push({ id: target, staleOrder: seen });
              deleteAudits += 1;
            } else if (command.kind === "delete-again") {
              const last = deleted[deleted.length - 1];
              if (last === undefined) continue;
              const before = await world.storedPositions();
              for (const expectedOrder of [last.staleOrder, seen]) {
                expect(
                  await world.store.deletePreset({
                    session: staff.session,
                    presetId: last.id,
                    expectedOrder:
                      expectedOrder === seen
                        ? [...seen, last.id]
                        : expectedOrder,
                  }),
                ).toEqual({ kind: "preset-not-found" });
              }
              expect(await world.storedPositions()).toEqual(before);
            } else if (command.kind === "delete-from-stale") {
              const target = pick(command.at);
              if (target === undefined || seen.length < 2) continue;
              const before = await world.storedPositions();
              expect(
                await world.store.deletePreset({
                  session: staff.session,
                  presetId: target,
                  expectedOrder: [...seen].reverse(),
                }),
              ).toEqual({ kind: "order-changed" });
              expect(await world.storedPositions()).toEqual(before);
            } else if (command.kind === "move") {
              const target = pick(command.at);
              if (target === undefined) continue;
              await world.store.moveTo({
                session: staff.session,
                presetId: target,
                toPosition: Math.min(command.to, seen.length),
                expectedOrder: seen,
              });
            } else if (command.kind === "hide-or-show") {
              const target = pick(command.at);
              if (target === undefined) continue;
              const listing = await world.store.listLive();
              const isHidden =
                listing.kind === "listed" &&
                listing.presets.find(({ id }) => id === target)?.status ===
                  "hidden";
              await world.store.setVisibility({
                session: staff.session,
                presetId: target,
                status: isHidden ? "published" : "hidden",
              });
            } else {
              await world.aPreset({ ageRank: 1000 + seen.length });
            }

            const live = new Set(await liveOrder(world.store));
            for (const { id } of deleted) expect(live.has(id)).toBe(false);
          }

          const actions = (await world.auditEventsOf(staff.accountId)).filter(
            ({ action }) => action === "preset-deleted",
          );
          expect(actions).toHaveLength(deleteAudits);
          expect(
            new Set(actions.map(({ detail }) => JSON.stringify(detail))),
          ).toHaveProperty("size", deleteAudits);
        },
      ),
      { numRuns: 150 },
    );
  }, 60_000);
});

describe("what a delete leaves of the rows that remain (only sort_position is written)", () => {
  const A_FREE_COLOUR: Finish = { kind: "free-colour", value: "#b8c4a1" };

  it("changes only the position of every remaining row: document, revision, finish, name, picture, room and age are the same, whatever the target", async () => {
    for (const targetIndex of [0, 1, 2]) {
      const world = newFakeStaffPresetWorld();
      const staff = await world.aStaffMember();
      for (const [index, shape] of (["L", "linear", "U"] as const).entries()) {
        world.fake.plant({
          id: `${shape.padEnd(20, "x")}${String(index)}`,
          shape,
          walls: WALLS_OF[shape],
          heightMm: PLANTED_HEIGHT_MM,
          typedName: `Preset ${String(index)}`,
          thumbnail: A_PNG,
          thumbnailType: "image/png",
          status: index === 1 ? "hidden" : "published",
          sortPosition: index === 2 ? null : 10 + index,
          createdAt: createdAtOfRank(index),
          design: designInRoomOf(shape),
          contentRevision: 3 + index,
          finish: A_FREE_COLOUR,
        });
      }
      const rowsBefore = world.fake.heldPresets();
      const seen = await liveOrder(world.store);
      const target = seen[targetIndex] ?? "";

      await world.store.deletePreset({
        session: staff.session,
        presetId: target,
        expectedOrder: seen,
      });

      const withoutPosition = (rows: typeof rowsBefore) =>
        rows.map((row) => ({ ...row, sortPosition: null }));
      expect(withoutPosition(world.fake.heldPresets())).toEqual(
        withoutPosition(rowsBefore.filter(({ id }) => id !== target)),
      );
    }
  });
});
