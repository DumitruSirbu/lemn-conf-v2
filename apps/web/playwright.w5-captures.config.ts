import { assertSafeTestDatabaseUrl } from "@lemnaria/persistence";
import { defineConfig, devices } from "@playwright/test";
import { join } from "node:path";

import {
  SELECTION_DEBUG_FLAG,
  SELECTION_DEBUG_FLAG_ENABLED,
} from "./src/app/configurator/configure/selection-debug-availability";
import {
  FAKE_PRICE_BOOK_FLAG,
  FAKE_PRICE_BOOK_FLAG_ENABLED,
} from "./src/lib/server/fake-price-book-flag";
import {
  E2E_RATE_LIMIT_POLICY_FLAG,
  E2E_RATE_LIMIT_POLICY_FLAG_ENABLED,
} from "./src/lib/server/rate-limit/limit-policy";
import {
  TRANSLATIONS_FILES_ONLY_ENABLED,
  TRANSLATIONS_FILES_ONLY_FLAG,
} from "./src/lib/server/translations/files-only-flag";
import { secretOfThisRun } from "./tests/e2e/support/e2e-rate-limit-run";
import {
  E2E_SERVER_DATABASE_URL_VARIABLE,
  serverDatabaseUrlOf,
} from "./tests/e2e/support/e2e-server-database-url";
import {
  FAKE_MAIL_SERVER_ENVIRONMENT,
  requireNoMailVariable,
  withholdMailVariables,
} from "./tests/e2e/support/fake-mail-environment";
import { publicOriginEnvironmentOf } from "./tests/e2e/support/public-origin-environment";

// **M21 W5's captures** (plan section 3.f, S11): the consumer lock states of the editor and Step 1 at 390 x 844, on the
// e2e dev server, against the test database only. It is not part of `pnpm test:e2e`: the specs here are named
// `*.capture.ts`, which the default config does not match, and they write pictures, not assertions about a build.
//
// Run it on purpose, with the test database's two connection strings in the environment as `TEST_DATABASE_URL` and
// `E2E_SERVER_DATABASE_URL` (the second optional, as in `playwright.config.ts`), and `W5_CAPTURE_DIR` naming a
// directory outside the repository: a picture written inside the tree the dev server watches would reload the page
// under capture. No env file is read here, and `assertSafeTestDatabaseUrl` refuses any database this branch does not
// list.
//
// Organization 1 (the consumer platform) is reachable only through a mapped host, and a type is premium only through
// `cabinetTieringOf`, which a running server cannot change. So the server here is Lemnaria's own, and the spec rewrites
// the one document prop the lock list travels in (and answers the refusals the server would give): each rewrite must
// match exactly once, or the spec fails (a rewrite that matched nothing would be a picture of the unlocked page).
withholdMailVariables(process.env, console.log);
requireNoMailVariable(process.env);

const runSecret = secretOfThisRun();

const PORT = Number(process.env.W5_CAPTURE_PORT ?? 4330);
// `localhost`, not `127.0.0.1`: Next's dev server 403s static chunk requests whose Host does not match its origin.
const BASE_URL = `http://localhost:${String(PORT)}`;

const captureDirectory = process.env.W5_CAPTURE_DIR?.trim();
if (!captureDirectory) {
  throw new Error(
    "W5_CAPTURE_DIR is not set. The pictures are written outside the repository, so the dev server does not reload under them.",
  );
}

export default defineConfig({
  testDir: "./tests/e2e-captures",
  testMatch: "**/*.capture.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 240_000,
  reporter: [["list"]],
  outputDir: join(captureDirectory, "test-output"),
  // Removes the counters this run made, as the suite's does; the designs are removed by each spec's own fixture.
  globalTeardown: "./tests/e2e/global-teardown.ts",
  use: { baseURL: BASE_URL, trace: "off", screenshot: "off" },
  projects: [
    {
      name: "mobile",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
        defaultBrowserType: "chromium",
        // A document the spec rewrites is fulfilled by the runner, and Chromium then classes it as outside the local network:
        // its own `localhost` chunks and the dev server's HMR socket are refused (`ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS`)
        // and the page never hydrates. The check is off for the browser of this run only, which loads nothing but the dev server.
        launchOptions: {
          args: ["--disable-features=LocalNetworkAccessChecks"],
        },
      },
    },
  ],
  webServer: {
    command: `pnpm exec next dev --port ${String(PORT)}`,
    url: `${BASE_URL}/ro/d/e2e-readiness-probe`,
    reuseExistingServer: false,
    env: {
      DATABASE_URL: serverDatabaseUrlOf(
        testDatabaseUrl(),
        process.env[E2E_SERVER_DATABASE_URL_VARIABLE],
      ),
      [SELECTION_DEBUG_FLAG]: SELECTION_DEBUG_FLAG_ENABLED,
      [E2E_RATE_LIMIT_POLICY_FLAG]: E2E_RATE_LIMIT_POLICY_FLAG_ENABLED,
      DIGEST_SECRET: runSecret,
      [FAKE_PRICE_BOOK_FLAG]: FAKE_PRICE_BOOK_FLAG_ENABLED,
      [TRANSLATIONS_FILES_ONLY_FLAG]: TRANSLATIONS_FILES_ONLY_ENABLED,
      ...FAKE_MAIL_SERVER_ENVIRONMENT,
      ...publicOriginEnvironmentOf(BASE_URL),
      ...trustedHostSourceOfTheRun(),
    },
    timeout: 120_000,
  },
});

/** The test database, guarded: a missing value is a failure and never a fallback to another database (ADR 0006). */
function testDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL?.trim();
  if (!url) {
    throw new Error(
      "TEST_DATABASE_URL is not set. The captures write designs, so they must target the test database and never the application's own.",
    );
  }
  assertSafeTestDatabaseUrl(url);
  return url;
}

/**
 * M21 W7's `consumer-pdf.capture.ts` reaches a consumer organization through a mapped host, so its server reads the host
 * (`TRUSTED_HOST_SOURCE=host`). Set only for a run that names that spec's manifest, so W5's runs are as they were; the
 * host `localhost` stays unmapped and answers with the fallback organization either way.
 */
function trustedHostSourceOfTheRun(): Record<string, string> {
  return process.env.W7_MANIFEST?.trim() ? { TRUSTED_HOST_SOURCE: "host" } : {};
}
