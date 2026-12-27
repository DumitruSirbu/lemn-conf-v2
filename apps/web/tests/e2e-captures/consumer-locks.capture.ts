// M21 W5, S11: pictures of the consumer lock states at 390 x 844, taken in a real browser against the e2e dev server and
// the test database (`playwright.w5-captures.config.ts`). They are evidence for the eye, not assertions about a build, and
// they are honest about what they are: the server is Lemnaria's own (organization 2), so no list of locks is derived by
// it. Each spec rewrites the one prop the list travels in, in the document the server sent, and answers the refusals the
// server would give; **each rewrite must match exactly once, or the spec fails**, since a rewrite that matched nothing
// would be a picture of the unlocked page. A console error or a hydration warning fails the spec too.
//
// What these cannot show: that a server derives the list for a consumer host (route and page tests do), the consumer's
// price-free pages (the display is serialized into the server-rendered markup, so rewriting it would be a hydration
// mismatch and not the page), the first server-rendered frame, keyboard or screen-reader behaviour, or any locale but `ro`.
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import {
  KITCHEN_L_DESIGN,
  presetNameFactsOf,
  presetRoomOf,
  type Design,
} from "@lemnaria/configurator-domain";
import {
  expect,
  test as base,
  type Locator,
  type Page,
  type Route,
} from "@playwright/test";

import { ro, roMessages } from "../support/romanian-content.e2e";
import {
  kitchenHoldingPremium,
  PREMIUM_TYPE_ID,
} from "../support/premium-candidates";
import { tapCanvas } from "../e2e/support/canvas-taps";
import { openSheetSection, readSelection } from "../e2e/support/panel";
import {
  L_ROOM_PATH,
  offerIdAt,
  openPreviewOf,
  svgOf,
} from "../e2e/support/qa-m8d-presets";
import {
  mintSeededDesign,
  openSeededDesign,
} from "../e2e/support/seeded-design";
import { deleteMintedDesigns } from "../e2e/support/minted-designs";

const SCENE_SETTLE_MS = 2500;
const SAVE_WAIT_MS = 15_000;
/** Overview-preset canvas constant that selects the seeded wall cabinet `p17` (`kitchen-stage.e2e.spec.ts`). */
const WALL_CABINET_TAP = { x: 230, y: 110 };

/** The prop each page's lock list is put beside. In the HTML the flight data is script text, so its quotes are escaped; in the
 *  flight response a client navigation fetches (`RSC: 1`) they are not. */
const DESIGN_PAGE_PROP = "presetUpdateCandidate";
const ROOM_PAGE_PROP = "newKitchenSettings";
const LOCK_LIST = `["${PREMIUM_TYPE_ID}"]`;

const MINT_PATH = "/api/designs";
const PRESET_LIST_PATH = "/api/presets";
const IMAGE_PATH = /^\/api\/presets\/([^/]+)\/image$/;
const DESIGN_WRITE_PATH = /^\/api\/designs\/([^/]+)$/;

/** What the console said that a capture may not: an error, or any word of a hydration mismatch. */
const HYDRATION_WORDS =
  /hydrat|did not match|didn't match|text content does not match/i;
/** The browser's own line for a response the spec answered with a refusal on purpose; nothing else is excused. */
const ANSWERED_ON_PURPOSE =
  /^Failed to load resource: the server responded with a status of (401|422|429)\b/;

interface Rewrite {
  readonly name: string;
  /** How many times the anchor matched, per HTML document the rewrite was applied to. Each must be exactly one. */
  readonly documentCounts: number[];
  /** The same for each flight response a client navigation fetched for the page. None may happen, and each must be one. */
  readonly flightCounts: number[];
}

interface Observed {
  readonly problems: string[];
  readonly rewrites: Rewrite[];
  readonly capturesTaken: string[];
}

const test = base.extend<{
  observed: Observed;
  seededDesign: { id: string; revision: string };
}>({
  observed: [
    async ({ page }, use) => {
      const observed: Observed = {
        problems: [],
        rewrites: [],
        capturesTaken: [],
      };
      page.on("console", (message) => {
        const text = message.text();
        const isError =
          message.type() === "error" && !ANSWERED_ON_PURPOSE.test(text);
        if (isError || HYDRATION_WORDS.test(text)) {
          observed.problems.push(
            `console ${message.type()}: ${text.slice(0, 300)}`,
          );
        }
      });
      page.on("pageerror", (error) => {
        observed.problems.push(`page error: ${error.message.slice(0, 300)}`);
      });
      await use(observed);
      expect(
        observed.problems,
        "console errors and hydration warnings",
      ).toEqual([]);
      expect(
        observed.capturesTaken.length,
        "the spec took at least one picture",
      ).toBeGreaterThan(0);
      for (const rewrite of observed.rewrites) {
        expect(
          rewrite.documentCounts.length,
          `${rewrite.name} was applied to a document`,
        ).toBeGreaterThan(0);
        for (const counts of [rewrite.documentCounts, rewrite.flightCounts]) {
          expect(
            counts.every((count) => count === 1),
            `${rewrite.name} matched exactly once every time (matched: ${counts.join(", ")})`,
          ).toBe(true);
        }
      }
    },
    { auto: true },
  ],
  seededDesign: async ({ page }, use) => {
    const design = await mintSeededDesign(page);
    try {
      await use(design);
    } finally {
      await deleteMintedDesigns([design.id]);
    }
  },
});

function pictureDirectory(): string {
  const directory = process.env.W5_CAPTURE_DIR?.trim();
  if (!directory) throw new Error("W5_CAPTURE_DIR names where the pictures go");
  mkdirSync(directory, { recursive: true });
  return directory;
}

async function takePicture(
  page: Page,
  observed: Observed,
  name: string,
  of?: Locator,
): Promise<void> {
  const path = join(pictureDirectory(), `${name}.png`);
  if (of === undefined) await page.screenshot({ path });
  else await of.screenshot({ path });
  observed.capturesTaken.push(path);
}

/** Waits until every finite animation on the page has ended, so a picture shows the slide at full strength and not
 *  mid-fade. Looping ones (spinners, shimmer) never end and are not waited for. */
async function untilTheFadeHasEnded(page: Page): Promise<void> {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter(
          (animation) =>
            animation.effect?.getComputedTiming().iterations !== Infinity,
        )
        .map((animation) => animation.finished),
    ),
  );
}

/** Puts the lock list beside `prop` in every document, and in every flight response, a page answers with. Each answer
 *  must hold the anchor exactly once, or the spec fails: a rewrite that matched nothing is a picture of the unlocked page. */
async function lockThePage(
  page: Page,
  observed: Observed,
  name: string,
  pathOfThePage: RegExp,
  prop: string,
): Promise<void> {
  const rewrite: Rewrite = { name, documentCounts: [], flightCounts: [] };
  observed.rewrites.push(rewrite);
  const inDocument = {
    anchor: String.raw`\"${prop}\":`,
    lock: String.raw`\"cabinetLocks\":${LOCK_LIST.replaceAll('"', String.raw`\"`)},`,
  };
  const inFlight = {
    anchor: `"${prop}":`,
    lock: `"cabinetLocks":${LOCK_LIST},`,
  };
  await page.route(
    (url) => pathOfThePage.test(url.pathname),
    async (route) => {
      const request = route.request();
      const isFlight = request.headers().rsc === "1";
      if (!isFlight && request.resourceType() !== "document")
        return route.fallback();
      const { anchor, lock } = isFlight ? inFlight : inDocument;
      const response = await route.fetch();
      const body = await response.text();
      const matches = body.split(anchor).length - 1;
      (isFlight ? rewrite.flightCounts : rewrite.documentCounts).push(matches);
      console.log(
        `[rewrite] ${name} (${isFlight ? "flight" : "document"}): matched ${String(matches)} time(s)`,
      );
      await route.fulfill({
        response,
        body: body.replace(anchor, `${lock}${anchor}`),
      });
    },
  );
}

function jsonAnswer(
  route: Route,
  status: number,
  body: unknown,
): Promise<void> {
  return route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  });
}

/** The listing and its images, from two fixture presets of the seeded room: one plain, one holding the premium type. */
async function fakePresetLibrary(
  page: Page,
  offers: readonly FakePreset[],
): Promise<void> {
  await page.route(
    (url) => url.pathname === PRESET_LIST_PATH,
    (route) =>
      jsonAnswer(route, 200, {
        presets: offers.map((offer) => {
          const { shape, walls, heightMm } = presetRoomOf(KITCHEN_L_DESIGN);
          return {
            id: offer.id,
            shape,
            walls,
            heightMm,
            typedName: offer.name,
            nameFacts: presetNameFactsOf(KITCHEN_L_DESIGN),
            imageUrl: `${PRESET_LIST_PATH}/${offer.id}/image`,
            design: { ...offer.design, presetId: null },
          };
        }),
      }),
  );
  await page.route(
    (url) => IMAGE_PATH.test(url.pathname),
    (route) =>
      route.fulfill({
        status: 200,
        contentType: "image/svg+xml",
        body: svgOf("stored"),
      }),
  );
}

interface FakePreset {
  readonly id: string;
  readonly name: string;
  readonly design: Design;
}

const PLAIN_PRESET: FakePreset = {
  id: offerIdAt(1),
  name: "Preset fixture A",
  design: KITCHEN_L_DESIGN,
};
const PREMIUM_PRESET: FakePreset = {
  id: offerIdAt(2),
  name: "Preset fixture B",
  design: kitchenHoldingPremium(),
};

test("the replace list shows the premium row locked, after the usable rows", async ({
  page,
  observed,
  seededDesign,
}) => {
  await lockThePage(
    page,
    observed,
    "design page locks",
    /^\/ro\/d\/[^/]+$/,
    DESIGN_PAGE_PROP,
  );
  await openSeededDesign(page, seededDesign, { locale: "ro" });
  await page.waitForTimeout(SCENE_SETTLE_MS);

  await tapCanvas(page, WALL_CABINET_TAP);
  await expect(async () => {
    expect((await readSelection(page)).selectionKind).toBe("placement");
  }).toPass({ timeout: 5000 });
  await openSheetSection(page, "replace");

  const rows = page
    .getByTestId("section-replace")
    .locator('[data-testid^="offer-"]');
  const lastRow = rows.last();
  await expect(lastRow).toHaveAttribute(
    "data-testid",
    `offer-${PREMIUM_TYPE_ID}`,
  );
  await expect(lastRow).toHaveAttribute("aria-disabled", "true");
  expect(await lastRow.getAttribute("disabled")).toBeNull();
  await expect(lastRow).toContainText(ro.panel.offerLocked);
  await expect(lastRow.locator("svg[aria-hidden='true']")).toHaveCount(1);
  expect(await rows.count()).toBeGreaterThan(1);
  await lastRow.scrollIntoViewIfNeeded();

  await takePicture(page, observed, "01-replace-list-locked-row");
  await takePicture(
    page,
    observed,
    "01b-replace-section-locked-row",
    page.getByTestId("section-replace"),
  );
});

test("the panel after a save the server refuses as premium says so, and the design stays editable", async ({
  page,
  observed,
  seededDesign,
}) => {
  const writes: string[] = [];
  await page.route(
    (url) => DESIGN_WRITE_PATH.test(url.pathname),
    (route) => {
      if (route.request().method() !== "PUT") return route.fallback();
      writes.push(route.request().method());
      return jsonAnswer(route, 422, { code: "PREMIUM_CABINET_LOCKED" });
    },
  );
  await openSeededDesign(page, seededDesign, { locale: "ro" });
  await page.waitForTimeout(SCENE_SETTLE_MS);
  await tapCanvas(page, WALL_CABINET_TAP);
  await expect(async () => {
    expect((await readSelection(page)).selectionKind).toBe("placement");
  }).toPass({ timeout: 5000 });
  await openSheetSection(page, "replace");

  const usableRow = page
    .getByTestId("section-replace")
    .locator(
      '[data-testid^="offer-"]:not([data-current="true"]):not([aria-disabled="true"])',
    )
    .first();
  await usableRow.tap();

  await expect(page.getByTestId("selection-debug")).toHaveAttribute(
    "data-save-status",
    "premium-locked",
    { timeout: SAVE_WAIT_MS },
  );
  const notice = page.getByTestId("panel-notice");
  await expect(notice).toContainText(ro.panel.premiumLockedNotice);
  expect(writes.length, "one PUT, refused once").toBe(1);
  await expect(page.getByTestId("session-expired-sheet")).toHaveCount(0);
  await expect(page.getByTestId("global-settings-trigger")).toBeEnabled();

  await takePicture(page, observed, "02-panel-premium-locked-after-422");
});

test("Step 1 shows the preset that holds a premium cabinet locked, on its card and in the carousel", async ({
  page,
  observed,
}) => {
  await fakePresetLibrary(page, [PLAIN_PRESET, PREMIUM_PRESET]);
  await lockThePage(
    page,
    observed,
    "room page locks",
    /^\/ro\/configurator\/room$/,
    ROOM_PAGE_PROP,
  );
  const mints: string[] = [];
  await page.route(
    (url) => url.pathname === MINT_PATH,
    (route) => {
      mints.push(route.request().method());
      return jsonAnswer(route, 500, {});
    },
  );
  await page.goto(`/ro${L_ROOM_PATH}`);
  await expect(page.locator("main[data-room-substate]")).toHaveAttribute(
    "data-room-substate",
    "1D",
  );
  await page.getByTestId("room-continue").click();
  await expect(page.getByTestId("room-presets")).toBeVisible();

  const locked = page.locator(
    `[data-testid="room-preset-card"][data-preset-id="${PREMIUM_PRESET.id}"]`,
  );
  const plain = page.locator(
    `[data-testid="room-preset-card"][data-preset-id="${PLAIN_PRESET.id}"]`,
  );
  await expect(locked.getByTestId("room-preset-locked")).toHaveText(
    ro.presetChooser.lockedCard,
  );
  await expect(plain.getByTestId("room-preset-locked")).toHaveCount(0);
  await locked.scrollIntoViewIfNeeded();
  await takePicture(page, observed, "03-preset-list-locked-card");

  await openPreviewOf(page, 2);
  const select = page.getByTestId("preset-carousel-select");
  await expect(select).toHaveAttribute("aria-disabled", "true");
  expect(await select.getAttribute("disabled")).toBeNull();
  await expect(page.getByTestId("preset-carousel-status")).toContainText(
    ro.presetChooser.selectLocked,
  );
  await untilTheFadeHasEnded(page);
  await takePicture(page, observed, "04-carousel-locked-slide");

  // `force`: Playwright counts `aria-disabled` as not enabled, and a customer's finger is not stopped by it.
  await select.tap({ force: true });
  expect(mints, "pressing the locked Select asks for nothing").toEqual([]);
});

test("the carousel's refusal for a visitor with no session carries a way to sign in", async ({
  page,
  observed,
}) => {
  await fakePresetLibrary(page, [PLAIN_PRESET, PREMIUM_PRESET]);
  const mints: string[] = [];
  await page.route(
    (url) => url.pathname === MINT_PATH,
    (route) => {
      mints.push(route.request().method());
      return jsonAnswer(route, 401, { code: "SIGN_IN_REQUIRED" });
    },
  );
  await page.goto(`/ro${L_ROOM_PATH}`);
  await expect(page.locator("main[data-room-substate]")).toHaveAttribute(
    "data-room-substate",
    "1D",
  );
  await page.getByTestId("room-continue").click();
  await expect(page.getByTestId("room-presets")).toBeVisible();

  await openPreviewOf(page, 1);
  await page.getByTestId("preset-carousel-select").tap();
  const status = page.getByTestId("preset-carousel-status");
  await expect(status).toContainText(ro.presetChooser.selectSignInRequired);
  const link = page.getByTestId("preset-carousel-sign-in");
  await expect(link).toHaveText(roMessages.room.compose.signInLink);
  await expect(link).toHaveAttribute("href", "/ro/account/login");
  const box = await link.boundingBox();
  expect(
    box?.height ?? 0,
    "the link is at least 44 px tall",
  ).toBeGreaterThanOrEqual(44);
  expect(mints, "one refused mint, nothing sent again").toEqual(["POST"]);
  await untilTheFadeHasEnded(page);
  await takePicture(page, observed, "08-carousel-sign-in-link");
});

interface ComposeCase {
  readonly name: string;
  readonly handoff: string;
  readonly sentence: string;
  readonly hasLoginLink: boolean;
  readonly answerTheMint: (route: Route, writes: string[]) => Promise<void>;
}

const COMPOSE_CASES: readonly ComposeCase[] = [
  {
    name: "05-compose-band-sign-in-required",
    handoff: "sign-in-required",
    sentence: roMessages.room.compose.signInRequired,
    hasLoginLink: true,
    answerTheMint: (route) =>
      jsonAnswer(route, 401, { code: "SIGN_IN_REQUIRED" }),
  },
  {
    name: "06-compose-band-allowance-spent",
    handoff: "allowance-spent",
    sentence: roMessages.room.compose.allowanceReached,
    hasLoginLink: false,
    answerTheMint: (route) =>
      jsonAnswer(route, 429, { code: "DAILY_ALLOWANCE_REACHED" }),
  },
  {
    name: "07-compose-band-premium-locked-write",
    handoff: "premium-locked",
    sentence: roMessages.room.compose.premiumLocked,
    hasLoginLink: false,
    answerTheMint: (route, writes) => {
      writes.push(route.request().method());
      return jsonAnswer(route, 201, {
        id: "w5captureunsavedid001",
        revision: "1",
      });
    },
  },
];

for (const composeCase of COMPOSE_CASES) {
  test(`the compose band for ${composeCase.handoff}`, async ({
    page,
    observed,
  }) => {
    await fakePresetLibrary(page, []);
    const mints: string[] = [];
    await page.route(
      (url) => url.pathname === MINT_PATH,
      (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        return composeCase.answerTheMint(route, mints);
      },
    );
    await page.route(
      (url) => /^\/api\/designs\/w5captureunsavedid001$/.test(url.pathname),
      (route) => jsonAnswer(route, 422, { code: "PREMIUM_CABINET_LOCKED" }),
    );
    await page.goto(`/ro${L_ROOM_PATH}`);
    await expect(page.locator("main[data-room-substate]")).toHaveAttribute(
      "data-room-substate",
      "1D",
    );
    await page.getByTestId("room-continue").click();

    const band = page.getByTestId("room-compose-notice");
    await expect(band).toHaveAttribute(
      "data-compose-handoff",
      composeCase.handoff,
      { timeout: 60_000 },
    );
    await expect(band).toContainText(composeCase.sentence);
    expect(await band.textContent()).not.toMatch(/\d/);
    await expect(page.getByTestId("room-compose-retry")).toHaveCount(0);
    await expect(page.getByTestId("room-compose-cta")).toHaveCount(0);
    const link = band.locator("a");
    if (composeCase.hasLoginLink) {
      await expect(link).toHaveAttribute("href", "/ro/account/login");
    } else {
      await expect(link).toHaveCount(0);
    }
    await takePicture(page, observed, composeCase.name);
  });
}
