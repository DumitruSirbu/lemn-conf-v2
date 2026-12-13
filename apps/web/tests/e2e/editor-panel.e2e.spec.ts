import { expect, type Locator, type Page } from "@playwright/test";

import {
  dismissPanel,
  openSheetSection,
  readSelection,
  storedRevision,
  swipeUpInside,
  waitForFirstSave,
} from "./support/panel";
import {
  SINK_CABINET_TAP,
  tapCanvas,
  tapSceneStripAboveSheet,
} from "./support/canvas-taps";
import { openSeededDesign, test } from "./support/seeded-design";
import { revealedCameraChip } from "./support/camera-row";

// Emulated touch is not a digitiser: no finger-sized contact area, drag-vs-tap slop, mobile GPU, device pixel ratio
// or iOS Safari (`docs/best-practices/browser-and-visual-qa.md`).

/** Background above the sheet's top edge, the only part of the scene a tap reaches while the sheet is open. Only `x`
 *  is used: the strip's height is measured live. */
const SCENE_STRIP_TAP = { x: 310, y: 100 };

const VIEWPORT_HEIGHT_PX = 844;
/** §10: "roughly 70–83 vh". */
const MIN_SHEET_FRACTION = 0.7;
const MAX_SHEET_FRACTION = 0.83;
/** The milestone's touch scale for this viewport: rows 76–86 px, chips at least 44 px. */
const MIN_ROW_HEIGHT_PX = 76;
const MAX_ROW_HEIGHT_PX = 86;
const MIN_CHIP_HEIGHT_PX = 44;

const SETTLE_MS = 400;
const SCENE_SETTLE_MS = 2000;
const CAMERA_SETTLE_MS = 1500;

test.beforeEach(async ({ page, seededDesign }) => {
  await openSeededDesign(page, seededDesign);
  await page.waitForTimeout(SCENE_SETTLE_MS);
});

async function selectSinkCabinet(page: Page): Promise<void> {
  await tapCanvas(page, SINK_CABINET_TAP);
  await expect(page.getByTestId("editor-panel")).toHaveCount(1);
  await expect(async () => {
    expect((await readSelection(page)).selectionId).toBe("p0");
  }).toPass({ timeout: 2000 });
}

/** The first row §9 offers that is not the body already standing there — what "replace it" means
 *  when the list is derived rather than hard-coded. */
async function firstReplacementRow(page: Page): Promise<Locator> {
  const rows = page.locator('[data-testid^="offer-"][data-current="false"]');
  await expect(rows.first()).toBeVisible();
  return rows.first();
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("expected the element to have a layout box");
  return box;
}

/** §10's loop, by touch, in one test. Every step reads back through `SelectionDebug`, which publishes the store's
 *  own `meta`, so "the edit happened" is a statement about the model, not a styled button. */
test("the §10 loop completes by touch: select, replace, finish, handle, dismiss, inspect", async ({
  page,
  seededDesign,
}) => {
  await selectSinkCabinet(page);
  const before = await readSelection(page);
  const beforeLabel = await page.getByTestId("panel-label").textContent();
  expect(await storedRevision(page, seededDesign.id)).toBe(
    seededDesign.revision,
  );

  await openSheetSection(page, "replace");
  const replacement = await firstReplacementRow(page);
  const replacementId = await replacement.getAttribute("data-testid");
  await replacement.tap();
  await page.waitForTimeout(SETTLE_MS);
  await waitForFirstSave(page, seededDesign);

  await expect(page.getByTestId("editor-panel")).toHaveCount(1);
  expect(await page.getByTestId("panel-label").textContent()).not.toBe(
    beforeLabel,
  );
  await expect(page.getByTestId(String(replacementId))).toHaveAttribute(
    "data-current",
    "true",
  );

  await openSheetSection(page, "finish");
  await page.getByTestId("finish-pal.antracit").tap();
  await page.waitForTimeout(SETTLE_MS);
  await expect(page.getByTestId("finish-pal.antracit")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await openSheetSection(page, "handle");
  await page.getByTestId("handle-black").tap();
  await page.waitForTimeout(SETTLE_MS);
  await expect(page.getByTestId("handle-black")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // A refusal reaching the customer is a defect in the list that offered it (M4's acceptance criterion).
  await expect(page.getByTestId("panel-rejection")).toHaveCount(0);
  expect((await readSelection(page)).rejection).toBe("");

  await page.getByTestId("panel-done").tap();
  await expect(page.getByTestId("editor-panel")).toHaveCount(0);
  await expect(page.getByTestId("scene-hint")).toHaveCount(1);
  const after = await readSelection(page);
  expect(after.selectionId).toBe("");
  // The id is fixed by the fixture's own mint and does not change on a write.
  expect(after.designId).toBe(seededDesign.id);
  expect(before.designId).toBe(seededDesign.id);
});

/** The touch's compatibility mouse events are hit-tested at dispatch, when the sheet already covers the bottom
 *  ~78 dvh; `kitchen-canvas.tsx` cancels `touchend` so the tap that selects a body does not click a swatch under it. */
test("the tap that opens the sheet is not also delivered to the sheet", async ({
  page,
  seededDesign,
}) => {
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/designs")) writes.push(request.method());
  });

  await selectSinkCabinet(page);
  await page.waitForTimeout(1000);

  const readout = await readSelection(page);
  expect(readout.designId).toBe(seededDesign.id);
  // Checked after `writes`, deliberately: the check below is itself a `GET` and would fall in the collector's window.
  expect(writes).toEqual([]);
  expect(await storedRevision(page, seededDesign.id)).toBe(
    seededDesign.revision,
  );
  // The sheet is still collapsed and nothing in it was pressed: no section opened, no confirmation line.
  await expectTheSheetUntouched(page);
});

/** A page point that, in the "Perete B" camera, picks `p26` and lands under the collapsed sheet's ✓ (found by scanning
 *  real taps, not derived). Rewritten for M19 W2 under ADR 0152: the old witness, a pick under *Mută la dreapta*, can
 *  no longer exist, because the header now stands where the footer was and the collapsed move row starts at y 662 or
 *  lower, below every pickable body (a scan of x 120 to 170, y 600 to 770, in the three cameras, found no pick under
 *  y 620). A grid of real taps (x 280 to 370 by 10, y 590 to 650 by 10, the three cameras) found `p26` under the ✓ at
 *  x 330 to 370, y 590 to 600 in "Perete B"; this is its middle. The ✓ is the control a ghost press would turn into
 *  the sheet closing the moment it opens (M19 plan §7 row 20). */
const PICK_UNDER_THE_DONE_BUTTON = { x: 350, y: 595 };

test("the tap that opens the collapsed sheet is not delivered to the ✓ now under the finger", async ({
  page,
  seededDesign,
}) => {
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/designs")) writes.push(request.method());
  });
  await (await revealedCameraChip(page, "Perete B")).tap();
  await page.waitForTimeout(CAMERA_SETTLE_MS);

  await page.touchscreen.tap(
    PICK_UNDER_THE_DONE_BUTTON.x,
    PICK_UNDER_THE_DONE_BUTTON.y,
  );
  await page.waitForTimeout(1000);
  // The sheet is still open: a ghost press on the ✓ would have closed it and cleared the selection.
  await expect(page.getByTestId("editor-panel")).toHaveCount(1);
  expect((await readSelection(page)).selectionId).toBe("p26");

  // The control: a press on what is under the finger would act. Without it a pass would mean only that the tap
  // missed the sheet.
  const underTheFinger = await page.evaluate(
    ({ x, y }) =>
      document
        .elementFromPoint(x, y)
        ?.closest("button")
        ?.getAttribute("data-testid") ?? "",
    PICK_UNDER_THE_DONE_BUTTON,
  );
  expect(underTheFinger).toBe("panel-done");

  expect(writes).toEqual([]);
  expect(await storedRevision(page, seededDesign.id)).toBe(
    seededDesign.revision,
  );
  await expectTheSheetUntouched(page);
});

async function expectTheSheetUntouched(page: Page): Promise<void> {
  await expect(page.getByTestId("editor-panel")).toHaveAttribute(
    "data-sheet",
    "collapsed",
  );
  await expect(
    page.getByTestId("section-nav").locator('[aria-current="true"]'),
  ).toHaveCount(0);
  await expect(page.getByTestId("panel-notice")).toHaveAttribute(
    "data-empty",
    "true",
  );
}

test("the sheet, once a section is open, occupies 70-83 vh, scrolls internally, and keeps its header and dock pinned", async ({
  page,
}) => {
  await selectSinkCabinet(page);
  const dockCollapsed = await boxOf(page.getByTestId("section-nav"));
  await openSheetSection(page, "replace");

  const sheet = await boxOf(page.getByTestId("editor-panel"));
  expect(sheet.height / VIEWPORT_HEIGHT_PX).toBeGreaterThanOrEqual(
    MIN_SHEET_FRACTION,
  );
  expect(sheet.height / VIEWPORT_HEIGHT_PX).toBeLessThanOrEqual(
    MAX_SHEET_FRACTION,
  );
  // It sits on the bottom edge, so what is left of the viewport is scene rather than a gap.
  expect(sheet.y + sheet.height).toBeCloseTo(VIEWPORT_HEIGHT_PX, 0);

  const body = page.getByTestId("panel-body");
  const scroll = await body.evaluate((element) => ({
    overflowY: getComputedStyle(element).overflowY,
    scrollable: element.scrollHeight > element.clientHeight,
  }));
  expect(scroll.overflowY).toBe("auto");
  expect(scroll.scrollable).toBe(true);

  const doneBefore = await boxOf(page.getByTestId("panel-done"));
  // The dock is pinned across the two states; the header rides the sheet's top edge, which rises as it opens.
  expect((await boxOf(page.getByTestId("section-nav"))).y).toBeCloseTo(
    dockCollapsed.y,
    0,
  );
  await swipeUpInside(page, { x: sheet.x + sheet.width / 2, y: sheet.y + 320 });

  // Polled, not sampled once: the smooth scroll runs for about 200 ms, so a single read after a fixed wait is a
  // race that CI runners lose.
  await expect
    .poll(async () => body.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(0);

  // The header's ✓ does not scroll with the body.
  const doneAfter = await boxOf(page.getByTestId("panel-done"));
  expect(doneAfter.y).toBeCloseTo(doneBefore.y, 0);
});

test("rows and chips meet the touch scale, and chip rows scroll rather than wrap", async ({
  page,
}) => {
  await selectSinkCabinet(page);

  await openSheetSection(page, "replace");
  const rowHeights = await page
    .locator('[data-testid^="offer-"]')
    .evaluateAll((elements) =>
      elements.map((element) => element.getBoundingClientRect().height),
    );
  expect(rowHeights.length).toBeGreaterThan(0);
  for (const height of rowHeights) {
    expect(height).toBeGreaterThanOrEqual(MIN_ROW_HEIGHT_PX);
    expect(height).toBeLessThanOrEqual(MAX_ROW_HEIGHT_PX);
  }

  // One section is on screen at a time, so each section's chips are measured while it is the one open.
  await openSheetSection(page, "finish");
  await expectChipsToMeetTheTouchScale(page, "finish-");

  // §10: chips scroll horizontally rather than wrapping. `decor-list` is named because `colour-options` is not always
  // the carousel: the same testid carries `.woodPair` for the veneer tier, which does not scroll.
  const finishRow = page.locator(
    '[data-finish-control="decor-list"] [data-testid="colour-options"]',
  );
  expect(
    await finishRow.evaluate((element) => getComputedStyle(element).overflowX),
  ).toBe("auto");
  // Scoped to the carousel's container: the way back out of an override is deliberately outside `colour-options`,
  // so a page-wide sweep would read it as a wrapped chip.
  const chipTops = await finishRow
    .locator('[data-testid^="finish-"]')
    .evaluateAll((elements) =>
      elements.map((element) =>
        Math.round(element.getBoundingClientRect().top),
      ),
    );
  expect(new Set(chipTops).size).toBe(1);

  // The reset sits on its own row beneath the carousel and spans it, so it cannot scroll out of sight.
  const followRow = page.getByTestId("finish-follow-kitchen");
  const carouselBox = await boxOf(finishRow);
  const followBox = await boxOf(followRow);
  expect(followBox.y).toBeGreaterThanOrEqual(
    carouselBox.y + carouselBox.height,
  );
  expect(followBox.width).toBeCloseTo(carouselBox.width, 0);

  await openSheetSection(page, "handle");
  await expectChipsToMeetTheTouchScale(page, "handle-");
});

async function expectChipsToMeetTheTouchScale(
  page: Page,
  testIdPrefix: string,
): Promise<void> {
  const chipHeights = await page
    .locator(`[data-testid^="${testIdPrefix}"]`)
    .evaluateAll((elements) =>
      elements.map((element) => element.getBoundingClientRect().height),
    );
  expect(chipHeights.length).toBeGreaterThan(0);
  for (const height of chipHeights)
    expect(height).toBeGreaterThanOrEqual(MIN_CHIP_HEIGHT_PX);
}

/** Frame 2B's thumbnail: §13.4's `background-image` paints nothing whether the URL is absent, wrong, or right but
 *  not served, and all three look identical, so this asserts the value is non-empty and asks the server for it. */
test("every offer row paints a drawing, and every drawing is served", async ({
  page,
}) => {
  await selectSinkCabinet(page);
  await openSheetSection(page, "replace");

  const thumbnailUrls = await page
    .locator('[data-testid^="offer-"] [data-testid="row-thumb"]')
    .evaluateAll((elements) =>
      elements.map((element) => getComputedStyle(element).backgroundImage),
    );
  expect(thumbnailUrls.length).toBeGreaterThan(0);

  for (const backgroundImage of thumbnailUrls) {
    expect(backgroundImage).toMatch(/^url\(".*\/cabinets\/[\w-]+\.svg"\)$/);
    const url = backgroundImage.slice('url("'.length, -'")'.length);
    expect((await page.request.get(url)).status()).toBe(200);
  }
});

/** What the sheet does not cover stays live, and a gesture inside the sheet does not reach the camera: an orbit
 *  would change which body the same canvas pixel picks. */
test("the scene stays live above the sheet, and scrolling the sheet does not move the camera", async ({
  page,
}) => {
  await selectSinkCabinet(page);
  // Open, the sheet leaves only the strip of empty room above it, which is the surface this test taps.
  await openSheetSection(page, "replace");
  const sheet = await boxOf(page.getByTestId("editor-panel"));

  await swipeUpInside(page, { x: sheet.x + sheet.width / 2, y: sheet.y + 320 });

  // The strip of scene above the sheet still takes a tap, and it is the canvas that answers it.
  await tapSceneStripAboveSheet(page, SCENE_STRIP_TAP);
  await expect(page.getByTestId("editor-panel")).toHaveCount(0);
  expect((await readSelection(page)).selectionId).toBe("");

  await tapCanvas(page, SINK_CABINET_TAP);
  await expect(async () => {
    expect((await readSelection(page)).selectionId).toBe("p0");
  }).toPass({ timeout: 2000 });
});

/** The evidence is the model and the write path, read while the sheet is still open. The 3D scene is not used: the
 *  sheet leaves only a strip of empty room, so there is no repainted pixel to photograph (the repaint is asserted on
 *  desktop, `editor-rail.desktop.e2e.spec.ts`). */
test("an edit is in the model before the sheet is dismissed", async ({
  page,
  seededDesign,
}) => {
  await selectSinkCabinet(page);
  const before = await readSelection(page);

  await openSheetSection(page, "replace");
  const replacement = await firstReplacementRow(page);
  await replacement.tap();
  await page.waitForTimeout(SETTLE_MS);
  await waitForFirstSave(page, seededDesign);

  await expect(page.getByTestId("editor-panel")).toHaveCount(1);
  await expect(async () => {
    const during = await readSelection(page);
    expect(during.metaKind || during.selectionId).not.toBe("");
    // `waitForFirstSave` above is the stronger claim that a write actually landed.
    expect(during.designId).toBe(seededDesign.id);
    expect(`${during.selectionId}/${during.metaKind}`).not.toBe(
      `${before.selectionId}/${before.metaKind}`,
    );
  }).toPass({ timeout: 5000 });
});

/** §10: the ✓ (*Gata*) is a view action, and since ADR 0199 the only dismissal on the sheet (the × that did the same
 *  is gone). "Does not commit" is no write leaving the browser on dismissal; "does not cancel" is re-selecting the
 *  body and finding the same panel state. */
test("the ✓ dismisses without committing or cancelling, and the state survives", async ({
  page,
}) => {
  await selectSinkCabinet(page);
  await openSheetSection(page, "finish");
  // *Stejar Bardolino Natur*, one of PAL's six decors (the seeded kitchen carries no settings, so it is PAL); the
  // test needs an edit that lands.
  await page.getByTestId("finish-pal.stejar-bardolino").tap();
  await page.waitForTimeout(SETTLE_MS);
  await expect(page.getByTestId("finish-pal.stejar-bardolino")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // The edit's own scheduled save must finish, or the quiet window below would measure the network, not the dismissal.
  await expect(async () => {
    expect((await readSelection(page)).saveStatus).toBe("idle");
  }).toPass({ timeout: 10_000 });

  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/designs")) writes.push(request.method());
  });

  await page.getByTestId("panel-done").tap();
  await expect(page.getByTestId("editor-panel")).toHaveCount(0);
  expect((await readSelection(page)).selectionId).toBe("");
  await page.waitForTimeout(1000);
  expect(writes).toEqual([]);

  await selectSinkCabinet(page);
  // The state survives; the sheet does not stay open, since a pick opens it collapsed.
  await expect(page.getByTestId("editor-panel")).toHaveAttribute(
    "data-sheet",
    "collapsed",
  );
  await openSheetSection(page, "finish");
  await expect(page.getByTestId("finish-pal.stejar-bardolino")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await dismissPanel(page);
});
