import { defineConfig } from "@playwright/test";

import {
  TRANSLATIONS_FILES_ONLY_ENABLED,
  TRANSLATIONS_FILES_ONLY_FLAG,
} from "./src/lib/server/translations/files-only-flag";
import { secretOfThisRun } from "./tests/e2e/support/e2e-rate-limit-run";
import { OFF_PORT, REFUSED_PORT } from "./tests/e2e-payments/support/servers";
import {
  settlePaymentRunEnvironment,
  signingSecretOfThisRun,
} from "./tests/e2e-payments/support/run-environment";

// **The production-build check** (M22 §13.4 W3b-12): the built application with `VERCEL_ENV=production`, twice over one
// build, with no payment variable and with the mock selected and therefore refused. It plants a host row on the test
// database, so it is not part of `pnpm test:e2e` and CI never runs it: run it on purpose, with
// `pnpm test:e2e:payments-production`, from the same shell as the payment journey. It asks by HTTP alone, no browser.

const databaseUrl = settlePaymentRunEnvironment();

const SERVER_ENVIRONMENT = {
  DATABASE_URL: databaseUrl,
  DIGEST_SECRET: secretOfThisRun(),
  NEXT_TELEMETRY_DISABLED: "1",
  TRUSTED_HOST_SOURCE: "host",
  VERCEL_ENV: "production",
  [TRANSLATIONS_FILES_ONLY_FLAG]: TRANSLATIONS_FILES_ONLY_ENABLED,
};

function serverOn(port: number, payments: Record<string, string>) {
  return {
    command: `pnpm exec next start --hostname localhost --port ${String(port)}`,
    url: `http://localhost:${String(port)}/ro/account/login`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: { ...SERVER_ENVIRONMENT, ...payments },
  };
}

export default defineConfig({
  testDir: "./tests/e2e-payments",
  testMatch: "**/*.production.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  // The hooks wait for each server to read the planted host row.
  timeout: 150_000,
  reporter: [["list"]],
  webServer: [
    serverOn(OFF_PORT, {}),
    serverOn(REFUSED_PORT, {
      PAYMENT_PROVIDER: "mock",
      MOCK_PAYMENT_SIGNING_SECRET: signingSecretOfThisRun(),
    }),
  ],
});
