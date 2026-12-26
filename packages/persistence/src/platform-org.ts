/**
 * `pnpm platform:org <environment> list | suspend <slug> | reactivate <slug> | expire-signups`: the platform operator's
 * command (docs/runbooks/suspending-an-organization.md). Exit 0 for a listing, a done action and an action already done;
 * exit 1 for a refusal, a failure and an outcome that is not known. Results and refusals go to stdout, faults to stderr.
 *
 * The arguments are read whole before any variable is read, and the declared environment is checked against the
 * database `MIGRATION_DATABASE_URL` names (ADR 0169) before any connection is opened.
 */

import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { loadEnvLocal } from "./load-env.js";
import { assertDeclaredEnvironmentReaches } from "./migration-target.js";
import { databaseNameOf } from "./open-database.js";
import {
  parsePlatformArguments,
  printedDatabaseOf,
  runPlatformCommand,
} from "./platform-organization.js";
import type { PlatformTarget } from "./platform-organization.js";
import {
  describePlatformFailure,
  describePlatformResult,
  isRefusal,
} from "./platform-organization-report.js";
import { readMigrationDatabaseUrl } from "./read-database-url.js";

// Compared as real paths: `import.meta.url` percent-encodes a space and `process.argv[1]` does not (ADR 0013), and
// Node resolves a symlinked script for the module but not for `argv[1]`, so a link to this file would otherwise exit 0
// having done nothing.
const invokedPath = process.argv[1];
const isDirectCliInvocation =
  invokedPath !== undefined &&
  realpathSync(fileURLToPath(import.meta.url)) === realpathSync(invokedPath);

if (isDirectCliInvocation) {
  await runPlatformOrganizationCli();
}

async function runPlatformOrganizationCli(): Promise<void> {
  try {
    const { environment, command } = parsePlatformArguments(process.argv);
    loadEnvLocal();
    const target = reachedTarget(environment);
    const result = await runPlatformCommand({ target, command });
    for (const line of describePlatformResult(
      result,
      printedDatabaseOf(target),
    ))
      console.log(line);
    if (isRefusal(result)) process.exitCode = 1;
  } catch (error) {
    // Only the error's own name and message reach the operator: a driver error's properties are where a connection
    // string hides.
    console.error(describePlatformFailure(error));
    process.exitCode = 1;
  }
}

function reachedTarget(environment: string): PlatformTarget {
  const connectionUrl = readMigrationDatabaseUrl();
  const databaseName = databaseNameOf(connectionUrl);
  assertDeclaredEnvironmentReaches({ environment, databaseName });
  return {
    connectionUrl,
    readFrom: "MIGRATION_DATABASE_URL",
    databaseName,
    environment,
  };
}
