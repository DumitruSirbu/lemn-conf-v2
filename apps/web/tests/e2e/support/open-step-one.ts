// Step 1's first screen as the specs meet it (frame C1): there is no shape screen. A visit to the bare room route is
// replaced once with the default L room, and the form is drawn at once. Kept free of any other support file so the
// flows that restate their own instruments (`mirror-flow.ts`, `linear-flow.ts`) can import it without a cycle.
import { expect, type Locator, type Page } from "@playwright/test";

/** The room the bare route is replaced with: *În formă de L*, the corner on the left, no length typed yet. */
export const DEFAULT_ROOM_QUERY = "shape=L&direction=left";

/** The marker the sub-state is read off. */
export function stepOneScreen(page: Page): Locator {
  return page.locator("main[data-room-substate]");
}

/** *Continuă*, which is never disabled: `data-ready` says whether it leads on or asks for what is missing. */
export function continueControl(page: Page): Locator {
  return page.getByTestId("room-continue");
}

/**
 * Opens `roomPath` bare and waits for the default room: the URL replaced once with the default query, and the form
 * at 1B (L, no length typed). Waiting for the URL first matters to a caller that then chooses another shape: the
 * replace has landed, so it cannot race the choice.
 */
export async function openStepOne(page: Page, roomPath: string): Promise<void> {
  await page.goto(roomPath);
  await expectDefaultRoomOpen(page, roomPath);
}

export async function expectDefaultRoomOpen(
  page: Page,
  roomPath: string,
): Promise<void> {
  await expect(page).toHaveURL(`${roomPath}?${DEFAULT_ROOM_QUERY}`);
  await expect(stepOneScreen(page)).toHaveAttribute("data-room-substate", "1B");
}

export async function expectContinueReady(page: Page): Promise<void> {
  await expect(continueControl(page)).toHaveAttribute("data-ready", "true");
}

export async function expectContinueNotReady(page: Page): Promise<void> {
  await expect(continueControl(page)).toHaveAttribute("data-ready", "false");
}
