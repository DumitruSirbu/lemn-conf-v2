import { fc } from "@fast-check/vitest";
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
import type { NeonStaffPresetStore } from "../src/neon-staff-preset-store.js";
import {
  PRESET_IS_LIVE_SQL,
  lockLivePresetsStatement,
  moveSettleStatement,
  moveShiftStatement,
} from "../src/staff-preset-statements.js";
import {
  STAFF_PRESET_LIST_CEILING,
  StaffPresetStoreError,
} from "../src/staff-preset-store.js";
import { forcedEventId } from "./support/forced-event-id.js";
import { LEMNARIA_ORGANIZATION } from "./support/lemnaria-organization.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import {
  describeStaffPresetStoreAttacks,
  memberAt,
} from "./support/qa-m13-w1b-attack-contract.js";
import { rejectionOf } from "./support/rejection-of.js";
import {
  A_PNG_HEX,
  DIVISION_BY_ZERO,
  UNIQUE_VIOLATION,
} from "./support/staff-preset-fixtures.js";
import {
  LIVE_TEST_TIMEOUT_MS,
  aLibraryInTheDatabase,
  lemnariaStaffPresetStore,
  liveScope,
  liveIdsInTheDatabasesOrder,
  movedAudit,
  newLivePresetsWorld,
  positionsHeldBy,
  restorePositions,
  sqlstateOf,
  waitForBlockedWriters,
} from "./support/staff-preset-live-world.js";
import type { LivePresetsWorld } from "./support/staff-preset-live-world.js";
import { holdExclusiveTestSchemaLock } from "./support/test-schema-lock.js";

// Exclusive: a move renumbers every live preset in the table and the list answers every one of them.
holdExclusiveTestSchemaLock();

vi.mock("nanoid", async (importOriginal) =>
  (await import("./support/forced-event-id.js")).passingThrough(
    await importOriginal<typeof import("nanoid")>(),
  ),
);

const SUITE_NAME = "NeonStaffPresetStore, attacks (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

const BULK_ID_PREFIX = "BULKROW";
const COMPETING_MOVERS_BEHIND_A_LOCK = 4;

/**
 * The attack contract and the cases only a database shows, against the test database over the owner credential (what the
 * statements do with rows, not what the application role is granted).
 */
describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  const sql = () => neon(liveTestDatabaseUrl);
  const store = lemnariaStaffPresetStore;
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
    const world = newLivePresetsWorld({ sql, store, emailPrefix: "attacks" });
    madeWorlds.push(world);
    return Promise.resolve(world);
  }

  describeStaffPresetStoreAttacks("NeonStaffPresetStore, attacks", newWorld, {
    propertyRuns: 5,
    largestPropertyLibrary: 6,
    longestCommandSequence: 7,
    testTimeoutMs: LIVE_TEST_TIMEOUT_MS,
  });

  describe("what only the database can show: row versions, rollbacks and queues", () => {
    async function rowVersions(): Promise<Map<string, string>> {
      const rows = await sql().query(
        "select id, xmin::text as version from presets",
      );
      return new Map(
        rows.map((row) => [row["id"] as string, row["version"] as string]),
      );
    }

    async function everyAuditRowCount(): Promise<number> {
      const rows =
        await sql()`select count(*)::int as total from staff_audit_events`;
      return rows[0]?.["total"] as number;
    }

    const aLibraryOf = (world: LivePresetsWorld, size: number) =>
      aLibraryInTheDatabase(sql, world, size);
    const liveOrderNow = () => liveIdsInTheDatabasesOrder(sql);

    it(
      "writes no row version at all for a no-op show, a stale move, a move to the place held, a refused request and a dead session",
      async () => {
        const world = await newWorld();
        const { staff, ids, order } = await aLibraryOf(world, 3);
        const dead = await world.aStaffMemberWhoseSessionIs("idle");
        const [first = "", second = ""] = ids;
        const versionsBefore = await rowVersions();
        const auditBefore = await everyAuditRowCount();

        await world.store.setVisibility({
          session: staff.session,
          presetId: first,
          status: "published",
        });
        await world.store.moveTo({
          session: staff.session,
          presetId: first,
          toPosition: 2,
          expectedOrder: [...order].reverse(),
        });
        await world.store.moveTo({
          session: staff.session,
          presetId: second,
          toPosition: order.indexOf(second) + 1,
          expectedOrder: order,
        });
        await rejectionOf(
          world.store.moveTo({
            session: staff.session,
            presetId: first,
            toPosition: 99,
            expectedOrder: order,
          }),
        );
        await rejectionOf(
          world.store.setVisibility({
            session: dead.session,
            presetId: first,
            status: "hidden",
          }),
        );
        await rejectionOf(
          world.store.moveTo({
            session: dead.session,
            presetId: first,
            toPosition: 1,
            expectedOrder: order,
          }),
        );

        expect(await rowVersions()).toEqual(versionsBefore);
        expect(await everyAuditRowCount()).toBe(auditBefore);
      },
      LIVE_TEST_TIMEOUT_MS,
    );

    it(
      "rewrites the status of the one preset hidden and no other row, and every listed row for a move",
      async () => {
        const world = await newWorld();
        const { staff, ids, order } = await aLibraryOf(world, 3);
        const [first = "", second = "", third = ""] = ids;
        const beforeHide = await rowVersions();

        await world.store.setVisibility({
          session: staff.session,
          presetId: second,
          status: "hidden",
        });

        const afterHide = await rowVersions();
        expect(afterHide.get(second)).not.toBe(beforeHide.get(second));
        expect(afterHide.get(first)).toBe(beforeHide.get(first));
        expect(afterHide.get(third)).toBe(beforeHide.get(third));

        await world.store.moveTo({
          session: staff.session,
          presetId: first,
          toPosition: 1,
          expectedOrder: order,
        });

        const afterMove = await rowVersions();
        for (const id of ids) {
          expect(afterMove.get(id), id).not.toBe(afterHide.get(id));
        }
      },
      LIVE_TEST_TIMEOUT_MS,
    );

    it(
      "writes only status, sort_position and preset audit rows: accounts, sessions and every other preset column are as they were",
      async () => {
        const world = await newWorld();
        const { staff, ids, order } = await aLibraryOf(world, 4);
        const other = await world.aStaffMember();
        const rowsAround = async () =>
          JSON.stringify({
            accounts:
              await sql()`select to_jsonb(a)::text as row from accounts a where id = any(${world.accountIds}) order by id`,
            sessions:
              await sql()`select to_jsonb(s)::text as row from account_sessions s where account_id = any(${world.accountIds}) order by token_hash`,
            columns: [...(await world.untouchedColumns())],
          });
        const before = await rowsAround();

        await world.store.setVisibility({
          session: staff.session,
          presetId: ids[0] ?? "",
          status: "hidden",
        });
        await world.store.moveTo({
          session: other.session,
          presetId: ids[0] ?? "",
          toPosition: 1,
          expectedOrder: order,
        });
        await rejectionOf(
          world.store.moveTo({
            session: staff.session,
            presetId: ids[0] ?? "",
            toPosition: 0,
            expectedOrder: order,
          }),
        );

        expect(await rowsAround()).toBe(before);
        const written = (await sql()`
          select action, design_id, subject_account_id, actor_account_id from staff_audit_events
          where actor_account_id = any(${world.accountIds}) order by occurred_at, id
        `) as Record<string, unknown>[];
        expect(
          written.map((row) => [
            row["action"],
            row["design_id"],
            row["subject_account_id"],
            row["actor_account_id"],
          ]),
        ).toEqual([
          ["preset-hidden", null, null, staff.accountId],
          ["preset-moved", null, null, other.accountId],
        ]);
      },
      LIVE_TEST_TIMEOUT_MS,
    );

    describe("a session that stops being live inside the move's own transaction", () => {
      const STOPS: readonly [
        string,
        (hash: string, accountId: string) => string,
      ][] = [
        [
          "is revoked",
          () =>
            "update account_sessions set revoked_at = now() where token_hash = $1",
        ],
        [
          "passes its absolute expiry",
          () =>
            "update account_sessions set absolute_expires_at = now() - interval '1 second' where token_hash = $1",
        ],
        [
          "goes idle past the role's lifetime",
          () =>
            "update account_sessions set last_seen_at = now() - interval '13 hours' where token_hash = $1",
        ],
        [
          "predates a password change",
          () =>
            "update accounts set password_changed_at = now() + interval '1 minute' where id = (select account_id from account_sessions where token_hash = $1)",
        ],
      ];
      const PLACES: readonly [string, number][] = [
        ["before the lock statement", 0],
        ["between the lock and the first pass", 1],
        ["between the two passes", 2],
      ];

      it.each(
        STOPS.flatMap(([stop, update]) =>
          PLACES.map(([place, index]) => [stop, place, update, index] as const),
        ),
      )(
        "rolls everything back, audit row included, with 22012, when the session %s %s",
        async (_stop, _place, update, index) => {
          const world = await newWorld();
          const { staff, ids, order } = await aLibraryOf(world, 3);
          const mover = ids[0] ?? "";
          const next = [mover, ...order.filter((id) => id !== mover)];
          const eventId = nanoid();
          const connection = sql();
          const scope = await liveScope();
          const versionsBefore = await rowVersions();
          const positionsBefore = await world.storedPositions();
          const statements = [
            lockLivePresetsStatement(scope),
            moveShiftStatement(scope, {
              session: staff.session,
              expectedOrder: order,
              nextOrder: next,
              audit: movedAudit(eventId, mover, order.indexOf(mover) + 1, 1),
            }),
            moveSettleStatement(scope, {
              session: staff.session,
              nextOrder: next,
              eventId,
            }),
          ];
          const stopper = connection.query(
            update(staff.session.sessionTokenHash, staff.accountId),
            [staff.session.sessionTokenHash],
          );
          const withTheStop = [
            ...statements.slice(0, index),
            stopper,
            ...statements.slice(index),
          ];

          const code = await sqlstateOf(connection.transaction(withTheStop));

          expect(code).toBe(DIVISION_BY_ZERO);
          expect(await rowVersions()).toEqual(versionsBefore);
          expect(await world.storedPositions()).toEqual(positionsBefore);
          expect(await world.auditEventsOf(staff.accountId)).toEqual([]);
        },
        LIVE_TEST_TIMEOUT_MS,
      );
    });

    it(
      "leaves every position alone when the settling pass runs without the first pass's audit row",
      async () => {
        const world = await newWorld();
        const { staff, ids, order } = await aLibraryOf(world, 3);
        const next = [ids[0] ?? "", ...order.filter((id) => id !== ids[0])];
        const versionsBefore = await rowVersions();
        const connection = sql();
        const scope = await liveScope();

        const [reply] = (await connection.transaction([
          moveSettleStatement(scope, {
            session: staff.session,
            nextOrder: next,
            eventId: nanoid(),
          }),
        ])) as Record<string, unknown>[][];

        expect(reply?.[0]?.["settled_count"]).toBe(0);
        expect(await rowVersions()).toEqual(versionsBefore);
      },
      LIVE_TEST_TIMEOUT_MS,
    );

    it(
      "does not settle on an audit row another transaction wrote under the id the move minted: order-changed, no position moves",
      async () => {
        const world = await newWorld();
        const { staff, ids, order } = await aLibraryOf(world, 3);
        const plantedId = nanoid();
        await sql()`
          insert into staff_audit_events (organization_id, id, actor_account_id, action, detail)
          values (${LEMNARIA_ORGANIZATION}::bigint, ${plantedId}, ${staff.accountId}, 'preset-moved', ${JSON.stringify({ presetId: ids[0], from: 1, to: 1 })}::jsonb)
        `;
        forcedEventId.next = plantedId;
        const versionsBefore = await rowVersions();
        const positionsBefore = await world.storedPositions();

        const result = await world.store.moveTo({
          session: staff.session,
          presetId: ids[0] ?? "",
          toPosition: 1,
          expectedOrder: [...order].reverse(),
        });

        expect(result).toEqual({ kind: "order-changed" });
        expect(await rowVersions()).toEqual(versionsBefore);
        expect(await world.storedPositions()).toEqual(positionsBefore);
        expect(await world.auditEventsOf(staff.accountId)).toHaveLength(1);
      },
      LIVE_TEST_TIMEOUT_MS,
    );

    it(
      "rolls a hide back through the store when the audit row's id is taken, so the status never outlives its row",
      async () => {
        const world = await newWorld();
        const staff = await world.aStaffMember();
        const presetId = await world.aPreset();
        const takenId = nanoid();
        await sql()`
          insert into staff_audit_events (organization_id, id, actor_account_id, action, detail)
          values (${LEMNARIA_ORGANIZATION}::bigint, ${takenId}, ${staff.accountId}, 'preset-shown', ${JSON.stringify({ presetId })}::jsonb)
        `;
        forcedEventId.next = takenId;

        const failure = (await rejectionOf(
          world.store.setVisibility({
            session: staff.session,
            presetId,
            status: "hidden",
          }),
        )) as StaffPresetStoreError;

        expect(failure).toBeInstanceOf(StaffPresetStoreError);
        expect(failure.failure).toBe("database");
        expect((failure.cause as { code?: unknown }).code).toBe(
          UNIQUE_VIOLATION,
        );
        expect(await world.statusOf(presetId)).toBe("published");
        expect(await world.auditEventsOf(staff.accountId)).toHaveLength(1);
      },
      LIVE_TEST_TIMEOUT_MS,
    );

    it(
      "rolls a move back through the store, both passes, when the audit row's id is taken",
      async () => {
        const world = await newWorld();
        const { staff, ids, order } = await aLibraryOf(world, 3);
        const takenId = nanoid();
        await sql()`
          insert into staff_audit_events (organization_id, id, actor_account_id, action, detail)
          values (${LEMNARIA_ORGANIZATION}::bigint, ${takenId}, ${staff.accountId}, 'preset-shown', ${JSON.stringify({ presetId: ids[0] })}::jsonb)
        `;
        const versionsBefore = await rowVersions();
        const positionsBefore = await world.storedPositions();
        forcedEventId.next = takenId;

        const failure = (await rejectionOf(
          world.store.moveTo({
            session: staff.session,
            presetId: ids[0] ?? "",
            toPosition: 1,
            expectedOrder: order,
          }),
        )) as StaffPresetStoreError;

        expect(failure.failure).toBe("database");
        expect((failure.cause as { code?: unknown }).code).toBe(
          UNIQUE_VIOLATION,
        );
        expect(await rowVersions()).toEqual(versionsBefore);
        expect(await world.storedPositions()).toEqual(positionsBefore);
        expect(await world.auditEventsOf(staff.accountId)).toHaveLength(1);
      },
      LIVE_TEST_TIMEOUT_MS,
    );

    it(
      "moves from the order the list gives when presets tie on created_at and on having no position, so the move and the list break a tie the same way",
      async () => {
        const world = await newWorld();
        const staff = await world.aStaffMember();
        for (let index = 0; index < 6; index += 1) {
          await world.aPreset({
            ageRank: 7,
            status: index % 2 === 0 ? "hidden" : "published",
          });
        }
        const listed = await world.store.listLive();
        expect(listed.kind).toBe("listed");
        if (listed.kind !== "listed") return;
        const order = listed.presets.map(({ id }) => id);
        expect(order).toEqual(await liveOrderNow());
        const mover = order.at(-1) ?? "";

        const result = await world.store.moveTo({
          session: staff.session,
          presetId: mover,
          toPosition: 1,
          expectedOrder: order,
        });

        expect(result).toEqual({
          kind: "moved",
          order: [mover, ...order.slice(0, -1)],
        });
        expect(await liveOrderNow()).toEqual([mover, ...order.slice(0, -1)]);
      },
      LIVE_TEST_TIMEOUT_MS,
    );

    describe("the list's ceiling", () => {
      async function bulkPresets(
        world: LivePresetsWorld,
        count: number,
      ): Promise<string[]> {
        const ids = Array.from(
          { length: count },
          (_unused, index) =>
            `${BULK_ID_PREFIX}${String(index).padStart(21 - BULK_ID_PREFIX.length, "0")}`,
        );
        world.presetIds.push(...ids);
        await sql().query(
          `insert into presets (id, shape, wall_a_mm, wall_b_mm, wall_c_mm, height_mm, schema_version, design_document,
             thumbnail, thumbnail_type, status, sort_position, created_at, organization_id)
           select held.id, 'linear', 3200, null, null, 2600, 1, '{}'::jsonb, decode('${A_PNG_HEX}', 'hex'), 'image/png',
             'published', null, timestamptz '2026-02-01' + held.rank * interval '1 minute', $2::bigint
           from unnest($1::text[]) with ordinality as held(id, rank)`,
          [ids, LEMNARIA_ORGANIZATION],
        );
        return ids;
      }

      it(
        "answers listed at exactly 250 live presets and too-many at 251, moves a 250-long order, and refuses to move an order of 251",
        async () => {
          const world = await newWorld();
          const staff = await world.aStaffMember();
          const [{ total = 0 } = {}] =
            (await sql()`select count(*)::int as total from presets`) as {
              total?: number;
            }[];
          const ids = await bulkPresets(
            world,
            STAFF_PRESET_LIST_CEILING + 1 - total,
          );

          const tooMany = await world.store.listLive();
          expect(tooMany.kind).toBe("too-many");

          await sql()`delete from presets where id = ${ids.at(-1) ?? ""}`;
          const listed = await world.store.listLive();
          expect(listed.kind).toBe("listed");
          if (listed.kind !== "listed") return;
          expect(listed.presets).toHaveLength(STAFF_PRESET_LIST_CEILING);
          const order = listed.presets.map(({ id }) => id);
          expect(order).toEqual(await liveOrderNow());

          const mover = order.at(-1) ?? "";
          const moved = await world.store.moveTo({
            session: staff.session,
            presetId: mover,
            toPosition: 1,
            expectedOrder: order,
          });
          expect(moved).toEqual({
            kind: "moved",
            order: [mover, ...order.slice(0, -1)],
          });
          const stored = await world.storedPositions();
          expect(
            [mover, ...order.slice(0, -1)].map((id) => stored.get(id)),
          ).toEqual(order.map((_id, index) => index + 1));

          const refusal = (await rejectionOf(
            world.store.moveTo({
              session: staff.session,
              presetId: mover,
              toPosition: 1,
              expectedOrder: [...order, nanoid()],
            }),
          )) as StaffPresetStoreError;
          expect(refusal).toMatchObject({
            failure: "invalid-request",
            refusal: "ORDER_TOO_LONG",
          });
        },
        LIVE_TEST_TIMEOUT_MS,
      );
    });

    it(
      "lists in the database's own PRESET_ORDER_SQL order, ties on created_at and position included, whatever the library",
      async () => {
        await fc.assert(
          fc.asyncProperty(
            fc.array(
              fc.record({
                ageRank: fc.integer({ min: 0, max: 3 }),
                position: fc.option(fc.integer({ min: 1, max: 6 }), {
                  nil: null,
                }),
                isHidden: fc.boolean(),
              }),
              { minLength: 2, maxLength: 7 },
            ),
            async (specs) => {
              const world = await newWorld();
              const taken = new Set<number>();
              for (const spec of specs) {
                const position =
                  spec.position === null || taken.has(spec.position)
                    ? null
                    : spec.position;
                if (position !== null) taken.add(position);
                await world.aPreset({
                  ageRank: spec.ageRank,
                  status: spec.isHidden ? "hidden" : "published",
                  sortPosition: position,
                });
              }

              const listed = await world.store.listLive();

              expect(listed.kind).toBe("listed");
              if (listed.kind === "listed") {
                expect(listed.presets.map(({ id }) => id)).toEqual(
                  await liveOrderNow(),
                );
                expect(listed.presets.map(({ position }) => position)).toEqual(
                  listed.presets.map((_preset, index) => index + 1),
                );
              }
              await world.dispose();
              madeWorlds.splice(madeWorlds.indexOf(world), 1);
            },
          ),
          { numRuns: 5 },
        );
      },
      LIVE_TEST_TIMEOUT_MS,
    );

    it(
      "lets exactly one of four movers queued behind a held lock win, and lets a hide queued with them land",
      async () => {
        const world = await newWorld();
        const movers = await Promise.all(
          Array.from({ length: COMPETING_MOVERS_BEHIND_A_LOCK }, () =>
            world.aStaffMember(),
          ),
        );
        const hider = await world.aStaffMember();
        const ids: string[] = [];
        for (let index = 0; index < 5; index += 1) {
          ids.push(await world.aPreset({ ageRank: index }));
        }
        const order = await liveOrderNow();
        const holder = new Client(liveTestDatabaseUrl);
        await holder.connect();
        let results: Awaited<ReturnType<NeonStaffPresetStore["moveTo"]>>[] = [];
        let hide:
          | Awaited<ReturnType<NeonStaffPresetStore["setVisibility"]>>
          | undefined;
        try {
          await holder.query("begin isolation level read committed");
          await holder.query(
            `select id from presets where ${PRESET_IS_LIVE_SQL} order by id for update`,
          );
          const pendingMoves = movers.map((member, index) =>
            world.anotherStore().moveTo({
              session: member.session,
              presetId: order[index + 1] ?? "",
              toPosition: 1,
              expectedOrder: order,
            }),
          );
          const pendingHide = world.anotherStore().setVisibility({
            session: hider.session,
            presetId: order[0] ?? "",
            status: "hidden",
          });
          await waitForBlockedWriters(sql, COMPETING_MOVERS_BEHIND_A_LOCK + 1);
          await holder.query("rollback");
          results = await Promise.all(pendingMoves);
          hide = await pendingHide;
        } finally {
          await holder.end();
        }

        expect(results.map(({ kind }) => kind).sort()).toEqual([
          "moved",
          "order-changed",
          "order-changed",
          "order-changed",
        ]);
        expect(hide).toEqual({ kind: "changed" });
        const winnerIndex = results.findIndex(({ kind }) => kind === "moved");
        const winner = memberAt(movers, winnerIndex);
        expect(await world.auditEventsOf(winner.accountId)).toHaveLength(1);
        const stored = await world.storedPositions();
        const after = await liveOrderNow();
        expect(after.map((id) => stored.get(id))).toEqual(
          after.map((_id, index) => index + 1),
        );
        expect(await world.statusOf(order[0] ?? "")).toBe("hidden");
      },
      LIVE_TEST_TIMEOUT_MS,
    );
  });
});
