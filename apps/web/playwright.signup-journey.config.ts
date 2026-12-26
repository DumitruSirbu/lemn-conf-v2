import { defineConfig, devices } from "@playwright/test";

import { FAKE_PRICE_BOOK_FLAG } from "./src/lib/server/fake-price-book-flag";
import { PUBLIC_ORIGIN_VARIABLE } from "./src/lib/server/public-origin-variable";
import { E2E_RATE_LIMIT_POLICY_FLAG } from "./src/lib/server/rate-limit/limit-policy";
import {
  TRANSLATIONS_FILES_ONLY_ENABLED,
  TRANSLATIONS_FILES_ONLY_FLAG,
} from "./src/lib/server/translations/files-only-flag";
import { secretOfThisRun } from "./tests/e2e/support/e2e-rate-limit-run";
import {
  FAKE_MAIL_FLAG_NAME,
  requireNoMailVariable,
  withholdMailVariables,
} from "./tests/e2e/support/fake-mail-environment";
import {
  markerOfThisRun,
  settleDatabaseEnvironment,
} from "./tests/e2e-signup/support/run-environment";
import {
  FRONT_PORT,
  HOST_RESOLVER_RULES,
  INVENTED_GOOGLE_APP_PASSWORD,
  INVENTED_GOOGLE_EMAIL,
  INVENTED_LEAD_ADDRESS,
  INVENTED_TURNSTILE_SECRET,
  MAIL_CONTROL_PORT,
  MAIL_PORT,
  NEXT_PORT,
  PUBLIC_ORIGIN,
  READINESS_URL,
  SIGNUP_ORIGIN,
  SIGNUP_HOST,
  TENANT_APEX,
} from "./tests/e2e-signup-journey/servers";
import { requireCommandOnTheRunsDatabase } from "./tests/e2e-signup-journey/support/command-target";
import { snapshotStampsFile } from "./tests/e2e-signup-journey/support/run-files";
import { FIXED_TURNSTILE_SITE_KEY } from "./tests/e2e-signup/servers";

// **The journey run** (M23 W6, decision D10): one organization, from the sign-up form to a suspension, through the real
// pages and the real mail adapter. A production build is served with the sign-up surface on, an https front before it
// (see `playwright.signup.config.ts` for why), and a browser that maps every host of the run to that front, port
// included, so that no address in a mail or a redirect needs a port. It writes organizations to the test database, so it
// is **not** part of `pnpm test:e2e` and CI never runs it: run it on purpose, with `pnpm test:e2e:signup-journey`, from a
// shell that holds `TEST_DATABASE_URL`, `DATABASE_URL` or `E2E_SERVER_DATABASE_URL`, `PROVISIONING_DATABASE_URL` and
// `MIGRATION_DATABASE_URL` (the last for the platform command), all on `lemn_conf_m23_test`.
//
// The server reaches no network but the database and a local double of Gmail's mail server. The fake mail sender is not
// used: the real adapter is given invented credentials, its DNS answer for `smtp.gmail.com` and its TLS connection are
// redirected to `tests/e2e-signup-journey/support/mail-double.mjs` by an `--import` preload, siteverify is answered by
// the same preload, and every other host is refused (`tests/e2e-signup/support/outbound-stub.mjs`, loaded first).
//
// A failed run keeps a trace and a screenshot. A trace holds the page's requests and typed values, so it holds the test
// sign-up's link and password: throwaway values on a test database, but the files are not to be shared or attached.

withholdMailVariables(process.env, console.log);
requireNoMailVariable(process.env);

const databases = settleDatabaseEnvironment();
requireCommandOnTheRunsDatabase();
markerOfThisRun();
const runSecret = secretOfThisRun();

// Nothing the runner inherited may switch these on: the ceilings have no e2e twin, no network source is named so every
// request is one block, the fake price book is never used (the new organization's book is the real template), and the
// fake mail sender is not what this run tests.
for (const name of [
  "CLIENT_NETWORK_SOURCE",
  E2E_RATE_LIMIT_POLICY_FLAG,
  FAKE_PRICE_BOOK_FLAG,
  FAKE_MAIL_FLAG_NAME,
]) {
  Reflect.deleteProperty(process.env, name);
}

const BUILD_AND_SERVER_TIMEOUT_MS = 600_000;
const WHOLE_JOURNEY_TIMEOUT_MS = 900_000;
const OUTBOUND_STUB = "./tests/e2e-signup/support/outbound-stub.mjs";
const JOURNEY_PRELOAD =
  "./tests/e2e-signup-journey/support/journey-preload.mjs";
/** Playwright hands every server the runner's own environment, which holds the owner's connections: none needs them. */
const WITHOUT_OWNER_CONNECTIONS = {
  TEST_DATABASE_URL: "",
  MIGRATION_DATABASE_URL: "",
};
const WITHOUT_ANY_CONNECTION = {
  ...WITHOUT_OWNER_CONNECTIONS,
  DATABASE_URL: "",
  E2E_SERVER_DATABASE_URL: "",
  PROVISIONING_DATABASE_URL: "",
};
const MAIL_DOUBLE_ENVIRONMENT = {
  E2E_JOURNEY_MAIL_PORT: String(MAIL_PORT),
  E2E_JOURNEY_MAIL_CONTROL_PORT: String(MAIL_CONTROL_PORT),
};

export default defineConfig({
  testDir: "./tests/e2e-signup-journey",
  testMatch: "**/*.journey.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: WHOLE_JOURNEY_TIMEOUT_MS,
  reporter: [["list"]],
  // Counts what the run made, removes it, and fails if anything of it is left or a budget was passed.
  globalSetup: "./tests/e2e-signup-journey/global-setup.ts",
  use: {
    baseURL: SIGNUP_ORIGIN,
    ignoreHTTPSErrors: true,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    // Chromium alone: every host of the run is mapped to the https front, which listens on a port of its own.
    launchOptions: {
      args: [`--host-resolver-rules=${HOST_RESOLVER_RULES}`],
    },
  },
  projects: [
    {
      name: "journey",
      use: { ...devices["Desktop Chrome"], defaultBrowserType: "chromium" },
    },
  ],
  webServer: [
    {
      command: "node tests/e2e-signup-journey/support/mail-double.mjs",
      port: MAIL_CONTROL_PORT,
      reuseExistingServer: false,
      timeout: BUILD_AND_SERVER_TIMEOUT_MS,
      env: { ...WITHOUT_ANY_CONNECTION, ...MAIL_DOUBLE_ENVIRONMENT },
    },
    {
      command: `${buildStep()}NODE_OPTIONS="$NODE_OPTIONS --import=${OUTBOUND_STUB} --import=${JOURNEY_PRELOAD}" exec pnpm exec next start --hostname localhost --port ${String(NEXT_PORT)}`,
      url: READINESS_URL,
      reuseExistingServer: false,
      timeout: BUILD_AND_SERVER_TIMEOUT_MS,
      env: {
        DATABASE_URL: databases.serverUrl,
        ...WITHOUT_OWNER_CONNECTIONS,
        DIGEST_SECRET: runSecret,
        NEXT_TELEMETRY_DISABLED: "1",
        TRUSTED_HOST_SOURCE: "host",
        TENANT_APEX,
        PLATFORM_SIGNUP_HOST: SIGNUP_HOST,
        TURNSTILE_SITE_KEY: FIXED_TURNSTILE_SITE_KEY,
        TURNSTILE_SECRET_KEY: INVENTED_TURNSTILE_SECRET,
        GOOGLE_EMAIL: INVENTED_GOOGLE_EMAIL,
        GOOGLE_APP_PASSWORD: INVENTED_GOOGLE_APP_PASSWORD,
        LEAD_NOTIFICATION_ADDRESS: INVENTED_LEAD_ADDRESS,
        [TRANSLATIONS_FILES_ONLY_FLAG]: TRANSLATIONS_FILES_ONLY_ENABLED,
        [PUBLIC_ORIGIN_VARIABLE]: PUBLIC_ORIGIN,
        E2E_JOURNEY_EVENTS_FILE: snapshotStampsFile(),
        ...MAIL_DOUBLE_ENVIRONMENT,
      },
    },
    {
      command: "node tests/e2e-signup/support/https-front.mjs",
      port: FRONT_PORT,
      reuseExistingServer: false,
      timeout: BUILD_AND_SERVER_TIMEOUT_MS,
      env: {
        ...WITHOUT_ANY_CONNECTION,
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
