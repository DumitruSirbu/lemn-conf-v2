import { databaseNameOf } from "@lemnaria/persistence";

import { PROVISIONING_URL_VARIABLE } from "../../e2e-signup/support/run-environment";

// The platform command names the environment it believes it reaches, and refuses a database that environment does not
// own. This run's database is a test database, whose label under the command's own rule (`migration-target.ts`) is `test`.

export const TEST_DATABASE_NAME_LABEL = "test";

/**
 * The command is given the owner's connection under `MIGRATION_DATABASE_URL`; this proves that it names the same
 * database as the connection the run itself holds as `TEST_DATABASE_URL`, before any command is run. A name, never a URL.
 */
export function requireCommandOnTheRunsDatabase(
  environment: Record<string, string | undefined> = process.env,
): void {
  const own = databaseNameOfVariable(environment, "TEST_DATABASE_URL");
  const commands = databaseNameOfVariable(
    environment,
    "MIGRATION_DATABASE_URL",
  );
  if (own !== commands) {
    throw new Error(
      "MIGRATION_DATABASE_URL does not name the database TEST_DATABASE_URL names, so the platform command is not run",
    );
  }
}

function databaseNameOfVariable(
  environment: Record<string, string | undefined>,
  name: string,
): string {
  const value = environment[name]?.trim();
  if (value === undefined || value === "") {
    throw new Error(`${name} is not set`);
  }
  return databaseNameOf(value);
}

/** Playwright hands every server the runner's own environment, which holds the owner's connections: none needs them. */
export const WITHOUT_OWNER_CONNECTIONS = {
  TEST_DATABASE_URL: "",
  MIGRATION_DATABASE_URL: "",
};

export const WITHOUT_ANY_CONNECTION = {
  ...WITHOUT_OWNER_CONNECTIONS,
  DATABASE_URL: "",
  E2E_SERVER_DATABASE_URL: "",
  [PROVISIONING_URL_VARIABLE]: "",
};
