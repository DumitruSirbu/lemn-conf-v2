import { defineConfig, devices } from "@playwright/test";

import { FAKE_PRICE_BOOK_FLAG } from "./src/lib/server/fake-price-book-flag";
import { E2E_RATE_LIMIT_POLICY_FLAG } from "./src/lib/server/rate-limit/limit-policy";
import {
  TRANSLATIONS_FILES_ONLY_ENABLED,
  TRANSLATIONS_FILES_ONLY_FLAG,
} from "./src/lib/server/translations/files-only-flag";
import { secretOfThisRun } from "./tests/e2e/support/e2e-rate-limit-run";
import {
  FAKE_MAIL_SERVER_ENVIRONMENT,
  requireNoMailVariable,
  withholdMailVariables,
} from "./tests/e2e/support/fake-mail-environment";
import { publicOriginEnvironmentOf } from "./tests/e2e/support/public-origin-environment";
import {
  DOCUMENTED_TEST_SECRET,
  E2E_CHALLENGE_TOKEN,
  FIXED_TURNSTILE_SITE_KEY,
  FRONT_PORT,
  LOOPBACK_ORIGIN,
  NEXT_PORT,
  READINESS_URL,
  SIGNUP_HOST,
  TENANT_APEX,
} from "./tests/e2e-signup/servers";
import {
  markerOfThisRun,
  settleDatabaseEnvironment,
} from "./tests/e2e-signup/support/run-environment";

// **The sign-up run** (M23 W5-S6): a production build served with the sign-up surface on, a small https front before
// it, and a browser that maps `*.lemnaria-e2e.test` to this machine. It writes organizations to the test database, so it
// is **not** part of `pnpm test:e2e` and CI never runs it: run it on purpose, with `pnpm test:e2e:signup`, from a shell
// that holds `TEST_DATABASE_URL` (the owner), `DATABASE_URL` or `E2E_SERVER_DATABASE_URL` (the application role) and
// `PROVISIONING_DATABASE_URL`, all three on `lemn_conf_m23_test`. It refuses to start without any one of them.
//
// Why a front: the enforced policy carries `upgrade-insecure-requests`, which turns every script of a page on a
// non-loopback name into https, so over plain http the page never starts; and with the policy bypassed the browser
// sends no `Sec-Fetch-Site`, so every POST answers `403` cross-site. Over https, with a certificate the front makes at
// start, everything works with the policy as served (measured 2026-12-26, plan section 9).
//
// The server reaches no network but the database: `tests/e2e-signup/support/outbound-stub.mjs` is loaded into it and
// answers siteverify (only for the configured secret and the double's one token) and the breached-password range, and
// refuses any other host, whether `fetch` or `node:http(s)` asks.
//
// A failed run keeps a trace and a screenshot (`retain-on-failure`, `only-on-failure`). A trace holds the page's requests
// and its typed values, so it holds the test sign-up's token and password: they are throwaway values on a test database,
// but the files are not to be shared or attached anywhere.

withholdMailVariables(process.env, console.log);
requireNoMailVariable(process.env);

const databases = settleDatabaseEnvironment();
markerOfThisRun();
const runSecret = secretOfThisRun();

// Nothing the runner inherited may switch these on: the ceilings have no e2e twin, no network source is named so every
// request is one block, and the plan forbids the fake price book (the new organization's book is the real template).
for (const name of [
  "CLIENT_NETWORK_SOURCE",
  E2E_RATE_LIMIT_POLICY_FLAG,
  FAKE_PRICE_BOOK_FLAG,
]) {
  Reflect.deleteProperty(process.env, name);
}

const BUILD_AND_SERVER_TIMEOUT_MS = 600_000;
const OUTBOUND_STUB = "./tests/e2e-signup/support/outbound-stub.mjs";

export default defineConfig({
  testDir: "./tests/e2e-signup",
  testMatch: "**/*.signup.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  reporter: [["list"]],
  // Counts what the run made, removes it, and fails if anything of it is left or a budget was passed.
  globalSetup: "./tests/e2e-signup/global-setup.ts",
  use: {
    baseURL: `https://${SIGNUP_HOST}:${String(FRONT_PORT)}`,
    ignoreHTTPSErrors: true,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    // Chromium alone: the one name no resolver answers is mapped to this machine for every host under the apex.
    launchOptions: {
      args: [`--host-resolver-rules=MAP *.${TENANT_APEX} 127.0.0.1`],
    },
  },
  projects: [
    {
      name: "mobile",
      testIgnore: "**/*.desktop.signup.spec.ts",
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
      testMatch: "**/*.desktop.signup.spec.ts",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        defaultBrowserType: "chromium",
      },
    },
  ],
  webServer: [
    {
      command: `${buildStep()}NODE_OPTIONS="$NODE_OPTIONS --import=${OUTBOUND_STUB}" exec pnpm exec next start --hostname localhost --port ${String(NEXT_PORT)}`,
      url: READINESS_URL,
      reuseExistingServer: false,
      timeout: BUILD_AND_SERVER_TIMEOUT_MS,
      env: {
        DATABASE_URL: databases.serverUrl,
        DIGEST_SECRET: runSecret,
        NEXT_TELEMETRY_DISABLED: "1",
        TRUSTED_HOST_SOURCE: "host",
        TENANT_APEX,
        PLATFORM_SIGNUP_HOST: SIGNUP_HOST,
        TURNSTILE_SITE_KEY: FIXED_TURNSTILE_SITE_KEY,
        TURNSTILE_SECRET_KEY: DOCUMENTED_TEST_SECRET,
        E2E_CHALLENGE_TOKEN,
        [TRANSLATIONS_FILES_ONLY_FLAG]: TRANSLATIONS_FILES_ONLY_ENABLED,
        ...FAKE_MAIL_SERVER_ENVIRONMENT,
        ...publicOriginEnvironmentOf(LOOPBACK_ORIGIN),
      },
    },
    {
      command: "node tests/e2e-signup/support/https-front.mjs",
      port: FRONT_PORT,
      reuseExistingServer: false,
      timeout: BUILD_AND_SERVER_TIMEOUT_MS,
      env: {
        E2E_SIGNUP_FRONT_PORT: String(FRONT_PORT),
        E2E_SIGNUP_NEXT_PORT: String(NEXT_PORT),
      },
    },
  ],
});

/**
 * The build the server is started from. `E2E_SIGNUP_REUSE_BUILD=1` skips it, for a developer re-running against the
 * build the last run made; a run that must prove the code as it stands leaves it unset.
 */
function buildStep(): string {
  return process.env.E2E_SIGNUP_REUSE_BUILD === "1" ? "" : "pnpm run build && ";
}
