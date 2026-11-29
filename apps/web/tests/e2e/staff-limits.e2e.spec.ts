// M13 W9, item 1 (plan §7.9), third and fourth scenarios at 390 x 844, on a second server under the production policy:
// a staff session mints more than the customer's twenty designs (ADR 0187), and the 101st preset save of a day is refused
// (the creation cap stays for staff). The journeys are `support/staff-limits-journey.ts`;
// `staff-limits.desktop.e2e.spec.ts` is the 1440 x 900 half, on a server of its own.
//
// The second server is `next start` of the production build the suite's own server makes, so these run under `CI` only
// and builds nothing themselves, as `mint-limit-production-policy.e2e.spec.ts` does.
import { expect, test } from "@playwright/test";

import {
  holdPresetLibrary,
  releasePresetLibrary,
} from "./support/preset-library-lock";
import {
  STAFF_LIMITS_MOBILE_SERVER_PORT,
  startProductionPolicyServer,
  type ProductionPolicyServer,
} from "./support/production-policy-server";
import {
  expectStaffMintPastTheCustomerCap,
  expectThe101stPresetSaveRefused,
  mintOnTheSuitesOwnServer,
  plantMintExemptionWorld,
  removeMintExemptionWorld,
  type MintExemptionWorld,
} from "./support/staff-limits-journey";
import {
  plantPresetsWorld,
  removePresetsWorld,
  type PresetsWorld,
} from "./support/staff-presets-fixtures";
import { NOTHING_LEFT, signIn } from "./support/staff-world";

const SERVER_START_TIMEOUT_MS = 300_000;
const SETUP_AND_TEARDOWN_TIMEOUT_MS = 240_000;
const TEST_TIMEOUT_MS = 180_000;

const RUN_UNDER_CI =
  "It needs the production build the first server makes under CI, and builds nothing itself. Run it with: " +
  "CI=1 pnpm --filter @lemnaria/web exec playwright test tests/e2e/staff-limits.e2e.spec.ts --project=mobile";

test.describe("staff and the limits, on a server under the production policy (390 x 844)", () => {
  test.skip(process.env.CI === undefined, RUN_UNDER_CI);
  test.describe.configure({ mode: "serial" });

  let server: ProductionPolicyServer | undefined;

  test.beforeAll(async () => {
    test.setTimeout(SERVER_START_TIMEOUT_MS);
    server = await startProductionPolicyServer(
      STAFF_LIMITS_MOBILE_SERVER_PORT,
      {
        captureOutput: true,
      },
    );
  });

  test.afterAll(async () => {
    await server?.stop();
  });

  test.afterEach(async () => {
    const info = test.info();
    if (info.status === info.expectedStatus || server === undefined) return;
    await info.attach("second-server-output", {
      body: server.output(),
      contentType: "text/plain",
    });
  });

  test.describe("the customer's mint cap", () => {
    let world: MintExemptionWorld | undefined;

    test.beforeAll(async () => {
      world = await plantMintExemptionWorld();
    });

    test.afterAll(async () => {
      test.setTimeout(SETUP_AND_TEARDOWN_TIMEOUT_MS);
      if (world !== undefined) {
        expect(await removeMintExemptionWorld(world)).toEqual(NOTHING_LEFT);
      }
    });

    test("an operator and an administrator mint past twenty designs, uncounted, while a client is stopped at twenty", async () => {
      test.setTimeout(TEST_TIMEOUT_MS);
      if (server === undefined || world === undefined) {
        throw new Error("the server or the world did not start");
      }
      await expectStaffMintPastTheCustomerCap(server, world);
    });

    test("a mint on the suite's own server is counted by the run's teardown", async ({
      request,
    }) => {
      if (world === undefined) throw new Error("the world did not start");
      await mintOnTheSuitesOwnServer(request, world);
    });
  });

  test.describe("the preset creation cap", () => {
    let world: PresetsWorld | undefined;

    test.beforeAll(async () => {
      test.setTimeout(SETUP_AND_TEARDOWN_TIMEOUT_MS);
      await holdPresetLibrary();
      world = await plantPresetsWorld();
    });

    test.afterAll(async () => {
      test.setTimeout(SETUP_AND_TEARDOWN_TIMEOUT_MS);
      try {
        if (world !== undefined) {
          expect(await removePresetsWorld(world)).toEqual(NOTHING_LEFT);
        }
      } finally {
        releasePresetLibrary();
      }
    });

    test("the 100th save of the day is stored and the 101st is refused, by the dialog and by the route, with nothing stored", async ({
      page,
      context,
    }) => {
      test.setTimeout(TEST_TIMEOUT_MS);
      if (server === undefined || world === undefined) {
        throw new Error("the server or the world did not start");
      }
      await signIn(context, world.signedIn.administrator);
      await expectThe101stPresetSaveRefused(page, server, world);
    });
  });
});
