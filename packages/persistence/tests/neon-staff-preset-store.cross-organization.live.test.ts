import { Client } from "@neondatabase/serverless";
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
import { openScopedExecutor } from "../src/scoped-executor.js";
import { forcedEventId } from "./support/forced-event-id.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import {
  newNeonStaffPresetWorld,
  removeStaffSuiteRows,
  staffRowsLeftOver,
} from "./support/neon-staff-preset-world.js";
import type {
  NeonStaffWorld,
  StaffSuiteRows,
} from "./support/neon-staff-preset-world.js";
import { describeStaffPresetCrossOrganizationContract } from "./support/staff-preset-cross-organization-contract.js";
import type { CrossOrganizationWorld } from "./support/staff-preset-cross-organization-contract.js";
import { LIVE_TEST_TIMEOUT_MS } from "./support/staff-preset-live-world.js";
import { createTestOrganizations } from "./support/test-organizations.js";
import { holdExclusiveTestSchemaLock } from "./support/test-schema-lock.js";

// Exclusive: moves and deletes renumber an organization's positions 1..n, and the lock arm holds a row lock on every live
// preset of one organization, so no other file may write presets while this one runs.
holdExclusiveTestSchemaLock();

vi.mock("nanoid", async (importOriginal) =>
  (await import("./support/forced-event-id.js")).passingThrough(
    await importOriginal<typeof import("nanoid")>(),
  ),
);

const SUITE_NAME =
  "NeonStaffPresetStore, two organizations (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * M18 W6b-1 (staff), W6b-2, W6b-3, W6b-4 (record-from-kitchen and bind), W6b-6 and the Neon arm of W6b-11 on the test
 * database, over the **owner** credential: the privilege test reads what the application role is granted. Every row
 * names one of two organizations this file creates (ids from 3, never organization 2). Each case's world removes what
 * it made, and `afterAll` asserts no row of the staff tables is left before the organizations go: a row naming a removed
 * organization would fail `0051`'s foreign key.
 */
const SLUG_MARKER = "w6b-staff-presets-live-";
/** How long A's move may take while a second connection holds the lock on B's live rows. */
const MOVE_BOUND_MS = 20_000;
const LOCK_PROBE_TIMEOUT = "300ms";
const LOCK_NOT_AVAILABLE = "55P03";

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let rows: StaffSuiteRows;
  const newWorld = (): Promise<NeonStaffWorld> =>
    Promise.resolve(newNeonStaffPresetWorld(rows, rows.organizations.a));

  beforeAll(async () => {
    await runMigrations(liveTestDatabaseUrl);
    await removeStaffSuiteRows(liveTestDatabaseUrl, SLUG_MARKER);
    rows = {
      connectionUrl: liveTestDatabaseUrl,
      organizations: await createTestOrganizations(
        liveTestDatabaseUrl,
        SLUG_MARKER,
      ),
    };
  }, LIVE_TEST_TIMEOUT_MS);

  afterEach(() => {
    forcedEventId.next = undefined;
  });

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    const leftOver = await staffRowsLeftOver(rows);
    await removeStaffSuiteRows(rows.connectionUrl, SLUG_MARKER);
    expect(leftOver).toBe(0);
  }, LIVE_TEST_TIMEOUT_MS);

  describeStaffPresetCrossOrganizationContract(
    "NeonStaffPresetStore",
    newWorld,
    {
      testTimeoutMs: LIVE_TEST_TIMEOUT_MS,
    },
  );

  describe("the lock of a move", () => {
    async function withLockOnLiveRowsOf(
      world: CrossOrganizationWorld,
      run: (holder: Client) => Promise<void>,
    ): Promise<void> {
      const holder = new Client(liveTestDatabaseUrl);
      await holder.connect();
      try {
        await holder.query("begin isolation level read committed");
        await holder.query(
          `select id from presets
           where organization_id = $1::bigint and status in ('published','hidden') order by id for update`,
          [world.organizationId],
        );
        await run(holder);
      } finally {
        await holder.query("rollback").catch(() => undefined);
        await holder.end();
      }
    }

    async function lockIsHeld(world: CrossOrganizationWorld): Promise<boolean> {
      const probe = new Client(liveTestDatabaseUrl);
      await probe.connect();
      try {
        await probe.query("begin");
        await probe.query(`set local lock_timeout = '${LOCK_PROBE_TIMEOUT}'`);
        await probe.query(
          `select id from presets
           where organization_id = $1::bigint and status in ('published','hidden') for update`,
          [world.organizationId],
        );
        return false;
      } catch (failure) {
        return (failure as { code?: string }).code === LOCK_NOT_AVAILABLE;
      } finally {
        await probe.query("rollback").catch(() => undefined);
        await probe.end();
      }
    }

    it(
      "completes for one organization while a second connection holds the lock on every live row of the other, and answers moved",
      async () => {
        const worldA = await newWorld();
        const worldB = worldA.rival();
        try {
          const staff = await worldA.aStaffMember();
          const first = await worldA.aPreset({ ageRank: 1 });
          const second = await worldA.aPreset({ ageRank: 2 });
          const rivalIds = await worldB.plant(3);
          expect(rivalIds).toHaveLength(3);
          const seen = await worldA.store.listLive();
          if (seen.kind !== "listed") throw new Error("the list was too long");
          const order = seen.presets.map(({ id }) => id);
          expect([...order].sort()).toEqual([first, second].sort());

          await withLockOnLiveRowsOf(worldB, async () => {
            // The control: the other organization's rows are held, or this case proves nothing.
            expect(await lockIsHeld(worldB)).toBe(true);
            expect(await lockIsHeld(worldA)).toBe(false);
            const move = worldA.store.moveTo({
              session: staff.session,
              presetId: order[1] ?? "",
              toPosition: 1,
              expectedOrder: order,
            });
            const outcome = await Promise.race([
              move,
              new Promise<"waiting">((resolve) => {
                setTimeout(() => {
                  resolve("waiting");
                }, MOVE_BOUND_MS);
              }),
            ]);

            expect(outcome).not.toBe("waiting");
            expect(outcome).toMatchObject({ kind: "moved" });
          });
        } finally {
          await worldB.dispose();
          await worldA.dispose();
        }
      },
      LIVE_TEST_TIMEOUT_MS,
    );
  });

  describe("the isolation level of a scoped transaction", () => {
    async function levelUnder(
      isolation?: "ReadCommitted" | "RepeatableRead",
    ): Promise<unknown> {
      const executor = openScopedExecutor(
        rows.organizations.a,
        liveTestDatabaseUrl,
      );
      const [row] = await executor.queryOne(
        ({ sql }) =>
          sql`select current_setting('transaction_isolation') as level`,
        isolation === undefined ? undefined : { isolation },
      );
      return row?.["level"];
    }

    it(
      "reaches the batch: read committed asked for is read committed, and repeatable read asked for is repeatable read",
      async () => {
        expect(await levelUnder("ReadCommitted")).toBe("read committed");
        expect(await levelUnder("RepeatableRead")).toBe("repeatable read");
      },
      LIVE_TEST_TIMEOUT_MS,
    );
  });
});
