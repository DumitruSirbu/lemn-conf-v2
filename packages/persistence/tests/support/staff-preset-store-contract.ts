import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import type { PresetStatus } from "../../src/preset-repository.js";
import type { StaffActingSession } from "../../src/staff-kitchen-actions-store.js";
import {
  STAFF_PRESET_LIST_CEILING,
  StaffPresetStoreError,
  orderAfterMove,
} from "../../src/staff-preset-store.js";
import type {
  StaffPreset,
  StaffPresetFailure,
  StaffPresetStore,
  StaffPresetRefusal,
} from "../../src/staff-preset-store.js";
import { rejectionOf } from "./rejection-of.js";
import { designInRoomOf } from "./staff-preset-fixtures.js";
import type { WorkingCopyWorld } from "./staff-working-copy-contract.js";

export interface StaffMember {
  readonly accountId: string;
  readonly session: StaffActingSession;
}

export interface PresetSpec {
  readonly shape?: "linear" | "L" | "U";
  readonly status?: PresetStatus;
  /** Written the way a script around the store would. `null` (the default) is a preset never placed. */
  readonly sortPosition?: number | null;
  /** Oldest is 0: a larger rank is a later `created_at`. */
  readonly ageRank?: number;
  readonly typedName?: string;
}

export interface StoredAuditEvent {
  readonly action: string;
  readonly designId: string | null;
  readonly detail: unknown;
}

/** The content columns of a preset, as they are stored, read around the store. */
export interface StoredContent {
  readonly revision: number;
  /** `null` is SQL NULL: the name is generated. */
  readonly typedName: string | null;
  readonly thumbnailHex: string;
  readonly thumbnailType: string;
  /** The stored finish; `null` is SQL NULL, a preset with no finish in its name. */
  readonly finish: unknown;
  /** The shape of the room in the stored document, `null` for a row planted with no document. */
  readonly documentShape: string | null;
}

/**
 * What the contract needs of a store's surroundings. The fake and the live test database each build one, so the same
 * assertions run against both. Everything that reads a table reads it around the store. A world owns the presets and
 * accounts it makes: `dispose` removes them.
 */
export interface PresetsWorld {
  readonly store: StaffPresetStore;
  /** A second store over the same rows, so two calls can be in flight together. */
  anotherStore(): StaffPresetStore;
  aStaffMember(): Promise<StaffMember>;
  aStaffMemberWhoseSessionIsRevoked(): Promise<StaffMember>;
  revoke(member: StaffMember): Promise<void>;
  /** A preset in a room of its own, answering its id. */
  aPreset(spec?: PresetSpec): Promise<string>;
  /** Every live row's stored `sort_position`, by id. */
  storedPositions(): Promise<ReadonlyMap<string, number | null>>;
  statusOf(presetId: string): Promise<PresetStatus | undefined>;
  /** The preset's content columns as stored, or undefined when no row has the id. */
  contentOf(presetId: string): Promise<StoredContent | undefined>;
  /** The columns an update must never change (id, room, `created_at`), as one text to compare before and after. */
  roomAndIdentityOf(presetId: string): Promise<string | undefined>;
  /** Every audit row whose actor is the account, oldest first. */
  auditEventsOf(actorAccountId: string): Promise<readonly StoredAuditEvent[]>;
  dispose(): Promise<void>;
}

type ValidMove = Parameters<StaffPresetStore["moveTo"]>[0];

const OTHER_PRESET_ID = "Q".repeat(21);

export async function failureOf(
  pending: PromiseLike<unknown>,
): Promise<StaffPresetStoreError> {
  const failure = await rejectionOf(pending);
  expect(failure).toBeInstanceOf(StaffPresetStoreError);
  return failure as StaffPresetStoreError;
}

export async function withWorld<World extends PresetsWorld, Outcome>(
  newWorld: () => Promise<World>,
  run: (world: World) => Promise<Outcome>,
): Promise<Outcome> {
  const world = await newWorld();
  try {
    return await run(world);
  } finally {
    await world.dispose();
  }
}

async function listedPresets(
  store: StaffPresetStore,
): Promise<readonly StaffPreset[]> {
  const listing = await store.listLive();
  if (listing.kind !== "listed") throw new Error("the list was too long");
  return listing.presets;
}

export async function liveOrder(
  store: StaffPresetStore,
): Promise<readonly string[]> {
  return (await listedPresets(store)).map(({ id }) => id);
}

/** Of a full order, the ids of `mine`, in the order they stand. */
function restrictedTo(
  order: readonly string[],
  mine: readonly string[],
): string[] {
  return order.filter((id) => mine.includes(id));
}

export interface StaffPresetContractOptions {
  /** How many libraries the delete property tries. */
  readonly propertyRuns: number;
  readonly testTimeoutMs: number;
}

export function describeStaffPresetStoreContract(
  suiteName: string,
  newWorld: () => Promise<WorkingCopyWorld>,
  options: StaffPresetContractOptions,
): void {
  describeList(suiteName, newWorld);
  describeVisibility(suiteName, newWorld);
  describeMove(suiteName, newWorld);
  describeDelete(suiteName, newWorld, options);
  describeImage(suiteName, newWorld);
}

function describeList(
  suiteName: string,
  newWorld: () => Promise<PresetsWorld>,
): void {
  describe(`${suiteName}: listLive`, () => {
    it("lists published and hidden presets in PRESET_ORDER_SQL's order, placed ones first, the rest newest first", async () => {
      await withWorld(newWorld, async (world) => {
        const oldestUnplaced = await world.aPreset({ ageRank: 1 });
        const newestUnplaced = await world.aPreset({ ageRank: 5 });
        const secondPlaced = await world.aPreset({
          ageRank: 3,
          sortPosition: 900_002,
        });
        const firstPlaced = await world.aPreset({
          ageRank: 2,
          sortPosition: 900_001,
          status: "hidden",
        });
        const mine = [
          oldestUnplaced,
          newestUnplaced,
          secondPlaced,
          firstPlaced,
        ];

        const order = await liveOrder(world.store);

        expect(restrictedTo(order, mine)).toEqual([
          firstPlaced,
          secondPlaced,
          newestUnplaced,
          oldestUnplaced,
        ]);
      });
    });

    it("numbers the rows 1..n in the order listed, and names each row's status", async () => {
      await withWorld(newWorld, async (world) => {
        const published = await world.aPreset({ ageRank: 1 });
        const hidden = await world.aPreset({ ageRank: 2, status: "hidden" });

        const presets = await listedPresets(world.store);

        expect(presets.map(({ position }) => position)).toEqual(
          presets.map((_preset, index) => index + 1),
        );
        expect(presets.find(({ id }) => id === published)?.status).toBe(
          "published",
        );
        expect(presets.find(({ id }) => id === hidden)?.status).toBe("hidden");
      });
    });

    it("answers the room's walls the shape has and no key for a wall it lacks, and carries neither a document nor an image", async () => {
      await withWorld(newWorld, async (world) => {
        const linear = await world.aPreset({
          shape: "linear",
          typedName: "Straight run",
        });
        const stacked = await world.aPreset({ shape: "U" });

        const presets = await listedPresets(world.store);
        const linearRow = presets.find(({ id }) => id === linear);
        const stackedRow = presets.find(({ id }) => id === stacked);

        expect(linearRow?.walls).toEqual({ aMm: expect.any(Number) as number });
        expect(Object.keys(stackedRow?.walls ?? {}).sort()).toEqual([
          "aMm",
          "bMm",
          "cMm",
        ]);
        expect(linearRow?.typedName).toBe("Straight run");
        expect(stackedRow).not.toHaveProperty("typedName");
        expect(Object.keys(linearRow ?? {}).sort()).toEqual([
          "heightMm",
          "id",
          "position",
          "shape",
          "status",
          "thumbnailType",
          "typedName",
          "walls",
        ]);
      });
    });
  });
}

function describeVisibility(
  suiteName: string,
  newWorld: () => Promise<PresetsWorld>,
): void {
  describe(`${suiteName}: setVisibility`, () => {
    it("hides a published preset and writes one audit row, for the account of the session, naming the preset in its detail", async () => {
      await withWorld(newWorld, async (world) => {
        const staff = await world.aStaffMember();
        const bystander = await world.aStaffMember();
        const presetId = await world.aPreset({ sortPosition: 900_010 });

        const result = await world.store.setVisibility({
          session: staff.session,
          presetId,
          status: "hidden",
        });

        expect(result).toEqual({ kind: "changed" });
        expect(await world.statusOf(presetId)).toBe("hidden");
        expect(await world.auditEventsOf(staff.accountId)).toEqual([
          { action: "preset-hidden", designId: null, detail: { presetId } },
        ]);
        expect(await world.auditEventsOf(bystander.accountId)).toEqual([]);
      });
    });

    it("shows a hidden preset and writes a preset-shown row", async () => {
      await withWorld(newWorld, async (world) => {
        const staff = await world.aStaffMember();
        const presetId = await world.aPreset({ status: "hidden" });

        const result = await world.store.setVisibility({
          session: staff.session,
          presetId,
          status: "published",
        });

        expect(result).toEqual({ kind: "changed" });
        expect(await world.statusOf(presetId)).toBe("published");
        expect(await world.auditEventsOf(staff.accountId)).toEqual([
          { action: "preset-shown", designId: null, detail: { presetId } },
        ]);
      });
    });

    it("leaves the position alone: a hidden preset keeps its place in the order", async () => {
      await withWorld(newWorld, async (world) => {
        const staff = await world.aStaffMember();
        const presetId = await world.aPreset({ sortPosition: 900_011 });

        await world.store.setVisibility({
          session: staff.session,
          presetId,
          status: "hidden",
        });

        expect((await world.storedPositions()).get(presetId)).toBe(900_011);
      });
    });

    it.each<PresetStatus>(["published", "hidden"])(
      "writes nothing, and no audit row, for a preset that already is %s",
      async (status) => {
        await withWorld(newWorld, async (world) => {
          const staff = await world.aStaffMember();
          const presetId = await world.aPreset({ status });

          const result = await world.store.setVisibility({
            session: staff.session,
            presetId,
            status,
          });

          expect(result).toEqual({ kind: "unchanged" });
          expect(await world.statusOf(presetId)).toBe(status);
          expect(await world.auditEventsOf(staff.accountId)).toEqual([]);
        });
      },
    );

    it("answers preset-not-found, with no audit row, for an id no live preset has", async () => {
      await withWorld(newWorld, async (world) => {
        const staff = await world.aStaffMember();

        const result = await world.store.setVisibility({
          session: staff.session,
          presetId: OTHER_PRESET_ID,
          status: "hidden",
        });

        expect(result).toEqual({ kind: "preset-not-found" });
        expect(await world.auditEventsOf(staff.accountId)).toEqual([]);
      });
    });

    it("changes nothing and writes no row when the session was revoked after admission, whatever the call would have done", async () => {
      await withWorld(newWorld, async (world) => {
        const staff = await world.aStaffMemberWhoseSessionIsRevoked();
        const published = await world.aPreset();
        const alreadyHidden = await world.aPreset({ status: "hidden" });

        for (const presetId of [published, alreadyHidden, OTHER_PRESET_ID]) {
          const failure = await failureOf(
            world.store.setVisibility({
              session: staff.session,
              presetId,
              status: "hidden",
            }),
          );
          expect(failure.failure).toBe<StaffPresetFailure>("not-recorded");
        }

        expect(await world.statusOf(published)).toBe("published");
        expect(await world.auditEventsOf(staff.accountId)).toEqual([]);
      });
    });

    it("refuses a malformed id before any statement", async () => {
      await withWorld(newWorld, async (world) => {
        const staff = await world.aStaffMember();

        const failure = await failureOf(
          world.store.setVisibility({
            session: staff.session,
            presetId: "not-an-id",
            status: "hidden",
          }),
        );

        expect(failure).toMatchObject({
          failure: "invalid-request",
          refusal: "PRESET_ID_NOT_WELL_FORMED",
        });
      });
    });

    it("refuses a status outside published and hidden before any statement, and changes nothing", async () => {
      await withWorld(newWorld, async (world) => {
        const staff = await world.aStaffMember();
        const presetId = await world.aPreset();

        const failure = await failureOf(
          world.store.setVisibility({
            session: staff.session,
            presetId,
            status: "deleted" as PresetStatus,
          }),
        );

        expect(failure).toMatchObject({
          failure: "invalid-request",
          refusal: "STATUS_NOT_LISTED",
        });
        expect(await world.statusOf(presetId)).toBe("published");
        expect(await world.auditEventsOf(staff.accountId)).toEqual([]);
      });
    });
  });
}

interface Library {
  readonly staff: StaffMember;
  readonly ids: readonly string[];
}

async function aLibraryOfPlacedAndUnplaced(
  world: PresetsWorld,
  size: number,
): Promise<Library> {
  const staff = await world.aStaffMember();
  const ids: string[] = [];
  for (let index = 0; index < size; index += 1) {
    ids.push(
      await world.aPreset({
        ageRank: index,
        status: index % 3 === 1 ? "hidden" : "published",
        sortPosition: index % 2 === 0 ? 900_100 + (size - index) : null,
      }),
    );
  }
  return { staff, ids };
}

async function expectStoredPositionsToBeTheOrder(
  world: PresetsWorld,
): Promise<void> {
  const order = await liveOrder(world.store);
  const stored = await world.storedPositions();
  expect(order.map((id) => stored.get(id))).toEqual(
    order.map((_id, index) => index + 1),
  );
}

async function expectPositionsUnchanged(
  world: PresetsWorld,
  before: ReadonlyMap<string, number | null>,
): Promise<void> {
  const after = await world.storedPositions();
  for (const [id, position] of before) {
    expect(after.get(id), `the position of ${id}`).toBe(position);
  }
}

function describeMove(
  suiteName: string,
  newWorld: () => Promise<PresetsWorld>,
): void {
  describe(`${suiteName}: moveTo`, () => {
    it("puts the preset where it was asked, keeps the others in their relative order, and numbers every live preset 1..n", async () => {
      await withWorld(newWorld, async (world) => {
        const { staff, ids } = await aLibraryOfPlacedAndUnplaced(world, 5);
        const before = await liveOrder(world.store);
        const [mover = ""] = restrictedTo(before, ids).slice(-1);
        const target = before.indexOf(restrictedTo(before, ids)[0] ?? "") + 1;

        const result = await world.store.moveTo({
          session: staff.session,
          presetId: mover,
          toPosition: target,
          expectedOrder: before,
        });

        const expected = orderAfterMove(before, mover, target);
        expect(result).toEqual({ kind: "moved", order: expected });
        expect(await liveOrder(world.store)).toEqual(expected);
        await expectStoredPositionsToBeTheOrder(world);
      });
    });

    it("writes one preset-moved row with the place the preset left and the place it took, and no other row", async () => {
      await withWorld(newWorld, async (world) => {
        const { staff, ids } = await aLibraryOfPlacedAndUnplaced(world, 4);
        const before = await liveOrder(world.store);
        const [mover = ""] = restrictedTo(before, ids).slice(-1);

        await world.store.moveTo({
          session: staff.session,
          presetId: mover,
          toPosition: 1,
          expectedOrder: before,
        });

        expect(await world.auditEventsOf(staff.accountId)).toEqual([
          {
            action: "preset-moved",
            designId: null,
            detail: {
              presetId: mover,
              from: before.indexOf(mover) + 1,
              to: 1,
            },
          },
        ]);
      });
    });

    it("changes nothing, and writes no row, for a move to the place the preset already has", async () => {
      await withWorld(newWorld, async (world) => {
        const { staff, ids } = await aLibraryOfPlacedAndUnplaced(world, 3);
        const before = await liveOrder(world.store);
        const storedBefore = await world.storedPositions();
        const [mover = ""] = ids;

        const result = await world.store.moveTo({
          session: staff.session,
          presetId: mover,
          toPosition: before.indexOf(mover) + 1,
          expectedOrder: before,
        });

        expect(result).toEqual({ kind: "unchanged" });
        expect(await world.storedPositions()).toEqual(storedBefore);
        expect(await world.auditEventsOf(staff.accountId)).toEqual([]);
      });
    });

    it("changes nothing, audit table included, when the order the caller saw is no longer the live order", async () => {
      await withWorld(newWorld, async (world) => {
        const { staff, ids } = await aLibraryOfPlacedAndUnplaced(world, 4);
        const seen = await liveOrder(world.store);
        const [mover = ""] = ids;
        await world.aPreset({ ageRank: 99 });
        const storedBefore = await world.storedPositions();

        const result = await world.store.moveTo({
          session: staff.session,
          presetId: mover,
          toPosition: seen.length,
          expectedOrder: seen,
        });

        expect(result).toEqual({ kind: "order-changed" });
        await expectPositionsUnchanged(world, storedBefore);
        expect(await world.auditEventsOf(staff.accountId)).toEqual([]);
      });
    });

    it("answers order-changed for an order that differs only in two presets swapped", async () => {
      await withWorld(newWorld, async (world) => {
        const { staff, ids } = await aLibraryOfPlacedAndUnplaced(world, 3);
        const live = [...(await liveOrder(world.store))];
        const [first = "", second = ""] = live.slice(0, 2);
        const swapped = [second, first, ...live.slice(2)];
        const [mover = ""] = ids;

        const result = await world.store.moveTo({
          session: staff.session,
          presetId: mover,
          toPosition: 1,
          expectedOrder: swapped,
        });

        expect(result).toEqual({ kind: "order-changed" });
        expect(await world.auditEventsOf(staff.accountId)).toEqual([]);
      });
    });

    it("changes nothing and writes no row when the session was revoked after admission", async () => {
      await withWorld(newWorld, async (world) => {
        const { ids } = await aLibraryOfPlacedAndUnplaced(world, 3);
        const revoked = await world.aStaffMemberWhoseSessionIsRevoked();
        const before = await liveOrder(world.store);
        const storedBefore = await world.storedPositions();
        const [mover = ""] = ids;

        const failure = await failureOf(
          world.store.moveTo({
            session: revoked.session,
            presetId: mover,
            toPosition: 1,
            expectedOrder: before,
          }),
        );

        expect(failure.failure).toBe<StaffPresetFailure>("not-recorded");
        expect(await world.storedPositions()).toEqual(storedBefore);
        expect(await world.auditEventsOf(revoked.accountId)).toEqual([]);
      });
    });

    it("answers not-recorded, and not order-changed or unchanged, to a revoked session whose move is stale or changes nothing", async () => {
      await withWorld(newWorld, async (world) => {
        const { ids } = await aLibraryOfPlacedAndUnplaced(world, 3);
        const revoked = await world.aStaffMemberWhoseSessionIsRevoked();
        const seen = await liveOrder(world.store);
        const [mover = ""] = ids;
        const stale = [...seen].reverse();
        const storedBefore = await world.storedPositions();

        for (const expectedOrder of [stale, seen]) {
          const failure = await failureOf(
            world.store.moveTo({
              session: revoked.session,
              presetId: mover,
              toPosition: expectedOrder.indexOf(mover) + 1,
              expectedOrder,
            }),
          );
          expect(failure.failure).toBe<StaffPresetFailure>("not-recorded");
        }

        expect(await world.storedPositions()).toEqual(storedBefore);
        expect(await world.auditEventsOf(revoked.accountId)).toEqual([]);
      });
    });

    it("lets exactly one of two concurrent moves from the same order succeed, and writes one audit row", async () => {
      await withWorld(newWorld, async (world) => {
        const staff = await world.aStaffMember();
        const other = await world.aStaffMember();
        const ids = [
          await world.aPreset({ ageRank: 1 }),
          await world.aPreset({ ageRank: 2 }),
          await world.aPreset({ ageRank: 3 }),
        ];
        for (let round = 0; round < 3; round += 1) {
          const seen = await liveOrder(world.store);
          const [low = "", high = ""] = [
            restrictedTo(seen, ids)[0],
            restrictedTo(seen, ids)[2],
          ];

          const results = await Promise.all([
            world.store.moveTo({
              session: staff.session,
              presetId: low,
              toPosition: seen.indexOf(high) + 1,
              expectedOrder: seen,
            }),
            world.anotherStore().moveTo({
              session: other.session,
              presetId: high,
              toPosition: seen.indexOf(low) + 1,
              expectedOrder: seen,
            }),
          ]);

          expect(results.map(({ kind }) => kind).sort()).toEqual([
            "moved",
            "order-changed",
          ]);
          await expectStoredPositionsToBeTheOrder(world);
        }
        const rows = [
          ...(await world.auditEventsOf(staff.accountId)),
          ...(await world.auditEventsOf(other.accountId)),
        ];
        expect(rows.map(({ action }) => action)).toEqual([
          "preset-moved",
          "preset-moved",
          "preset-moved",
        ]);
      });
    });

    const REFUSED_MOVES: readonly [
      string,
      (request: ValidMove) => ValidMove,
      StaffPresetRefusal,
    ][] = [
      [
        "a preset that is not in the order",
        (request) => ({ ...request, presetId: OTHER_PRESET_ID }),
        "PRESET_NOT_IN_ORDER",
      ],
      [
        "an order with an id twice",
        (request) => ({
          ...request,
          expectedOrder: [...request.expectedOrder, request.presetId],
        }),
        "ORDER_NOT_WELL_FORMED",
      ],
      [
        "an order with a malformed id",
        (request) => ({
          ...request,
          expectedOrder: [...request.expectedOrder, "x"],
        }),
        "ORDER_NOT_WELL_FORMED",
      ],
      [
        "an order longer than the list holds",
        (request) => ({
          ...request,
          expectedOrder: Array.from(
            { length: STAFF_PRESET_LIST_CEILING + 1 },
            (_id, index) => index.toString().padStart(21, "0"),
          ),
        }),
        "ORDER_TOO_LONG",
      ],
    ];

    it.each(REFUSED_MOVES)(
      "refuses %s before any statement",
      async (_name, makeBad, refusal) => {
        await withWorld(newWorld, async (world) => {
          const { staff, ids } = await aLibraryOfPlacedAndUnplaced(world, 3);
          const order = await liveOrder(world.store);
          const request: ValidMove = {
            session: staff.session,
            presetId: ids[0] ?? "",
            toPosition: 1,
            expectedOrder: order,
          };

          const failure = await failureOf(world.store.moveTo(makeBad(request)));

          expect(failure).toMatchObject({
            failure: "invalid-request",
            refusal,
          });
          expect(await world.auditEventsOf(staff.accountId)).toEqual([]);
        });
      },
    );
  });
}

/** The most presets the delete property plants. */
const LARGEST_DELETED_FROM_LIBRARY = 30;
/** Far from the positions the other contracts plant, so a placed preset here collides with none. */
const DELETE_LIBRARY_PLACED_AT = 910_000;
const NO_SUCH_PRESET_ID = "G".repeat(21);

/** A library as a script would write it: which presets are hidden, and where each sits (`null`: never placed). */
interface DeleteLibrarySpec {
  readonly isHidden: readonly boolean[];
  readonly positions: readonly (number | null)[];
}

interface DeleteCase {
  readonly library: DeleteLibrarySpec;
  /** Which of the library's presets, in the order they stand, is deleted. */
  readonly targetIndex: number;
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

function anyDeleteCase(): fc.Arbitrary<DeleteCase> {
  return fc
    .integer({ min: 1, max: LARGEST_DELETED_FROM_LIBRARY })
    .chain((size) =>
      fc.record({
        library: fc.record({
          isHidden: fc.array(fc.boolean(), {
            minLength: size,
            maxLength: size,
          }),
          positions: fc
            .array(
              fc.option(fc.integer({ min: 1, max: 2 * size }), { nil: null }),
              { minLength: size, maxLength: size },
            )
            .map(firstClaimsOnly),
        }),
        targetIndex: fc.integer({ min: 0, max: size - 1 }),
      }),
    );
}

async function plantedDeleteLibrary(
  world: PresetsWorld,
  library: DeleteLibrarySpec,
): Promise<string[]> {
  const ids: string[] = [];
  for (const [index, isHidden] of library.isHidden.entries()) {
    const position = library.positions[index] ?? null;
    ids.push(
      await world.aPreset({
        ageRank: index,
        status: isHidden ? "hidden" : "published",
        sortPosition:
          position === null ? null : DELETE_LIBRARY_PLACED_AT + position,
      }),
    );
  }
  return ids;
}

function without<Value>(
  rows: ReadonlyMap<string, Value>,
  removedId: string,
): Map<string, Value> {
  return new Map([...rows].filter(([id]) => id !== removedId));
}

async function statusesListed(
  store: StaffPresetStore,
): Promise<ReadonlyMap<string, PresetStatus>> {
  return new Map(
    (await listedPresets(store)).map(({ id, status }) => [id, status]),
  );
}

interface TableState {
  readonly positions: ReadonlyMap<string, number | null>;
  /** Every column but `status` and `sort_position`, as text. */
  readonly columns: ReadonlyMap<string, string>;
  readonly statuses: ReadonlyMap<string, PresetStatus>;
}

async function tableStateOf(world: WorkingCopyWorld): Promise<TableState> {
  return {
    positions: await world.storedPositions(),
    columns: await world.untouchedColumns(),
    statuses: await statusesListed(world.store),
  };
}

async function expectTableUnchanged(
  world: WorkingCopyWorld,
  before: TableState,
  members: readonly StaffMember[],
): Promise<void> {
  expect(await tableStateOf(world)).toEqual(before);
  for (const member of members) {
    expect(await world.auditEventsOf(member.accountId)).toEqual([]);
  }
}

/** Deletes one preset of a planted library, and checks everything a delete promises about the rest. */
async function expectCleanDelete(
  world: WorkingCopyWorld,
  { library, targetIndex }: DeleteCase,
): Promise<void> {
  const staff = await world.aStaffMember();
  const ids = await plantedDeleteLibrary(world, library);
  const before = await liveOrder(world.store);
  const target = restrictedTo(before, ids)[targetIndex] ?? "";
  const stateBefore = await tableStateOf(world);

  const result = await world.store.deletePreset({
    session: staff.session,
    presetId: target,
    expectedOrder: before,
  });

  const remaining = before.filter((id) => id !== target);
  expect(result).toEqual({ kind: "deleted", order: remaining });
  expect(await liveOrder(world.store)).toEqual(remaining);
  const stored = await world.storedPositions();
  expect(stored.has(target)).toBe(false);
  expect(remaining.map((id) => stored.get(id))).toEqual(
    remaining.map((_id, index) => index + 1),
  );
  const stateAfter = await tableStateOf(world);
  expect(stateAfter.columns).toEqual(without(stateBefore.columns, target));
  expect(stateAfter.statuses).toEqual(without(stateBefore.statuses, target));
  expect(await world.auditEventsOf(staff.accountId)).toEqual([
    {
      action: "preset-deleted",
      designId: null,
      detail: { presetId: target, from: before.indexOf(target) + 1 },
    },
  ]);
}

function describeDelete(
  suiteName: string,
  newWorld: () => Promise<WorkingCopyWorld>,
  { propertyRuns, testTimeoutMs }: StaffPresetContractOptions,
): void {
  describe(`${suiteName}: deletePreset`, () => {
    describeCleanDeletes(newWorld, propertyRuns, testTimeoutMs);
    describeDeletesThatWriteNothing(newWorld, testTimeoutMs);
    describeDeleteAudit(newWorld, testTimeoutMs);
    describeAfterADelete(newWorld, testTimeoutMs);
  });
}

function describeCleanDeletes(
  newWorld: () => Promise<WorkingCopyWorld>,
  propertyRuns: number,
  testTimeoutMs: number,
): void {
  it(
    "removes the target alone and renumbers the rest 1..n-1, leaving their columns byte for byte, for any library of 1 to 30",
    async () => {
      await fc.assert(
        fc.asyncProperty(anyDeleteCase(), async (deleteCase) => {
          await withWorld(newWorld, (world) =>
            expectCleanDelete(world, deleteCase),
          );
        }),
        { numRuns: propertyRuns },
      );
    },
    testTimeoutMs * 4,
  );

  const NAMED_BOUNDARIES: readonly [string, DeleteCase][] = [
    [
      "the only preset",
      { library: { isHidden: [false], positions: [null] }, targetIndex: 0 },
    ],
    [
      "the first of several placed ones",
      {
        library: { isHidden: [false, true, false], positions: [1, 2, 3] },
        targetIndex: 0,
      },
    ],
    [
      "the last of several placed ones",
      {
        library: { isHidden: [false, true, false], positions: [1, 2, 3] },
        targetIndex: 2,
      },
    ],
    [
      "an unplaced preset among placed ones",
      {
        library: {
          isHidden: [false, false, true, false],
          positions: [1, null, 2, 3],
        },
        targetIndex: 3,
      },
    ],
    [
      "a hidden preset among published ones",
      {
        library: {
          isHidden: [false, true, false],
          positions: [null, null, null],
        },
        targetIndex: 1,
      },
    ],
  ];

  it.each(NAMED_BOUNDARIES)(
    "deletes %s and renumbers the rest",
    async (_name, deleteCase) => {
      await withWorld(newWorld, (world) =>
        expectCleanDelete(world, deleteCase),
      );
    },
    testTimeoutMs,
  );
}

const REFUSED_DELETES: readonly [
  string,
  (request: ValidDelete) => ValidDelete,
  StaffPresetRefusal,
][] = [
  [
    "a preset that is not in the order",
    (request) => ({ ...request, presetId: NO_SUCH_PRESET_ID }),
    "PRESET_NOT_IN_ORDER",
  ],
  [
    "an order with an id twice",
    (request) => ({
      ...request,
      expectedOrder: [...request.expectedOrder, request.presetId],
    }),
    "ORDER_NOT_WELL_FORMED",
  ],
  [
    "an order with a malformed id",
    (request) => ({
      ...request,
      expectedOrder: [...request.expectedOrder, "x"],
    }),
    "ORDER_NOT_WELL_FORMED",
  ],
  [
    "an order longer than the list holds",
    (request) => ({
      ...request,
      expectedOrder: Array.from(
        { length: STAFF_PRESET_LIST_CEILING + 1 },
        (_id, index) => index.toString().padStart(21, "0"),
      ),
    }),
    "ORDER_TOO_LONG",
  ],
  [
    "a malformed preset id",
    (request) => ({ ...request, presetId: "not-an-id" }),
    "PRESET_ID_NOT_WELL_FORMED",
  ],
];

type ValidDelete = Parameters<StaffPresetStore["deletePreset"]>[0];

/** What a delete answers when it deletes nothing, and the proof that it wrote nothing. */
function describeDeletesThatWriteNothing(
  newWorld: () => Promise<WorkingCopyWorld>,
  testTimeoutMs: number,
): void {
  it(
    "answers preset-not-found for an absent target, stale order or not, and writes nothing",
    async () => {
      await withWorld(newWorld, async (world) => {
        const { staff, ids } = await aLibraryOfPlacedAndUnplaced(world, 3);
        const seen = await liveOrder(world.store);
        const before = await tableStateOf(world);

        for (const expectedOrder of [
          [...seen, NO_SUCH_PRESET_ID],
          [NO_SUCH_PRESET_ID, ...ids],
        ]) {
          const result = await world.store.deletePreset({
            session: staff.session,
            presetId: NO_SUCH_PRESET_ID,
            expectedOrder,
          });
          expect(result).toEqual({ kind: "preset-not-found" });
        }

        await expectTableUnchanged(world, before, [staff]);
      });
    },
    testTimeoutMs,
  );

  const STALE_ORDERS: readonly [
    string,
    (seen: readonly string[], mine: readonly string[]) => readonly string[],
  ][] = [
    [
      "a permutation of the live order",
      (seen) => [seen[1] ?? "", seen[0] ?? "", ...seen.slice(2)],
    ],
    [
      "an order with an id the table does not hold",
      (seen) => [...seen, NO_SUCH_PRESET_ID],
    ],
    [
      "an order missing a live preset",
      (seen, mine) => seen.filter((id) => id !== mine[mine.length - 1]),
    ],
  ];

  it.each(STALE_ORDERS)(
    "answers order-changed for %s, and writes nothing",
    async (_name, staleOrderOf) => {
      await withWorld(newWorld, async (world) => {
        const { staff, ids } = await aLibraryOfPlacedAndUnplaced(world, 4);
        const seen = await liveOrder(world.store);
        const mine = restrictedTo(seen, ids);
        const target = mine[0] ?? "";
        const before = await tableStateOf(world);

        const result = await world.store.deletePreset({
          session: staff.session,
          presetId: target,
          expectedOrder: staleOrderOf(seen, mine),
        });

        expect(result).toEqual({ kind: "order-changed" });
        await expectTableUnchanged(world, before, [staff]);
      });
    },
    testTimeoutMs,
  );

  it(
    "answers order-changed when a preset was saved after the order was read, and writes nothing",
    async () => {
      await withWorld(newWorld, async (world) => {
        const { staff, ids } = await aLibraryOfPlacedAndUnplaced(world, 3);
        const seen = await liveOrder(world.store);
        await world.aPreset({ ageRank: 99 });
        const before = await tableStateOf(world);

        const result = await world.store.deletePreset({
          session: staff.session,
          presetId: ids[0] ?? "",
          expectedOrder: seen,
        });

        expect(result).toEqual({ kind: "order-changed" });
        expect(await tableStateOf(world)).toEqual(before);
        expect(await world.auditEventsOf(staff.accountId)).toEqual([]);
      });
    },
    testTimeoutMs,
  );

  it(
    "answers preset-not-found, and writes no second preset-deleted row, to a delete repeated after it landed",
    async () => {
      await withWorld(newWorld, async (world) => {
        const { staff, ids } = await aLibraryOfPlacedAndUnplaced(world, 3);
        const seen = await liveOrder(world.store);
        const request: ValidDelete = {
          session: staff.session,
          presetId: restrictedTo(seen, ids)[1] ?? "",
          expectedOrder: seen,
        };
        expect(await world.store.deletePreset(request)).toMatchObject({
          kind: "deleted",
        });
        const afterTheFirst = await tableStateOf(world);

        const repeated = await world.store.deletePreset(request);

        expect(repeated).toEqual({ kind: "preset-not-found" });
        expect(await tableStateOf(world)).toEqual(afterTheFirst);
        expect(await world.auditEventsOf(staff.accountId)).toHaveLength(1);
      });
    },
    testTimeoutMs,
  );

  it.each(REFUSED_DELETES)(
    "refuses %s before any statement",
    async (_name, makeBad, refusal) => {
      await withWorld(newWorld, async (world) => {
        const { staff, ids } = await aLibraryOfPlacedAndUnplaced(world, 3);
        const request: ValidDelete = {
          session: staff.session,
          presetId: ids[0] ?? "",
          expectedOrder: await liveOrder(world.store),
        };
        const before = await tableStateOf(world);

        const failure = await failureOf(
          world.store.deletePreset(makeBad(request)),
        );

        expect(failure).toMatchObject({ failure: "invalid-request", refusal });
        await expectTableUnchanged(world, before, [staff]);
      });
    },
    testTimeoutMs,
  );
}

/** One audit row, the live session's, and nothing for a revoked one. */
function describeDeleteAudit(
  newWorld: () => Promise<WorkingCopyWorld>,
  testTimeoutMs: number,
): void {
  it(
    "writes one preset-deleted row, naming the preset and its #n, for the session's account alone",
    async () => {
      await withWorld(newWorld, async (world) => {
        const { staff, ids } = await aLibraryOfPlacedAndUnplaced(world, 4);
        const bystander = await world.aStaffMember();
        const seen = await liveOrder(world.store);
        const target = restrictedTo(seen, ids)[2] ?? "";

        await world.store.deletePreset({
          session: staff.session,
          presetId: target,
          expectedOrder: seen,
        });

        expect(await world.auditEventsOf(staff.accountId)).toEqual([
          {
            action: "preset-deleted",
            designId: null,
            detail: { presetId: target, from: seen.indexOf(target) + 1 },
          },
        ]);
        expect(await world.auditEventsOf(bystander.accountId)).toEqual([]);
      });
    },
    testTimeoutMs,
  );

  it(
    "deletes nothing and writes no row for a revoked session, whatever the order and the preset",
    async () => {
      await withWorld(newWorld, async (world) => {
        const { ids } = await aLibraryOfPlacedAndUnplaced(world, 3);
        const revoked = await world.aStaffMemberWhoseSessionIsRevoked();
        const seen = await liveOrder(world.store);
        const target = restrictedTo(seen, ids)[0] ?? "";
        const before = await tableStateOf(world);

        for (const request of [
          { presetId: target, expectedOrder: seen },
          { presetId: target, expectedOrder: [...seen].reverse() },
          {
            presetId: NO_SUCH_PRESET_ID,
            expectedOrder: [...seen, NO_SUCH_PRESET_ID],
          },
        ]) {
          const failure = await failureOf(
            world.store.deletePreset({ session: revoked.session, ...request }),
          );
          expect(failure.failure).toBe<StaffPresetFailure>("not-recorded");
        }

        await expectTableUnchanged(world, before, [revoked]);
      });
    },
    testTimeoutMs,
  );
}

/** What the rest of the store answers once a preset is gone, and what a delete leaves behind. */
function describeAfterADelete(
  newWorld: () => Promise<WorkingCopyWorld>,
  testTimeoutMs: number,
): void {
  it(
    "leaves the preset to no read or write, and a working copy bound to it keeping its row and answering none",
    async () => {
      await withWorld(newWorld, async (world) => {
        const staff = await world.aStaffMember();
        const presetId = await world.aPreset({ sortPosition: 910_900 });
        const boundDesignId = world.aDesignId();
        expect(
          await world.store.bindWorkingCopy({
            session: staff.session,
            designId: boundDesignId,
            presetId,
          }),
        ).toEqual({ kind: "bound" });
        const bindingBefore = await world.bindingRowsOf(boundDesignId);
        const seen = await liveOrder(world.store);

        const result = await world.store.deletePreset({
          session: staff.session,
          presetId,
          expectedOrder: seen,
        });

        expect(result.kind).toBe("deleted");
        expect(await world.store.loadImage(presetId)).toEqual({ kind: "none" });
        expect(await world.store.loadLiveContent(presetId)).toEqual({
          kind: "none",
        });
        expect(
          await world.store.setVisibility({
            session: staff.session,
            presetId,
            status: "hidden",
          }),
        ).toEqual({ kind: "preset-not-found" });
        expect(
          await world.store.replaceContent({
            session: staff.session,
            presetId,
            expectedRevision: 1,
            design: designInRoomOf("L"),
            thumbnail: Uint8Array.of(9, 8, 7, 6),
            thumbnailType: "image/webp",
          }),
        ).toEqual({ kind: "preset-not-found" });
        expect(
          await world.store.bindWorkingCopy({
            session: staff.session,
            designId: world.aDesignId(),
            presetId,
          }),
        ).toEqual({ kind: "preset-not-found" });
        expect(await world.store.bindingOf(boundDesignId)).toEqual({
          kind: "none",
        });
        expect(await world.bindingRowsOf(boundDesignId)).toEqual(bindingBefore);
        expect(await world.statusOf(presetId)).toBeUndefined();
      });
    },
    testTimeoutMs,
  );

  it(
    "deletes no other preset's binding, and removes no audit row of an earlier change to the deleted preset",
    async () => {
      await withWorld(newWorld, async (world) => {
        const staff = await world.aStaffMember();
        const doomed = await world.aPreset({ ageRank: 1 });
        const kept = await world.aPreset({ ageRank: 2 });
        const keptDesignId = world.aDesignId();
        await world.store.bindWorkingCopy({
          session: staff.session,
          designId: keptDesignId,
          presetId: kept,
        });
        await world.store.setVisibility({
          session: staff.session,
          presetId: doomed,
          status: "hidden",
        });

        await world.store.deletePreset({
          session: staff.session,
          presetId: doomed,
          expectedOrder: await liveOrder(world.store),
        });

        expect(await world.store.bindingOf(keptDesignId)).toEqual({
          kind: "bound",
          presetId: kept,
        });
        expect(
          (await world.auditEventsOf(staff.accountId)).map(
            ({ action }) => action,
          ),
        ).toEqual(["preset-hidden", "preset-deleted"]);
      });
    },
    testTimeoutMs,
  );
}

function describeImage(
  suiteName: string,
  newWorld: () => Promise<PresetsWorld>,
): void {
  describe(`${suiteName}: loadImage`, () => {
    it("serves the image of a published and of a hidden preset", async () => {
      await withWorld(newWorld, async (world) => {
        const published = await world.aPreset();
        const hidden = await world.aPreset({ status: "hidden" });

        for (const presetId of [published, hidden]) {
          const lookup = await world.store.loadImage(presetId);
          expect(lookup).toMatchObject({
            kind: "found",
            type: "image/png",
          });
          if (lookup.kind === "found") {
            expect([...lookup.bytes]).toEqual([1, 2, 3]);
          }
        }
      });
    });

    it("answers none for an id no live preset has, and for a malformed one", async () => {
      await withWorld(newWorld, async (world) => {
        expect(await world.store.loadImage(OTHER_PRESET_ID)).toEqual({
          kind: "none",
        });
        expect(await world.store.loadImage("../etc/passwd")).toEqual({
          kind: "none",
        });
      });
    });
  });
}
