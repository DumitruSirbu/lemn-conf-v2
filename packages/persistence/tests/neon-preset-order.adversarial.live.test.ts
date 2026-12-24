import { readFileSync } from "node:fs";

import { fc } from "@fast-check/vitest";
import { CURRENT_SCHEMA_VERSION } from "@lemnaria/configurator-domain";
import { Client, neon } from "@neondatabase/serverless";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { runMigrations } from "../src/migrate.js";
import { readMigrationFiles } from "../src/migration-files.js";
import { NeonPresetRepository } from "../src/neon-preset-repository.js";
import { createNeonPresetRowSource } from "../src/preset-row-source.js";
import type { PresetBackupRow } from "../src/preset-row-source.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { LEMNARIA_ORGANIZATION } from "./support/lemnaria-organization.js";
import { lemnariaPresetExecutor } from "./support/preset-library-live-library.js";
import { aPresetIn, neighbourhoodOf } from "./support/preset-order-model.js";
import type { Room } from "./support/preset-order-model.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: this file writes preset rows in a room and at positions only it uses, deletes them by id, asserts no
// whole-table figure and needs the schema intact.
holdSharedTestSchemaLock();

const SUITE_NAME =
  "NeonPresetRepository order, adversarial (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * Step 1's order and the `sort_position` column against the test database, beyond what `neon-preset-order.live.test.ts`
 * holds: a tie on `created_at` (which neither the fake nor the hand-written model can express), the limit taken after
 * every filter at once, an unreadable row occupying a slot of the limit, a renumber over any permutation, the column's
 * own boundaries, the migration run a second time, and the restore recipe of `design-db-restore.md` executed as
 * written. Run over the owner credential, so what the application role may do is the privilege test's.
 *
 * Every position is a private base plus a small number, the room's walls are lengths no other file picks, and rows are
 * deleted by the ids this file made after every case.
 */
const TEST_TIMEOUT_MS = 180_000;
const PRIVATE_POSITION_BASE = 710_000_000;
const RENUMBER_OFFSET = 1000;
const MAX_RENUMBERED_PRESETS = 8;
const STEP_ONE_LIMIT = 8;
const WIDE_LIMIT = 12;
const POSTGRES_INTEGER_MAX = 2_147_483_647;
const POSTGRES_INTEGER_MIN = -2_147_483_648;
const FIRST_CREATED_AT_MS = Date.UTC(2026, 2, 1);
const ONE_MINUTE_MS = 60_000;
const PAGE_SIZE = 500;
const UNIQUE_VIOLATION = "23505";
const CHECK_VIOLATION = "23514";
const OUT_OF_RANGE = "22003";
const PRIVATE_ROOM: Room = {
  shape: "L",
  walls: { aMm: 4411, bMm: 4517 },
};
const OTHER_WALL_MM = 4623;
const RESTORE_RUNBOOK = readFileSync(
  new URL("../../../docs/runbooks/design-db-restore.md", import.meta.url),
  "utf8",
);

interface DriverFailure {
  readonly code?: string;
  readonly constraint?: string;
}

interface ComparableRow {
  readonly id: string;
  readonly status: string;
  readonly sort_position: number | null;
  readonly created_at: string;
  readonly md5_of_thumbnail: string;
}

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  const sql = () => neon(liveTestDatabaseUrl);
  const repository = () => new NeonPresetRepository(lemnariaPresetExecutor());
  const madeIds: string[] = [];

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

  async function failureOf(
    run: () => Promise<unknown>,
  ): Promise<DriverFailure> {
    try {
      await run();
    } catch (failure) {
      return failure as DriverFailure;
    }
    throw new Error("the statement was expected to be refused and was not");
  }

  async function recordPreset(ageRank: number): Promise<string> {
    const { id } = await repository().record(aPresetIn(PRIVATE_ROOM));
    madeIds.push(id);
    const createdAt = new Date(FIRST_CREATED_AT_MS + ageRank * ONE_MINUTE_MS);
    await sql()`update presets set created_at = ${createdAt.toISOString()}::timestamptz where id = ${id}`;
    return id;
  }

  async function recordPresets(count: number): Promise<string[]> {
    const ids: string[] = [];
    for (let ageRank = 0; ageRank < count; ageRank += 1) {
      ids.push(await recordPreset(ageRank));
    }
    return ids;
  }

  async function setPosition(id: string, offset: number | null) {
    const position = offset === null ? null : PRIVATE_POSITION_BASE + offset;
    await sql()`update presets set sort_position = ${position}::integer where id = ${id}`;
  }

  async function setRawPosition(id: string, position: number) {
    await sql()`update presets set sort_position = ${position}::integer where id = ${id}`;
  }

  async function listedIds(limit: number): Promise<string[]> {
    const { presets } = await repository().listPublishedNear(
      neighbourhoodOf(PRIVATE_ROOM, 0, limit),
    );
    return presets.map((preset) => preset.id);
  }

  async function idsInDatabaseOrder(ids: readonly string[]): Promise<string[]> {
    const rows = (await sql()`
      select id from presets where id = any(${ids}) order by id
    `) as { id: string }[];
    return rows.map((row) => row.id);
  }

  describe("ties and the order's keys", () => {
    it(
      "breaks a tie on created_at by id, after the placed ones, the same on every read",
      async () => {
        const ids = await recordPresets(15);
        const sameTime = new Date(FIRST_CREATED_AT_MS).toISOString();
        await sql()`update presets set created_at = ${sameTime}::timestamptz where id = any(${ids})`;
        const [firstPlaced = "", secondPlaced = "", ...unplaced] = ids;
        await setPosition(firstPlaced, 2);
        await setPosition(secondPlaced, 1);

        const reads = [
          await listedIds(WIDE_LIMIT),
          await listedIds(WIDE_LIMIT),
          await listedIds(WIDE_LIMIT),
        ];

        const expected = [
          secondPlaced,
          firstPlaced,
          ...(await idsInDatabaseOrder(unplaced)),
        ].slice(0, WIDE_LIMIT);
        expect(reads[0]).toEqual(expected);
        expect(reads[1]).toEqual(reads[0]);
        expect(reads[2]).toEqual(reads[0]);
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "puts a placed preset first however old it is, and never reads a hidden placed preset",
      async () => {
        const [oldest = "", middle, newest = ""] = await recordPresets(3);
        await setPosition(oldest, 5);
        await setPosition(newest, 9);
        await sql()`update presets set status = 'hidden' where id = ${newest}`;

        expect(await listedIds(STEP_ONE_LIMIT)).toEqual([oldest, middle]);
      },
      TEST_TIMEOUT_MS,
    );
  });

  describe("the limit comes after the order and every filter", () => {
    it(
      "takes the first eight of what remains once hidden, out-of-window and newer-schema rows are gone",
      async () => {
        const ids = await recordPresets(15);
        const placedCount = 14;
        for (const [index, id] of ids.slice(0, placedCount).entries()) {
          await setPosition(id, index + 1);
        }
        const hidden = ids.slice(0, 2);
        const outOfWindow = ids[2] ?? "";
        const newerSchema = ids.slice(3, 5);
        await sql()`update presets set status = 'hidden' where id = any(${hidden})`;
        await sql()`update presets set wall_a_mm = ${OTHER_WALL_MM}::integer where id = ${outOfWindow}`;
        await sql()`update presets set schema_version = ${CURRENT_SCHEMA_VERSION + 1}::integer where id = any(${newerSchema})`;
        const survivingPlaced = ids.slice(5, placedCount);
        const unplacedNewest = ids[14] ?? "";

        expect(await listedIds(STEP_ONE_LIMIT)).toEqual(
          survivingPlaced.slice(0, STEP_ONE_LIMIT),
        );
        expect(await listedIds(WIDE_LIMIT)).toEqual([
          ...survivingPlaced,
          unplacedNewest,
        ]);
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "counts a placed row this build cannot read against the limit, and reports it unreadable",
      async () => {
        const ids = await recordPresets(10);
        for (const [index, id] of ids.entries())
          await setPosition(id, index + 1);
        const [unreadable = "", ...readable] = ids;
        await sql()`update presets set design_document = '{}'::jsonb where id = ${unreadable}`;

        const { presets, unreadableCount } =
          await repository().listPublishedNear(
            neighbourhoodOf(PRIVATE_ROOM, 0, STEP_ONE_LIMIT),
          );

        expect(unreadableCount).toBe(1);
        expect(presets.map((preset) => preset.id)).toEqual(
          readable.slice(0, STEP_ONE_LIMIT - 1),
        );
      },
      TEST_TIMEOUT_MS,
    );
  });

  describe("a renumber in two passes", () => {
    async function renumberInTwoPasses(target: readonly string[]) {
      const first = PRIVATE_POSITION_BASE + 1;
      await sql()`
        update presets set sort_position = ${first + RENUMBER_OFFSET}::integer + array_position(${target}::text[], id) - 1
        where id = any(${target})
      `;
      await sql()`
        update presets set sort_position = sort_position - ${RENUMBER_OFFSET}::integer
        where id = any(${target}) and sort_position > ${PRIVATE_POSITION_BASE + RENUMBER_OFFSET}::integer
      `;
    }

    it(
      "lands every preset on its new place for any permutation of up to eight, placed or not before",
      async () => {
        await fc.assert(
          fc.asyncProperty(
            fc.shuffledSubarray([...Array(MAX_RENUMBERED_PRESETS).keys()], {
              minLength: 2,
              maxLength: MAX_RENUMBERED_PRESETS,
            }),
            fc.array(fc.boolean(), {
              minLength: MAX_RENUMBERED_PRESETS,
              maxLength: MAX_RENUMBERED_PRESETS,
            }),
            async (sortKeys, wasPlaced) => {
              try {
                const ids = await recordPresets(sortKeys.length);
                for (const [index, id] of ids.entries()) {
                  await setPosition(id, wasPlaced[index] ? index + 1 : null);
                }
                const target = ids
                  .map((id, index) => ({ id, key: sortKeys[index] ?? 0 }))
                  .sort((left, right) => left.key - right.key)
                  .map(({ id }) => id);

                await renumberInTwoPasses(target);

                expect(await listedIds(WIDE_LIMIT)).toEqual(target);
                const rows = (await sql()`
                select sort_position from presets where id = any(${ids}) order by sort_position
              `) as { sort_position: number }[];
                expect(rows.map((row) => row.sort_position)).toEqual(
                  target.map((_, rank) => PRIVATE_POSITION_BASE + rank + 1),
                );
              } finally {
                await deleteMade();
              }
            },
          ),
          { numRuns: 6, endOnFailure: true },
        );
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "collides in one pass on a swap of two neighbours, so the two passes are not decoration",
      async () => {
        const [first = "", second = ""] = await recordPresets(2);
        await setPosition(first, 1);
        await setPosition(second, 2);

        const swap = await failureOf(
          () => sql()`
          update presets set sort_position = case when id = ${first} then ${PRIVATE_POSITION_BASE + 2}::integer
                                                  else ${PRIVATE_POSITION_BASE + 1}::integer end
          where id = any(${[first, second]})
        `,
        );

        expect(swap).toMatchObject({
          code: UNIQUE_VIOLATION,
          constraint: "presets_organization_sort_position_unique",
        });
      },
      TEST_TIMEOUT_MS,
    );
  });

  describe("the column's own boundaries", () => {
    it(
      "admits 1 and the largest integer, and refuses 0, below, and a number past the integer range",
      async () => {
        const [low = "", high = "", other = ""] = await recordPresets(3);
        await setRawPosition(low, 1);
        await setRawPosition(high, POSTGRES_INTEGER_MAX);

        const zero = await failureOf(() => setRawPosition(other, 0));
        const below = await failureOf(() =>
          setRawPosition(other, POSTGRES_INTEGER_MIN),
        );
        const overflow = await failureOf(
          () =>
            sql()`update presets set sort_position = 2147483648::bigint::integer where id = ${other}`,
        );

        expect(zero).toMatchObject({ code: CHECK_VIOLATION });
        expect(below).toMatchObject({ code: CHECK_VIOLATION });
        expect(overflow).toMatchObject({ code: OUT_OF_RANGE });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "holds a position for a hidden preset too, so a published one cannot take it",
      async () => {
        const [hidden = "", published = ""] = await recordPresets(2);
        await setPosition(hidden, 3);
        await sql()`update presets set status = 'hidden' where id = ${hidden}`;

        const taken = await failureOf(() => setPosition(published, 3));

        expect(taken).toMatchObject({
          code: UNIQUE_VIOLATION,
          constraint: "presets_organization_sort_position_unique",
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "frees a number when its preset is unplaced, for another preset to take",
      async () => {
        const [first = "", second = ""] = await recordPresets(2);
        await setPosition(first, 4);
        await setPosition(first, null);
        await setPosition(second, 4);

        expect(await listedIds(STEP_ONE_LIMIT)).toEqual([second, first]);
      },
      TEST_TIMEOUT_MS,
    );
  });

  describe("migration 0031 run a second time, in a scratch schema that is rolled back", () => {
    const SCRATCH_SCHEMA = "preset_order_0031_rerun";
    const CONTRACTED_PRESET_INDEXES = [
      "presets_organization_sort_position_unique",
      "presets_pkey",
    ];

    /** `0031` creates the global sort-position index that `0050` dropped, so it is never applied to `public`: it runs on
     *  a `presets` table of `0011`'s shape in a private schema, on a path that is that schema alone, and nothing is
     *  ever committed. */
    async function inScratchPresetsTable<Result>(
      work: (client: Client) => Promise<Result>,
    ): Promise<Result> {
      const client = new Client(liveTestDatabaseUrl);
      client.on("error", () => undefined);
      await client.connect();
      try {
        await client.query("begin");
        await client.query(`create schema ${SCRATCH_SCHEMA}`);
        await client.query(`set local search_path to ${SCRATCH_SCHEMA}`);
        await expectSearchPathIsScratchAlone(client);
        await client.query(migrationSql(11));
        return await work(client);
      } finally {
        await client.query("rollback").catch(() => undefined);
        await client.end().catch(() => undefined);
      }
    }

    async function expectSearchPathIsScratchAlone(client: Client) {
      const { rows } = await client.query(
        "select array_to_string(current_schemas(false), ',') as path",
      );
      expect((rows[0] as { path: string }).path).toBe(SCRATCH_SCHEMA);
    }

    function migrationSql(version: number): string {
      const migration = readMigrationFiles().find(
        (file) => file.version === version,
      );
      if (migration === undefined)
        throw new Error(`no migration ${String(version)}`);
      return migration.sql;
    }

    async function schemaFactsOfPresets(client: Client) {
      const columns = await client.query(`
        select column_name, data_type, is_nullable, column_default from information_schema.columns
        where table_schema = current_schema() and table_name = 'presets' order by column_name
      `);
      const constraints = await client.query(`
        select conname, pg_get_constraintdef(oid) as definition from pg_constraint
        where conrelid = 'presets'::regclass order by conname
      `);
      const indexes = await client.query(`
        select indexname, indexdef from pg_indexes
        where schemaname = current_schema() and tablename = 'presets' order by indexname
      `);
      return {
        columns: columns.rows,
        constraints: constraints.rows,
        indexes: indexes.rows,
      };
    }

    async function publicPresetIndexNames(): Promise<string[]> {
      const rows = (await sql()`
        select indexname from pg_indexes
        where schemaname = 'public' and tablename = 'presets' order by indexname
      `) as { indexname: string }[];
      return rows.map((row) => row.indexname);
    }

    it(
      "changes nothing: the same column, check and index, and every placed row untouched, and leaves public's indexes as it found them",
      async () => {
        const indexesBefore = await publicPresetIndexNames();

        const { afterFirstRun, afterSecondRun, rowsAfter } =
          await inScratchPresetsTable(async (client) => {
            await client.query(migrationSql(31));
            await client.query(`
              insert into presets (id, shape, wall_a_mm, height_mm, schema_version, design_document, thumbnail,
                                   thumbnail_type, sort_position)
              values ('${"a".repeat(21)}', 'linear', 3200, 2600, 1, '{}'::jsonb, '\\x89'::bytea, 'image/png', 7),
                     ('${"b".repeat(21)}', 'linear', 3200, 2600, 1, '{}'::jsonb, '\\x89'::bytea, 'image/png', null)
            `);
            const first = await schemaFactsOfPresets(client);
            await client.query(migrationSql(31));
            await client.query(migrationSql(31));
            const second = await schemaFactsOfPresets(client);
            const rows = await client.query(
              "select id, sort_position from presets order by id",
            );
            return {
              afterFirstRun: first,
              afterSecondRun: second,
              rowsAfter: rows.rows,
            };
          });

        expect(afterFirstRun.indexes).toHaveLength(2);
        expect(afterSecondRun).toEqual(afterFirstRun);
        expect(rowsAfter).toEqual([
          { id: "a".repeat(21), sort_position: 7 },
          { id: "b".repeat(21), sort_position: null },
        ]);
        expect(await publicPresetIndexNames()).toEqual(indexesBefore);
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "holds in public only the per-organization sort-position index and the primary key, whatever ran before",
      async () => {
        expect(await publicPresetIndexNames()).toEqual(
          CONTRACTED_PRESET_INDEXES,
        );
      },
      TEST_TIMEOUT_MS,
    );
  });

  describe("the restore recipe in design-db-restore.md, run as written", () => {
    it(
      "brings back a row with its position, a pre-0031 row as a null, and keeps a hidden preset hidden",
      async () => {
        const [placed = "", hiddenPlaced = "", unplaced = ""] =
          await recordPresets(3);
        await setPosition(placed, 11);
        await setPosition(hiddenPlaced, 12);
        await sql()`update presets set status = 'hidden' where id = ${hiddenPlaced}`;
        const ids = [placed, hiddenPlaced, unplaced];
        const exported = await exportedRows(ids);
        const before = await comparableRows(ids);
        const asExported = exported.map((row) =>
          row.id === unplaced ? withoutSortPosition(row) : row,
        );
        await sql()`delete from presets where id = any(${ids})`;

        for (const row of asExported) {
          expect((await restoreOne(row)).length).toBe(1);
        }

        expect(await comparableRows(ids)).toEqual(before);
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "brings back the content revision and the finish, and reads an export from before 0032 as revision 1 and no finish",
      async () => {
        const [finished = "", beforeThirtyTwo = ""] = await recordPresets(2);
        await sql()`
          update presets set content_revision = 3, finish = '{"kind":"free-colour","value":"#b8c4a1"}'::jsonb
          where id = ${finished}
        `;
        await sql()`update presets set content_revision = 9 where id = ${beforeThirtyTwo}`;
        const exported = await exportedRows([finished, beforeThirtyTwo]);
        const exportedFinished = exported.find((row) => row.id === finished);
        const exportedOld = exported.find((row) => row.id === beforeThirtyTwo);
        if (exportedFinished === undefined || exportedOld === undefined) {
          throw new Error("the export did not hold both rows");
        }
        const asExportedBeforeThirtyTwo = Object.fromEntries(
          Object.entries(exportedOld).filter(
            ([column]) => column !== "content_revision" && column !== "finish",
          ),
        ) as unknown as PresetBackupRow;
        await sql()`delete from presets where id = any(${[finished, beforeThirtyTwo]})`;

        await restoreOne(exportedFinished);
        await restoreOne(asExportedBeforeThirtyTwo);

        const restored = (await sql()`
          select id, content_revision, finish from presets where id = any(${[finished, beforeThirtyTwo]})
        `) as { id: string; content_revision: number; finish: unknown }[];
        const byId = new Map(restored.map((row) => [row.id, row]));
        expect(byId.get(finished)).toMatchObject({
          content_revision: 3,
          finish: { kind: "free-colour", value: "#b8c4a1" },
        });
        expect(byId.get(beforeThirtyTwo)).toMatchObject({
          content_revision: 1,
          finish: null,
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "restores an export taken wholly before 0031 as unplaced, newest first",
      async () => {
        const ids = await recordPresets(4);
        const exported = (await exportedRows(ids)).map(withoutSortPosition);
        await sql()`delete from presets where id = any(${ids})`;

        for (const row of exported) await restoreOne(row);

        expect(await listedIds(STEP_ONE_LIMIT)).toEqual([...ids].reverse());
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "refuses a row whose position a different live preset holds, leaves that preset alone, and a null-position retry lands",
      async () => {
        const [exportedPreset = ""] = await recordPresets(1);
        await setPosition(exportedPreset, 21);
        const [row] = await exportedRows([exportedPreset]);
        await sql()`delete from presets where id = ${exportedPreset}`;
        const squatter = await recordPreset(1);
        await setPosition(squatter, 21);
        if (row === undefined) throw new Error("the export had no row");

        const refused = await failureOf(() => restoreOne(row));
        const afterRefusal = await comparableRows([exportedPreset, squatter]);
        await restoreOne({ ...row, sort_position: null });

        expect(refused).toMatchObject({
          code: UNIQUE_VIOLATION,
          constraint: "presets_organization_sort_position_unique",
        });
        expect(afterRefusal.map((held) => held.id)).toEqual([squatter]);
        expect(afterRefusal[0]?.sort_position).toBe(PRIVATE_POSITION_BASE + 21);
        const [restored] = await comparableRows([exportedPreset]);
        expect(restored?.sort_position).toBeNull();
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "does nothing, without an error, for an id already held, even where the export's position collides with another preset",
      async () => {
        const [held = "", other = ""] = await recordPresets(2);
        await setPosition(held, 31);
        await setPosition(other, 32);
        const [row] = await exportedRows([held]);
        if (row === undefined) throw new Error("the export had no row");

        const inserted = await restoreOne({
          ...row,
          sort_position: PRIVATE_POSITION_BASE + 32,
        });

        expect(inserted).toEqual([]);
        const [kept] = await comparableRows([held]);
        expect(kept?.sort_position).toBe(PRIVATE_POSITION_BASE + 31);
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "refuses an exported position of 0 instead of storing it",
      async () => {
        const [id = ""] = await recordPresets(1);
        const [row] = await exportedRows([id]);
        await sql()`delete from presets where id = ${id}`;
        if (row === undefined) throw new Error("the export had no row");

        const zero = await failureOf(() =>
          restoreOne({ ...row, sort_position: 0 }),
        );

        expect(zero).toMatchObject({ code: CHECK_VIOLATION });
        expect(await comparableRows([id])).toEqual([]);
      },
      TEST_TIMEOUT_MS,
    );
  });

  /** The export's own rows for these ids, read the way the nightly route reads them and as JSON text carries them. */
  async function exportedRows(
    ids: readonly string[],
  ): Promise<PresetBackupRow[]> {
    const source = createNeonPresetRowSource(lemnariaPresetExecutor());
    const everything: PresetBackupRow[] = [];
    let afterId: string | undefined;
    for (;;) {
      const page = await source.fetchPresetPage(
        afterId === undefined
          ? { pageSize: PAGE_SIZE }
          : { afterId, pageSize: PAGE_SIZE },
      );
      everything.push(...page);
      const last = page.at(-1);
      if (last === undefined || page.length < PAGE_SIZE) break;
      afterId = last.id;
    }
    return everything
      .filter((row) => ids.includes(row.id))
      .map((row) => JSON.parse(JSON.stringify(row)) as PresetBackupRow);
  }

  function withoutSortPosition(row: PresetBackupRow): PresetBackupRow {
    return Object.fromEntries(
      Object.entries(row).filter(([column]) => column !== "sort_position"),
    ) as unknown as PresetBackupRow;
  }

  async function comparableRows(
    ids: readonly string[],
  ): Promise<ComparableRow[]> {
    madeIds.push(...ids);
    return (await sql()`
      select id, status, sort_position, created_at::text as created_at, md5(thumbnail) as md5_of_thumbnail
      from presets where id = any(${ids}) order by id
    `) as ComparableRow[];
  }

  /**
   * The runbook's own `insert ... on conflict (id) do nothing returning id`, text and bound values as it writes them, in
   * one transaction behind the runbook's own context statement (D11). The owner bypasses the policy, so the context
   * changes no answer here: `restore-scripts-set-context.test.ts` proves the shape, and this keeps the text the same.
   */
  async function restoreOne(row: PresetBackupRow): Promise<unknown[]> {
    madeIds.push(row.id);
    const { text, valueExpressions, contextText } = restoreStatementOfRunbook();
    const values = valueExpressions.map((expression) =>
      valueOfRunbookExpression(expression, row),
    );
    const [, inserted] = await sql().transaction((transaction) => [
      transaction.query(contextText, [String(LEMNARIA_ORGANIZATION)]),
      transaction.query(text, values),
    ]);
    return (inserted ?? []) as unknown[];
  }

  /** The runbook's bound expressions, each by its own text: a new or reworded one fails here rather than run unseen. */
  function valueOfRunbookExpression(
    expression: string,
    row: PresetBackupRow,
  ): unknown {
    const column = /^row\.([a-z_]+)$/.exec(expression)?.[1];
    if (column !== undefined && column in row) {
      return row[column as keyof PresetBackupRow];
    }
    if (expression === "JSON.stringify(row.design_document)") {
      return JSON.stringify(row.design_document);
    }
    // The script's second argument, not the row's own `organization_id` field: the insert binds the argument (W7 B2).
    if (expression === "organization") {
      return String(LEMNARIA_ORGANIZATION);
    }
    if (expression === "row.sort_position ?? null") {
      return row.sort_position ?? null;
    }
    if (expression === "row.content_revision ?? 1") {
      return (row as { content_revision?: number }).content_revision ?? 1;
    }
    if (
      expression === "row.finish == null ? null : JSON.stringify(row.finish)"
    ) {
      const { finish } = row as { finish?: object | null };
      return finish == null ? null : JSON.stringify(finish);
    }
    throw new Error(
      `the runbook binds an expression this test does not know: ${expression}`,
    );
  }

  function restoreStatementOfRunbook(): {
    text: string;
    valueExpressions: string[];
    contextText: string;
  } {
    const sectionStart = RESTORE_RUNBOOK.indexOf(
      "## Restoring the `presets` table",
    );
    const opening = "const insertStatement = sql`";
    const start = RESTORE_RUNBOOK.indexOf(opening, sectionStart);
    expect(start, "the presets restore has its insert").toBeGreaterThan(-1);
    const bodyStart = start + opening.length;
    const body = RESTORE_RUNBOOK.slice(
      bodyStart,
      RESTORE_RUNBOOK.indexOf("`;", bodyStart),
    );
    const valueExpressions: string[] = [];
    const text = body.replace(
      /\$\{([^}]+)\}/g,
      (_match, expression: string) => {
        valueExpressions.push(expression);
        return `$${String(valueExpressions.length)}`;
      },
    );
    const contextText = /sql`(select set_config\([^`]*\))`/
      .exec(RESTORE_RUNBOOK.slice(start))?.[1]
      ?.replace("${organization}", "$1");
    expect(contextText, "the presets restore sets its context").toContain(
      "set_config('app.org_id', $1::text, true)",
    );
    return { text, valueExpressions, contextText: contextText ?? "" };
  }
});
