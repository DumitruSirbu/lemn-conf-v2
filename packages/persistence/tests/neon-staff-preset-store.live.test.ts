import { Client, neon } from "@neondatabase/serverless";
import { nanoid } from "nanoid";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { runMigrations } from "../src/migrate.js";
import {
  PRESET_IS_LIVE_SQL,
  lockLivePresetsStatement,
  moveSettleStatement,
  moveShiftStatement,
  recordFromKitchenStatement,
  setVisibilityStatement,
} from "../src/staff-preset-statements.js";
import { madeFromKitchenEntryOf } from "../src/staff-preset-store.js";
import { LEMNARIA_ORGANIZATION } from "./support/lemnaria-organization.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import {
  DIVISION_BY_ZERO,
  UNIQUE_VIOLATION,
  designInRoomOf,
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
import { describeReplaceContentContract } from "./support/staff-preset-content-contract.js";
import { describeKitchenPresetContract } from "./support/staff-kitchen-preset-contract.js";
import { describeStaffPresetStoreContract } from "./support/staff-preset-store-contract.js";
import { describeWorkingCopyContract } from "./support/staff-working-copy-contract.js";
import { holdExclusiveTestSchemaLock } from "./support/test-schema-lock.js";

// Exclusive: a move renumbers every live preset in the table, so no other file may write a preset while this one runs.
holdExclusiveTestSchemaLock();

const SUITE_NAME = "NeonStaffPresetStore (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * `NeonStaffPresetStore` against the test database, with the contract the fake also passes. The store runs over the test
 * database's **owner** credential, which holds every privilege: what this file proves is what the statements do with
 * rows, not what the application role is granted (the privilege test reads that from the catalog).
 */
describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  /** Opened per use: a skipped describe still runs this body. */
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
    for (const world of madeWorlds.splice(0)) await world.dispose();
  }, LIVE_TEST_TIMEOUT_MS);

  afterAll(async () => {
    await restorePositions(sql, positionsBeforeTheFile);
  }, LIVE_TEST_TIMEOUT_MS);

  function newWorld(): Promise<LivePresetsWorld> {
    const world = newLivePresetsWorld({
      sql,
      store,
      emailPrefix: "presets-live",
    });
    madeWorlds.push(world);
    return Promise.resolve(world);
  }

  describeStaffPresetStoreContract("NeonStaffPresetStore", newWorld, {
    propertyRuns: 4,
    testTimeoutMs: LIVE_TEST_TIMEOUT_MS,
  });

  // Needs `0032` on the test database: the suite's `beforeAll` applies every pending migration.
  describeReplaceContentContract("NeonStaffPresetStore", newWorld, {
    propertyRuns: 4,
    longestCommandSequence: 8,
    testTimeoutMs: LIVE_TEST_TIMEOUT_MS,
  });

  // Needs `0033` on the test database: the suite's `beforeAll` applies every pending migration.
  describeWorkingCopyContract("NeonStaffPresetStore", newWorld, {
    testTimeoutMs: LIVE_TEST_TIMEOUT_MS,
  });

  // Needs the library below its bound, or fills it: the contract adds the presets it needs and `dispose` removes them.
  describeKitchenPresetContract("NeonStaffPresetStore", newWorld, {
    testTimeoutMs: LIVE_TEST_TIMEOUT_MS,
  });

  describe("a preset made from a kitchen, under the owner's credential", () => {
    it(
      "rolls the preset back when its audit row cannot be written, so a published preset never outlives its row",
      async () => {
        const world = await newWorld();
        const staff = await world.aStaffMember();
        const designId = world.aDesignId();
        const presetId = nanoid();
        world.keepForCleanup(presetId);
        const takenEventId = nanoid();
        await sql()`
          insert into staff_audit_events (organization_id, id, actor_account_id, action, detail)
          values (${LEMNARIA_ORGANIZATION}::bigint, ${takenEventId}, ${staff.accountId}, 'preset-shown', ${JSON.stringify({ presetId })}::jsonb)
        `;
        const before = await world.statusOf(presetId);
        const connection = sql();
        const scope = await liveScope();

        const code = await sqlstateOf(
          connection.transaction([
            recordFromKitchenStatement(scope, {
              session: staff.session,
              presetId,
              preset: {
                shape: "L",
                walls: { aMm: 3560, bMm: 2920 },
                heightMm: 2600,
                design: designInRoomOf("L"),
                thumbnail: Uint8Array.of(1, 2, 3),
                thumbnailType: "image/png",
              },
              documentJson: JSON.stringify(designInRoomOf("L")),
              finishJson: null,
              kitchen: { designId, subjectAccountId: null },
              audit: {
                eventId: takenEventId,
                entry: madeFromKitchenEntryOf(presetId),
              },
            }),
          ]),
        );

        expect(before).toBeUndefined();
        expect(code).toBe(UNIQUE_VIOLATION);
        expect(await world.statusOf(presetId)).toBeUndefined();
        expect(await world.kitchenAuditRowsOf(designId)).toEqual([]);
      },
      LIVE_TEST_TIMEOUT_MS,
    );
  });

  describe("the working-copy table itself, under the owner's credential", () => {
    const CHECK_VIOLATION = "23514";
    const DESIGN_ID = nanoid();
    const PRESET_ID = nanoid();
    const ACCOUNT_ID = nanoid();

    afterEach(async () => {
      await sql()`delete from preset_working_copies where design_id = ${DESIGN_ID}`;
    }, LIVE_TEST_TIMEOUT_MS);

    const insertBinding = (columns: {
      designId: string;
      presetId: string;
      accountId: string;
    }) =>
      sql()`
        insert into preset_working_copies (organization_id, design_id, preset_id, created_by_account_id)
        values (${LEMNARIA_ORGANIZATION}::bigint, ${columns.designId}, ${columns.presetId}, ${columns.accountId})
      `;

    it(
      "refuses a second row for a design with the primary key, whatever the preset",
      async () => {
        await insertBinding({
          designId: DESIGN_ID,
          presetId: PRESET_ID,
          accountId: ACCOUNT_ID,
        });

        const code = await sqlstateOf(
          insertBinding({
            designId: DESIGN_ID,
            presetId: nanoid(),
            accountId: ACCOUNT_ID,
          }),
        );

        expect(code).toBe(UNIQUE_VIOLATION);
      },
      LIVE_TEST_TIMEOUT_MS,
    );

    it.each([
      ["design_id", { designId: "short" }],
      ["preset_id", { presetId: "not an id, with spaces" }],
      ["created_by_account_id", { accountId: `${nanoid()}\n` }],
    ])(
      "refuses %s that has not the shape of an id",
      async (_column, change) => {
        const code = await sqlstateOf(
          insertBinding({
            designId: DESIGN_ID,
            presetId: PRESET_ID,
            accountId: ACCOUNT_ID,
            ...change,
          }),
        );

        expect(code).toBe(CHECK_VIOLATION);
      },
      LIVE_TEST_TIMEOUT_MS,
    );

    it(
      "holds one foreign key, to the owning organization, so a binding is still accepted for a preset and a design that have no row",
      async () => {
        await insertBinding({
          designId: DESIGN_ID,
          presetId: PRESET_ID,
          accountId: ACCOUNT_ID,
        });

        const rows = await sql()`
          select count(*)::int as bindings from preset_working_copies where design_id = ${DESIGN_ID}
        `;
        const keys = await sql()`
          select conname, pg_get_constraintdef(oid) as definition from pg_constraint
          where conrelid = 'public.preset_working_copies'::regclass and contype = 'f'
        `;

        expect(rows[0]?.["bindings"]).toBe(1);
        expect(keys).toEqual([
          {
            conname: "preset_working_copies_organization_id_fkey",
            definition:
              "FOREIGN KEY (organization_id) REFERENCES organizations(id)",
          },
        ]);
      },
      LIVE_TEST_TIMEOUT_MS,
    );
  });

  describe("what only the database can show", () => {
    const aLibrary = (world: LivePresetsWorld, size: number) =>
      aLibraryInTheDatabase(sql, world, size);
    const liveOrderNow = () => liveIdsInTheDatabasesOrder(sql);

    it(
      "lists in the order the database gives for PRESET_ORDER_SQL, which is the order Step 1 reads",
      async () => {
        const world = await newWorld();
        const staff = await world.aStaffMember();
        await world.aPreset({ ageRank: 1, sortPosition: 900_050 });
        const unplaced = await world.aPreset({ ageRank: 2 });
        await world.aPreset({ ageRank: 3, status: "hidden" });
        const moved = await world.store.moveTo({
          session: staff.session,
          presetId: unplaced,
          toPosition: 1,
          expectedOrder: await liveOrderNow(),
        });
        expect(moved.kind).toBe("moved");

        const listed = await world.store.listLive();

        expect(listed.kind).toBe("listed");
        if (listed.kind === "listed") {
          expect(listed.presets.map(({ id }) => id)).toEqual(
            await liveOrderNow(),
          );
        }
      },
      LIVE_TEST_TIMEOUT_MS,
    );

    it(
      "rolls the status change back when its audit row cannot be written, so a hide never outlives its row",
      async () => {
        const world = await newWorld();
        const staff = await world.aStaffMember();
        const presetId = await world.aPreset();
        const takenEventId = nanoid();
        await sql()`
          insert into staff_audit_events (organization_id, id, actor_account_id, action, detail)
          values (${LEMNARIA_ORGANIZATION}::bigint, ${takenEventId}, ${staff.accountId}, 'preset-shown', ${JSON.stringify({ presetId })}::jsonb)
        `;
        const connection = sql();
        const scope = await liveScope();

        const code = await sqlstateOf(
          connection.transaction([
            setVisibilityStatement(scope, {
              session: staff.session,
              presetId,
              status: "hidden",
              audit: {
                eventId: takenEventId,
                entry: { action: "preset-hidden", detail: { presetId } },
              },
            }),
          ]),
        );

        expect(code).toBe(UNIQUE_VIOLATION);
        expect(await world.statusOf(presetId)).toBe("published");
        expect(await world.auditEventsOf(staff.accountId)).toHaveLength(1);
      },
      LIVE_TEST_TIMEOUT_MS,
    );

    it(
      "rolls a move back, positions and audit table, when its audit row cannot be written",
      async () => {
        const world = await newWorld();
        const { staff, ids, order } = await aLibrary(world, 3);
        const [mover = ""] = ids;
        const next = [mover, ...order.filter((id) => id !== mover)];
        expect(next).not.toEqual(order);
        const takenEventId = nanoid();
        await sql()`
          insert into staff_audit_events (organization_id, id, actor_account_id, action, detail)
          values (${LEMNARIA_ORGANIZATION}::bigint, ${takenEventId}, ${staff.accountId}, 'preset-shown', ${JSON.stringify({ presetId: mover })}::jsonb)
        `;
        const positionsBefore = await world.storedPositions();
        const connection = sql();
        const scope = await liveScope();

        const code = await sqlstateOf(
          connection.transaction([
            lockLivePresetsStatement(scope),
            moveShiftStatement(scope, {
              session: staff.session,
              expectedOrder: order,
              nextOrder: next,
              audit: movedAudit(
                takenEventId,
                mover,
                order.indexOf(mover) + 1,
                1,
              ),
            }),
            moveSettleStatement(scope, {
              session: staff.session,
              nextOrder: next,
              eventId: takenEventId,
            }),
          ]),
        );

        expect(code).toBe(UNIQUE_VIOLATION);
        expect(await world.storedPositions()).toEqual(positionsBefore);
        expect(await world.auditEventsOf(staff.accountId)).toHaveLength(1);
      },
      LIVE_TEST_TIMEOUT_MS,
    );

    it(
      "rolls the first pass and its audit row back when the session is revoked between the passes",
      async () => {
        const world = await newWorld();
        const { staff, ids, order } = await aLibrary(world, 3);
        const [mover = ""] = ids;
        const next = [mover, ...order.filter((id) => id !== mover)];
        expect(next).not.toEqual(order);
        const eventId = nanoid();
        const positionsBefore = await world.storedPositions();
        const connection = sql();
        const scope = await liveScope();

        const code = await sqlstateOf(
          connection.transaction([
            lockLivePresetsStatement(scope),
            moveShiftStatement(scope, {
              session: staff.session,
              expectedOrder: order,
              nextOrder: next,
              audit: movedAudit(eventId, mover, order.indexOf(mover) + 1, 1),
            }),
            connection`update account_sessions set revoked_at = now() where token_hash = ${staff.session.sessionTokenHash}`,
            moveSettleStatement(scope, {
              session: staff.session,
              nextOrder: next,
              eventId,
            }),
          ]),
        );

        expect(code).toBe(DIVISION_BY_ZERO);
        expect(await world.storedPositions()).toEqual(positionsBefore);
        expect(await world.auditEventsOf(staff.accountId)).toEqual([]);
      },
      LIVE_TEST_TIMEOUT_MS,
    );

    it(
      "raises 22012 from each writing statement when no live session stands behind it, and changes nothing",
      async () => {
        const world = await newWorld();
        const { ids, order } = await aLibrary(world, 2);
        const revoked = await world.aStaffMemberWhoseSessionIsRevoked();
        const [first = "", second = ""] = ids;
        const connection = sql();
        const scope = await liveScope();
        const positionsBefore = await world.storedPositions();

        const visibility = await sqlstateOf(
          connection.transaction([
            setVisibilityStatement(scope, {
              session: revoked.session,
              presetId: first,
              status: "hidden",
              audit: {
                eventId: nanoid(),
                entry: { action: "preset-hidden", detail: { presetId: first } },
              },
            }),
          ]),
        );
        const swapped = [
          second,
          first,
          ...order.filter((id) => id !== first && id !== second),
        ];
        const shift = await sqlstateOf(
          connection.transaction([
            moveShiftStatement(scope, {
              session: revoked.session,
              expectedOrder: order,
              nextOrder: swapped,
              audit: movedAudit(nanoid(), first, 1, 2),
            }),
          ]),
        );

        expect([visibility, shift]).toEqual([
          DIVISION_BY_ZERO,
          DIVISION_BY_ZERO,
        ]);
        expect(await world.statusOf(first)).toBe("published");
        expect(await world.storedPositions()).toEqual(positionsBefore);
      },
      LIVE_TEST_TIMEOUT_MS,
    );

    it(
      "waits for a mover that holds the lock, then compares against the order that mover committed and writes nothing",
      async () => {
        const world = await newWorld();
        const { staff, ids, order } = await aLibrary(world, 3);
        const [first = "", middle = ""] = ids;
        const holder = new Client(liveTestDatabaseUrl);
        await holder.connect();
        try {
          await holder.query("begin isolation level read committed");
          await holder.query(
            `select id from presets where ${PRESET_IS_LIVE_SQL} order by id for update`,
          );
          const waiting = world.store.moveTo({
            session: staff.session,
            presetId: middle,
            toPosition: 1,
            expectedOrder: order,
          });
          void waiting.catch(() => undefined);
          await waitForBlockedWriters(sql, 1, "%for update%");
          const committedOrder = [first, ...order.filter((id) => id !== first)];
          await holder.query(
            `update presets
             set sort_position = (select coalesce(max(sort_position), 0) from presets) + 1000 + array_position($1::text[], id)
             where id = any($1::text[])`,
            [committedOrder],
          );
          await holder.query(
            "update presets set sort_position = array_position($1::text[], id) where id = any($1::text[])",
            [committedOrder],
          );
          await holder.query("commit");

          expect(await waiting).toEqual({ kind: "order-changed" });
        } finally {
          await holder.end();
        }
        expect(await liveOrderNow()).toEqual([
          first,
          ...order.filter((id) => id !== first),
        ]);
        expect(await world.auditEventsOf(staff.accountId)).toEqual([]);
      },
      LIVE_TEST_TIMEOUT_MS,
    );
  });
});
