import {
  expect,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";

import { pressContinueUntilShown } from "./open-step-one";
import { expectEditorReady } from "./qa-8d-review";
import { press } from "./qa-m7c-c1-s3-back";
import { PRESET_ROOM_PATH, designIdOfPage } from "./staff-presets-fixtures";

// What the staff presets specs do on the screens: open the staff screen, name a card, and look at Step 1 the way a
// customer does. The assertions stay in the specs (docs/best-practices/browser-and-visual-qa.md).

export const STAFF_PRESETS_PATH = "/ro/staff/presets";
const EDITOR_URL = /\/ro\/d\/[^/]+$/;

export async function openPresetsScreen(
  page: Page,
  origin = "",
): Promise<void> {
  await page.goto(`${origin}${STAFF_PRESETS_PATH}`);
  await expect(page.getByTestId("staff-presets-page")).toBeVisible();
  await expect(page.getByTestId("staff-presets-list")).toBeVisible();
}

export function presetCards(page: Page): Locator {
  return page.getByTestId("staff-preset-card");
}

/** The card whose name is exactly `name`: a name is under the world's marker, so no other card matches it. */
export function cardOf(page: Page, name: string): Locator {
  return presetCards(page).filter({
    has: page.getByTestId("staff-preset-name").getByText(name, { exact: true }),
  });
}

/** The names of this world's cards, in the order the screen draws them: the order of Step 1 among them. */
export async function namesOnTheScreen(
  page: Page,
  names: readonly string[],
): Promise<string[]> {
  const drawn = await page.getByTestId("staff-preset-name").allTextContents();
  return drawn.filter((name) => names.includes(name));
}

export async function pressCard(
  page: Page,
  card: Locator,
  control: string,
): Promise<void> {
  await press(page, card.getByTestId(control));
}

// ---------------------------------------------------------------------------------------------------------------------
// Step 1, as a customer sees it
// ---------------------------------------------------------------------------------------------------------------------

/**
 * A person with nothing of the staff's: no session, no cookie, and an empty HTTP cache. The listing is cached by the
 * browser for a minute (O-4, `Cache-Control: public, max-age=60`), so a page of the same context would show the old
 * list for up to that long; a new context asks the server, which is what a customer arriving now does. The runner's
 * `browser` makes it with the project's own options, so it is the screen the spec names.
 */
export function newCustomerContext(browser: Browser): Promise<BrowserContext> {
  return browser.newContext();
}

/** Step 1 for the preset room, up to the list the library offers it. */
export async function openStepOneList(page: Page): Promise<void> {
  await page.goto(PRESET_ROOM_PATH);
  await expect(page.locator("main[data-room-substate]")).toHaveAttribute(
    "data-room-substate",
    "1D",
  );
  const list = page.getByTestId("room-presets-list");
  await pressContinueUntilShown(page, list);
  await expect(page.getByTestId("room-presets")).toBeVisible();
}

/** Which of `names` Step 1 lists, in the order it lists them. */
export async function namesOnStepOne(
  page: Page,
  names: readonly string[],
): Promise<string[]> {
  const cards = await page.getByTestId("room-preset-card").allTextContents();
  return cards.flatMap((text) => {
    const named = names.find((name) => text.includes(name));
    return named === undefined ? [] : [named];
  });
}

/** The preset's card on Step 1, found by its name. */
export function stepOneCardOf(page: Page, name: string): Locator {
  return page.getByTestId("room-preset-card").filter({ hasText: name });
}

/**
 * Preview and "Alege acest preset" on the card of `name`: the editor opens on a design of the customer's own. Answers
 * that design's id. When the picture's address is named, the preview must draw that one.
 */
export async function startFromPreset(
  page: Page,
  name: string,
  expectedPictureSource?: RegExp,
): Promise<string> {
  await press(
    page,
    stepOneCardOf(page, name).getByTestId("room-preset-preview"),
  );
  await expect(page.getByTestId("preset-carousel-dialog")).toBeVisible();
  await expect(page.getByTestId("preset-carousel-name")).toHaveText(name);
  if (expectedPictureSource !== undefined) {
    await expect(
      // The picture of this preset's own slide: the dialog keeps the neighbours' pictures mounted, each named for its preset.
      page.getByTestId("preset-carousel-dialog").getByAltText(name, {
        exact: true,
      }),
    ).toHaveAttribute("src", expectedPictureSource);
  }
  await press(page, page.getByTestId("preset-carousel-select"));
  await page.waitForURL(EDITOR_URL);
  await expectEditorReady(page);
  return designIdOfPage(page);
}

/** What the server holds for a design, read from the page so its cookies go with the request. */
export interface StoredKitchen {
  readonly revision: string;
  readonly design: {
    readonly presetId: string | null;
    readonly settings?: { readonly materialTierId?: string };
    readonly placements: readonly unknown[];
  };
}

export async function readStoredKitchen(
  page: Page,
  designId: string,
): Promise<StoredKitchen> {
  const response = await page.request.get(`/api/designs/${designId}`);
  expect(response.status()).toBe(200);
  return (await response.json()) as StoredKitchen;
}
