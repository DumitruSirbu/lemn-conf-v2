import { fc } from "@fast-check/vitest";
import { neon } from "@neondatabase/serverless";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { runMigrations } from "../src/migrate.js";
import { NeonPresetRepository } from "../src/neon-preset-repository.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { lemnariaPresetExecutor } from "./support/preset-library-live-library.js";
import {
  MAX_PRESETS,
  aPresetIn,
  anyHeldPresetOf,
  expectedListing,
  neighbourhoodOf,
  positionsGranted,
} from "./support/preset-order-model.js";
import type {
  HeldPresetSpec,
  ModelledPreset,
  Room,
} from "./support/preset-order-model.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: this file writes preset rows in a room and at positions only it uses, deletes them by id, asserts no
// whole-table figure and needs the schema intact.
holdSharedTestSchemaLock();

const SUITE_NAME = "NeonPresetRepository order (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * Step 1's listing against the test database: what the repository answers equals `PRESET_ORDER_SQL` applied by hand,
 * and the table carries the column and check `0031` describes and the per-organization index `0047` made and `0050` kept. The renumber, the column's boundaries, ties and
 * the restore recipe are in `neon-preset-order.adversarial.live.test.ts`. Run over the test database's owner
 * credential, which holds every privilege: what the application role may do is the privilege test's, read from the
 * catalog.
 *
 * The unique index covers one organization's rows of `presets` (`0050`), and these rows are organization 2's, so every position here is a small number plus a private base far
 * above anything a screen writes, and the room's walls are lengths no other test picks. Rows are deleted by the ids this
 * file made, after every case. `created_at` is set explicitly (the owner may), so the middle key of the order is
 * exercised and a tie on `id` does not decide.
 */
const PROPERTY_RUNS = 10;
/** Enough presets that several are unplaced and published, or `created_at` and `id` never decide anything. */
const MIN_PRESETS = 8;
const WIDEST_LIMIT = 12;
const TEST_TIMEOUT_MS = 180_000;
const PRIVATE_POSITION_BASE = 700_000_000;
const FIRST_CREATED_AT_MS = Date.UTC(2026, 0, 1);
const ONE_MINUTE_MS = 60_000;
const PRIVATE_ROOM: Room = {
  shape: "L",
  walls: { aMm: 4101, bMm: 4207 },
};

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  const sql = () => neon(liveTestDatabaseUrl);
  const repository = () => new NeonPresetRepository(lemnariaPresetExecutor());
  const madeIds: string[] = [];

  // The column of 0031 must exist: nothing else in a run of this file migrates the test database first.
  beforeAll(async () => {
    await runMigrations(liveTestDatabaseUrl);
  });

  afterEach(async () => {
    await deleteMade();
  });

  afterAll(async () => {
    await deleteMade();
  });

  async function deleteMade(): Promise<void> {
    await sql()`delete from presets where id = any(${madeIds})`;
    madeIds.length = 0;
  }

  async function recordPreset(ageRank: number): Promise<string> {
    const { id } = await repository().record(aPresetIn(PRIVATE_ROOM));
    madeIds.push(id);
    const createdAt = new Date(FIRST_CREATED_AT_MS + ageRank * ONE_MINUTE_MS);
    await sql()`update presets set created_at = ${createdAt.toISOString()}::timestamptz where id = ${id}`;
    return id;
  }

  async function recordedLibrary(
    specs: readonly HeldPresetSpec[],
  ): Promise<ModelledPreset[]> {
    const positions = positionsGranted(specs);
    const library: ModelledPreset[] = [];
    for (const [ageRank, spec] of specs.entries()) {
      const id = await recordPreset(ageRank);
      const position = positions[ageRank] ?? null;
      if (position !== null) {
        await sql()`update presets set sort_position = ${PRIVATE_POSITION_BASE + position}::integer where id = ${id}`;
      }
      if (spec.isHidden) {
        await sql()`update presets set status = 'hidden' where id = ${id}`;
      }
      library.push({
        id,
        room: spec.room,
        isPublished: !spec.isHidden,
        position,
        ageRank,
      });
    }
    return library;
  }

  it(
    "lists published presets in the order of PRESET_ORDER_SQL, limited last, for any placing and hiding in one room",
    async () => {
      // One room and at least `MIN_PRESETS`: spread over several rooms, or with few rows, the order rarely matters.
      // The window and the shapes are the fake repository's property.
      const rooms = fc.constant(PRIVATE_ROOM);
      await fc.assert(
        fc.asyncProperty(
          fc.array(anyHeldPresetOf(rooms), {
            minLength: MIN_PRESETS,
            maxLength: MAX_PRESETS,
          }),
          fc.integer({ min: 1, max: WIDEST_LIMIT }),
          async (heldPresets, limit) => {
            try {
              const library = await recordedLibrary(heldPresets);

              const { presets, unreadableCount } =
                await repository().listPublishedNear(
                  neighbourhoodOf(PRIVATE_ROOM, 0, limit),
                );

              expect(unreadableCount).toBe(0);
              expect(presets.map((preset) => preset.id)).toEqual(
                expectedListing(library, PRIVATE_ROOM, 0, limit),
              );
            } finally {
              await deleteMade();
            }
          },
        ),
        // A failure is reported as found: shrinking would repeat real database round trips past the test's time bound.
        { numRuns: PROPERTY_RUNS, endOnFailure: true },
      );
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "carries the nullable integer column and the positive check of 0031, and since 0050 the partial unique index per organization and no global one",
    async () => {
      const [column] = (await sql()`
        select exists (select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'presets' and column_name = 'sort_position'
          and data_type = 'integer' and is_nullable = 'YES') as found
      `) as { found: boolean }[];
      const [organizationIndex] = (await sql()`
        select exists (select 1 from pg_indexes
        where schemaname = 'public' and tablename = 'presets' and indexname = 'presets_organization_sort_position_unique'
          and indexdef like 'CREATE UNIQUE INDEX%'
          and indexdef like '%(organization_id, sort_position)%'
          and indexdef like '%WHERE (sort_position IS NOT NULL)') as found
      `) as { found: boolean }[];
      const [globalIndex] = (await sql()`
        select exists (select 1 from pg_indexes
        where schemaname = 'public' and tablename = 'presets' and indexname = 'presets_sort_position_unique') as found
      `) as { found: boolean }[];
      const [check] = (await sql()`
        select exists (select 1 from pg_constraint
        where conrelid = 'public.presets'::regclass and conname = 'presets_sort_position_is_positive') as found
      `) as { found: boolean }[];

      expect([
        column?.found,
        organizationIndex?.found,
        globalIndex?.found,
        check?.found,
      ]).toEqual([true, true, false, true]);
    },
    TEST_TIMEOUT_MS,
  );
});
