// M13 W9, item 1, first scenario: the administrator hides, moves and deletes presets on "Presete" and Step 1 follows. The
// mobile and desktop specs run one journey, a test at a time and in order (the state of one is the start of the next).
//
// The three presets are saved through the real route in `plantThreePresets`, and Step 1 is read the way a customer reads
// it: a context of its own with no session and an empty cache, because the listing is cached by the browser for a minute
// (O-4) and a page of the staff's own context would show the old list. Nothing is faked.
import {
  expect,
  type Browser,
  type Page,
  type Response,
} from "@playwright/test";

import { STAFF_PRESET_LIST_PATH } from "../../../src/staff/staff-preset-wire";
import {
  generateKitchen,
  presetNameOf,
  requireRoomInTheLibrary,
  savePreset,
  type PresetsWorld,
} from "./staff-presets-fixtures";
import {
  cardOf,
  namesOnStepOne,
  namesOnTheScreen,
  newCustomerContext,
  openPresetsScreen,
  openStepOneList,
  presetCards,
  pressCard,
  readStoredKitchen,
  startFromPreset,
} from "./staff-presets-pages";
import { romanian, signIn } from "./staff-world";

const THUMBNAIL_WIDTH_PX = 1280;
const NOT_FOUND = 404;
const OK = 200;
const CONFLICT = 409;
const MOVE_ROUTE = new RegExp(
  `^${STAFF_PRESET_LIST_PATH}/[^/]+/position$`,
  "u",
);
/** A press the page dropped sends no move, and fails at that press instead of at the order read after it. */
const MOVE_ANSWER_WAIT_MS = 15_000;
/** A move that is overtaken by a write elsewhere answers "order changed" and reloads: the person presses again. */
const MOVE_ATTEMPTS = 3;
const DELETE_ATTEMPTS = 3;
const HUES = { alfa: 20, beta: 140, gama: 260 } as const;

/** The three presets, saved first to last: alfa, beta, gama. Unplaced, a new preset sorts newest first, so the screen draws
 *  gama, beta, alfa. */
export interface LibraryNames {
  readonly alfa: string;
  readonly beta: string;
  readonly gama: string;
  readonly all: readonly string[];
}

export function libraryNamesOf(world: PresetsWorld): LibraryNames {
  const alfa = presetNameOf(world, "alfa");
  const beta = presetNameOf(world, "beta");
  const gama = presetNameOf(world, "gama");
  return { alfa, beta, gama, all: [alfa, beta, gama] };
}

export async function plantThreePresets(
  browser: Browser,
  world: PresetsWorld,
): Promise<void> {
  const context = await browser.newContext();
  try {
    await signIn(context, world.signedIn.administrator);
    const page = await context.newPage();
    await page.goto("/ro/configurator/room");
    await requireRoomInTheLibrary(page);
    const designId = await generateKitchen(page, world);
    const names = libraryNamesOf(world);
    for (const label of ["alfa", "beta", "gama"] as const) {
      await savePreset(page, world, {
        designId,
        name: names[label],
        hue: HUES[label],
      });
    }
  } finally {
    await context.close();
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The tests
// ---------------------------------------------------------------------------------------------------------------------

export async function expectScreenAndStepOneAgree(
  page: Page,
  browser: Browser,
  names: LibraryNames,
): Promise<void> {
  await openPresetsScreen(page);
  expect(await namesOnTheScreen(page, names.all)).toEqual([
    names.gama,
    names.beta,
    names.alfa,
  ]);
  for (const name of names.all) {
    const card = cardOf(page, name);
    await expect(card).toHaveAttribute("data-status", "published");
    await expect(card.getByTestId("staff-preset-badge")).toHaveText(
      romanian("staffPresets.badgeVisible"),
    );
    await expectPictureDrawn(card);
  }
  expect(await positionsOf(page, names.all)).toEqual(
    [...(await positionsOf(page, names.all))].sort((a, b) => a - b),
  );
  expect(await stepOneAsACustomer(browser, names.all)).toEqual([
    names.gama,
    names.beta,
    names.alfa,
  ]);
}

export async function moveAndSeeStepOneFollow(
  page: Page,
  browser: Browser,
  names: LibraryNames,
): Promise<void> {
  await openPresetsScreen(page);
  await expectEdgesCannotMove(page);

  await moveCard(page, names.alfa, "staff-preset-move-up");
  expect(await namesOnTheScreen(page, names.all)).toEqual([
    names.gama,
    names.alfa,
    names.beta,
  ]);
  await moveCard(page, names.alfa, "staff-preset-move-up");
  expect(await namesOnTheScreen(page, names.all)).toEqual([
    names.alfa,
    names.gama,
    names.beta,
  ]);
  await moveCard(page, names.gama, "staff-preset-move-down");
  expect(await namesOnTheScreen(page, names.all)).toEqual([
    names.alfa,
    names.beta,
    names.gama,
  ]);

  await page.reload();
  await expect(presetCards(page).first()).toBeVisible();
  expect(
    await namesOnTheScreen(page, names.all),
    "the order is stored, not only drawn",
  ).toEqual([names.alfa, names.beta, names.gama]);
  expect(await stepOneAsACustomer(browser, names.all)).toEqual([
    names.alfa,
    names.beta,
    names.gama,
  ]);
}

export async function hideAndShowAndSeeStepOneFollow(
  page: Page,
  browser: Browser,
  world: PresetsWorld,
  names: LibraryNames,
): Promise<void> {
  await openPresetsScreen(page);
  const card = cardOf(page, names.gama);
  const gamaId = presetIdOf(world, "gama");

  await pressCard(page, card, "staff-preset-toggle");

  await expect(page.getByTestId("staff-presets-toast")).toHaveText(
    romanian("staffPresets.hiddenToast", { name: names.gama }),
  );
  await expect(card).toHaveAttribute("data-status", "hidden");
  await expect(card.getByTestId("staff-preset-badge")).toHaveText(
    romanian("staffPresets.badgeHidden"),
  );
  await expect(card.getByTestId("staff-preset-toggle")).toHaveText(
    romanian("staffPresets.show"),
  );
  expect(
    await namesOnTheScreen(page, names.all),
    "a hidden preset keeps its place",
  ).toEqual([names.alfa, names.beta, names.gama]);
  await expectPictureDrawn(card);
  expect(await stepOneAsACustomer(browser, names.all)).toEqual([
    names.alfa,
    names.beta,
  ]);
  const gamaImage = await page.request.get(`/api/presets/${gamaId}/image`);
  expect(gamaImage.status(), "a customer cannot read a hidden picture").toBe(
    NOT_FOUND,
  );

  await pressCard(page, card, "staff-preset-toggle");

  await expect(page.getByTestId("staff-presets-toast")).toHaveText(
    romanian("staffPresets.shownToast", { name: names.gama }),
  );
  await expect(card).toHaveAttribute("data-status", "published");
  expect(await stepOneAsACustomer(browser, names.all)).toEqual([
    names.alfa,
    names.beta,
    names.gama,
  ]);
  const shownImage = await page.request.get(`/api/presets/${gamaId}/image`);
  expect(shownImage.status()).toBe(OK);
}

export async function deleteAndSeeStepOneFollow(
  page: Page,
  browser: Browser,
  world: PresetsWorld,
  names: LibraryNames,
): Promise<void> {
  const customer = await startFromPresetAsACustomer(browser, world, names.beta);
  await openPresetsScreen(page);
  const card = cardOf(page, names.beta);

  await pressCard(page, card, "staff-preset-delete");
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(names.beta);
  await expect(
    dialog.getByRole("button", { name: romanian("staffPresets.deleteCancel") }),
    "the question opens on the safe answer",
  ).toBeFocused();
  await dialog
    .getByRole("button", { name: romanian("staffPresets.deleteCancel") })
    .click();
  await expect(dialog).toBeHidden();
  await expect(card, "cancelling deletes nothing").toBeVisible();

  await confirmDeleting(page, names.beta);
  await expect(card).toHaveCount(0);
  expect(await namesOnTheScreen(page, names.all)).toEqual([
    names.alfa,
    names.gama,
  ]);
  expect(await stepOneAsACustomer(browser, names.all)).toEqual([
    names.alfa,
    names.gama,
  ]);
  const deletedId = presetIdOf(world, "beta");
  expect(
    (await page.request.get(`/api/presets/${deletedId}/image`)).status(),
  ).toBe(NOT_FOUND);
  expect(
    (await page.request.get(`/api/staff/presets/${deletedId}/image`)).status(),
  ).toBe(NOT_FOUND);

  const after = await readStoredKitchen(customer.page, customer.designId);
  expect(after.revision, "the customer's copy did not move").toBe(
    customer.before.revision,
  );
  expect(after.design.presetId, "it still names the preset it came from").toBe(
    deletedId,
  );
  expect(after.design.placements).toEqual(customer.before.design.placements);
  await customer.context.close();
}

// ---------------------------------------------------------------------------------------------------------------------
// Reading and acting
// ---------------------------------------------------------------------------------------------------------------------

/** The id the route answered when this preset was saved: the world keeps them in the order alfa, beta, gama. */
function presetIdOf(world: PresetsWorld, label: keyof typeof HUES): string {
  const id = world.presetIds[Object.keys(HUES).indexOf(label)];
  if (id === undefined) throw new Error(`the world saved no preset ${label}`);
  return id;
}

/** Step 1 for the preset room, in a context of its own: which of `names` it lists, in order. */
export async function stepOneAsACustomer(
  browser: Browser,
  names: readonly string[],
): Promise<string[]> {
  const context = await newCustomerContext(browser);
  try {
    const page = await context.newPage();
    await openStepOneList(page);
    return await namesOnStepOne(page, names);
  } finally {
    await context.close();
  }
}

async function startFromPresetAsACustomer(
  browser: Browser,
  world: PresetsWorld,
  name: string,
) {
  const context = await newCustomerContext(browser);
  const page = await context.newPage();
  await openStepOneList(page);
  const designId = await startFromPreset(page, name);
  world.designIds.push(designId);
  const before = await readStoredKitchen(page, designId);
  return { context, page, designId, before };
}

async function positionsOf(
  page: Page,
  names: readonly string[],
): Promise<number[]> {
  const positions: number[] = [];
  const drawn = await namesOnTheScreen(page, names);
  for (const name of drawn) {
    const text = await cardOf(page, name)
      .getByTestId("staff-preset-position")
      .textContent();
    positions.push(Number(text?.replace("#", "")));
  }
  return positions;
}

async function expectPictureDrawn(
  card: ReturnType<typeof cardOf>,
): Promise<void> {
  const picture = card.getByTestId("staff-preset-image");
  await expect
    .poll(() =>
      picture.evaluate(
        (element: HTMLImageElement) => element.complete && element.naturalWidth,
      ),
    )
    .toBe(THUMBNAIL_WIDTH_PX);
}

/** The first card of the whole library cannot go up and the last cannot go down, whoever else's they are. */
async function expectEdgesCannotMove(page: Page): Promise<void> {
  await expect(
    presetCards(page).first().getByTestId("staff-preset-move-up"),
  ).toHaveAttribute("aria-disabled", "true");
  await expect(
    presetCards(page).last().getByTestId("staff-preset-move-down"),
  ).toHaveAttribute("aria-disabled", "true");
}

/**
 * "Șterge" on the card of `name` and "Șterge presetul" in its question, until the screen says it is deleted. A delete
 * another worker overtook is reported by the screen ("Altcineva a schimbat lista") with the list loaded again and nothing
 * deleted, and the person asks again on the list that was loaded.
 */
async function confirmDeleting(page: Page, name: string): Promise<void> {
  const deleted = romanian("staffPresets.deleted", { name });
  const overtaken = romanian("staffPresets.deleteChanged");
  const notice = page.getByTestId("staff-presets-notice");
  for (let attempt = 0; attempt < DELETE_ATTEMPTS; attempt += 1) {
    await pressCard(page, cardOf(page, name), "staff-preset-delete");
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: romanian("staffPresets.deleteConfirm") })
      .click();
    await expect(notice).toContainText(
      new RegExp(`${escapedForRegExp(deleted)}|${escapedForRegExp(overtaken)}`),
    );
    if ((await notice.textContent())?.includes(deleted) === true) return;
  }
  throw new Error(
    `The delete of ${name} was overtaken ${String(DELETE_ATTEMPTS)} times`,
  );
}

function escapedForRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);
}

/**
 * One press of "Mută mai sus" or "Mută mai jos" on the card of `name`, until the screen says the order is saved. A move
 * another worker overtook is reported by the screen ("Altcineva a schimbat ordinea") and reloaded, and the press is made
 * again on the order that was loaded. The line is read only once the move is answered: until the page has handled the
 * press, it still says what the move before it left.
 */
async function moveCard(
  page: Page,
  name: string,
  control: "staff-preset-move-up" | "staff-preset-move-down",
): Promise<void> {
  const notice = page.getByTestId("staff-presets-notice");
  for (let attempt = 0; attempt < MOVE_ATTEMPTS; attempt += 1) {
    const [answer] = await Promise.all([
      page.waitForResponse(isPresetMove, { timeout: MOVE_ANSWER_WAIT_MS }),
      pressCard(page, cardOf(page, name), control),
    ]);
    if (answer.status() === OK) {
      await expect(notice).toContainText(romanian("staffPresets.orderSaved"));
      return;
    }
    expect(answer.status(), `the move of ${name}`).toBe(CONFLICT);
    await expect(notice).toContainText(romanian("staffPresets.orderChanged"));
  }
  throw new Error(
    `The move of ${name} was overtaken ${String(MOVE_ATTEMPTS)} times`,
  );
}

function isPresetMove(response: Response): boolean {
  return (
    response.request().method() === "POST" &&
    MOVE_ROUTE.test(new URL(response.url()).pathname)
  );
}
