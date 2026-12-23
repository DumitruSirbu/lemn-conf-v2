import { Client } from "@neondatabase/serverless";
import { describe, expect, it } from "vitest";

import { readMigrationFiles } from "../src/migration-files.js";
import {
  PLATFORM_WINDOW_CHECK_NAME,
  prunePlatformExpiredStatement,
  totalsOfPlatformWindowStatement,
  upsertPlatformHitsStatement,
} from "../src/platform-rate-limit-statements.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { recordedStatement } from "./support/recording-scoped-executor.js";
import { holdExclusiveTestSchemaLock } from "./support/test-schema-lock.js";

// Exclusive, as the census requires of a file that names a schema alteration and a whole-table count: everything here
// happens in a private schema inside a transaction that is always rolled back, but the file reads the catalogue.
holdExclusiveTestSchemaLock();

const SUITE_NAME =
  "migration 0058, platform_rate_limit_counters, read from the file (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * Migration `0058` against a real Postgres (M23 W3, the plan's sections 5, 9 and 10, W3-1): what the text test cannot
 * show. `0007` then `0058` are applied to private tables in a scratch schema inside one transaction that is always
 * rolled back, so `public` is never written and nothing is left behind.
 *
 * It shows the table is `0007`'s under new names (columns, constraint definitions and index, compared with the
 * organizations' table beside it), that it names no organization and holds no row security, that each check refuses what
 * it names **by its constraint name**, and that the store's own three statements, built by the store's builders, run
 * against it: above all the window check firing **through `do update`**, the one path the store depends on for a hit that
 * states another end. The statements' behaviour under concurrency, and atomicity across a request, are
 * `neon-platform-rate-limit-store.live.test.ts`'s, which needs autocommit; the grants are `application-role-privileges.test.ts`'s.
 */
const SCRATCH_SCHEMA = "m23_w3_s0058_scratch";
const TABLE = "platform_rate_limit_counters";
const ORGANIZATIONS_TABLE = "rate_limit_counters";
const CHECK_VIOLATION = "23514";
const UNIQUE_VIOLATION = "23505";
const NOT_NULL_VIOLATION = "23502";
const KEY_IS_SHA256 = "platform_rate_limit_counters_bucket_key_is_sha256";
const HITS_IS_POSITIVE = "platform_rate_limit_counters_hits_is_positive";
const WINDOW_IS_NOT_EMPTY = "platform_rate_limit_counters_window_is_not_empty";
const PRIMARY_KEY = "platform_rate_limit_counters_pkey";
const WINDOW_END_INDEX = "platform_rate_limit_counters_window_end";
const TEST_TIMEOUT_MS = 60_000;
const HOUR_MS = 3_600_000;
const START = "2003-01-01T00:00:00.000Z";
const HOUR_LATER = new Date(Date.parse(START) + HOUR_MS).toISOString();
const DAY_LATER = new Date(Date.parse(START) + 24 * HOUR_MS).toISOString();
const KEY = "a".repeat(64);
const OTHER_KEY = "b".repeat(64);

interface Refusal {
  readonly code: string | undefined;
  readonly constraint: string | undefined;
  readonly column: string | undefined;
}

function migrationNamed(prefix: string): string {
  const found = readMigrationFiles().find(({ fileName }) =>
    fileName.startsWith(prefix),
  );
  if (found === undefined)
    throw new Error(`no migration starts with ${prefix}`);
  return found.sql;
}

const ORGANIZATIONS_COUNTER_SQL = migrationNamed("0007_");
const PLATFORM_COUNTER_SQL = migrationNamed("0058_");

/** Runs `work` on one session in a transaction that is always rolled back, with a private schema first on the path. */
async function inScratchSchema<Result>(
  work: (client: Client) => Promise<Result>,
): Promise<Result> {
  const client = new Client(liveTestDatabaseUrl);
  client.on("error", () => undefined);
  await client.connect();
  try {
    await client.query("begin");
    await client.query(`create schema ${SCRATCH_SCHEMA}`);
    await client.query(`set local search_path to ${SCRATCH_SCHEMA}`);
    return await work(client);
  } finally {
    await client.query("rollback").catch(() => undefined);
    await client.end().catch(() => undefined);
  }
}

/** Both counters, the organizations' (`0007`, without the organization column `0042` adds) beside the platform's. */
async function withTableApplied<Result>(
  work: (client: Client) => Promise<Result>,
): Promise<Result> {
  return inScratchSchema(async (client) => {
    await client.query(ORGANIZATIONS_COUNTER_SQL);
    await client.query(PLATFORM_COUNTER_SQL);
    return work(client);
  });
}

/** How a statement is refused, or `undefined` when it is accepted; either way nothing is kept. */
async function refusalOf(
  client: Client,
  statement: string,
  values: unknown[] = [],
): Promise<Refusal | undefined> {
  await client.query("savepoint probe");
  try {
    await client.query(statement, values);
    return undefined;
  } catch (failure) {
    const { code, constraint, column } = failure as Refusal;
    return { code, constraint, column };
  } finally {
    await client.query("rollback to savepoint probe");
  }
}

const INSERT_ROW = `insert into ${TABLE} (bucket_key, window_start, window_end, hits) values ($1, $2, $3, $4)`;

function insertValues(
  overrides: Partial<{
    key: string | null;
    start: string | null;
    end: string | null;
    hits: number | null;
  }> = {},
): unknown[] {
  const merged = {
    key: KEY,
    start: START,
    end: HOUR_LATER,
    hits: 1,
    ...overrides,
  };
  return [merged.key, merged.start, merged.end, merged.hits];
}

/** One request's hits as the store sends them, built by the store's own builder and numbered for a session. */
function upsertOf(
  hits: readonly { key: string; start: string; end: string }[],
): { text: string; values: unknown[] } {
  const statement = upsertPlatformHitsStatement(recordedStatement, {
    keys: hits.map(({ key }) => key),
    starts: hits.map(({ start }) => start),
    ends: hits.map(({ end }) => end),
  });
  return { text: statement.numberedText, values: [...statement.values] };
}

async function hitsOf(
  client: Client,
  key: string,
): Promise<{ hits: number; window_end: string }[]> {
  const { rows } = await client.query<{ hits: number; window_end: Date }>(
    `select hits, window_end from ${TABLE} where bucket_key = $1 order by window_start`,
    [key],
  );
  return rows.map((row) => ({
    hits: row.hits,
    window_end: row.window_end.toISOString(),
  }));
}

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  describe("the table", () => {
    it(
      "is 0007's table under new names: the same columns, the same constraint definitions and the same index",
      async () => {
        await withTableApplied(async (client) => {
          const columnsOf = async (table: string) =>
            (
              await client.query<Record<string, unknown>>(
                `select column_name, data_type, is_nullable, column_default from information_schema.columns
                 where table_schema = '${SCRATCH_SCHEMA}' and table_name = '${table}' order by ordinal_position`,
              )
            ).rows;
          const definitionsOf = async (table: string) =>
            (
              await client.query<{ definition: string }>(
                `select pg_get_constraintdef(oid) as definition from pg_constraint
                 where conrelid = '${SCRATCH_SCHEMA}.${table}'::regclass and contype in ('c', 'f', 'p', 'u') order by 1`,
              )
            ).rows;
          const indexDefinitionsOf = async (table: string) =>
            (
              await client.query<{ indexdef: string }>(
                `select regexp_replace(indexdef, '[a-z_]*${table}', 'TABLE', 'g') as indexdef from pg_indexes
                 where schemaname = '${SCRATCH_SCHEMA}' and tablename = '${table}' and indexname !~ 'pkey$' order by 1`,
              )
            ).rows;

          expect(await columnsOf(TABLE)).toEqual(
            await columnsOf(ORGANIZATIONS_TABLE),
          );
          expect(await definitionsOf(TABLE)).toEqual(
            await definitionsOf(ORGANIZATIONS_TABLE),
          );
          expect(await indexDefinitionsOf(TABLE)).toEqual(
            await indexDefinitionsOf(ORGANIZATIONS_TABLE),
          );
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "has window_end and the primary key (bucket_key, window_start), and the named checks and index the plan lists",
      async () => {
        await withTableApplied(async (client) => {
          const { rows: constraints } = await client.query<{
            conname: string;
            contype: string;
          }>(
            `select conname::text as conname, contype::text as contype from pg_constraint
             where conrelid = '${SCRATCH_SCHEMA}.${TABLE}'::regclass and contype in ('c', 'f', 'p', 'u') order by conname`,
          );
          const { rows: primaryKey } = await client.query<{
            attname: string;
          }>(
            `select a.attname::text as attname from pg_index i
             join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
             where i.indrelid = '${SCRATCH_SCHEMA}.${TABLE}'::regclass and i.indisprimary
             order by array_position(i.indkey::int2[], a.attnum)`,
          );
          const { rows: indexes } = await client.query<{ indexdef: string }>(
            `select indexdef from pg_indexes where schemaname = '${SCRATCH_SCHEMA}' and indexname = '${WINDOW_END_INDEX}'`,
          );

          expect(constraints).toEqual([
            { conname: KEY_IS_SHA256, contype: "c" },
            { conname: HITS_IS_POSITIVE, contype: "c" },
            { conname: PRIMARY_KEY, contype: "p" },
            { conname: WINDOW_IS_NOT_EMPTY, contype: "c" },
          ]);
          expect(primaryKey.map(({ attname }) => attname)).toEqual([
            "bucket_key",
            "window_start",
          ]);
          expect(indexes).toHaveLength(1);
          expect(indexes[0]?.indexdef).toContain("(window_end)");
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "names no organization, enables no row security, holds no policy and no column default",
      async () => {
        await withTableApplied(async (client) => {
          const { rows: columns } = await client.query<{
            column_name: string;
            column_default: string | null;
          }>(
            `select column_name, column_default from information_schema.columns
             where table_schema = '${SCRATCH_SCHEMA}' and table_name = '${TABLE}'`,
          );
          const { rows: flags } = await client.query<{
            is_enabled: boolean;
            is_forced: boolean;
          }>(
            `select relrowsecurity as is_enabled, relforcerowsecurity as is_forced from pg_class
             where oid = '${SCRATCH_SCHEMA}.${TABLE}'::regclass`,
          );
          const { rows: policies } = await client.query(
            `select 1 from pg_policy where polrelid = '${SCRATCH_SCHEMA}.${TABLE}'::regclass`,
          );

          expect(columns.map(({ column_name: name }) => name).sort()).toEqual([
            "bucket_key",
            "hits",
            "window_end",
            "window_start",
          ]);
          expect(
            columns.every(({ column_default: value }) => value === null),
          ).toBe(true);
          expect(flags).toEqual([{ is_enabled: false, is_forced: false }]);
          expect(policies).toEqual([]);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "is applied a second time without a change: the same constraints, the same index, and a row kept",
      async () => {
        await withTableApplied(async (client) => {
          await client.query(INSERT_ROW, insertValues());

          await client.query(PLATFORM_COUNTER_SQL);
          await client.query(PLATFORM_COUNTER_SQL);

          expect(await hitsOf(client, KEY)).toEqual([
            { hits: 1, window_end: HOUR_LATER },
          ]);
          const { rows } = await client.query<{ n: number }>(
            `select count(*)::int as n from pg_constraint where conrelid = '${SCRATCH_SCHEMA}.${TABLE}'::regclass and contype in ('c', 'f', 'p', 'u')`,
          );
          expect(rows).toEqual([{ n: 4 }]);
        });
      },
      TEST_TIMEOUT_MS,
    );
  });

  describe("the checks, each refused by its own name", () => {
    it.each([
      ["upper-case hex", "A".repeat(64)],
      ["63 characters", "a".repeat(63)],
      ["65 characters", "a".repeat(65)],
      ["an empty key", ""],
      ["a raw address", "203.0.113.7"],
      ["a character outside hex", `${"a".repeat(63)}g`],
    ] as const)(
      "refuses a bucket key of %s",
      async (_name, key) => {
        await withTableApplied(async (client) => {
          expect(
            await refusalOf(client, INSERT_ROW, insertValues({ key })),
          ).toMatchObject({ code: CHECK_VIOLATION, constraint: KEY_IS_SHA256 });
        });
      },
      TEST_TIMEOUT_MS,
    );

    it.each([0, -1])(
      "refuses %i hits",
      async (hits) => {
        await withTableApplied(async (client) => {
          expect(
            await refusalOf(client, INSERT_ROW, insertValues({ hits })),
          ).toMatchObject({
            code: CHECK_VIOLATION,
            constraint: HITS_IS_POSITIVE,
          });
        });
      },
      TEST_TIMEOUT_MS,
    );

    it.each([
      ["equal to the start", START],
      ["before the start", "2002-12-31T23:59:59.999Z"],
    ] as const)(
      "refuses a window that ends %s, by the window check",
      async (_name, end) => {
        await withTableApplied(async (client) => {
          expect(
            await refusalOf(client, INSERT_ROW, insertValues({ end })),
          ).toMatchObject({
            code: CHECK_VIOLATION,
            constraint: WINDOW_IS_NOT_EMPTY,
          });
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "refuses a second row of one bucket and window start whatever its end, and takes the same bucket in another window",
      async () => {
        await withTableApplied(async (client) => {
          await client.query(INSERT_ROW, insertValues());

          expect(
            await refusalOf(
              client,
              INSERT_ROW,
              insertValues({ end: DAY_LATER }),
            ),
          ).toMatchObject({ code: UNIQUE_VIOLATION, constraint: PRIMARY_KEY });
          expect(
            await refusalOf(
              client,
              INSERT_ROW,
              insertValues({ start: HOUR_LATER, end: DAY_LATER }),
            ),
          ).toBeUndefined();
        });
      },
      TEST_TIMEOUT_MS,
    );

    it.each(["key", "start", "end", "hits"] as const)(
      "refuses a missing %s",
      async (field) => {
        await withTableApplied(async (client) => {
          expect(
            await refusalOf(
              client,
              INSERT_ROW,
              insertValues({ [field]: null }),
            ),
          ).toMatchObject({ code: NOT_NULL_VIOLATION });
        });
      },
      TEST_TIMEOUT_MS,
    );
  });

  describe("the store's three statements, built by its own builders and run on the table", () => {
    it(
      "counts 1, then 2 for a hit that states the stored end, and leaves the end as stored",
      async () => {
        await withTableApplied(async (client) => {
          const hit = upsertOf([{ key: KEY, start: START, end: HOUR_LATER }]);

          const first = await client.query(hit.text, hit.values);
          const second = await client.query(hit.text, hit.values);

          expect(first.rows.map((row: { hits: number }) => row.hits)).toEqual([
            1,
          ]);
          expect(second.rows.map((row: { hits: number }) => row.hits)).toEqual([
            2,
          ]);
          expect(await hitsOf(client, KEY)).toEqual([
            { hits: 2, window_end: HOUR_LATER },
          ]);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "refuses a hit that states another end than the stored one, through do update, by the window check named as the store reads it",
      async () => {
        await withTableApplied(async (client) => {
          const stored = upsertOf([
            { key: KEY, start: START, end: HOUR_LATER },
          ]);
          const conflicting = upsertOf([
            { key: KEY, start: START, end: DAY_LATER },
          ]);
          await client.query(stored.text, stored.values);

          const refusal = await refusalOf(
            client,
            conflicting.text,
            conflicting.values,
          );

          expect(PLATFORM_WINDOW_CHECK_NAME).toBe(WINDOW_IS_NOT_EMPTY);
          expect(refusal).toMatchObject({
            code: CHECK_VIOLATION,
            constraint: PLATFORM_WINDOW_CHECK_NAME,
          });
          expect(await hitsOf(client, KEY)).toEqual([
            { hits: 1, window_end: HOUR_LATER },
          ]);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "counts a bucket in a new window from 1 while the expired window is still stored",
      async () => {
        await withTableApplied(async (client) => {
          const expired = upsertOf([
            { key: KEY, start: START, end: HOUR_LATER },
          ]);
          const next = upsertOf([
            { key: KEY, start: HOUR_LATER, end: DAY_LATER },
          ]);
          await client.query(expired.text, expired.values);
          await client.query(expired.text, expired.values);

          const reply = await client.query(next.text, next.values);

          expect(reply.rows.map((row: { hits: number }) => row.hits)).toEqual([
            1,
          ]);
          expect((await hitsOf(client, KEY)).map(({ hits }) => hits)).toEqual([
            2, 1,
          ]);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "prunes exactly the windows that end at or before the instant it is given, and reports how many",
      async () => {
        await withTableApplied(async (client) => {
          await client.query(
            INSERT_ROW,
            insertValues({ key: KEY, end: HOUR_LATER }),
          );
          await client.query(
            INSERT_ROW,
            insertValues({ key: OTHER_KEY, end: DAY_LATER }),
          );
          const justBefore = prunePlatformExpiredStatement(
            recordedStatement,
            new Date(Date.parse(HOUR_LATER) - 1).toISOString(),
          );
          const atTheEnd = prunePlatformExpiredStatement(
            recordedStatement,
            HOUR_LATER,
          );

          const early = await client.query(justBefore.numberedText, [
            ...justBefore.values,
          ]);
          const onTime = await client.query(atTheEnd.numberedText, [
            ...atTheEnd.values,
          ]);

          expect(early.rows).toEqual([{ removed: 0 }]);
          expect(onTime.rows).toEqual([{ removed: 1 }]);
          expect(await hitsOf(client, KEY)).toEqual([]);
          expect(await hitsOf(client, OTHER_KEY)).toHaveLength(1);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "totals one window by its exact start and end, counting only the buckets above the figure",
      async () => {
        await withTableApplied(async (client) => {
          await client.query(INSERT_ROW, insertValues({ key: KEY, hits: 1 }));
          await client.query(
            INSERT_ROW,
            insertValues({ key: OTHER_KEY, hits: 5 }),
          );
          await client.query(
            INSERT_ROW,
            insertValues({ key: "c".repeat(64), end: DAY_LATER, hits: 9 }),
          );
          const totals = totalsOfPlatformWindowStatement(recordedStatement, {
            startsAt: START,
            endsAt: HOUR_LATER,
            figure: 3,
          });

          const reply = await client.query(totals.numberedText, [
            ...totals.values,
          ]);

          expect(reply.rows).toEqual([
            { buckets: 2, above_figure: 1, largest_count: 5 },
          ]);
        });
      },
      TEST_TIMEOUT_MS,
    );
  });
});
