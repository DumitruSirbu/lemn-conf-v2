import {
  assertSafeTestDatabaseUrl,
  databaseNameOf,
} from "@lemnaria/persistence";

/**
 * The optional connection string the e2e server alone connects with: the application's role on the test database,
 * where the fixtures and the teardown keep `TEST_DATABASE_URL`, the owner. Read by `playwright.config.ts` and nowhere else.
 */
export const E2E_SERVER_DATABASE_URL_VARIABLE = "E2E_SERVER_DATABASE_URL";

const TEST_DATABASE_URL_VARIABLE = "TEST_DATABASE_URL";

/**
 * The `DATABASE_URL` the e2e server is started with: `testDatabaseUrl` unchanged when `serverOverride` is unset or
 * empty, else the override, once it is proved to be another role on the same server and database. The roles differ,
 * so host and database name are compared as parsed, never the strings. Every refusal names the variable and never
 * shows a value.
 */
export function serverDatabaseUrlOf(
  testDatabaseUrl: string,
  serverOverride: string | undefined,
): string {
  const override = serverOverride?.trim();
  if (override === undefined || override === "") return testDatabaseUrl;

  assertOverrideIsSafeTestDatabase(override);
  assertSameHostAndDatabase(testDatabaseUrl, override);
  return override;
}

function assertOverrideIsSafeTestDatabase(override: string): void {
  try {
    assertSafeTestDatabaseUrl(override);
  } catch (refusal) {
    const reason = refusal instanceof Error ? refusal.message : "";
    throw new Error(
      `${E2E_SERVER_DATABASE_URL_VARIABLE} was refused by the guard that also checks ` +
        `${TEST_DATABASE_URL_VARIABLE}. Its value is deliberately not shown. Reason: ${reason}`,
    );
  }
}

function assertSameHostAndDatabase(
  testDatabaseUrl: string,
  override: string,
): void {
  const test = hostAndDatabaseOf(testDatabaseUrl, TEST_DATABASE_URL_VARIABLE);
  const server = hostAndDatabaseOf(override, E2E_SERVER_DATABASE_URL_VARIABLE);
  if (test.host === server.host && test.databaseName === server.databaseName)
    return;

  throw new Error(
    `${E2E_SERVER_DATABASE_URL_VARIABLE} must name the same host and database as ` +
      `${TEST_DATABASE_URL_VARIABLE}; only the role may differ. Its value is deliberately not shown.`,
  );
}

interface HostAndDatabase {
  readonly host: string;
  readonly databaseName: string;
}

/** `new URL` raises an error that carries the whole input, password included, so it is caught here and never rethrown. */
function hostAndDatabaseOf(
  connectionUrl: string,
  variableName: string,
): HostAndDatabase {
  try {
    return {
      host: new URL(connectionUrl).host.toLowerCase(),
      databaseName: databaseNameOf(connectionUrl),
    };
  } catch {
    throw new Error(
      `${variableName} is not a connection string whose host and database can be read. Its value is deliberately not shown.`,
    );
  }
}
