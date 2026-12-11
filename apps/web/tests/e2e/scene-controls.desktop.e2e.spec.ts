// ADR 0190 frame C3 and ADR 0195 A9 at 1440 x 900: the room card folds to a chip in its corner and opens again from it;
// the camera row stays whole with no fold chevron; the open-fronts switch and its open-all chip keep their words.
//
// **Must not run concurrently with any other persistence live run**: the `seededDesign` fixture mints one row and
// deletes it (ADR 0006).
import { expect, type Locator } from "@playwright/test";

import { SCENE_CONTROLS_COPY } from "./support/scene-controls-copy";
import { openSeededDesign, test } from "./support/seeded-design";

/** Words a control draws, as against words kept only for screen readers (a 1 px clipped box). */
async function expectWordsShown(
  control: Locator,
  words: string,
  isShown: boolean,
) {
  const box = await control.getByText(words, { exact: true }).boundingBox();
  const width = box?.width ?? 0;
  if (isShown) expect(width).toBeGreaterThan(20);
  else expect(width).toBeLessThanOrEqual(1);
}

/** Frame C3's inset from the scene's bottom-left corner. */
const CARD_INSET_PX = 24;

test("the room card folds to a chip in its corner, naming the room, and the chip opens it again", async ({
  page,
  seededDesign,
}, testInfo) => {
  await openSeededDesign(page, seededDesign, { locale: "ro" });
  const card = page.getByTestId("room-card");
  await expect(card).toBeVisible();

  await page.getByTestId("room-card-collapse").click();

  await expect(card).toBeHidden();
  const chip = page.getByTestId("room-card-expand");
  await expect(chip).toHaveAccessibleName(SCENE_CONTROLS_COPY.roomCardExpand);
  await expect(chip).toHaveText(SCENE_CONTROLS_COPY.leftCornerLTitle);
  const chipBox = await chip.boundingBox();
  const stageBox = await page.locator("canvas").first().boundingBox();
  expect(chipBox).not.toBeNull();
  expect(stageBox).not.toBeNull();
  if (chipBox === null || stageBox === null) return;
  expect(Math.round(chipBox.x - stageBox.x)).toBe(CARD_INSET_PX);
  expect(
    Math.round(stageBox.y + stageBox.height - (chipBox.y + chipBox.height)),
  ).toBe(CARD_INSET_PX);
  await page.screenshot({ path: testInfo.outputPath("room-card-folded.png") });

  await chip.click();

  await expect(card).toBeVisible();
  await expect(page.getByTestId("room-card-change")).toBeVisible();
});

test("the camera row stays whole, with no fold chevron, and the switch and open-all chip keep their words", async ({
  page,
  seededDesign,
}) => {
  await openSeededDesign(page, seededDesign, { locale: "ro" });

  await expect(page.getByTestId("camera-row-fold")).toBeHidden();
  await expect(
    page.getByRole("button", { name: SCENE_CONTROLS_COPY.wallA }),
  ).toBeVisible();
  const toggle = page.getByTestId("open-fronts-toggle");
  await expectWordsShown(toggle, SCENE_CONTROLS_COPY.openFrontsToggle, true);

  await toggle.click();

  await expectWordsShown(toggle, SCENE_CONTROLS_COPY.openFrontsToggle, true);
  await expectWordsShown(
    page.getByTestId("open-fronts-all"),
    SCENE_CONTROLS_COPY.openAll,
    true,
  );
});
