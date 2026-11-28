// M13 W9, item 1 (plan §7.9): the edit round trip at 390 x 844. "Editează în 3D" opens the preset's working copy in the
// editor in update mode, "Actualizează presetul" stores the change, Step 1 shows it to the next customer, and the customer
// who started from the preset before the change keeps their own kitchen (copy-on-use). The journey is
// `support/staff-presets-edit-journey.ts`; `staff-preset-edit.desktop.e2e.spec.ts` is the 1440 x 900 half.
//
// Nothing is faked. The file holds the presets lock for its whole run (the library is one list for the whole database).
import { expect, test } from "@playwright/test";

import {
  holdPresetLibrary,
  releasePresetLibrary,
} from "./support/preset-library-lock";
import {
  editAndSeeStepOneFollow,
  plantOnePreset,
} from "./support/staff-presets-edit-journey";
import {
  plantPresetsWorld,
  removePresetsWorld,
  type PresetsWorld,
  type SavedPreset,
} from "./support/staff-presets-fixtures";
import { NOTHING_LEFT, signIn } from "./support/staff-world";

const SETUP_AND_TEARDOWN_TIMEOUT_MS = 240_000;
const TEST_TIMEOUT_MS = 180_000;

test.describe("the edit round trip: edit in 3D, update the preset, Step 1, copy-on-use (390 x 844)", () => {
  let world: PresetsWorld | undefined;
  let preset: SavedPreset | undefined;

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(SETUP_AND_TEARDOWN_TIMEOUT_MS);
    await holdPresetLibrary();
    world = await plantPresetsWorld();
    preset = await plantOnePreset(browser, world);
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

  test("the update reaches Step 1 for the next customer and not for the one who started before it", async ({
    page,
    browser,
    context,
  }) => {
    test.setTimeout(TEST_TIMEOUT_MS);
    if (world === undefined || preset === undefined) {
      throw new Error("the world was not planted");
    }
    await signIn(context, world.signedIn.administrator);
    await editAndSeeStepOneFollow(page, browser, world, preset);
  });
});
