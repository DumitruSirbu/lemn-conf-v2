import { neon } from "@neondatabase/serverless";

import { describeMigrationFailure, runMigrations } from "../../src/migrate.js";
import { readMigrationFiles } from "../../src/migration-files.js";
import { assertSafeTestDatabaseUrl } from "../../src/test-database-url.js";
import {
  assertForgetIsContiguousSuffix,
  assertNoSeedVersionIsForgotten,
} from "./ledger-forget-floor.js";
import {
  FORGET_VERSIONS_SQL,
  assertLedgerIsComplete,
  ledgerLevelFindings,
  organizationDefaultFindings,
  prepareSeedReapplyOn,
} from "./seed-reapply.js";
import type { LedgerChange, OrganizationColumnRow } from "./seed-reapply.js";

/**
 * Direct reads and writes against `schema_migrations`, for tests that have to put a database into a
 * state the runner will never produce on its own — no ledger at all, or a ledger with a hole in it.
 *
 * Production code never deletes a ledger row; these helpers do, which is why every one of them runs
 * `assertSafeTestDatabaseUrl` first. A helper that can forget a migration must be incapable of
 * forgetting one on the application's database.
 */
export interface LedgerRow {
  version: number;
  file_name: string;
  checksum: string;
}

export async function readMigrationLedger(
  databaseUrl: string,
): Promise<LedgerRow[]> {
  assertSafeTestDatabaseUrl(databaseUrl);
  const sql = neon(databaseUrl);
  return (await sql`
    select version, file_name, checksum from schema_migrations order by version
  `) as LedgerRow[];
}

/**
 * Makes applied migrations look unapplied, so a test can ask the runner to run them again. Refuses, before any
 * connection, a version below the first seedless one (`ledger-forget-floor.ts`), which is a seed re-run and goes through
 * `prepareSeedReapply`, and any list that is not one unbroken run up to the last file. Refuses, writing nothing, unless the ledger is complete: a runner a timed-out test left running would otherwise record rows over the ones forgotten
 * here and leave a hole no run repairs (the M18 W9 M1 review). The read precedes the delete, so this narrows the race
 * to one round trip rather than closing it.
 */
export async function forgetAppliedMigrations(
  databaseUrl: string,
  versions: readonly number[],
): Promise<void> {
  assertNoSeedVersionIsForgotten(versions);
  assertForgetIsContiguousSuffix(versions, lastMigrationVersion());
  assertSafeTestDatabaseUrl(databaseUrl);
  const sql = neon(databaseUrl);
  await assertLedgerIsComplete(sql);
  await sql.query(FORGET_VERSIONS_SQL, [versions]);
}

/**
 * The one way to make the runner re-run `0009`, `0024`, `0025`, `0029`, `0034` and `0035`: those seed files name no
 * organization, so after `0055` they need the column default back, and the ledger must be forgotten in the same
 * transaction as the restore. Two calls leave a window in which a failure strands the ledger (the M18 W9 plan, D5).
 * Dropping the ledger, the bootstrap arm's starting state, is `{ kind: "drop-ledger" }`. Asserts a bypassing role and no shared preset position first; see `seed-reapply.ts`.
 *
 * Reapplies that re-run no seed (a forget from version 36 on) use {@link forgetAppliedMigrations} instead.
 */
export async function prepareSeedReapply(
  databaseUrl: string,
  change: LedgerChange,
): Promise<void> {
  assertSafeTestDatabaseUrl(databaseUrl);
  await prepareSeedReapplyOn(neon(databaseUrl), change);
}

/** Every `public` table with an `organization_id` column, and whether that column has a default (`pg_attrdef`). */
export async function readOrganizationColumns(
  databaseUrl: string,
): Promise<OrganizationColumnRow[]> {
  assertSafeTestDatabaseUrl(databaseUrl);
  return (await neon(databaseUrl)`
    select c.relname as table_name, d.oid is not null as has_default
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
    left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
    where n.nspname = 'public' and c.relkind in ('r', 'p')
      and a.attname = 'organization_id' and not a.attisdropped
    order by c.relname
  `) as OrganizationColumnRow[];
}

/** What is wrong with the 27 defaults: empty when every tenant table's `organization_id` has none. */
export async function findOrganizationDefaultFindings(
  databaseUrl: string,
): Promise<string[]> {
  return organizationDefaultFindings(
    await readOrganizationColumns(databaseUrl),
  );
}

/**
 * What a reapply must leave behind: a complete ledger and no `organization_id` default. Empty when it did. A reapply
 * test ends with `expect(await findReapplyAftermath(url)).toEqual([])`.
 */
export async function findReapplyAftermath(
  databaseUrl: string,
): Promise<string[]> {
  return [
    ...ledgerLevelFindings(await readMigrationLedger(databaseUrl)),
    ...(await findOrganizationDefaultFindings(databaseUrl)),
  ];
}

/**
 * Unconditional cleanup for the tests that synthesise a migration beyond the real set.
 *
 * These tests deliberately hand the runner a file whose whole job is to fail, and one of them makes
 * the *migration* insert its own ledger row at the first synthesised version. That row is normally rolled back with the
 * transaction under test — but the test's cleanliness must not depend on the very mechanism it is
 * testing. When someone mutates the transaction away to watch the test fail (which this wave's
 * falsifiability table actively invites), the row and the probe table commit and stay, and a ledger
 * row whose version has no file makes every later `runMigrations` throw. That is not a failed test;
 * that is a wedged database, shared by every suite in this package.
 *
 * So this runs in a `finally`, unconditionally, whatever the assertions did.
 */
export async function dropSynthesisedMigrationArtefacts(
  databaseUrl: string,
  probeTableNames: readonly string[],
): Promise<void> {
  assertSafeTestDatabaseUrl(databaseUrl);
  const sql = neon(databaseUrl);
  await sql`delete from schema_migrations where version >= ${firstSynthesisedVersion()}`;
  for (const tableName of probeTableNames) {
    // Interpolated rather than parameterised because a table name is an identifier, not a value.
    // Safe here and only here: every name comes from a constant in the test file, never from data.
    await sql.query(`drop table if exists ${quoteIdentifier(tableName)}`);
  }
}

/**
 * One past the highest real migration: anything at or above it was synthesised by a test.
 *
 * **Read from disk, never written down** (review finding F3). As a literal it was one of three
 * numbers that had to move together whenever a migration was added, and the one whose staleness is
 * destructive rather than merely wrong: this value drives a `delete from schema_migrations`, so a
 * `5` left behind after `0005_…sql` ships would delete that migration's real ledger row on every
 * test in the file — before any assertion could fire, while its schema change stayed applied. The
 * helper written to prevent the wedge would have caused it.
 */
export function firstSynthesisedVersion(): number {
  return lastMigrationVersion() + 1;
}

function lastMigrationVersion(): number {
  return Math.max(
    ...readMigrationFiles().map((migration) => migration.version),
  );
}

function quoteIdentifier(name: string): string {
  if (!/^[a-z][a-z0-9_]*$/.test(name)) {
    throw new Error(
      `Refusing to build a DROP TABLE for "${name}": probe table names are lower_snake_case literals.`,
    );
  }
  return `"${name}"`;
}

export async function hasTable(
  databaseUrl: string,
  tableName: string,
): Promise<boolean> {
  assertSafeTestDatabaseUrl(databaseUrl);
  const rows = (await neon(databaseUrl)`
    select 1 as present from information_schema.tables
    where table_schema = 'public' and table_name = ${tableName}
  `) as { present: number }[];
  return rows.length === 1;
}

/**
 * For a `finally` after a reapply: when the ledger is short or a default is back (or the ledger or catalogue cannot be
 * read, as after a dropped ledger), runs the migration runner, which re-applies the forgotten suffix and `0055`. A heal
 * that itself fails is reported on stderr, not thrown: the failure that sent the test to cleanup is the one to see, and
 * a thrown error here would replace it. Does nothing when the aftermath is empty.
 */
export async function healReapplyAftermath(databaseUrl: string): Promise<void> {
  assertSafeTestDatabaseUrl(databaseUrl);
  try {
    if ((await aftermathOrUnreadable(databaseUrl)).length === 0) return;
    await runMigrations(databaseUrl);
  } catch (error) {
    console.error(
      `[reapply heal failed] ${describeMigrationFailure(error)}. The ledger may be short: run the migration runner.`,
    );
  }
}

async function aftermathOrUnreadable(databaseUrl: string): Promise<string[]> {
  try {
    return await findReapplyAftermath(databaseUrl);
  } catch {
    return ["the ledger or the catalogue could not be read"];
  }
}
