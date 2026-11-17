// M13 W9, item 1 (plan §7.9): the administrator hides, moves and deletes presets on "Presete" at 390 x 844, and Step 1 follows.
// The journey is `support/staff-presets-library-journey.ts`, run at both widths by two specs (`staff-presets-library.desktop.e2e.spec.ts` is the 1440 x 900 half). Presets are saved
// through the real route and removed through the store's own delete in `afterAll`; Step 1 is read from a context of its
// own, so the browser's one-minute cache of the listing (O-4) never answers for the server.
//
// The library is one list for the whole database, and a move carries the order the person saw: the file holds the
// presets lock for its whole run, so no other file saves, moves or deletes while it does.
import { expect, test } from "@playwright/test";

import {
  holdPresetLibrary,
  releasePresetLibrary,
} from "./support/preset-library-lock";
import {
  deleteAndSeeStepOneFollow,
  expectScreenAndStepOneAgree,
  hideAndShowAndSeeStepOneFollow,
  libraryNamesOf,
  moveAndSeeStepOneFollow,
  plantThreePresets,
} from "./support/staff-presets-library-journey";
import {
  plantPresetsWorld,
  removePresetsWorld,
  type PresetsWorld,
} from "./support/staff-presets-fixtures";
import { NOTHING_LEFT, signIn } from "./support/staff-world";

const SETUP_AND_TEARDOWN_TIMEOUT_MS = 240_000;
const TEST_TIMEOUT_MS = 180_000;

test.describe.configure({ mode: "serial" });

test.describe("hide, move and delete a preset, and Step 1 follows (390 x 844)", () => {
  let world: PresetsWorld | undefined;

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(SETUP_AND_TEARDOWN_TIMEOUT_MS);
    await holdPresetLibrary();
    world = await plantPresetsWorld();
    await plantThreePresets(browser, world);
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

  test.beforeEach(async ({ context }) => {
    test.setTimeout(TEST_TIMEOUT_MS);
    await signIn(context, requireWorld(world).signedIn.administrator);
  });

  test("the screen lists the new presets newest first with their pictures, and Step 1 offers the same in the same order", async ({
    page,
    browser,
  }) => {
    const current = requireWorld(world);
    await expectScreenAndStepOneAgree(page, browser, libraryNamesOf(current));
  });

  test("moving a preset up and down is stored, and Step 1 follows the new order", async ({
    page,
    browser,
  }) => {
    const current = requireWorld(world);
    await moveAndSeeStepOneFollow(page, browser, libraryNamesOf(current));
  });

  test("hiding takes a preset off Step 1 and keeps its place, and showing puts it back", async ({
    page,
    browser,
  }) => {
    const current = requireWorld(world);
    await hideAndShowAndSeeStepOneFollow(
      page,
      browser,
      current,
      libraryNamesOf(current),
    );
  });

  test("deleting a preset removes it from Step 1 for good and leaves the kitchen a customer started from it as it was", async ({
    page,
    browser,
  }) => {
    const current = requireWorld(world);
    await deleteAndSeeStepOneFollow(
      page,
      browser,
      current,
      libraryNamesOf(current),
    );
  });
});

function requireWorld(world: PresetsWorld | undefined): PresetsWorld {
  if (world === undefined) throw new Error("the world was not planted");
  return world;
}
