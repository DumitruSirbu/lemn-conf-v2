// ADR 0190 at 390 x 844 (frame C4 M1 of `Camera - forme 3D.dc.html`): the editor's *Înapoi* opens a sheet holding the
// room card instead of leaving; *Modifică camera* leaves for Step 1 with the room filled in, with no second question;
// *De la zero* asks inside the same sheet and, confirmed, leaves for an empty Step 1 with the design still at its link.
// Controls are read inside the sheet: the desktop card is in the page too, hidden below 900 px.
//
// **Must not run concurrently with any other persistence live run**: the `seededDesign` fixture mints one row and
// deletes it (ADR 0006).
import { expect, type Page } from "@playwright/test";

import { EMPTY_STEP_ONE_PATH, ROOM_CARD_COPY } from "./support/room-card-copy";
import { openSeededDesign, test } from "./support/seeded-design";

const SHEET = "room-sheet";

async function openTheRoomSheet(page: Page): Promise<void> {
  await page.getByTestId("bottom-bar-back").tap();
  await expect(page.getByTestId(SHEET)).toBeVisible();
}

test("the bottom bar's back opens the room sheet on the room this design was built for, and leaves nothing", async ({
  page,
  seededDesign,
}, testInfo) => {
  await openSeededDesign(page, seededDesign, { locale: "ro" });
  const editorUrl = page.url();
  await expect(page.getByTestId("room-card")).toBeHidden();

  await openTheRoomSheet(page);

  const sheet = page.getByTestId(SHEET);
  await expect(sheet).toHaveAttribute("data-step", "room");
  await expect(sheet).toHaveAccessibleName(ROOM_CARD_COPY.label);
  await expect(
    page.getByTestId(SHEET).getByTestId("room-card-title"),
  ).toHaveText(ROOM_CARD_COPY.leftCornerLTitle);
  await expect(
    page.getByTestId(SHEET).getByTestId("room-card-lengths"),
  ).toHaveText(/^A \d+ · B \d+ · H \d+ mm$/);
  await page.screenshot({ path: testInfo.outputPath("room-sheet.png") });
  expect(page.url()).toBe(editorUrl);

  await page.getByTestId("room-sheet-stay").tap();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByTestId("bottom-bar-back")).toBeFocused();
  expect(page.url()).toBe(editorUrl);
});

test("change-room from the sheet leaves for Step 1 with this room filled in, asking nothing more", async ({
  page,
  seededDesign,
}) => {
  await openSeededDesign(page, seededDesign, { locale: "ro" });
  const roomHref = await page
    .getByTestId("bottom-bar-back")
    .getAttribute("href");
  await openTheRoomSheet(page);

  await page.getByTestId(SHEET).getByTestId("room-card-change").tap();

  await page.waitForURL((url) => url.pathname.endsWith("/configurator/room"));
  expect(new URL(page.url()).search).toBe(
    new URL(roomHref ?? "", page.url()).search,
  );
  await expect(page.getByTestId("back-confirm-dialog")).toHaveCount(0);
});

test("start-over asks inside the same sheet: stepping back returns to the room, and confirming opens an empty Step 1 while the design stays at its link", async ({
  page,
  seededDesign,
}, testInfo) => {
  await openSeededDesign(page, seededDesign, { locale: "ro" });
  await openTheRoomSheet(page);
  const sheet = page.getByTestId(SHEET);

  await page.getByTestId(SHEET).getByTestId("room-card-start-over").tap();
  await expect(sheet).toHaveAttribute("data-step", "startOver");
  await expect(sheet).toHaveAccessibleName(ROOM_CARD_COPY.startOverTitle);
  await page.screenshot({ path: testInfo.outputPath("start-over-step.png") });

  await page.getByTestId("start-over-confirm-back").tap();
  await expect(sheet).toHaveAttribute("data-step", "room");

  await page.getByTestId(SHEET).getByTestId("room-card-start-over").tap();
  await page.getByTestId("start-over-confirm").tap();

  await page.waitForURL((url) => url.pathname === EMPTY_STEP_ONE_PATH);
  expect(new URL(page.url()).search).toBe("");

  await openSeededDesign(page, seededDesign, { locale: "ro" });
  await expect(page.getByTestId("bottom-bar-back")).toBeVisible();
});
