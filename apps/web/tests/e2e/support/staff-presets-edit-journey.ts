// M13 W9, item 1, second scenario: the edit round trip. "Editează în 3D" opens a private working copy in the editor in
// update mode; "Actualizează presetul" stores the change; Step 1 shows it to the next customer, and the customer who
// started from the preset before the change keeps the kitchen they started with (copy-on-use, ADR 0186).
//
// Nothing is faked. The change is a new typed name and another material: the name is what Step 1 prints, the material is
// what a customer's copy carries over from the preset (a copy is stamped with the new-kitchen settings over the preset's
// own material and colour, so the material is the one setting that shows in a copy).
import { createHash } from "node:crypto";

import { expect, type Browser, type Page } from "@playwright/test";

import { expectEditorReady } from "./qa-8d-review";
import { press } from "./qa-m7c-c1-s3-back";
import {
  designIdOfPage,
  generateKitchen,
  presetNameOf,
  requireRoomInTheLibrary,
  savePreset,
  thumbnailPng,
  type PresetsWorld,
  type SavedPreset,
} from "./staff-presets-fixtures";
import {
  cardOf,
  namesOnStepOne,
  newCustomerContext,
  openPresetsScreen,
  openStepOneList,
  pressCard,
  readStoredKitchen,
  startFromPreset,
  type StoredKitchen,
} from "./staff-presets-pages";
import { romanian, signIn } from "./staff-world";

const EDITOR_URL = /\/ro\/d\/[^/]+$/;
const OK = 200;
const CONFLICT = 409;
const FIRST_CONTENT_REVISION = 1;
const SECOND_CONTENT_REVISION = 2;
const HUE = 200;

export async function plantOnePreset(
  browser: Browser,
  world: PresetsWorld,
): Promise<SavedPreset> {
  const context = await browser.newContext();
  try {
    await signIn(context, world.signedIn.administrator);
    const page = await context.newPage();
    await page.goto("/ro/configurator/room");
    await requireRoomInTheLibrary(page);
    const designId = await generateKitchen(page, world);
    return await savePreset(page, world, {
      designId,
      name: presetNameOf(world, "editat"),
      hue: HUE,
    });
  } finally {
    await context.close();
  }
}

export async function editAndSeeStepOneFollow(
  page: Page,
  browser: Browser,
  world: PresetsWorld,
  preset: SavedPreset,
): Promise<void> {
  const newName = `${preset.name} nou`;

  // A customer starts from the preset as it is now, and keeps the window open: its kitchen is read again at the end.
  const earlier = await startAsACustomer(browser, world, preset.name);

  await openPresetsScreen(page);
  const pictureBefore = await pictureDigestOf(page, preset.name);
  const workingCopyId = await openWorkingCopy(page, world, preset);
  const workingCopy = await readStoredKitchen(page, workingCopyId);
  expect(workingCopyId, "the working copy is a design of its own").not.toBe(
    earlier.designId,
  );
  expect(
    workingCopy.design.placements,
    "the working copy is the preset's document as stored",
  ).toEqual(earlier.stored.design.placements);

  await expectUpdateModeChrome(page);
  const changedMaterial = await changeMaterial(page, workingCopyId);
  expect(
    changedMaterial,
    "the editor changed the working copy's material",
  ).not.toBe(earlier.listedMaterial);

  await updateThePreset(page, workingCopyId, preset.name, newName);
  await page.getByTestId("presets-back").click();
  await expect(cardOf(page, newName)).toBeVisible();
  await expect(cardOf(page, preset.name)).toHaveCount(0);
  expect(
    await pictureDigestOf(page, newName),
    "the card draws the picture the editor captured, not the one the preset was saved with",
  ).not.toBe(pictureBefore);

  await expectStaleUpdateRefused(page, workingCopyId, newName);

  const later = await startAsACustomer(browser, world, newName, {
    goneName: preset.name,
    pictureSource: new RegExp(`\\?v=${String(SECOND_CONTENT_REVISION)}$`),
  });
  expect(later.designId, "a second customer has a copy of their own").not.toBe(
    earlier.designId,
  );
  expect(later.stored.design.presetId).toBe(preset.id);
  expect(
    later.listedMaterial,
    "Step 1's listing carries the edited preset's document",
  ).toBe(changedMaterial);

  const earlierAgain = await readStoredKitchen(earlier.page, earlier.designId);
  expect(
    earlierAgain.revision,
    "the first customer's kitchen did not move",
  ).toBe(earlier.stored.revision);
  expect(earlierAgain.design.presetId).toBe(preset.id);
  expect(earlierAgain.design.settings?.materialTierId).toBe(
    earlier.stored.design.settings?.materialTierId,
  );
  expect(earlierAgain.design.placements).toEqual(
    earlier.stored.design.placements,
  );
  await earlier.context.close();
  await later.context.close();
}

// ---------------------------------------------------------------------------------------------------------------------
// The customer
// ---------------------------------------------------------------------------------------------------------------------

interface CustomerStart {
  readonly context: Awaited<ReturnType<typeof newCustomerContext>>;
  readonly page: Page;
  readonly designId: string;
  readonly stored: StoredKitchen;
  /** The material of the preset's document as Step 1's listing carried it to this customer. A copy is stamped with the
   *  new-kitchen settings, so the copy's own material says nothing of the preset's. */
  readonly listedMaterial: string | undefined;
}

interface StartExpectations {
  /** A name Step 1 must not offer any more. */
  readonly goneName?: string;
  /** What the preview's picture address must match: the content revision it is asked for at. */
  readonly pictureSource?: RegExp;
}

/** A customer with nothing of the staff's opens Step 1 and starts from the preset named `name`. */
async function startAsACustomer(
  browser: Browser,
  world: PresetsWorld,
  name: string,
  { goneName, pictureSource }: StartExpectations = {},
): Promise<CustomerStart> {
  const context = await newCustomerContext(browser);
  const page = await context.newPage();
  const listing = page.waitForResponse(
    (response) => new URL(response.url()).pathname === "/api/presets",
  );
  await openStepOneList(page);
  const listedMaterial = materialListedFor(await (await listing).json(), name);
  const offered = await namesOnStepOne(
    page,
    goneName === undefined ? [name] : [name, goneName],
  );
  expect(offered).toEqual([name]);
  const designId = await startFromPreset(page, name, pictureSource);
  world.designIds.push(designId);
  return {
    context,
    page,
    designId,
    stored: await readStoredKitchen(page, designId),
    listedMaterial,
  };
}

interface Listing {
  readonly presets: readonly {
    readonly typedName?: string;
    readonly design: {
      readonly settings?: { readonly materialTierId?: string };
    };
  }[];
}

function materialListedFor(listing: unknown, name: string): string | undefined {
  const item = (listing as Listing).presets.find(
    (preset) => preset.typedName === name,
  );
  if (item === undefined) throw new Error(`Step 1's listing holds no ${name}`);
  return item.design.settings?.materialTierId;
}

// ---------------------------------------------------------------------------------------------------------------------
// The administrator
// ---------------------------------------------------------------------------------------------------------------------

/** "Editează în 3D" on the preset's card: the server makes and binds a working copy and the page goes to its editor. */
async function openWorkingCopy(
  page: Page,
  world: PresetsWorld,
  preset: SavedPreset,
): Promise<string> {
  await openPresetsScreen(page);
  await pressCard(page, cardOf(page, preset.name), "staff-preset-edit");
  await page.waitForURL(EDITOR_URL);
  await expectEditorReady(page);
  const designId = designIdOfPage(page);
  world.designIds.push(designId);
  return designId;
}

/** The editor while a preset is updated (ADR 0186 decision 7): the button says so, the badge and the way back to
 *  "Presete" are drawn, and nothing of the quote is: no price bar, no "Verifică designul", no link to Step 1. */
async function expectUpdateModeChrome(page: Page): Promise<void> {
  await expect(page.getByTestId("save-as-preset")).toHaveText(
    romanian("presetUpdate.open"),
  );
  await expect(page.getByTestId("update-badge")).toHaveText(
    romanian("presetUpdate.badge"),
  );
  await expect(page.getByTestId("presets-back")).toContainText(
    romanian("presetUpdate.presetsBack"),
  );
  await expect(page.getByTestId("price-row")).toHaveCount(0);
  await expect(page.getByTestId("review-cta")).toHaveCount(0);
  await expect(page.getByTestId("top-bar-back")).toHaveCount(0);
}

/** What the card's picture is, as bytes: the staff picture is not cached, so this reads what is stored now. */
async function pictureDigestOf(page: Page, name: string): Promise<string> {
  const source = await cardOf(page, name)
    .getByTestId("staff-preset-image")
    .getAttribute("src");
  if (source === null) throw new Error(`the card of ${name} draws no picture`);
  const response = await page.request.get(source);
  expect(response.status()).toBe(OK);
  return createHash("sha256")
    .update(await response.body())
    .digest("hex");
}

/** The settings sheet: another material, applied. Answers the material the store holds once the save has answered. */
async function changeMaterial(page: Page, designId: string): Promise<string> {
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === "PUT" &&
      new URL(response.url()).pathname === `/api/designs/${designId}`,
  );
  await press(page, page.getByTestId("global-settings-trigger"));
  const material = page.getByTestId("global-settings-group").nth(0);
  await press(
    page,
    material.locator('input[type="radio"]:not(:checked)').last(),
  );
  await press(page, page.getByTestId("global-settings-apply"));
  await confirmGivingUpTheColourWhenAsked(page);
  await expect(page.getByTestId("global-settings-surface")).toHaveCount(0);
  expect((await saved).status()).toBe(OK);
  const stored = await readStoredKitchen(page, designId);
  return stored.design.settings?.materialTierId ?? "";
}

/** A stamped kitchen holds a whole-kitchen colour, so a material change may ask to give it up first. */
async function confirmGivingUpTheColourWhenAsked(page: Page): Promise<void> {
  const confirm = page.getByTestId("global-settings-confirm");
  const surface = page.getByTestId("global-settings-surface");
  await expect
    .poll(
      async () => (await confirm.isVisible()) || (await surface.count()) === 0,
    )
    .toBe(true);
  if (await confirm.isVisible()) await press(page, confirm);
}

/** "Actualizează presetul": the dialog is in update mode and opens on the preset's own name, the name is changed, and the
 *  route answers 200 with the saved line. */
async function updateThePreset(
  page: Page,
  designId: string,
  currentName: string,
  newName: string,
): Promise<void> {
  await press(page, page.getByTestId("save-as-preset"));
  const dialog = page.getByTestId("save-as-preset-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("data-mode", "update");
  await expect(page.getByTestId("save-as-preset-target-name")).toHaveText(
    currentName,
  );
  await expect(page.getByTestId("save-as-preset-name")).toHaveValue(
    currentName,
  );

  await page.getByTestId("save-as-preset-name").fill(newName);
  const confirm = page.getByTestId("save-as-preset-confirm");
  await expect(confirm).toBeEnabled();
  const answered = page.waitForResponse(
    (response) =>
      response.request().method() === "PUT" &&
      new URL(response.url()).pathname === `/api/designs/${designId}/preset`,
  );
  await press(page, confirm);

  expect((await answered).status()).toBe(OK);
  await expect(page.getByTestId("save-as-preset-status")).toHaveText(
    romanian("presetUpdate.saved", { name: newName }),
  );
  await expect(dialog).toBeHidden();
}

/** The same working copy asks again at the content revision it was opened at, which the first update has moved on: the
 *  route answers 409 and the stored preset keeps the first update's name. */
async function expectStaleUpdateRefused(
  page: Page,
  designId: string,
  storedName: string,
): Promise<void> {
  const stored = await readStoredKitchen(page, designId);
  const stale = await page.request.put(`/api/designs/${designId}/preset`, {
    data: {
      revision: stored.revision,
      expectedContentRevision: FIRST_CONTENT_REVISION,
      name: `${storedName} stale`,
      imageType: "image/png",
      image: thumbnailPng(HUE).toString("base64"),
    },
  });
  expect(stale.status()).toBe(CONFLICT);
  await openPresetsScreen(page);
  await expect(cardOf(page, storedName)).toBeVisible();
  await expect(cardOf(page, `${storedName} stale`)).toHaveCount(0);
}
