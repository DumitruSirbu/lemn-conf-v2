import type { NeonQueryFunction } from "@neondatabase/serverless";

import { readMigrationFiles } from "../../src/migration-files.js";
import { PLATFORM_TABLES, TENANT_TABLES } from "./tenant-tables.js";

/**
 * The part of the seed-reapply helper that needs no connection of its own: the statements, the preconditions and the
 * comparators, all taking the driver they run on. `migration-ledger-probe.ts` supplies the real driver. The split is
 * what lets `migration-ledger-probe.test.ts` run the helper against a recording fake and stay an offline file: the
 * live-suite census classifies any test that imports a module calling `neon` as database-reaching.
 *
 * **Why a reapply that re-runs a seed file needs this at all.** `0009`, `0024`, `0025`, `0029`, `0034` and `0035` insert
 * into tenant tables without naming `organization_id`. `0055` removed the column default those inserts relied on, so
 * a forgotten ledger re-run fails 23502 at `0009`, and a ledger stranded at 1..8 fails there forever (ADR 0042
 * decision 4 and its 2026-12-15 notes; the M18 W9 plan, D5). One transaction therefore restores the default and
 * forgets the ledger together, so the only states a failure can leave are *defaults null, ledger complete* and
 * *defaults 2, ledger short*. The runner heals the second by re-applying `0055`, the last file of every forgotten suffix.
 */
export type ReapplySql = NeonQueryFunction<false, false>;

/** Lemnaria's organization id: the default `0037` to `0042` gave every tenant table, and the one the break-glass
 *  runbook's after-`0055` form restores. Written only in test support; `src` never names it (M-4). */
export const LEMNARIA_PRE_0055_DEFAULT_ORGANIZATION = 2;

export const ORGANIZATION_DEFAULT_DROP_FILE_NAME =
  "0055_organization_has_no_default.sql";

export const DROP_LEDGER_SQL = "drop table if exists schema_migrations";
export const FORGET_VERSIONS_SQL =
  "delete from schema_migrations where version = any($1::integer[])";

/** What the helper does to the ledger, in the same transaction as the default restore. */
export type LedgerChange =
  | { readonly kind: "drop-ledger" }
  | { readonly kind: "forget"; readonly versions: readonly number[] };

/** One statement of the helper's transaction: its text and the values bound to `$1…`. */
export interface ReapplyStatement {
  readonly text: string;
  readonly params: readonly unknown[];
}

const TABLE_NAME_SHAPE = /^[a-z][a-z0-9_]*$/;

/** The 27 restores, in `TENANT_TABLES`' order: the statement the break-glass runbook's after-`0055` form emits. */
export function restoreDefaultStatements(): ReapplyStatement[] {
  return TENANT_TABLES.map((table) => ({
    text: restoreDefaultText(table),
    params: [],
  }));
}

function restoreDefaultText(table: string): string {
  if (!TABLE_NAME_SHAPE.test(table)) {
    throw new Error(
      `Refusing to build an ALTER TABLE for "${table}": tenant table names are lower_snake_case literals.`,
    );
  }
  return (
    `alter table public.${table} alter column organization_id set default ` +
    String(LEMNARIA_PRE_0055_DEFAULT_ORGANIZATION)
  );
}

export function ledgerStatementFor(change: LedgerChange): ReapplyStatement {
  if (change.kind === "drop-ledger") {
    return { text: DROP_LEDGER_SQL, params: [] };
  }
  assertForgetIsHealable(change.versions);
  return { text: FORGET_VERSIONS_SQL, params: [change.versions] };
}

/** Everything the one transaction runs: the 27 restores, then the ledger change. */
export function seedReapplyStatements(
  change: LedgerChange,
): ReapplyStatement[] {
  return [...restoreDefaultStatements(), ledgerStatementFor(change)];
}

/**
 * The runner heals *defaults 2, ledger short* only if it will re-apply `0055`, and it refuses a ledger with a hole. So a
 * forget must be a run of versions ending at the last file on disk and reaching back at least to `0055`'s. Anything else
 * would commit the restore and leave a ledger no run repairs.
 */
function assertForgetIsHealable(versions: readonly number[]): void {
  const onDisk = readMigrationFiles();
  const lastVersion = Math.max(...onDisk.map((file) => file.version));
  const dropFile = onDisk.find(
    (file) => file.fileName === ORGANIZATION_DEFAULT_DROP_FILE_NAME,
  );
  const sorted = [...new Set(versions)].sort((a, b) => a - b);
  const first = sorted[0];
  const isSuffix =
    first !== undefined &&
    sorted.length === lastVersion - first + 1 &&
    sorted.every((version, index) => version === first + index);
  if (!isSuffix || dropFile === undefined || first > dropFile.version) {
    throw new Error(
      `Refusing to restore the organization defaults while forgetting versions [${versions.join(", ")}]: a forget ` +
        `must be every version from some version up to ${String(lastVersion)} and must include ` +
        `${ORGANIZATION_DEFAULT_DROP_FILE_NAME}, or the next runner run cannot drop the defaults again.`,
    );
  }
}

/**
 * Checks both preconditions on `sql`, then restores the 27 defaults and changes the ledger in **one** transaction.
 * Nothing is written when a precondition fails, and the second precondition is not read when the first fails (a
 * non-bypassing role would read a filtered `presets`).
 */
export async function prepareSeedReapplyOn(
  sql: ReapplySql,
  change: LedgerChange,
): Promise<void> {
  const statements = seedReapplyStatements(change);
  await assertRoleBypassesRowSecurity(sql);
  await assertNoSharedPresetPosition(sql);
  await sql.transaction((transaction) =>
    statements.map(({ text, params }) => transaction.query(text, [...params])),
  );
}

/**
 * Once `0054` is applied, re-running files 0002 to 0053 seeds tenant tables with no `app.org_id` (0009, 0024, 0025, 0029,
 * 0034 and 0035 do), which row security refuses to any role it binds. The re-run stays green only because the migration
 * owner bypasses row security, so a reapply asserts that first (ADR 0042 decision 4; the M18 W8b plan, section 3.1) and
 * fails here, naming the dependency, rather than inside a seed insert.
 */
export async function assertRoleBypassesRowSecurity(
  sql: ReapplySql,
): Promise<void> {
  const [role] = (await sql`
    select current_user as role_name, (rolbypassrls or rolsuper) as bypasses_row_security
    from pg_roles where rolname = current_user
  `) as { role_name: string; bypasses_row_security: boolean }[];

  if (role?.bypasses_row_security !== true) {
    throw new Error(
      `${role?.role_name ?? "the test role"} neither bypasses row security nor is a superuser: the re-run of ` +
        `0002 to 0053 (ADR 0042 decision 4) seeds tenant tables with no app.org_id and needs a bypassing owner ` +
        `once 0054 is applied (plan section 3.1)`,
    );
  }
}

/**
 * `0031` re-creates the global unique index on `presets.sort_position`, which `0050` dropped. It fails 23505 if two
 * presets hold one position, which two organizations may (ADR 0042, 2026-12-15 note, limit 1). A ledger forgotten
 * through `0031` would then strand at 30, so this is read before anything is written.
 */
export async function assertNoSharedPresetPosition(
  sql: ReapplySql,
): Promise<void> {
  const shared = (await sql`
    select sort_position from presets
    where sort_position is not null
    group by sort_position having count(*) > 1
    order by sort_position limit 5
  `) as { sort_position: number }[];

  if (shared.length > 0) {
    const positions = shared.map((row) => String(row.sort_position));
    throw new Error(
      `Presets share the sort_position(s) ${positions.join(", ")}: re-running 0031 would fail 23505 and strand the ` +
        `ledger (ADR 0042 decision 4, 2026-12-15 note, limit 1). Remove the leftover test organization's presets first.`,
    );
  }
}

/** A row of the catalogue read: a `public` table with an `organization_id` column, and whether the column has a default. */
export interface OrganizationColumnRow {
  readonly table_name: string;
  readonly has_default: boolean;
}

/**
 * What is wrong with the `organization_id` defaults, both ways with `TENANT_TABLES`: a tenant table the catalogue lacks,
 * a table with the column that is neither tenant nor platform, and any tenant table that still has a default. A read
 * of the wrong schema or column returns no tables and is reported as 27 missing, never as 27 clean defaults.
 */
export function organizationDefaultFindings(
  rows: readonly OrganizationColumnRow[],
): string[] {
  const found = new Map(rows.map((row) => [row.table_name, row.has_default]));
  const missing = TENANT_TABLES.filter((table) => !found.has(table)).map(
    (table) => `${table}: no organization_id column in the catalogue`,
  );
  const unexpected = rows
    .map((row) => row.table_name)
    .filter(
      (table) =>
        !TENANT_TABLES.includes(table) && !PLATFORM_TABLES.includes(table),
    )
    .map(
      (table) =>
        `${table}: organization_id on a table that is not a tenant table`,
    );
  const defaulted = TENANT_TABLES.filter(
    (table) => found.get(table) === true,
  ).map((table) => `${table}: organization_id still has a default`);
  return [...missing, ...unexpected, ...defaulted];
}

/** A ledger row as far as its level is concerned. */
export interface LedgerLevelRow {
  readonly version: number;
  readonly file_name: string;
}

/** What differs between the ledger and the files on disk, in both directions; empty when the ledger is complete. */
export function ledgerLevelFindings(
  ledger: readonly LedgerLevelRow[],
): string[] {
  const recorded = new Map(ledger.map((row) => [row.version, row.file_name]));
  const files = readMigrationFiles();
  const unrecorded = files
    .filter((file) => recorded.get(file.version) !== file.fileName)
    .map((file) => `${file.fileName}: not recorded in the ledger`);
  const unknown = ledger
    .filter((row) => !files.some((file) => file.version === row.version))
    .map((row) => `${row.file_name}: recorded, but no such file on disk`);
  return [...unrecorded, ...unknown];
}
