import { Client } from "@neondatabase/serverless";

import { readMigrationFiles } from "../../src/migration-files.js";
import { liveTestDatabaseUrl } from "./live-test-database.js";

/**
 * What the live files of the migrations share: a migration's text by its number, a session whose work happens in a
 * private schema inside a transaction that is always rolled back, that session's organization context, and how a
 * statement is refused. A refusal is read by its SQLSTATE and its constraint name, because several checks raise the
 * same code.
 */
export const CHECK_VIOLATION = "23514";
export const UNIQUE_VIOLATION = "23505";
export const NOT_NULL_VIOLATION = "23502";
export const FOREIGN_KEY_VIOLATION = "23503";
export const INSUFFICIENT_PRIVILEGE = "42501";

export const TEST_TIMEOUT_MS = 60_000;

export interface Refusal {
  readonly code: string | undefined;
  readonly constraint: string | undefined;
  readonly column: string | undefined;
}

/** The text of the one migration whose file name starts with `prefix`, such as `0057_`. */
export function migrationNamed(prefix: string): string {
  const found = readMigrationFiles().find(({ fileName }) =>
    fileName.startsWith(prefix),
  );
  if (found === undefined)
    throw new Error(`no migration starts with ${prefix}`);
  return found.sql;
}

/**
 * A function that runs `work` on one session in a transaction that is always rolled back, with the private schema
 * `schemaName` created first and put first on the path.
 */
export function scratchSchemaRunner(
  schemaName: string,
): <Result>(work: (client: Client) => Promise<Result>) => Promise<Result> {
  return async function inScratchSchema<Result>(
    work: (client: Client) => Promise<Result>,
  ): Promise<Result> {
    const client = new Client(liveTestDatabaseUrl);
    client.on("error", () => undefined);
    await client.connect();
    try {
      await client.query("begin");
      await client.query(`create schema ${schemaName}`);
      await client.query(`set local search_path to ${schemaName}`);
      return await work(client);
    } finally {
      await client.query("rollback").catch(() => undefined);
      await client.end().catch(() => undefined);
    }
  };
}

/** How a statement is refused, or `undefined` when it is accepted; either way nothing is kept. */
export async function refusalOf(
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

/** The organization the session's transaction writes and reads as, from here to its end or to a rolled back savepoint. */
export async function setContext(
  client: Client,
  organization: number,
): Promise<void> {
  await client.query(
    `select set_config('app.org_id', '${String(organization)}', true)`,
  );
}

/** What a statement raises, or `undefined` when it is accepted; either way nothing is kept. */
export async function messageRaisedBy(
  client: Client,
  statement: string,
): Promise<string | undefined> {
  await client.query("savepoint probe_message");
  try {
    await client.query(statement);
    return undefined;
  } catch (failure) {
    return (failure as Error).message;
  } finally {
    await client.query("rollback to savepoint probe_message");
  }
}
