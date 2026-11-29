import { Client, neon } from "@neondatabase/serverless";
import { nanoid } from "nanoid";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { runMigrations } from "../src/migrate.js";
import { NeonPresetRepository } from "../src/neon-preset-repository.js";
import { NeonStaffPresetStore } from "../src/neon-staff-preset-store.js";
import {
  PRESET_IS_LIVE_SQL,
  deleteAndClearStatement,
  lockLivePresetsStatement,
  moveSettleStatement,
} from "../src/staff-preset-statements.js";
import type { StatementTag } from "../src/preset-statements.js";
import {
  StaffPresetStoreError,
  deletedEntryOf,
} from "../src/staff-preset-store.js";
import { forcedEventId } from "./support/forced-event-id.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { neighbourhoodOf } from "./support/preset-order-model.js";
import { rejectionOf } from "./support/rejection-of.js";
import {
  UNIQUE_VIOLATION,
  WALLS_OF,
  designInRoomOf,
} from "./support/staff-preset-fixtures.js";
import {
  LIVE_TEST_TIMEOUT_MS,
  liveIdsInTheDatabasesOrder,
  newLivePresetsWorld,
  positionsHeldBy,
  restorePositions,
  waitForBlockedWriters,
} from "./support/staff-preset-live-world.js";
import type { LivePresetsWorld } from "./support/staff-preset-live-world.js";
import { holdExclusiveTestSchemaLock } from "./support/test-schema-lock.js";

// Exclusive: a delete renumbers every live preset in the table, as a move does, and the races below assert the whole
// table's positions end 1..m.
holdExclusiveTestSchemaLock();

vi.mock("nanoid", async (importOriginal) =>
  (await import("./support/forced-event-id.js")).passingThrough(
    await importOriginal<typeof import("nanoid")>(),
  ),
);

const SUITE_NAME = "NeonStaffPresetStore, delete (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/** Untimed rounds of two writers from one order, to show no round deadlocks. */
const RACING_ROUNDS = 20;
const OVERLAPPED_ROUNDS = 3;
const PRESETS_PER_ROUND = 3;
const UNTIMED_EDIT_AND_HIDE_ROUNDS = 8;
/** A wall A no other test picks, so a listing for this room names only the presets this file made. */
const STEP_ONE_WALL_A_MM = 4313;
const STEP_ONE_LIST_LIMIT = 100;

/** A statement tag that numbers its placeholders, to send a statement of the module on a client of our own. */
const numberedTag: StatementTag<{
  readonly text: string;
  readonly values: readonly unknown[];
}> = (strings, ...values) => ({
  text: strings.reduce(
    (joined, part, index) => `${joined}$${String(index)}${part}`,
  ),
  values,
});

/**
 * Hard delete against the test database over the owner credential (the privilege test reads what the application role
 * holds). The store contract's delete cases run in `neon-staff-preset-store.live.test.ts`; this file holds what only a
 * database shows: Step 1's listing, a forced audit failure, writers pinned to overlap behind a lock, and races.
 */
describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  const sql = () => neon(liveTestDatabaseUrl);
  const store = () => new NeonStaffPresetStore(liveTestDatabaseUrl);
  const madeWorlds: LivePresetsWorld[] = [];
  let positionsBeforeTheFile = {
    ids: [] as string[],
    positions: [] as number[],
  };

  beforeAll(async () => {
    await runMigrations(liveTestDatabaseUrl);
    positionsBeforeTheFile = await positionsHeldBy(sql);
  }, LIVE_TEST_TIMEOUT_MS);

  afterEach(async () => {
    forcedEventId.next = undefined;
    for (const world of madeWorlds.splice(0)) await world.dispose();
  }, LIVE_TEST_TIMEOUT_MS);

  afterAll(async () => {
    await restorePositions(sql, positionsBeforeTheFile);
  }, LIVE_TEST_TIMEOUT_MS);

  function newWorld(): Promise<LivePresetsWorld> {
    const world = newLivePresetsWorld({
      sql,
      store,
      emailPrefix: "preset-delete",
    });
    madeWorlds.push(world);
    return Promise.resolve(world);
  }

  async function somePresets(world: LivePresetsWorld, count: number) {
    const ids: string[] = [];
    for (let index = 0; index < count; index += 1) {
      ids.push(await world.aPreset({ ageRank: index }));
    }
    return ids;
  }

  async function expectPositionsToBeTheWholeOrder(): Promise<void> {
    const order = await liveIdsInTheDatabasesOrder(sql);
    const stored = await sql()`
      select id, sort_position from presets where status in ('published','hidden')
    `;
    const positionOf = new Map(
      stored.map((row) => [
        row["id"] as string,
        row["sort_position"] as number,
      ]),
    );
    expect(order.map((id) => positionOf.get(id))).toEqual(
      order.map((_id, index) => index + 1),
    );
  }

  async function auditActionsOf(accountId: string, world: LivePresetsWorld) {
    return (await world.auditEventsOf(accountId)).map(({ action }) => action);
  }

  it(
    "rolls the delete and its renumbering back through the store when the audit row's id is taken: the row is still there, at its old position",
    async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const ids = await somePresets(world, PRESETS_PER_ROUND);
      const seen = await liveIdsInTheDatabasesOrder(sql);
      const takenId = nanoid();
      await sql()`
        insert into staff_audit_events (id, actor_account_id, action, detail)
        values (${takenId}, ${staff.accountId}, 'preset-shown', ${JSON.stringify({ presetId: ids[0] })}::jsonb)
      `;
      const positionsBefore = await world.storedPositions();
      forcedEventId.next = takenId;

      const failure = (await rejectionOf(
        world.store.deletePreset({
          session: staff.session,
          presetId: ids[1] ?? "",
          expectedOrder: seen,
        }),
      )) as StaffPresetStoreError;

      expect(failure).toBeInstanceOf(StaffPresetStoreError);
      expect(failure.failure).toBe("database");
      expect((failure.cause as { code?: unknown }).code).toBe(UNIQUE_VIOLATION);
      expect(await world.statusOf(ids[1] ?? "")).toBe("published");
      expect(await world.storedPositions()).toEqual(positionsBefore);
      expect(await auditActionsOf(staff.accountId, world)).toEqual([
        "preset-shown",
      ]);
    },
    LIVE_TEST_TIMEOUT_MS,
  );

  it(
    "names a readable preset in Step 1's listing for its room before the delete and no longer after, and serves its image only before",
    async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const [presetId = ""] = await somePresets(world, 1);
      await sql()`update presets set wall_a_mm = ${STEP_ONE_WALL_A_MM}::integer where id = ${presetId}`;
      expect(
        await world.store.replaceContent({
          session: staff.session,
          presetId,
          expectedRevision: 1,
          design: designInRoomOf("L", { aMm: STEP_ONE_WALL_A_MM }),
          thumbnail: Uint8Array.of(9, 8, 7, 6),
          thumbnailType: "image/webp",
        }),
      ).toEqual({ kind: "replaced", revision: 2 });
      const stepOne = new NeonPresetRepository(liveTestDatabaseUrl);
      const room = neighbourhoodOf(
        {
          shape: "L",
          walls: { aMm: STEP_ONE_WALL_A_MM, bMm: WALLS_OF.L.bMm ?? 0 },
        },
        0,
        STEP_ONE_LIST_LIMIT,
      );
      const listedIds = async () =>
        (await stepOne.listPublishedNear(room)).presets.map(({ id }) => id);
      expect(await listedIds()).toContain(presetId);
      expect((await stepOne.loadPublishedImage(presetId)).kind).toBe("found");

      await world.store.deletePreset({
        session: staff.session,
        presetId,
        expectedOrder: await liveIdsInTheDatabasesOrder(sql),
      });

      expect(await listedIds()).not.toContain(presetId);
      expect(await stepOne.loadPublishedImage(presetId)).toEqual({
        kind: "none",
      });
    },
    LIVE_TEST_TIMEOUT_MS,
  );

  it(
    "runs the three statements with nothing remaining: one row removed, nothing cleared or placed, one audit row, as a delete of the only preset sends them",
    async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const [presetId = ""] = await somePresets(world, 1);
      const eventId = nanoid();
      const session = staff.session;
      const probe = new Client(liveTestDatabaseUrl);
      await probe.connect();
      try {
        await probe.query("begin isolation level read committed");
        // Every other preset is removed inside this transaction, which is rolled back: only the target is left to see.
        await probe.query("delete from presets where id <> $1", [presetId]);
        const sent = [
          lockLivePresetsStatement(numberedTag),
          deleteAndClearStatement(numberedTag, {
            session,
            presetId,
            expectedOrder: [presetId],
            remaining: [],
            audit: { eventId, entry: deletedEntryOf(presetId, 1) },
          }),
          moveSettleStatement(numberedTag, {
            session,
            nextOrder: [],
            eventId,
          }),
        ];
        const replies = [];
        for (const { text, values } of sent) {
          replies.push(await probe.query(text, [...values]));
        }

        expect(replies[1]?.rows).toEqual([
          expect.objectContaining({
            is_current: true,
            is_present: true,
            deleted_count: 1,
            cleared_count: 0,
            audited_count: 1,
          }),
        ]);
        expect(replies[2]?.rows).toEqual([
          expect.objectContaining({ settled_count: 0 }),
        ]);
      } finally {
        await probe.query("rollback").catch(() => undefined);
        await probe.end();
      }
      expect(await world.statusOf(presetId)).toBe("published");
    },
    LIVE_TEST_TIMEOUT_MS,
  );

  describe("two writers from the same order", () => {
    interface Round {
      readonly world: LivePresetsWorld;
      readonly first: Awaited<ReturnType<LivePresetsWorld["aStaffMember"]>>;
      readonly second: Awaited<ReturnType<LivePresetsWorld["aStaffMember"]>>;
      readonly ids: readonly string[];
      readonly seen: readonly string[];
    }

    async function aRound(): Promise<Round> {
      const world = await newWorld();
      const ids = await somePresets(world, PRESETS_PER_ROUND);
      return {
        world,
        first: await world.aStaffMember(),
        second: await world.aStaffMember(),
        ids,
        seen: await liveIdsInTheDatabasesOrder(sql),
      };
    }

    /**
     * Runs the writers while both are provably queued: a second connection holds the lock on every live row, the
     * writers are started, the test waits until two sessions wait on a `for update`, and only then the lock is released.
     */
    async function overlapped<Result>(
      writers: readonly [() => Promise<Result>, () => Promise<Result>],
    ): Promise<Result[]> {
      const holder = new Client(liveTestDatabaseUrl);
      await holder.connect();
      try {
        await holder.query("begin isolation level read committed");
        await holder.query(
          `select id from presets where ${PRESET_IS_LIVE_SQL} order by id for update`,
        );
        const pending = writers.map((start) => start());
        await waitForBlockedWriters(sql, writers.length, "%for update%");
        await holder.query("commit");
        return await Promise.all(pending);
      } finally {
        await holder.end();
      }
    }

    it(
      "lets exactly one of two deletes of different presets, queued together behind a held lock, succeed and answers the other order-changed",
      async () => {
        for (let round = 0; round < OVERLAPPED_ROUNDS; round += 1) {
          const { world, first, second, ids, seen } = await aRound();

          const results = await overlapped([
            () =>
              world.store.deletePreset({
                session: first.session,
                presetId: ids[0] ?? "",
                expectedOrder: seen,
              }),
            () =>
              world.anotherStore().deletePreset({
                session: second.session,
                presetId: ids[1] ?? "",
                expectedOrder: seen,
              }),
          ]);

          expect(results.map(({ kind }) => kind).sort()).toEqual([
            "deleted",
            "order-changed",
          ]);
          await expectPositionsToBeTheWholeOrder();
        }
      },
      LIVE_TEST_TIMEOUT_MS,
    );

    it(
      "lets exactly one of two deletes of the same preset, queued together behind a held lock, succeed and answers the other preset-not-found",
      async () => {
        for (let round = 0; round < OVERLAPPED_ROUNDS; round += 1) {
          const { world, first, second, ids, seen } = await aRound();
          const request = (session: typeof first.session) => ({
            session,
            presetId: ids[0] ?? "",
            expectedOrder: seen,
          });

          const results = await overlapped([
            () => world.store.deletePreset(request(first.session)),
            () => world.anotherStore().deletePreset(request(second.session)),
          ]);

          expect(results.map(({ kind }) => kind).sort()).toEqual([
            "deleted",
            "preset-not-found",
          ]);
          await expectPositionsToBeTheWholeOrder();
        }
      },
      LIVE_TEST_TIMEOUT_MS,
    );

    it(
      "lets exactly one of a delete and a move, queued together behind a held lock, succeed and answers the other order-changed",
      async () => {
        for (let round = 0; round < OVERLAPPED_ROUNDS; round += 1) {
          const { world, first, second, ids, seen } = await aRound();

          const kinds: string[] = (
            await overlapped<{ readonly kind: string }>([
              () =>
                world.store.deletePreset({
                  session: first.session,
                  presetId: ids[0] ?? "",
                  expectedOrder: seen,
                }),
              () =>
                world.anotherStore().moveTo({
                  session: second.session,
                  presetId: ids[1] ?? "",
                  toPosition: 1,
                  expectedOrder: seen,
                }),
            ])
          )
            .map(({ kind }) => kind)
            .sort();

          expect(
            ["deleted", "moved"].filter((kind) => kinds.includes(kind)),
          ).toHaveLength(1);
          expect(kinds).toContain("order-changed");
          await expectPositionsToBeTheWholeOrder();
        }
      },
      LIVE_TEST_TIMEOUT_MS,
    );

    /** Holds an uncommitted delete of the target on a second connection while `write` starts and queues behind it. */
    async function behindAnUncommittedDelete<Result>(
      target: string,
      write: () => Promise<Result>,
    ): Promise<Result> {
      const holder = new Client(liveTestDatabaseUrl);
      await holder.connect();
      try {
        await holder.query("begin isolation level read committed");
        await holder.query("delete from presets where id = $1", [target]);
        const pending = write();
        await waitForBlockedWriters(sql, 1, "%update presets%");
        await holder.query("commit");
        return await pending;
      } finally {
        await holder.end();
      }
    }

    it(
      "answers unchanged to a hide queued behind a delete of the same preset, writes no audit row, and leaves the row gone",
      async () => {
        const { world, second, ids } = await aRound();
        const target = ids[0] ?? "";

        const hidden = await behindAnUncommittedDelete(target, () =>
          world.store.setVisibility({
            session: second.session,
            presetId: target,
            status: "hidden",
          }),
        );

        expect(hidden).toEqual({ kind: "unchanged" });
        expect(await world.statusOf(target)).toBeUndefined();
        expect(await auditActionsOf(second.accountId, world)).toEqual([]);
      },
      LIVE_TEST_TIMEOUT_MS,
    );

    it(
      "answers revision-changed to an edit queued behind a delete of the same preset, writes no audit row, and leaves the row gone",
      async () => {
        const { world, second, ids } = await aRound();
        const target = ids[0] ?? "";

        const edited = await behindAnUncommittedDelete(target, () =>
          world.store.replaceContent({
            session: second.session,
            presetId: target,
            expectedRevision: 1,
            design: designInRoomOf("L"),
            thumbnail: Uint8Array.of(9, 8, 7, 6),
            thumbnailType: "image/webp",
          }),
        );

        expect(edited).toEqual({ kind: "revision-changed" });
        expect(await world.statusOf(target)).toBeUndefined();
        expect(await auditActionsOf(second.accountId, world)).toEqual([]);
      },
      LIVE_TEST_TIMEOUT_MS,
    );

    it(
      "lets exactly one of two untimed deletes of different presets succeed and answers the other order-changed, over 20 rounds without a deadlock",
      async () => {
        for (let round = 0; round < RACING_ROUNDS; round += 1) {
          const { world, first, second, ids, seen } = await aRound();

          const results = await Promise.all([
            world.store.deletePreset({
              session: first.session,
              presetId: ids[0] ?? "",
              expectedOrder: seen,
            }),
            world.anotherStore().deletePreset({
              session: second.session,
              presetId: ids[1] ?? "",
              expectedOrder: seen,
            }),
          ]);

          expect(results.map(({ kind }) => kind).sort()).toEqual([
            "deleted",
            "order-changed",
          ]);
          await expectPositionsToBeTheWholeOrder();
          const rows = [
            ...(await auditActionsOf(first.accountId, world)),
            ...(await auditActionsOf(second.accountId, world)),
          ];
          expect(rows).toEqual(["preset-deleted"]);
        }
      },
      LIVE_TEST_TIMEOUT_MS,
    );

    it(
      "lets exactly one of two untimed deletes of the same preset succeed and answers the other preset-not-found, over 20 rounds",
      async () => {
        for (let round = 0; round < RACING_ROUNDS; round += 1) {
          const { world, first, second, ids, seen } = await aRound();

          const results = await Promise.all(
            [first, second].map((member, index) =>
              (index === 0 ? world.store : world.anotherStore()).deletePreset({
                session: member.session,
                presetId: ids[0] ?? "",
                expectedOrder: seen,
              }),
            ),
          );

          expect(results.map(({ kind }) => kind).sort()).toEqual([
            "deleted",
            "preset-not-found",
          ]);
          await expectPositionsToBeTheWholeOrder();
        }
      },
      LIVE_TEST_TIMEOUT_MS,
    );

    it(
      "lets exactly one of an untimed delete and move from the same order succeed and answers the other order-changed, over 20 rounds",
      async () => {
        for (let round = 0; round < RACING_ROUNDS; round += 1) {
          const { world, first, second, ids, seen } = await aRound();

          const results = await Promise.all([
            world.store.deletePreset({
              session: first.session,
              presetId: ids[0] ?? "",
              expectedOrder: seen,
            }),
            world.anotherStore().moveTo({
              session: second.session,
              presetId: ids[1] ?? "",
              toPosition: 1,
              expectedOrder: seen,
            }),
          ]);

          const kinds: string[] = results.map(({ kind }) => kind).sort();
          expect(
            ["deleted", "moved"].filter((kind) => kinds.includes(kind)),
          ).toHaveLength(1);
          expect(kinds).toContain("order-changed");
          await expectPositionsToBeTheWholeOrder();
        }
      },
      LIVE_TEST_TIMEOUT_MS,
    );

    // The untimed races below have three legitimate outcomes for the edit or the hide, by when it reaches the row: it
    // lands before the delete (and its audit row stays), it queues behind the delete and reads the pinned answer above,
    // or it starts after the delete and reads a missing preset. The pinned tests above prove the middle one.
    it(
      "has an untimed edit racing the delete land first, read a changed revision or read a missing preset, and writes no row that outlives the delete",
      async () => {
        for (let round = 0; round < UNTIMED_EDIT_AND_HIDE_ROUNDS; round += 1) {
          const { world, first, second, ids, seen } = await aRound();
          const target = ids[0] ?? "";

          const [deleted, edited] = await Promise.all([
            world.store.deletePreset({
              session: first.session,
              presetId: target,
              expectedOrder: seen,
            }),
            world.anotherStore().replaceContent({
              session: second.session,
              presetId: target,
              expectedRevision: 1,
              design: designInRoomOf("L"),
              thumbnail: Uint8Array.of(9, 8, 7, 6),
              thumbnailType: "image/webp",
            }),
          ]);

          expect(deleted.kind).toBe("deleted");
          expect([
            "replaced",
            "revision-changed",
            "preset-not-found",
          ]).toContain(edited.kind);
          expect(await world.statusOf(target)).toBeUndefined();
          expect(await auditActionsOf(first.accountId, world)).toEqual([
            "preset-deleted",
          ]);
          expect(await auditActionsOf(second.accountId, world)).toEqual(
            edited.kind === "replaced" ? ["preset-edited"] : [],
          );
          await expectPositionsToBeTheWholeOrder();
        }
      },
      LIVE_TEST_TIMEOUT_MS,
    );

    it(
      "has an untimed hide racing the delete land first, read unchanged or read a missing preset, and never bring the row back",
      async () => {
        for (let round = 0; round < UNTIMED_EDIT_AND_HIDE_ROUNDS; round += 1) {
          const { world, first, second, ids, seen } = await aRound();
          const target = ids[0] ?? "";

          const [deleted, hidden] = await Promise.all([
            world.store.deletePreset({
              session: first.session,
              presetId: target,
              expectedOrder: seen,
            }),
            world.anotherStore().setVisibility({
              session: second.session,
              presetId: target,
              status: "hidden",
            }),
          ]);

          expect(deleted.kind).toBe("deleted");
          expect(["changed", "unchanged", "preset-not-found"]).toContain(
            hidden.kind,
          );
          expect(await world.statusOf(target)).toBeUndefined();
          expect(await auditActionsOf(second.accountId, world)).toEqual(
            hidden.kind === "changed" ? ["preset-hidden"] : [],
          );
          await expectPositionsToBeTheWholeOrder();
        }
      },
      LIVE_TEST_TIMEOUT_MS,
    );
  });
});
