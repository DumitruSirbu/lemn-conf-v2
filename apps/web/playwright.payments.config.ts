import { defineConfig, devices } from "@playwright/test";

import {
  TRANSLATIONS_FILES_ONLY_ENABLED,
  TRANSLATIONS_FILES_ONLY_FLAG,
} from "./src/lib/server/translations/files-only-flag";
import { secretOfThisRun } from "./tests/e2e/support/e2e-rate-limit-run";
import { FAKE_MAIL_SERVER_ENVIRONMENT } from "./tests/e2e/support/fake-mail-environment";
import { publicOriginEnvironmentOf } from "./tests/e2e/support/public-origin-environment";
import {
  settlePaymentRunEnvironment,
  signingSecretOfThisRun,
  WITHOUT_PRIVILEGED_CONNECTIONS,
} from "./tests/e2e-payments/support/run-environment";
import { JOURNEY_PORT } from "./tests/e2e-payments/support/servers";

// **The payment journey** (M22 plan D31, W3b-12): `next dev` with the mock provider selected under a secret made for the
// run, `TRUSTED_HOST_SOURCE=host` and a planted `platform.localhost` row for organization 1. It writes a host row, a test
// account and payments to the test database, so it is **not** part of `pnpm test:e2e` and CI never runs it: run it on
// purpose, with `pnpm test:e2e:payments`, from a shell that holds `TEST_DATABASE_URL` (the owner, for the run's own
// rows) and `E2E_SERVER_DATABASE_URL` (the application role, for the server). `PAYMENT_CAPTURE_DIR`, a directory outside
// the repository, also keeps pictures of each state.

const databaseUrl = settlePaymentRunEnvironment();
const runSecret = secretOfThisRun();

const LOCALHOST_ORIGIN = `http://localhost:${String(JOURNEY_PORT)}`;

export default defineConfig({
  testDir: "./tests/e2e-payments",
  testMatch: "**/*.payments.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 240_000,
  reporter: [["list"]],
  use: {
    // Chromium resolves `*.localhost` to this machine and treats it as secure, so the `__Host-` session cookie holds.
    baseURL: `http://platform.localhost:${String(JOURNEY_PORT)}`,
    trace: "off",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "mobile",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
        defaultBrowserType: "chromium",
      },
    },
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        defaultBrowserType: "chromium",
      },
    },
  ],
  webServer: {
    command: `pnpm exec next dev --hostname localhost --port ${String(JOURNEY_PORT)}`,
    url: `${LOCALHOST_ORIGIN}/ro/account/login`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      ...WITHOUT_PRIVILEGED_CONNECTIONS,
      DATABASE_URL: databaseUrl,
      DIGEST_SECRET: runSecret,
      TRUSTED_HOST_SOURCE: "host",
      PAYMENT_PROVIDER: "mock",
      MOCK_PAYMENT_SIGNING_SECRET: signingSecretOfThisRun(),
      [TRANSLATIONS_FILES_ONLY_FLAG]: TRANSLATIONS_FILES_ONLY_ENABLED,
      ...FAKE_MAIL_SERVER_ENVIRONMENT,
      ...publicOriginEnvironmentOf(LOCALHOST_ORIGIN),
    },
  },
});
