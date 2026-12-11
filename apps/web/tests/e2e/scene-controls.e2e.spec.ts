// ADR 0195 A9 at 390 x 844: the camera row folds to the left, to the chip of the view shown, and opens to the right;
// opened, it takes the open-fronts switch's place. Folded, the switch shows its words; switched on, the open-all chip
// shows its words instead. Nothing in the row runs past the screen or over another control.
//
// **Must not run concurrently with any other persistence live run**: the `seededDesign` fixture mints one row and
// deletes it (ADR 0006).
import { expect, type Locator, type Page } from "@playwright/test";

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

function cameraChips(page: Page): Locator {
  return page
    .getByRole("group", { name: SCENE_CONTROLS_COPY.cameraGroupLabel })
    .getByRole("button");
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (box === null)
    throw new Error("a control the row should draw is not drawn");
  return box;
}

/** Every visible control of the scene's top row inside the screen, and no two overlapping. */
async function expectRowFits(page: Page, controls: readonly Locator[]) {
  const viewport = page.viewportSize();
  if (viewport === null) throw new Error("no viewport");
  const boxes = await Promise.all(controls.map(boxOf));
  for (const box of boxes) {
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  }
  const sorted = [...boxes].sort((a, b) => a.x - b.x);
  for (let index = 1; index < sorted.length; index += 1) {
    const left = sorted[index - 1];
    const right = sorted[index];
    if (left === undefined || right === undefined) continue;
    expect(right.x).toBeGreaterThanOrEqual(left.x + left.width);
  }
}

test("folded, the camera row is the view shown and its chevron, beside the switch in words", async ({
  page,
  seededDesign,
}, testInfo) => {
  await openSeededDesign(page, seededDesign, { locale: "ro" });
  const fold = page.getByTestId("camera-row-fold");
  const toggle = page.getByTestId("open-fronts-toggle");

  await expect(fold).toHaveAccessibleName(SCENE_CONTROLS_COPY.cameraRowExpand);
  await expect(
    page.getByRole("button", { name: SCENE_CONTROLS_COPY.overview }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: SCENE_CONTROLS_COPY.wallA }),
  ).toBeHidden();
  await expectWordsShown(toggle, SCENE_CONTROLS_COPY.openFrontsToggle, true);
  await expectRowFits(page, [
    page.getByRole("button", { name: SCENE_CONTROLS_COPY.overview }),
    fold,
    toggle,
  ]);
  await page.screenshot({ path: testInfo.outputPath("camera-row-folded.png") });
});

test("the chevron opens the row onto every view, in the switch's place; choosing one folds it", async ({
  page,
  seededDesign,
}) => {
  await openSeededDesign(page, seededDesign, { locale: "ro" });
  const fold = page.getByTestId("camera-row-fold");

  await fold.tap();

  await expect(fold).toHaveAccessibleName(
    SCENE_CONTROLS_COPY.cameraRowCollapse,
  );
  await expect(page.getByTestId("open-fronts-toggle")).toBeHidden();
  const wallA = page.getByRole("button", { name: SCENE_CONTROLS_COPY.wallA });
  await expect(wallA).toBeVisible();
  await expect(cameraChips(page)).toHaveCount(3);

  await wallA.tap();

  await expect(wallA).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("button", { name: SCENE_CONTROLS_COPY.overview }),
  ).toBeHidden();
  await expect(page.getByTestId("open-fronts-toggle")).toBeVisible();
});

test("switched on, the switch draws itself on and the open-all chip says what it does, and the row still fits", async ({
  page,
  seededDesign,
}, testInfo) => {
  await openSeededDesign(page, seededDesign, { locale: "ro" });
  const toggle = page.getByTestId("open-fronts-toggle");
  const all = page.getByTestId("open-fronts-all");

  await toggle.tap();

  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect(all).toBeVisible();
  await expectWordsShown(toggle, SCENE_CONTROLS_COPY.openFrontsToggle, false);
  await expectWordsShown(all, SCENE_CONTROLS_COPY.openAll, true);
  await expectRowFits(page, [
    page.getByRole("button", { name: SCENE_CONTROLS_COPY.overview }),
    page.getByTestId("camera-row-fold"),
    toggle,
    all,
  ]);
  await page.screenshot({ path: testInfo.outputPath("open-fronts-on.png") });

  await all.tap();
  await expectWordsShown(all, SCENE_CONTROLS_COPY.closeAll, true);
  await toggle.tap();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await expect(all).toBeHidden();
});
