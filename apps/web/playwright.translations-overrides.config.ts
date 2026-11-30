import { assertSafeTestDatabaseUrl, loadEnvLocal } from "@lemnaria/persistence";
import { defineConfig, devices } from "@playwright/test";

import {
  FAKE_PRICE_BOOK_FLAG,
  FAKE_PRICE_BOOK_FLAG_ENABLED,
} from "./src/lib/server/fake-price-book-flag";
import { TRANSLATIONS_FILES_ONLY_FLAG } from "./src/lib/server/translations/files-only-flag";
import { secretOfThisRun } from "./tests/e2e/support/e2e-rate-limit-run";
import {
  FAKE_MAIL_SERVER_ENVIRONMENT,
  requireNoMailVariable,
  withholdMailVariables,
} from "./tests/e2e/support/fake-mail-environment";
import { publicOriginEnvironmentOf } from "./tests/e2e/support/public-origin-environment";
import {
  CUSTOMER_PAGE_PATH,
  READING_ORIGIN,
  READING_PORT,
  UNREACHABLE_ORIGIN,
  UNREACHABLE_PORT,
} from "./tests/e2e-overrides/servers";

// **The overrides-on run** (M14 C1; security read S8): the one place a server reads published translations from a database
// in a test. The suite's own config (`playwright.config.ts`) sets `LEMNARIA_TRANSLATIONS_FILES_ONLY` so no published text
// can move a key-based assertion; this config does the opposite, for one spec directory, and is therefore **not** part of
// `pnpm test:e2e`. Run it on purpose, with `pnpm test:e2e:translations-overrides`.
//
// Two servers, both `next start` of one production build (two `next dev` servers cannot share a directory):
//  - **reading**: the **test** database, with no files-only flag. It is `assertSafeTestDatabaseUrl`'s, never the
//    application's own, and never a preview or production one;
//  - **unreachable**: a database host no resolver answers, so the same pages show what a customer sees while the store is
//    down. It never holds a credential.
// The spec writes versions to the shared test database. Versions are append-only and are never deleted: it ends by
// appending an empty version and emptying the draft.

loadEnvLocal();
withholdMailVariables(process.env, console.log);
requireNoMailVariable(process.env);

const runSecret = secretOfThisRun();

const READING_URL = READING_ORIGIN;
const UNREACHABLE_URL = UNREACHABLE_ORIGIN;
const READINESS_PATH = `/ro${CUSTOMER_PAGE_PATH}`;
const BUILD_AND_SERVER_TIMEOUT_MS = 600_000;

/** No resolver answers a name under `.invalid` (RFC 6761), and it carries no credential of any database. */
const UNREACHABLE_DATABASE_URL =
  "postgres://nobody:nothing@translations-store.invalid/nowhere";

export default defineConfig({
  testDir: "./tests/e2e-overrides",
  testMatch: "**/*.overrides-on.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 180_000,
  reporter: [["list"]],
  use: {
    baseURL: READING_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        defaultBrowserType: "chromium",
      },
    },
  ],
  webServer: [
    {
      command: `${buildStep()}pnpm exec next start --port ${String(READING_PORT)}`,
      url: `${READING_URL}${READINESS_PATH}`,
      reuseExistingServer: false,
      timeout: BUILD_AND_SERVER_TIMEOUT_MS,
      env: {
        ...serverEnvironment(testDatabaseUrl(), READING_URL),
      },
    },
    {
      // Starts when the first server answers, so the build it shares is finished.
      command:
        `sh -c 'until curl -sf ${READING_URL}${READINESS_PATH} > /dev/null; do sleep 1; done; ` +
        `exec pnpm exec next start --port ${String(UNREACHABLE_PORT)}'`,
      url: `${UNREACHABLE_URL}${READINESS_PATH}`,
      reuseExistingServer: false,
      timeout: BUILD_AND_SERVER_TIMEOUT_MS,
      env: {
        ...serverEnvironment(UNREACHABLE_DATABASE_URL, UNREACHABLE_URL),
      },
    },
  ],
});

/** What every server of this run is given: the database it reads and nothing that would switch the loader to the files. */
function serverEnvironment(
  databaseUrl: string,
  origin: string,
): Record<string, string> {
  return {
    DATABASE_URL: databaseUrl,
    DIGEST_SECRET: runSecret,
    [FAKE_PRICE_BOOK_FLAG]: FAKE_PRICE_BOOK_FLAG_ENABLED,
    // Explicitly empty, so a value in the runner's own environment cannot opt the server into the files (ADR 0188 D3).
    [TRANSLATIONS_FILES_ONLY_FLAG]: "",
    ...FAKE_MAIL_SERVER_ENVIRONMENT,
    ...publicOriginEnvironmentOf(origin),
  };
}

/** The test database, guarded: never the application's own (ADR 0006), and a missing value is a failure, not a fallback. */
function testDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL?.trim();
  if (!url) {
    throw new Error(
      "TEST_DATABASE_URL is not set and was not found in .env.test.local. The overrides-on run writes versions, so it must " +
        "target the test database and never the application's own.",
    );
  }
  assertSafeTestDatabaseUrl(url);
  return url;
}

/**
 * The build both servers share. `E2E_TRANSLATIONS_REUSE_BUILD=1` skips it, for a developer re-running against the build the
 * last run made; a run that must prove the code as it stands leaves it unset.
 */
function buildStep(): string {
  return process.env.E2E_TRANSLATIONS_REUSE_BUILD === "1"
    ? ""
    : "pnpm run build && ";
}
