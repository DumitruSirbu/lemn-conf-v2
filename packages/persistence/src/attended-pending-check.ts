/**
 * `migrate:attended-pending-check`: the pipeline's refusal to run while a migration that needs an operator is still
 * pending (ADR 0096 decision 5, as amended by M18 W8b option (c)). Its static half, `migrate:unattended-check`, keeps
 * the attended list honest; this half reads the ledger and refuses while any listed file has not been applied by hand.
 * Once the owner has applied them, nothing is pending and the pipeline runs normally.
 *
 * It reads the ledger through `readDeployedSchema`, as `migrate:status` does, so it opens no connection of its own
 * (`connection-opening-census.test.ts`). The environment is a required argument and the credential is
 * `MIGRATION_DATABASE_URL`, both checked before any read (docs/decisions/0169).
 */

import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { ATTENDED_MIGRATIONS } from "./attended-migrations.js";
import { loadEnvLocal } from "./load-env.js";
import { describeErrorType, isPrintableFailure } from "./migration-errors.js";
import { readMigrationFiles } from "./migration-files.js";
import type { MigrationFile } from "./migration-files.js";
import { planPendingMigrations } from "./migration-plan.js";
import { readDeployedSchema } from "./migrate-status.js";
import type { MigrationLedgerReading } from "./migration-status.js";
import {
  assertDeclaredEnvironmentReaches,
  printReachedDatabaseName,
  readDeclaredEnvironment,
} from "./migration-target.js";
import { databaseNameOf } from "./open-database.js";
import { readMigrationDatabaseUrl } from "./read-database-url.js";

const COMMAND_NAME = "migrate:attended-pending-check";
const LINE_PREFIX = "[migrate:attended-pending]";
const DEPLOY_ORDER_RUNBOOK = "docs/runbooks/m18-deploy-order.md";

/** What a run decided: the exit code and the text that goes with it (stdout when clear, stderr when refused). */
export interface AttendedPendingVerdict {
  readonly exitCode: 0 | 1;
  readonly output: string;
}

export type LedgerReader = (
  connectionUrl: string,
) => Promise<MigrationLedgerReading>;

/**
 * The attended files the ledger leaves pending, in version order. An absent ledger means every file is pending. A
 * ledger `planPendingMigrations` refuses (ahead of the checkout, a hole, a rename, a changed checksum) throws: it is
 * never read as "nothing pending".
 */
export function pendingAttendedMigrations(
  files: readonly MigrationFile[],
  ledger: MigrationLedgerReading,
  attendedFileNames: readonly string[],
): MigrationFile[] {
  const pending =
    ledger.kind === "absent"
      ? [...files]
      : planPendingMigrations(files, ledger.applied);
  return pending.filter((file) => attendedFileNames.includes(file.fileName));
}

/** Decides one run, every refusal included. Nothing is read from the database until the environment and the credential
 *  have been checked, and a thrown error is a refusal that prints this package's own message only (ADR 0146). */
export async function checkAttendedMigrationsPending({
  argv,
  readLedger = readLedgerOf,
}: {
  readonly argv: readonly string[];
  readonly readLedger?: LedgerReader;
}): Promise<AttendedPendingVerdict> {
  try {
    const environment = readDeclaredEnvironment(argv, COMMAND_NAME);
    const connectionUrl = readMigrationDatabaseUrl();
    const databaseName = databaseNameOf(connectionUrl);
    assertDeclaredEnvironmentReaches({ environment, databaseName });

    const pending = pendingAttendedMigrations(
      readMigrationFiles(),
      await readLedger(connectionUrl),
      ATTENDED_MIGRATIONS,
    );
    const target = {
      environment,
      databaseName: printReachedDatabaseName({ databaseName, environment }),
    };
    return pending.length === 0
      ? { exitCode: 0, output: describeNothingPending(target) }
      : { exitCode: 1, output: describePendingRefusal(pending, target) };
  } catch (error) {
    return { exitCode: 1, output: describeFailure(error) };
  }
}

async function readLedgerOf(
  connectionUrl: string,
): Promise<MigrationLedgerReading> {
  const reading = await readDeployedSchema(
    connectionUrl,
    "MIGRATION_DATABASE_URL",
  );
  return reading.ledger;
}

interface ReachedTarget {
  readonly environment: string;
  readonly databaseName: string;
}

/** Says so on the clean path: a check that prints nothing when it passes looks like one that never ran (ADR 0013). */
function describeNothingPending(target: ReachedTarget): string {
  return (
    `${LINE_PREFIX} ${target.environment} (${target.databaseName}) — no attended migration is pending; ` +
    `the pipeline may migrate.`
  );
}

function describePendingRefusal(
  pending: readonly MigrationFile[],
  target: ReachedTarget,
): string {
  const namedFiles = pending.map((file) => `${LINE_PREFIX}   ${file.fileName}`);
  return [
    `${LINE_PREFIX} ${target.environment} (${target.databaseName}) — refusing to migrate: ` +
      `${String(pending.length)} attended migration(s) are pending, and the pipeline never applies those:`,
    ...namedFiles,
    `${LINE_PREFIX} Apply these by hand per ${DEPLOY_ORDER_RUNBOOK} (ADR 0096 decision 5), ` +
      `then re-run this workflow.`,
  ].join("\n");
}

/** Never the error object or its `cause`: a driver error's properties are where a connection string hides (ADR 0008). */
function describeFailure(error: unknown): string {
  return isPrintableFailure(error)
    ? `${LINE_PREFIX} ${error.name}: ${error.message}`
    : `${LINE_PREFIX} failed with an unexpected ${describeErrorType(error)}.`;
}

// As in `migrate.ts`: `import.meta.url` percent-encodes a space and `process.argv[1]` does not (ADR 0013).
const invokedPath = process.argv[1];
const isDirectCliInvocation =
  invokedPath !== undefined &&
  resolve(fileURLToPath(import.meta.url)) === resolve(invokedPath);

if (isDirectCliInvocation) {
  loadEnvLocal();
  await reportAttendedPending();
}

async function reportAttendedPending(): Promise<void> {
  const verdict = await checkAttendedMigrationsPending({ argv: process.argv });
  if (verdict.exitCode === 0) console.log(verdict.output);
  else console.error(verdict.output);
  process.exitCode = verdict.exitCode;
}
