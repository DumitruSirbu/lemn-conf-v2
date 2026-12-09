// ADR 0190 at 1440 x 900 (frame C3 of `Camera - forme 3D.dc.html`): the room card stands bottom-left over the scene;
// *Modifică camera* asks the back question the editor's other back links ask; *De la zero* asks its own question and,
// confirmed, leaves for an empty Step 1.
//
// **Must not run concurrently with any other persistence live run**: the `seededDesign` fixture mints one row and
// deletes it (ADR 0006).
import { expect } from "@playwright/test";

import { EMPTY_STEP_ONE_PATH, ROOM_CARD_COPY } from "./support/room-card-copy";
import { openSeededDesign, test } from "./support/seeded-design";

/** Frame C3's inset from the scene's bottom-left corner. */
const CARD_INSET_PX = 24;

test("the room card stands bottom-left over the scene, inside it, and names the room", async ({
  page,
  seededDesign,
}, testInfo) => {
  await openSeededDesign(page, seededDesign, { locale: "ro" });
  const card = page.getByTestId("room-card");
  await expect(card).toBeVisible();
  await expect(page.getByTestId("room-card-title")).toHaveText(
    ROOM_CARD_COPY.leftCornerLTitle,
  );

  // The canvas starts at the browser's default 300 x 150 and is sized by the scene a frame later; under a loaded
  // suite a single read can land before that, so the insets are polled until the layout has settled.
  const canvas = page.locator("canvas").first();
  await expect
    .poll(async () =>
      cardInsetsFromStage(await card.boundingBox(), await canvas.boundingBox()),
    )
    .toEqual({ left: CARD_INSET_PX, bottom: CARD_INSET_PX });
  await page.screenshot({ path: testInfo.outputPath("room-card.png") });
});

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

function cardInsetsFromStage(cardBox: Box | null, stageBox: Box | null) {
  if (cardBox === null || stageBox === null) return null;
  return {
    left: Math.round(cardBox.x - stageBox.x),
    bottom: Math.round(
      stageBox.y + stageBox.height - (cardBox.y + cardBox.height),
    ),
  };
}

test("change-room asks the back question before it leaves", async ({
  page,
  seededDesign,
}) => {
  await openSeededDesign(page, seededDesign, { locale: "ro" });
  const editorUrl = page.url();

  await page.getByTestId("room-card-change").click();

  await expect(page.getByTestId("back-confirm-dialog")).toBeVisible();
  expect(page.url()).toBe(editorUrl);
  await page.getByTestId("back-confirm-confirm").click();
  await page.waitForURL((url) => url.pathname.endsWith("/configurator/room"));
  expect(new URL(page.url()).searchParams.get("shape")).toBe("L");
});

test("start-over asks first; staying returns focus to it, and confirming opens an empty Step 1", async ({
  page,
  seededDesign,
}, testInfo) => {
  await openSeededDesign(page, seededDesign, { locale: "ro" });
  const startOver = page.getByTestId("room-card-start-over");

  await startOver.click();
  const dialog = page.getByTestId("start-over-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAccessibleName(ROOM_CARD_COPY.startOverTitle);
  await page.screenshot({ path: testInfo.outputPath("start-over-dialog.png") });

  await page.getByTestId("start-over-confirm-back").click();
  await expect(dialog).toHaveCount(0);
  await expect(startOver).toBeFocused();

  await startOver.click();
  await page.getByTestId("start-over-confirm").click();
  await page.waitForURL((url) => url.pathname === EMPTY_STEP_ONE_PATH);
  expect(new URL(page.url()).search).toBe("");
});
