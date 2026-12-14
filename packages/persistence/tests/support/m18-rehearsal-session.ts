import { Client } from "@neondatabase/serverless";

import { readMigrationFiles } from "../../src/migration-files.js";
import type { MigrationFile } from "../../src/migration-files.js";
import { liveTestDatabaseUrl } from "./live-test-database.js";

/**
 * One scratch schema in one transaction that is always rolled back, for rehearsing migrations over real rows. It never
 * calls `runMigrations` and never reads or writes `public.schema_migrations`: files are applied by hand, in order.
 *
 * **The search path is the scratch schema alone** (plan W8a, R1.9). `0050`'s `drop index if exists` resolves through the
 * path, so with `public` after the scratch schema, a re-run would drop `public`'s index. `current_schemas(false)` is
 * asserted before every apply.
 */
export const REHEARSAL_SCHEMA = "rehearsal_m18_w8a";

export type Row = Record<string, unknown>;

/** A statement the database refused, as a test reads it: the SQLSTATE and the name of the constraint it names. */
export interface Refusal {
  readonly code: string | undefined;
  readonly constraint: string | undefined;
}

const SAVEPOINT = "rehearsal_probe";
const FILE_SAVEPOINT = "rehearsal_file";

/** Opens the rehearsal for a suite that keeps it across tests; `close` rolls it back. */
export async function openRehearsal(): Promise<{
  readonly client: Client;
  readonly close: () => Promise<void>;
}> {
  const client = new Client(liveTestDatabaseUrl);
  client.on("error", () => undefined);
  await client.connect();
  await client.query("begin");
  await client.query(`create schema ${REHEARSAL_SCHEMA}`);
  await client.query(`set local search_path to ${REHEARSAL_SCHEMA}`);
  const close = async (): Promise<void> => {
    await client.query("rollback").catch(() => undefined);
    await client.end().catch(() => undefined);
  };
  return { client, close };
}

export async function rowsOf(
  client: Client,
  statement: string,
  values: unknown[] = [],
): Promise<Row[]> {
  return (await client.query(statement, values)).rows as Row[];
}

export async function currentSearchPath(client: Client): Promise<string> {
  const [row] = await rowsOf(
    client,
    "select array_to_string(current_schemas(false), ',') as path",
  );
  return String(row?.["path"]);
}

export async function assertSearchPathIsRehearsalSchemaAlone(
  client: Client,
): Promise<void> {
  const path = await currentSearchPath(client);
  if (path !== REHEARSAL_SCHEMA) {
    throw new Error(
      `current_schemas(false) is "${path}", not "${REHEARSAL_SCHEMA}" alone: refusing to apply a migration`,
    );
  }
}

/** The shipped files of versions `first` to `last`, read as the runner reads them. */
export function migrationFilesFrom(
  first: number,
  last: number,
): MigrationFile[] {
  return readMigrationFiles().filter(
    ({ version }) => version >= first && version <= last,
  );
}

export async function applyFile(
  client: Client,
  file: MigrationFile,
): Promise<void> {
  await assertSearchPathIsRehearsalSchemaAlone(client);
  await client.query(file.sql);
}

export async function applyFiles(
  client: Client,
  files: readonly MigrationFile[],
): Promise<void> {
  for (const file of files) await applyFile(client, file);
}

/** Runs `work` and then undoes everything it wrote, whether it returned or threw. */
export async function withinSavepoint<Result>(
  client: Client,
  work: () => Promise<Result>,
): Promise<Result> {
  await client.query(`savepoint ${SAVEPOINT}`);
  try {
    return await work();
  } finally {
    await client.query(`rollback to savepoint ${SAVEPOINT}`);
    await client.query(`release savepoint ${SAVEPOINT}`);
  }
}

/** What `statement` is refused with, or `undefined` when it is accepted; either way nothing is kept. */
export async function refusalOf(
  client: Client,
  statement: string,
  values: unknown[] = [],
): Promise<Refusal | undefined> {
  return withinSavepoint(client, async () => {
    try {
      await client.query(statement, values);
      return undefined;
    } catch (failure) {
      return refusalFrom(failure);
    }
  });
}

/** What applying `file` is refused with, or `undefined` when it applies; either way nothing is kept. */
export async function refusalOfFile(
  client: Client,
  file: MigrationFile,
): Promise<Refusal | undefined> {
  await assertSearchPathIsRehearsalSchemaAlone(client);
  return refusalOf(client, file.sql);
}

/**
 * Applies `file` and keeps what it wrote, unless it is refused: then its own writes are undone, the refusal is answered
 * and the transaction stays usable. This is how a re-run is rehearsed: the runner stops at the first refusal.
 */
export async function applyKeepingUnlessRefused(
  client: Client,
  file: MigrationFile,
): Promise<Refusal | undefined> {
  await assertSearchPathIsRehearsalSchemaAlone(client);
  await client.query(`savepoint ${FILE_SAVEPOINT}`);
  try {
    await client.query(file.sql);
    await client.query(`release savepoint ${FILE_SAVEPOINT}`);
    return undefined;
  } catch (failure) {
    await client.query(`rollback to savepoint ${FILE_SAVEPOINT}`);
    await client.query(`release savepoint ${FILE_SAVEPOINT}`);
    return refusalFrom(failure);
  }
}

export function refusalFrom(failure: unknown): Refusal {
  const { code, constraint } = failure as Refusal;
  return { code, constraint };
}
