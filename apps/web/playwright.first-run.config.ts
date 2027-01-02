import { defineConfig, type PlaywrightTestConfig } from "@playwright/test";

import journey from "./playwright.signup-journey.config";
import {
  PLANTED_SERVER_ERROR,
  serverErrorsFile,
} from "./tests/e2e-first-run/support/faults";

// **The first-run pass** (M20 W3 slice S5): every page of the census, on an organization provisioned by this run through
// the real sign-up pages. It is the journey run's build, servers, browser rules, setup and teardown, with one thing
// added: the server's `console.error` lines are kept, so that a page is judged by what the server said too. It writes an
// organization to the test database, so it is **not** part of `pnpm test:e2e` and CI never runs it: run it on purpose,
// with `pnpm test:e2e:first-run`, from a shell holding the connections `playwright.signup-journey.config.ts` names.

const JOURNEY_PRELOAD_IMPORT =
  "--import=./tests/e2e-signup-journey/support/journey-preload.mjs";
const SERVER_ERRORS_PRELOAD_IMPORT =
  "--import=./tests/e2e-first-run/support/server-errors-preload.mjs";
const WHOLE_PASS_TIMEOUT_MS = 2_700_000;
// Playwright Test bounds neither an action nor a navigation by default: one control that never answers would spend the
// whole pass, and the rows after it would never be judged.
const ACTION_TIMEOUT_MS = 30_000;
const NAVIGATION_TIMEOUT_MS = 60_000;
/** Above the 5 s default: a page's first visit on a cold server must not read as a defect. */
const EXPECT_TIMEOUT_MS = 15_000;

export default defineConfig({
  ...journey,
  testDir: "./tests/e2e-first-run",
  testMatch: "**/*.census.spec.ts",
  timeout: WHOLE_PASS_TIMEOUT_MS,
  expect: { timeout: EXPECT_TIMEOUT_MS },
  use: {
    ...journey.use,
    actionTimeout: ACTION_TIMEOUT_MS,
    navigationTimeout: NAVIGATION_TIMEOUT_MS,
  },
  webServer: withServerErrorsKept(journey),
});

function withServerErrorsKept({ webServer }: PlaywrightTestConfig) {
  const servers = [webServer ?? []].flat();
  const isTheApplication = ({ command }: { readonly command: string }) =>
    command.includes(JOURNEY_PRELOAD_IMPORT);
  if (!servers.some(isTheApplication)) {
    throw new Error(
      "first run: no server of the journey loads its preload, so the server's errors would not be kept",
    );
  }
  return servers.map((server) =>
    isTheApplication(server)
      ? {
          ...server,
          command: server.command.replace(
            JOURNEY_PRELOAD_IMPORT,
            `${JOURNEY_PRELOAD_IMPORT} ${SERVER_ERRORS_PRELOAD_IMPORT}`,
          ),
          env: {
            ...server.env,
            E2E_FIRST_RUN_ERRORS_FILE: serverErrorsFile(),
            E2E_FIRST_RUN_PLANTED_ERROR: PLANTED_SERVER_ERROR,
          },
        }
      : server,
  );
}
