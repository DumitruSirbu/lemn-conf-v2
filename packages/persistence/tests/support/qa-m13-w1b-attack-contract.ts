import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import type { PresetStatus } from "../../src/preset-repository.js";
import { StaffPresetStoreError } from "../../src/staff-preset-store.js";
import type {
  StaffPresetFailure,
  StaffPresetStore,
} from "../../src/staff-preset-store.js";
import { rejectionOf } from "./rejection-of.js";
import type {
  PresetsWorld,
  StaffMember,
  StoredAuditEvent,
} from "./staff-preset-store-contract.js";

/**
 * Attacks on the staff preset store, written once so the fake and the live test database answer the same assertions (a
 * fake that disagrees with the database is a defect of the fake). The base contract holds the ordinary cases; this adds
 * every move to every place, targets outside the order, stray positions, dead sessions, races and modelled sequences.
 */

export type DeadSessionKind = "expired" | "idle" | "predates-a-password-change";

export interface AttackWorld extends PresetsWorld {
  /** A member whose session is not live, by the one rule it breaks: past its absolute expiry, idle past the role's
   *  lifetime, or created before the account's last password change. Never revoked. */
  aStaffMemberWhoseSessionIs(kind: DeadSessionKind): Promise<StaffMember>;
  /** Every preset's columns but `status` and `sort_position`, as text, by id: what a write must leave alone. */
  untouchedColumns(): Promise<ReadonlyMap<string, string>>;
}

export interface AttackOptions {
  readonly propertyRuns: number;
  readonly largestPropertyLibrary: number;
  readonly longestCommandSequence: number;
  readonly testTimeoutMs: number;
}

const POSTGRES_INTEGER_MAX = 2_147_483_647;
const UNKNOWN_PRESET_ID = "Z".repeat(21);
const CONCURRENT_ROUNDS = 3;
const COMPETING_MOVERS = 5;
const POLLS_DURING_A_RACE = 6;

export function memberAt(
  members: readonly StaffMember[],
  index: number,
): StaffMember {
  const member = members[index];
  if (member === undefined) throw new Error(`no member at ${String(index)}`);
  return member;
}

/** Written apart from production's `orderAfterMove`, so a defect there is not repeated in the expectation. */
function orderAfterTheMove(
  order: readonly string[],
  mover: string,
  place: number,
): string[] {
  const rest = order.filter((id) => id !== mover);
  return [...rest.slice(0, place - 1), mover, ...rest.slice(place - 1)];
}

async function failureOf(
  pending: PromiseLike<unknown>,
): Promise<StaffPresetStoreError> {
  const failure = await rejectionOf(pending);
  expect(failure).toBeInstanceOf(StaffPresetStoreError);
  return failure as StaffPresetStoreError;
}

async function withWorld<Outcome>(
  newWorld: () => Promise<AttackWorld>,
  run: (world: AttackWorld) => Promise<Outcome>,
): Promise<Outcome> {
  const world = await newWorld();
  try {
    return await run(world);
  } finally {
    await world.dispose();
  }
}

async function listing(store: StaffPresetStore) {
  const answer = await store.listLive();
  if (answer.kind !== "listed") throw new Error("the list was too long");
  return answer.presets;
}

async function liveOrder(store: StaffPresetStore): Promise<readonly string[]> {
  return (await listing(store)).map(({ id }) => id);
}

function restrictedTo(
  order: readonly string[],
  mine: readonly string[],
): string[] {
  return order.filter((id) => mine.includes(id));
}

interface Snapshot {
  readonly positions: ReadonlyMap<string, number | null>;
  readonly columns: ReadonlyMap<string, string>;
  readonly statuses: ReadonlyMap<string, PresetStatus>;
}

async function snapshotOf(world: AttackWorld): Promise<Snapshot> {
  return {
    positions: await world.storedPositions(),
    columns: await world.untouchedColumns(),
    statuses: new Map(
      (await listing(world.store)).map(({ id, status }) => [id, status]),
    ),
  };
}

async function expectNothingWritten(
  world: AttackWorld,
  before: Snapshot,
  members: readonly StaffMember[],
): Promise<void> {
  const after = await snapshotOf(world);
  expect(after.positions).toEqual(before.positions);
  expect(after.columns).toEqual(before.columns);
  expect(after.statuses).toEqual(before.statuses);
  for (const member of members) {
    expect(await world.auditEventsOf(member.accountId)).toEqual([]);
  }
}

async function aLibrary(
  world: AttackWorld,
  statuses: readonly PresetStatus[],
): Promise<string[]> {
  const ids: string[] = [];
  for (const [index, status] of statuses.entries()) {
    ids.push(await world.aPreset({ ageRank: index, status }));
  }
  return ids;
}

export function describeStaffPresetStoreAttacks(
  suiteName: string,
  newWorld: () => Promise<AttackWorld>,
  options: AttackOptions,
): void {
  describeStaleOrders(suiteName, newWorld, options);
  describeEveryMove(suiteName, newWorld, options);
  describeOutOfRangeTargets(suiteName, newWorld, options);
  describeStrayPositions(suiteName, newWorld, options);
  describeDeadSessions(suiteName, newWorld, options);
  describeRaces(suiteName, newWorld, options);
  describeModelledSequences(suiteName, newWorld, options);
}

function describeStaleOrders(
  suiteName: string,
  newWorld: () => Promise<AttackWorld>,
  { testTimeoutMs }: AttackOptions,
): void {
  describe(`${suiteName}: a stale order`, () => {
    const STALE_SHAPES: readonly [
      string,
      (seen: readonly string[], hidden: string) => readonly string[],
    ][] = [
      ["the last id missing", (seen) => seen.slice(0, -1)],
      ["the first id missing", (seen) => seen.slice(1)],
      [
        "the hidden id left out",
        (seen, hidden) => seen.filter((id) => id !== hidden),
      ],
      [
        "a well-formed id nobody has added at the end",
        (seen) => [...seen, UNKNOWN_PRESET_ID],
      ],
      [
        "a well-formed id nobody has added at the front",
        (seen) => [UNKNOWN_PRESET_ID, ...seen],
      ],
      [
        "an unknown id in place of a real one",
        (seen) =>
          seen.map((id, index) => (index === 2 ? UNKNOWN_PRESET_ID : id)),
      ],
      ["the order reversed", (seen) => [...seen].reverse()],
      ["the order rotated by one", (seen) => [...seen.slice(1), seen[0] ?? ""]],
    ];

    it.each(STALE_SHAPES)(
      "answers order-changed and writes nothing, the audit table included, for %s",
      async (_name, staleOf) => {
        await withWorld(newWorld, async (world) => {
          const staff = await world.aStaffMember();
          const ids = await aLibrary(world, [
            "published",
            "hidden",
            "published",
            "published",
          ]);
          const seen = await liveOrder(world.store);
          const hidden = ids[1] ?? "";
          const stale = staleOf(seen, hidden);
          const mover = stale.find((id) => seen.includes(id)) ?? "";
          const before = await snapshotOf(world);

          const result = await world.store.moveTo({
            session: staff.session,
            presetId: mover,
            toPosition: stale.length,
            expectedOrder: stale,
          });

          expect(result).toEqual({ kind: "order-changed" });
          await expectNothingWritten(world, before, [staff]);
          const retried = await world.store.moveTo({
            session: staff.session,
            presetId: seen[0] ?? "",
            toPosition: seen.length,
            expectedOrder: seen,
          });
          expect(retried.kind).toBe("moved");
        });
      },
      testTimeoutMs,
    );

    it(
      "is answered for a library that does not hold the preset named, as order-changed with nothing written",
      async () => {
        await withWorld(newWorld, async (world) => {
          const staff = await world.aStaffMember();
          const before = await snapshotOf(world);

          const result = await world.store.moveTo({
            session: staff.session,
            presetId: UNKNOWN_PRESET_ID,
            toPosition: 1,
            expectedOrder: [UNKNOWN_PRESET_ID],
          });

          expect(result).toEqual({ kind: "order-changed" });
          await expectNothingWritten(world, before, [staff]);
        });
      },
      testTimeoutMs,
    );

    it(
      "is not made by hiding or showing a preset, because visibility does not move anything",
      async () => {
        await withWorld(newWorld, async (world) => {
          const staff = await world.aStaffMember();
          const [first = "", second = "", third = ""] = await aLibrary(world, [
            "published",
            "published",
            "hidden",
          ]);
          const seen = await liveOrder(world.store);
          await world.store.setVisibility({
            session: staff.session,
            presetId: first,
            status: "hidden",
          });
          await world.store.setVisibility({
            session: staff.session,
            presetId: third,
            status: "published",
          });

          const result = await world.store.moveTo({
            session: staff.session,
            presetId: second,
            toPosition: 1,
            expectedOrder: seen,
          });

          expect(result).toEqual({
            kind: "moved",
            order: orderAfterTheMove(seen, second, 1),
          });
          const statuses = new Map(
            (await listing(world.store)).map(({ id, status }) => [id, status]),
          );
          expect(statuses.get(first)).toBe("hidden");
          expect(statuses.get(third)).toBe("published");
        });
      },
      testTimeoutMs,
    );
  });
}

function describeEveryMove(
  suiteName: string,
  newWorld: () => Promise<AttackWorld>,
  { testTimeoutMs }: AttackOptions,
): void {
  describe(`${suiteName}: every mover to every place`, () => {
    it(
      "moves each of four presets, hidden or placed or stray, to each place 1..n, and is a permutation with positions 1..n each time",
      async () => {
        await withWorld(newWorld, async (world) => {
          const staff = await world.aStaffMember();
          await world.aPreset({ ageRank: 0, sortPosition: 904_001 });
          await world.aPreset({ ageRank: 1, status: "hidden" });
          await world.aPreset({ ageRank: 2, sortPosition: 904_000 });
          await world.aPreset({ ageRank: 3 });
          const untouchedBefore = await world.untouchedColumns();
          let expectedRows = 0;

          for (let moverRank = 0; moverRank < 4; moverRank += 1) {
            const seen = await liveOrder(world.store);
            const mover = seen[moverRank] ?? "";
            for (let place = 1; place <= seen.length; place += 1) {
              const current = await liveOrder(world.store);
              const result = await world.store.moveTo({
                session: staff.session,
                presetId: mover,
                toPosition: place,
                expectedOrder: current,
              });

              const expected = orderAfterTheMove(current, mover, place);
              const isSame = expected.every((id, i) => id === current[i]);
              if (isSame) {
                expect(result).toEqual({ kind: "unchanged" });
              } else {
                expect(result).toEqual({ kind: "moved", order: expected });
                expectedRows += 1;
              }
              expect(await liveOrder(world.store)).toEqual(expected);
              if (expectedRows > 0) {
                const stored = await world.storedPositions();
                expect(expected.map((id) => stored.get(id))).toEqual(
                  expected.map((_id, index) => index + 1),
                );
              }
            }
          }

          expect(await world.auditEventsOf(staff.accountId)).toHaveLength(
            expectedRows,
          );
          expect(await world.untouchedColumns()).toEqual(untouchedBefore);
        });
      },
      testTimeoutMs,
    );
  });
}

function describeOutOfRangeTargets(
  suiteName: string,
  newWorld: () => Promise<AttackWorld>,
  { testTimeoutMs }: AttackOptions,
): void {
  describe(`${suiteName}: a target place outside the order`, () => {
    const NOT_PLACES: readonly [string, (length: number) => unknown][] = [
      ["-1", () => -1],
      ["0", () => 0],
      ["n + 1", (length) => length + 1],
      ["n + 2", (length) => length + 2],
      ["a fraction", () => 1.5],
      ["NaN", () => Number.NaN],
      ["Infinity", () => Number.POSITIVE_INFINITY],
      ["the largest safe integer", () => Number.MAX_SAFE_INTEGER],
      ["a string of a valid place", () => "2"],
      ["null", () => null],
      ["undefined", () => undefined],
    ];

    it.each(NOT_PLACES)(
      "refuses %s as POSITION_NOT_IN_ORDER and writes nothing",
      async (_name, placeOf) => {
        await withWorld(newWorld, async (world) => {
          const staff = await world.aStaffMember();
          const ids = await aLibrary(world, [
            "published",
            "hidden",
            "published",
          ]);
          const seen = await liveOrder(world.store);
          const before = await snapshotOf(world);

          const failure = await failureOf(
            world.store.moveTo({
              session: staff.session,
              presetId: ids[0] ?? "",
              toPosition: placeOf(seen.length) as number,
              expectedOrder: seen,
            }),
          );

          expect(failure).toMatchObject({
            failure: "invalid-request",
            refusal: "POSITION_NOT_IN_ORDER",
          });
          await expectNothingWritten(world, before, [staff]);
        });
      },
      testTimeoutMs,
    );
  });
}

function describeStrayPositions(
  suiteName: string,
  newWorld: () => Promise<AttackWorld>,
  { testTimeoutMs, propertyRuns, largestPropertyLibrary }: AttackOptions,
): void {
  describe(`${suiteName}: stray positions`, () => {
    it.each([
      ["the largest integer less 3", POSTGRES_INTEGER_MAX - 3],
      ["the largest integer less 2", POSTGRES_INTEGER_MAX - 2],
      ["the largest integer less 1", POSTGRES_INTEGER_MAX - 1],
      ["the largest integer", POSTGRES_INTEGER_MAX],
    ])(
      "heals a stray position of %s by the next move: moved, and every live preset numbered 1..n",
      async (_name, strayPosition) => {
        await withWorld(newWorld, async (world) => {
          const staff = await world.aStaffMember();
          const ids = await aLibrary(world, ["published", "published"]);
          const stray = await world.aPreset({
            ageRank: 50,
            sortPosition: strayPosition,
          });
          const seen = await liveOrder(world.store);
          const mover = ids[1] ?? "";

          const result = await world.store.moveTo({
            session: staff.session,
            presetId: mover,
            toPosition: 1,
            expectedOrder: seen,
          });

          const expected = orderAfterTheMove(seen, mover, 1);
          expect(result).toEqual({ kind: "moved", order: expected });
          const stored = await world.storedPositions();
          expect(expected.map((id) => stored.get(id))).toEqual(
            expected.map((_id, index) => index + 1),
          );
          expect(stored.get(stray)).toBeLessThanOrEqual(seen.length);
          expect(await world.auditEventsOf(staff.accountId)).toHaveLength(1);
        });
      },
      testTimeoutMs,
    );

    interface SmallLibrary {
      readonly isHidden: readonly boolean[];
      readonly positions: readonly (number | null)[];
      readonly moverIndex: number;
      readonly targetIndex: number;
    }

    function anySmallLibrary(largest: number): fc.Arbitrary<SmallLibrary> {
      return fc.integer({ min: 2, max: largest }).chain((size) =>
        fc.record({
          isHidden: fc.array(fc.boolean(), {
            minLength: size,
            maxLength: size,
          }),
          positions: fc
            .array(
              fc.option(
                fc.oneof(
                  fc.integer({ min: 1, max: 2 * size }),
                  fc.constantFrom(
                    size + 1,
                    2 * size + 7,
                    1_000,
                    900_000,
                    POSTGRES_INTEGER_MAX - 1,
                    POSTGRES_INTEGER_MAX,
                  ),
                ),
                { nil: null },
              ),
              { minLength: size, maxLength: size },
            )
            .map(firstClaimsOnly),
          moverIndex: fc.integer({ min: 0, max: size - 1 }),
          targetIndex: fc.integer({ min: 0, max: size - 1 }),
        }),
      );
    }

    function firstClaimsOnly(
      wanted: readonly (number | null)[],
    ): (number | null)[] {
      const taken = new Set<number>();
      return wanted.map((position) => {
        if (position === null || taken.has(position)) return null;
        taken.add(position);
        return position;
      });
    }

    it(
      "gives exactly the order a move names, the audit row it owes and positions 1..n, over libraries whose positions are small, gapped, repeated-claimed or stray",
      async () => {
        await fc.assert(
          fc.asyncProperty(
            anySmallLibrary(largestPropertyLibrary),
            async (spec) => {
              await withWorld(newWorld, async (world) => {
                const staff = await world.aStaffMember();
                const ids: string[] = [];
                for (const [index, isHidden] of spec.isHidden.entries()) {
                  ids.push(
                    await world.aPreset({
                      ageRank: index,
                      status: isHidden ? "hidden" : "published",
                      sortPosition: spec.positions[index] ?? null,
                    }),
                  );
                }
                const before = await liveOrder(world.store);
                const mine = restrictedTo(before, ids);
                const mover = mine[spec.moverIndex] ?? "";
                const target = before.indexOf(mine[spec.targetIndex] ?? "") + 1;
                const positionsBefore = await world.storedPositions();

                const result = await world.store.moveTo({
                  session: staff.session,
                  presetId: mover,
                  toPosition: target,
                  expectedOrder: before,
                });

                const expected = orderAfterTheMove(before, mover, target);
                expect(await liveOrder(world.store)).toEqual(expected);
                if (result.kind === "unchanged") {
                  expect(await world.storedPositions()).toEqual(
                    positionsBefore,
                  );
                  expect(await world.auditEventsOf(staff.accountId)).toEqual(
                    [],
                  );
                } else {
                  expect(result).toEqual({ kind: "moved", order: expected });
                  const stored = await world.storedPositions();
                  expect(expected.map((id) => stored.get(id))).toEqual(
                    expected.map((_id, index) => index + 1),
                  );
                  expect(await world.auditEventsOf(staff.accountId)).toEqual([
                    {
                      action: "preset-moved",
                      designId: null,
                      detail: {
                        presetId: mover,
                        from: before.indexOf(mover) + 1,
                        to: target,
                      },
                    },
                  ]);
                }
              });
            },
          ),
          { numRuns: propertyRuns },
        );
      },
      testTimeoutMs * 4,
    );
  });
}

function describeDeadSessions(
  suiteName: string,
  newWorld: () => Promise<AttackWorld>,
  { testTimeoutMs }: AttackOptions,
): void {
  describe(`${suiteName}: a session that is not live`, () => {
    const KINDS: readonly DeadSessionKind[] = [
      "expired",
      "idle",
      "predates-a-password-change",
    ];

    it.each(KINDS)(
      "changes nothing and answers not-recorded, whatever the call would have done, when the session is %s",
      async (kind) => {
        await withWorld(newWorld, async (world) => {
          const dead = await world.aStaffMemberWhoseSessionIs(kind);
          const ids = await aLibrary(world, [
            "published",
            "hidden",
            "published",
          ]);
          const seen = await liveOrder(world.store);
          const before = await snapshotOf(world);
          const [first = "", second = ""] = ids;
          const calls: readonly [string, () => Promise<unknown>][] = [
            [
              "a hide that would change",
              () =>
                world.store.setVisibility({
                  session: dead.session,
                  presetId: first,
                  status: "hidden",
                }),
            ],
            [
              "a show that changes nothing",
              () =>
                world.store.setVisibility({
                  session: dead.session,
                  presetId: first,
                  status: "published",
                }),
            ],
            [
              "a show of a preset nobody has",
              () =>
                world.store.setVisibility({
                  session: dead.session,
                  presetId: UNKNOWN_PRESET_ID,
                  status: "published",
                }),
            ],
            [
              "a valid move",
              () =>
                world.store.moveTo({
                  session: dead.session,
                  presetId: first,
                  toPosition: seen.length,
                  expectedOrder: seen,
                }),
            ],
            [
              "a move to the place held",
              () =>
                world.store.moveTo({
                  session: dead.session,
                  presetId: second,
                  toPosition: seen.indexOf(second) + 1,
                  expectedOrder: seen,
                }),
            ],
            [
              "a move from an order that is stale",
              () =>
                world.store.moveTo({
                  session: dead.session,
                  presetId: first,
                  toPosition: 1,
                  expectedOrder: [...seen].reverse(),
                }),
            ],
          ];

          for (const [name, call] of calls) {
            const failure = await failureOf(call());
            expect(failure.failure, name).toBe<StaffPresetFailure>(
              "not-recorded",
            );
          }

          await expectNothingWritten(world, before, [dead]);
        });
      },
      testTimeoutMs,
    );

    it(
      "does not stop a live session beside it: the same calls change what they should",
      async () => {
        await withWorld(newWorld, async (world) => {
          await world.aStaffMemberWhoseSessionIs("expired");
          const live = await world.aStaffMember();
          const [first = ""] = await aLibrary(world, [
            "published",
            "published",
          ]);

          const result = await world.store.setVisibility({
            session: live.session,
            presetId: first,
            status: "hidden",
          });

          expect(result).toEqual({ kind: "changed" });
        });
      },
      testTimeoutMs,
    );
  });
}

type AuditRow = Pick<StoredAuditEvent, "action" | "detail">;

function describeRaces(
  suiteName: string,
  newWorld: () => Promise<AttackWorld>,
  options: AttackOptions,
): void {
  const { testTimeoutMs } = options;
  describe(`${suiteName}: concurrent writes`, () => {
    it(
      "lets exactly one of five moves from the same order succeed while others hide and show, and every hide and show lands",
      async () => {
        await withWorld(newWorld, async (world) => {
          const movers = await Promise.all(
            Array.from({ length: COMPETING_MOVERS }, () =>
              world.aStaffMember(),
            ),
          );
          const togglers = await Promise.all(
            Array.from({ length: 3 }, () => world.aStaffMember()),
          );
          const ids = await aLibrary(world, [
            "published",
            "published",
            "hidden",
            "published",
            "published",
            "hidden",
          ]);
          const untouchedBefore = await world.untouchedColumns();
          const everyone = [...movers, ...togglers];
          const rowsOf = async (member: StaffMember) =>
            (await world.auditEventsOf(member.accountId)).map(
              ({ action, detail }): AuditRow => ({ action, detail }),
            );

          for (let round = 0; round < CONCURRENT_ROUNDS; round += 1) {
            const seen = await liveOrder(world.store);
            const mine = restrictedTo(seen, ids);
            const firstOfMine = mine[0] ?? "";
            const target = seen.indexOf(firstOfMine) + 1;
            const statusesBefore = new Map(
              (await listing(world.store)).map(({ id, status }) => [
                id,
                status,
              ]),
            );
            const toggled = mine.slice(0, 3).map((id) => ({
              id,
              status: (statusesBefore.get(id) === "hidden"
                ? "published"
                : "hidden") as PresetStatus,
            }));
            const auditBefore = await Promise.all(everyone.map(rowsOf));
            let polled = 0;
            const polling = (async () => {
              for (let poll = 0; poll < POLLS_DURING_A_RACE; poll += 1) {
                const ordered = await liveOrder(world.anotherStore());
                expect([...ordered].sort()).toEqual([...seen].sort());
                polled += 1;
              }
            })();

            const moves = movers.map((member, index) =>
              world.anotherStore().moveTo({
                session: member.session,
                presetId: mine[index + 1] ?? "",
                toPosition: target,
                expectedOrder: seen,
              }),
            );
            const visibility = toggled.map(({ id, status }, index) =>
              world.anotherStore().setVisibility({
                session: memberAt(togglers, index).session,
                presetId: id,
                status,
              }),
            );
            const [moveResults, visibilityResults] = await Promise.all([
              Promise.all(moves),
              Promise.all(visibility),
              polling,
            ]);

            expect(polled).toBe(POLLS_DURING_A_RACE);
            expect(moveResults.map(({ kind }) => kind).sort()).toEqual(
              [
                "moved",
                ...Array.from(
                  { length: COMPETING_MOVERS - 1 },
                  () => "order-changed",
                ),
              ].sort(),
            );
            expect(visibilityResults).toEqual(
              toggled.map(() => ({ kind: "changed" })),
            );
            const winnerIndex = moveResults.findIndex(
              ({ kind }) => kind === "moved",
            );
            const winner = moveResults[winnerIndex];
            const winnerMover = mine[winnerIndex + 1] ?? "";
            expect(winner).toEqual({
              kind: "moved",
              order: orderAfterTheMove(seen, winnerMover, target),
            });
            expect(await liveOrder(world.store)).toEqual(
              orderAfterTheMove(seen, winnerMover, target),
            );
            const stored = await world.storedPositions();
            const after = await liveOrder(world.store);
            expect(after.map((id) => stored.get(id))).toEqual(
              after.map((_id, index) => index + 1),
            );
            for (const { id, status } of toggled) {
              expect(await world.statusOf(id)).toBe(status);
            }

            const auditAfter = await Promise.all(everyone.map(rowsOf));
            const newRows = auditAfter.map((rows, index) =>
              rows.slice((auditBefore[index] ?? []).length),
            );
            movers.forEach((_member, index) => {
              expect(newRows[index]).toEqual(
                index === winnerIndex
                  ? [
                      {
                        action: "preset-moved",
                        detail: {
                          presetId: winnerMover,
                          from: seen.indexOf(winnerMover) + 1,
                          to: target,
                        },
                      },
                    ]
                  : [],
              );
            });
            toggled.forEach(({ id, status }, index) => {
              expect(newRows[COMPETING_MOVERS + index]).toEqual([
                {
                  action:
                    status === "hidden" ? "preset-hidden" : "preset-shown",
                  detail: { presetId: id },
                },
              ]);
            });
          }
          expect(await world.untouchedColumns()).toEqual(untouchedBefore);
        });
      },
      testTimeoutMs * 4,
    );

    it(
      "writes one audit row per hide or show that changed something, and the changes alternate, however the toggles of one preset interleave",
      async () => {
        await fc.assert(
          fc.asyncProperty(
            fc.boolean(),
            fc.array(fc.boolean(), { minLength: 3, maxLength: 6 }),
            async (isHiddenAtFirst, wantsHidden) => {
              await withWorld(newWorld, async (world) => {
                const members = await Promise.all(
                  wantsHidden.map(() => world.aStaffMember()),
                );
                const presetId = await world.aPreset({
                  status: isHiddenAtFirst ? "hidden" : "published",
                });

                const results = await Promise.all(
                  wantsHidden.map((isWantedHidden, index) =>
                    world.anotherStore().setVisibility({
                      session: memberAt(members, index).session,
                      presetId,
                      status: isWantedHidden ? "hidden" : "published",
                    }),
                  ),
                );

                const changed = results.filter(
                  ({ kind }) => kind === "changed",
                );
                expect(
                  results.every(
                    ({ kind }) => kind === "changed" || kind === "unchanged",
                  ),
                ).toBe(true);
                const rows = (
                  await Promise.all(
                    members.map((member) =>
                      world.auditEventsOf(member.accountId),
                    ),
                  )
                ).flat();
                expect(rows).toHaveLength(changed.length);
                const hides = rows.filter(
                  ({ action }) => action === "preset-hidden",
                ).length;
                const shows = rows.length - hides;
                const netHides = hides - shows;
                expect(isHiddenAtFirst ? [0, -1] : [0, 1]).toContain(netHides);
                const initial = isHiddenAtFirst ? "hidden" : "published";
                const opposite = isHiddenAtFirst ? "published" : "hidden";
                expect(await world.statusOf(presetId)).toBe(
                  netHides === 0 ? initial : opposite,
                );
                if (new Set(wantsHidden).size === 1) {
                  const needsAChange = wantsHidden[0] !== isHiddenAtFirst;
                  expect(changed).toHaveLength(needsAChange ? 1 : 0);
                }
              });
            },
          ),
          { numRuns: options.propertyRuns },
        );
      },
      testTimeoutMs * 4,
    );
  });
}

type Command =
  | {
      readonly kind: "visibility";
      readonly presetIndex: number;
      readonly status: PresetStatus;
      readonly actorIndex: number;
    }
  | {
      readonly kind: "move";
      readonly moverIndex: number;
      readonly placeIndex: number;
      readonly isFromAStaleOrder: boolean;
      readonly actorIndex: number;
    }
  | { readonly kind: "refresh" };

interface SequenceSpec {
  readonly isHidden: readonly boolean[];
  readonly positions: readonly (number | null)[];
  readonly commands: readonly Command[];
}

const ACTORS = 2;

function anySequence(
  largestLibrary: number,
  longest: number,
): fc.Arbitrary<SequenceSpec> {
  return fc.integer({ min: 3, max: largestLibrary }).chain((size) => {
    const actor = fc.integer({ min: 0, max: ACTORS - 1 });
    const index = fc.integer({ min: 0, max: size - 1 });
    const command = fc.oneof(
      fc.record({
        kind: fc.constant("visibility" as const),
        presetIndex: index,
        status: fc.constantFrom<PresetStatus>("published", "hidden"),
        actorIndex: actor,
      }),
      fc.record({
        kind: fc.constant("move" as const),
        moverIndex: index,
        placeIndex: index,
        isFromAStaleOrder: fc.boolean(),
        actorIndex: actor,
      }),
      fc.record({ kind: fc.constant("refresh" as const) }),
    );
    return fc.record({
      isHidden: fc.array(fc.boolean(), { minLength: size, maxLength: size }),
      positions: fc
        .array(
          fc.option(fc.integer({ min: 1, max: 2 * size }), { nil: null }),
          { minLength: size, maxLength: size },
        )
        .map((wanted) => {
          const taken = new Set<number>();
          return wanted.map((position) => {
            if (position === null || taken.has(position)) return null;
            taken.add(position);
            return position;
          });
        }),
      commands: fc.array(command, { minLength: 1, maxLength: longest }),
    });
  });
}

function describeModelledSequences(
  suiteName: string,
  newWorld: () => Promise<AttackWorld>,
  options: AttackOptions,
): void {
  describe(`${suiteName}: any sequence of hides, shows and moves`, () => {
    it(
      "agrees at every step with a model of the order, the statuses and the audit rows, writes only status and position, and credits each row to the account that acted",
      async () => {
        await fc.assert(
          fc.asyncProperty(
            anySequence(
              options.largestPropertyLibrary,
              options.longestCommandSequence,
            ),
            async (spec) => {
              await withWorld(newWorld, async (world) => {
                await runModelledSequence(world, spec);
              });
            },
          ),
          { numRuns: options.propertyRuns },
        );
      },
      options.testTimeoutMs * 6,
    );
  });
}

async function runModelledSequence(
  world: AttackWorld,
  spec: SequenceSpec,
): Promise<void> {
  const members = await Promise.all(
    Array.from({ length: ACTORS }, () => world.aStaffMember()),
  );
  const ids: string[] = [];
  for (const [index, isHidden] of spec.isHidden.entries()) {
    ids.push(
      await world.aPreset({
        ageRank: index,
        status: isHidden ? "hidden" : "published",
        sortPosition: spec.positions[index] ?? null,
      }),
    );
  }
  const untouched = await world.untouchedColumns();
  let order = [...(await liveOrder(world.store))];
  let seen = order;
  const statuses = new Map(
    ids.map((id, index) => [
      id,
      (spec.isHidden[index] ? "hidden" : "published") as PresetStatus,
    ]),
  );
  const auditModel: AuditRow[][] = members.map(() => []);
  let hasMoved = false;

  for (const command of spec.commands) {
    if (command.kind === "refresh") {
      seen = [...order];
      continue;
    }
    const actor = memberAt(members, command.actorIndex);
    if (command.kind === "visibility") {
      const id = ids[command.presetIndex] ?? "";
      const result = await world.store.setVisibility({
        session: actor.session,
        presetId: id,
        status: command.status,
      });
      if (statuses.get(id) === command.status) {
        expect(result).toEqual({ kind: "unchanged" });
      } else {
        expect(result).toEqual({ kind: "changed" });
        statuses.set(id, command.status);
        auditModel[command.actorIndex]?.push({
          action:
            command.status === "hidden" ? "preset-hidden" : "preset-shown",
          detail: { presetId: id },
        });
      }
    } else {
      const mover =
        restrictedTo(order, ids)[command.moverIndex % ids.length] ?? "";
      const place = (command.placeIndex % order.length) + 1;
      const expectedOrder = command.isFromAStaleOrder ? seen : order;
      const result = await world.store.moveTo({
        session: actor.session,
        presetId: mover,
        toPosition: Math.min(place, expectedOrder.length),
        expectedOrder,
      });
      const toPosition = Math.min(place, expectedOrder.length);
      if (!sameOrder(expectedOrder, order)) {
        expect(result).toEqual({ kind: "order-changed" });
      } else {
        const next = orderAfterTheMove(order, mover, toPosition);
        if (sameOrder(next, order)) {
          expect(result).toEqual({ kind: "unchanged" });
        } else {
          expect(result).toEqual({ kind: "moved", order: next });
          auditModel[command.actorIndex]?.push({
            action: "preset-moved",
            detail: {
              presetId: mover,
              from: order.indexOf(mover) + 1,
              to: toPosition,
            },
          });
          order = [...next];
          hasMoved = true;
        }
      }
    }

    const listed = await listing(world.store);
    expect(listed.map(({ id }) => id)).toEqual(order);
    expect(listed.map(({ position }) => position)).toEqual(
      order.map((_id, index) => index + 1),
    );
    for (const row of listed) {
      if (statuses.has(row.id)) expect(row.status).toBe(statuses.get(row.id));
    }
    if (hasMoved) {
      const stored = await world.storedPositions();
      expect(order.map((id) => stored.get(id))).toEqual(
        order.map((_id, index) => index + 1),
      );
    }
    expect(await world.untouchedColumns()).toEqual(untouched);
    for (const [index, member] of members.entries()) {
      expect(
        (await world.auditEventsOf(member.accountId)).map(
          ({ action, detail, designId }) => ({ action, detail, designId }),
        ),
      ).toEqual(
        (auditModel[index] ?? []).map((row) => ({ ...row, designId: null })),
      );
    }
  }
}

function sameOrder(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((id, i) => id === right[i]);
}
