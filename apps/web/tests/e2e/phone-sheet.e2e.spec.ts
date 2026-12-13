// The phone sheet at 390 x 844 with real touch (DEVELOPMENT-SPEC §10, §10.1; mockup
// `Configurare actiuni dulap.dc.html` frames M1 and M3): it opens collapsed so the scene stays visible, a section
// button opens it to one section with that button marked, and the *Poziție* row and the buttons keep their boxes.
//
// The measurements here are what the unit tests cannot make: jsdom applies no CSS-module rule, so whether a hidden
// section is invisible, unfocusable and out of the layout is only a statement about a rendered page. Screenshots are
// attached to the test output.
//
// **Must not run concurrently with any other persistence live run**: every test mints a row and deletes it (ADR 0006).
import {
  expect,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";

import { ro } from "../support/romanian-content.e2e";
import { SINK_CABINET_TAP, tapCanvas } from "./support/canvas-taps";
import {
  openSheetSection,
  readSelection,
  storedRevision,
  swipeUpInside,
  type SheetSectionKind,
} from "./support/panel";
import { openSeededDesign, test } from "./support/seeded-design";

const SCENE_SETTLE_MS = 2000;
const SCENE_EASE_MS = 1000;
const VIEWPORT = { width: 390, height: 844 } as const;
const DESKTOP_VIEWPORT = { width: 1440, height: 900 } as const;

/** §10: "roughly 70–83 vh" once a section is open. */
const OPEN_SHEET_MIN_FRACTION = 0.7;
const OPEN_SHEET_MAX_FRACTION = 0.83;
/** The collapsed sheet is content-sized. This bound only says the scene keeps the upper half of the viewport; the
 *  measured height is attached to the test output and is for visual review (ADR 0199's thresholds are measured
 *  elsewhere). */
const COLLAPSED_SHEET_MAX_FRACTION = 0.55;
/** Sub-pixel layout, not a real difference. */
const BOX_SLACK_PX = 1;

const SECTION_TEST_IDS = {
  replace: "section-replace",
  finish: "section-finish",
  handle: "section-handle",
  width: "section-width",
} as const satisfies Record<SheetSectionKind, string>;

test.beforeEach(async ({ page, seededDesign }) => {
  await openSeededDesign(page, seededDesign);
  await page.waitForTimeout(SCENE_SETTLE_MS);
});

async function pickTheSinkCabinet(page: Page): Promise<void> {
  await tapCanvas(page, SINK_CABINET_TAP);
  await expect(page.getByTestId("editor-panel")).toHaveCount(1);
  await expect(async () => {
    expect((await readSelection(page)).selectionId).toBe("p0");
  }).toPass({ timeout: 2000 });
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (!box) throw new Error("expected the element to have a layout box");
  return box;
}

function expectSameBox(actual: Box, expected: Box, description: string): void {
  for (const edge of ["x", "y", "width", "height"] as const) {
    expect(
      Math.abs(actual[edge] - expected[edge]),
      `${description}: ${edge} moved from ${String(expected[edge])} to ${String(actual[edge])}`,
    ).toBeLessThanOrEqual(BOX_SLACK_PX);
  }
}

/** The kinds the nav offers for this cabinet, in the order it draws them. */
async function offeredKinds(page: Page): Promise<SheetSectionKind[]> {
  const testIds = await page
    .getByTestId("section-nav")
    .locator("button")
    .evaluateAll((buttons) =>
      buttons.map((button) => button.getAttribute("data-testid") ?? ""),
    );
  return testIds.map(
    (testId) => testId.replace("section-nav-", "") as SheetSectionKind,
  );
}

/** A section the sheet is not showing is out of the layout, and none of its controls can take focus. */
async function expectSectionAbsentFromTheSheet(
  page: Page,
  kind: SheetSectionKind,
): Promise<void> {
  const section = page.getByTestId(SECTION_TEST_IDS[kind]);
  await expect(section, `${kind} is hidden`).toBeHidden();
  const canFocus = await section.locator("button").evaluateAll((buttons) =>
    buttons.map((button) => {
      button.focus();
      return document.activeElement === button;
    }),
  );
  expect(canFocus.length, `${kind} has controls to probe`).toBeGreaterThan(0);
  expect(canFocus, `no ${kind} control can take focus`).not.toContain(true);
}

/** Written under the test's output directory, so a reviewer can open the file after the run. */
async function attachScreenshot(
  page: Page,
  testInfo: TestInfo,
  name: string,
): Promise<void> {
  const path = testInfo.outputPath(`${name}.png`);
  await page.screenshot({ path });
  await testInfo.attach(name, { path, contentType: "image/png" });
}

test("a pick opens the sheet collapsed: the scene stays visible, and only the header, the position row and the section buttons are on it", async ({
  page,
}, testInfo) => {
  await pickTheSinkCabinet(page);

  const sheet = await boxOf(page.getByTestId("editor-panel"));
  await testInfo.attach("collapsed-sheet-height-px", {
    body: String(sheet.height),
    contentType: "text/plain",
  });
  expect(sheet.y + sheet.height).toBeCloseTo(VIEWPORT.height, 0);
  expect(sheet.height / VIEWPORT.height).toBeLessThanOrEqual(
    COLLAPSED_SHEET_MAX_FRACTION,
  );
  await expect(page.getByTestId("editor-panel")).toHaveAttribute(
    "data-sheet",
    "collapsed",
  );

  await expect(page.getByTestId("position-row")).toBeVisible();
  await expect(page.getByTestId("section-nav")).toBeVisible();
  for (const kind of await offeredKinds(page)) {
    await expectSectionAbsentFromTheSheet(page, kind);
  }
  await expect(
    page.getByTestId("section-nav").locator('[aria-current="true"]'),
  ).toHaveCount(0);

  // The header carries the total, the bin and the ✓ in the collapsed state too (ADR 0199 decision 2).
  const header = page.getByTestId("editor-panel").locator(":scope > header");
  for (const testId of ["panel-price", "panel-remove", "panel-done"]) {
    await expect(header.getByTestId(testId)).toBeVisible();
    const box = await boxOf(page.getByTestId(testId));
    expect(box.y + box.height).toBeLessThanOrEqual(VIEWPORT.height);
    expect(box.y).toBeGreaterThanOrEqual(sheet.y);
  }
  // The scene is still on screen above the sheet.
  const canvas = await boxOf(page.locator("canvas"));
  expect(canvas.y + canvas.height).toBeGreaterThanOrEqual(sheet.y);
  expect(sheet.y).toBeGreaterThan(VIEWPORT.height * 0.4);
  await attachScreenshot(page, testInfo, "m1-collapsed");
});

test("a section button opens the sheet to that section with the button marked, and the dock stays where it was", async ({
  page,
  seededDesign,
}, testInfo) => {
  await pickTheSinkCabinet(page);
  // The header rides the sheet's top edge, which rises as the sheet opens; the dock is what stays under the thumb.
  const dockCollapsed = await boxOf(page.getByTestId("section-nav"));
  const kinds = await offeredKinds(page);
  expect(kinds).toContain("replace");

  await openSheetSection(page, "replace");

  const sheet = await boxOf(page.getByTestId("editor-panel"));
  expect(sheet.height / VIEWPORT.height).toBeGreaterThanOrEqual(
    OPEN_SHEET_MIN_FRACTION,
  );
  expect(sheet.height / VIEWPORT.height).toBeLessThanOrEqual(
    OPEN_SHEET_MAX_FRACTION,
  );
  expect(sheet.y + sheet.height).toBeCloseTo(VIEWPORT.height, 0);
  await expect(page.getByTestId("editor-panel")).toHaveAttribute(
    "data-sheet",
    "open",
  );
  await expect(page.getByTestId("section-replace")).toBeVisible();
  await expect(
    page.getByTestId("section-nav").locator('[aria-current="true"]'),
  ).toHaveCount(1);
  await expect(page.getByTestId("section-nav-replace")).toHaveAttribute(
    "aria-current",
    "true",
  );
  for (const kind of kinds.filter((other) => other !== "replace")) {
    await expectSectionAbsentFromTheSheet(page, kind);
  }
  expectSameBox(
    await boxOf(page.getByTestId("section-nav")),
    dockCollapsed,
    "the dock, collapsed against open",
  );
  await attachScreenshot(page, testInfo, "m3-open-at-replace");

  // The press does not write anything: the buttons are navigation.
  expect(await storedRevision(page, seededDesign.id)).toBe(
    seededDesign.revision,
  );
});

test("the position row and the section buttons keep their boxes when the section changes and when the body scrolls", async ({
  page,
}, testInfo) => {
  await pickTheSinkCabinet(page);
  const kinds = await offeredKinds(page);
  expect(kinds.length).toBeGreaterThan(2);
  const [firstKind] = kinds;
  if (firstKind === undefined) throw new Error("the sheet offers no section");
  await openSheetSection(page, firstKind);
  const rowBox = await boxOf(page.getByTestId("position-row"));
  const navBox = await boxOf(page.getByTestId("section-nav"));

  // Every ordered pair of sections, with no action between the two presses: a confirmation or a changed header would
  // move the row legitimately and would not be the section switch under test.
  for (const from of kinds) {
    for (const to of kinds) {
      if (from === to) continue;
      await openSheetSection(page, from);
      await openSheetSection(page, to);
      expectSameBox(
        await boxOf(page.getByTestId("position-row")),
        rowBox,
        `the position row, ${from} to ${to}`,
      );
      expectSameBox(
        await boxOf(page.getByTestId("section-nav")),
        navBox,
        `the buttons, ${from} to ${to}`,
      );
      await expect(
        page.getByTestId("section-nav").locator('[aria-current="true"]'),
      ).toHaveCount(1);
      await expect(page.getByTestId(`section-nav-${to}`)).toHaveAttribute(
        "aria-current",
        "true",
      );
    }
  }

  // The body scrolls beneath them, they do not scroll with it.
  await openSheetSection(page, "replace");
  const body = page.getByTestId("panel-body");
  await body.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  expect(await body.evaluate((element) => element.scrollTop)).toBeGreaterThan(
    0,
  );
  expectSameBox(
    await boxOf(page.getByTestId("position-row")),
    rowBox,
    "the position row, with the replace list scrolled",
  );
  expectSameBox(
    await boxOf(page.getByTestId("section-nav")),
    navBox,
    "the buttons, with the replace list scrolled",
  );
  await attachScreenshot(page, testInfo, "m3-replace-scrolled");

  // Switching section starts the new one at its top.
  await openSheetSection(page, "finish");
  expect(await body.evaluate((element) => element.scrollTop)).toBe(0);
  await attachScreenshot(page, testInfo, "m3-open-at-finish");
});

/** The pill's own height: `--touch-target`, and the same for a refused move as for an allowed one. */
const PILL_HEIGHT_PX = 44;
/** WCAG's floor for text of this size. */
const MIN_TEXT_CONTRAST = 4.5;

test("a refused move keeps its 44 px pill and shows its whole reason on a line under the row, never cut, while its name holds the same sentence", async ({
  page,
}, testInfo) => {
  await pickTheSinkCabinet(page);
  const refused = page.getByTestId("position-move-left");
  const allowed = page.getByTestId("position-move-right");
  await expect(refused).toHaveAttribute("aria-disabled", "true");
  await expect(allowed).toHaveAttribute("aria-disabled", "false");

  const refusedBox = await boxOf(refused);
  const allowedBox = await boxOf(allowed);
  expect(refusedBox.height).toBeCloseTo(PILL_HEIGHT_PX, 0);
  expect(allowedBox.height).toBeCloseTo(PILL_HEIGHT_PX, 0);

  // The name is the move's label, then the sentence (`blockedName`); the pill itself draws only its arrow.
  const name = (await refused.getAttribute("aria-label")) ?? "";
  const sentence = name.slice(`${ro.panel.position.moveLeft}. `.length);
  expect(sentence.length).toBeGreaterThan(0);
  expect(name).toBe(`${ro.panel.position.moveLeft}. ${sentence}`);

  const line = page.getByTestId("position-reasons");
  await expect(line).toBeVisible();
  await expect(line).toContainText(sentence);
  const rowBox = await boxOf(page.getByTestId("position-row"));
  const lineBox = await boxOf(line);
  expect(lineBox.y).toBeGreaterThanOrEqual(rowBox.y + rowBox.height - 1);
  expect(lineBox.width).toBeCloseTo(rowBox.width, 0);
  const metrics = await line.locator("p").evaluate((element) => ({
    lineHeightPx: Number.parseFloat(getComputedStyle(element).lineHeight),
    lineClamp: getComputedStyle(element).webkitLineClamp,
  }));
  await testInfo.attach("reason-line-measured", {
    body: JSON.stringify({ ...metrics, heightPx: lineBox.height }),
    contentType: "application/json",
  });
  // The owner's ruling of 2026-12-12: the whole sentence, on as many lines as it takes.
  expect(metrics.lineClamp).toBe("none");
});

test("the marked section button is tinted differently from an unmarked one, with text of at least 4.5:1", async ({
  page,
}) => {
  await pickTheSinkCabinet(page);
  await openSheetSection(page, "finish");

  const style = (testId: string) =>
    page.getByTestId(testId).evaluate((element) => {
      const computed = getComputedStyle(element);
      return { background: computed.backgroundColor, color: computed.color };
    });
  const marked = await style("section-nav-finish");
  const unmarked = await style("section-nav-handle");

  expect(marked.background).not.toBe(unmarked.background);
  expect(
    contrastBetween(marked.color, marked.background),
  ).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
});

test("a dock button reached by keyboard shows a focus outline inset into its own box, so the screen's edge cannot clip it", async ({
  page,
}) => {
  await pickTheSinkCabinet(page);
  const button = page.getByTestId("section-nav-finish");
  await page.keyboard.press("Shift");
  await button.focus();

  const outline = await button.evaluate((element) => {
    const computed = getComputedStyle(element);
    return { style: computed.outlineStyle, offset: computed.outlineOffset };
  });
  expect(outline.style).not.toBe("none");
  expect(Number.parseFloat(outline.offset)).toBeLessThan(0);
});

/** The WCAG contrast ratio of two `rgb(r, g, b)` colours as the browser reports them. */
function contrastBetween(first: string, second: string): number {
  const luminance = (colour: string): number => {
    const [red = 0, green = 0, blue = 0] = (colour.match(/\d+(\.\d+)?/g) ?? [])
      .slice(0, 3)
      .map((channel) => {
        const unit = Number(channel) / 255;
        return unit <= 0.03928 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
      });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const [light, dark] = [luminance(first), luminance(second)].sort(
    (a, b) => b - a,
  );
  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
}

test("a swipe on the sheet is the sheet's own: it scrolls the list, and the camera and the design stay put", async ({
  page,
  seededDesign,
}) => {
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/designs")) writes.push(request.method());
  });
  await pickTheSinkCabinet(page);
  await openSheetSection(page, "replace");
  const sheet = await boxOf(page.getByTestId("editor-panel"));
  const body = page.getByTestId("panel-body");

  await swipeUpInside(page, { x: sheet.x + sheet.width / 2, y: sheet.y + 320 });

  await expect
    .poll(async () => body.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(0);
  expect((await readSelection(page)).selectionId).toBe("p0");
  expect(await storedRevision(page, seededDesign.id)).toBe(
    seededDesign.revision,
  );
  expect(writes.filter((method) => method !== "GET")).toEqual([]);
});

test("a swipe on the collapsed sheet moves no cabinet and leaves the camera where it was", async ({
  page,
  seededDesign,
}) => {
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/designs")) writes.push(request.method());
  });
  await pickTheSinkCabinet(page);
  const sheet = await boxOf(page.getByTestId("editor-panel"));

  await swipeUpInside(page, {
    x: sheet.x + sheet.width / 2,
    y: sheet.y + sheet.height / 2,
  });

  expect((await readSelection(page)).selectionId).toBe("p0");
  await expect(page.getByTestId("editor-panel")).toHaveAttribute(
    "data-sheet",
    "collapsed",
  );
  expect(await storedRevision(page, seededDesign.id)).toBe(
    seededDesign.revision,
  );
  expect(writes.filter((method) => method !== "GET")).toEqual([]);

  // The camera did not move: dismissing and tapping the same canvas point picks the same cabinet.
  await page.getByTestId("panel-done").tap();
  await expect(page.getByTestId("editor-panel")).toHaveCount(0);
  await tapCanvas(page, SINK_CABINET_TAP);
  await expect(async () => {
    expect((await readSelection(page)).selectionId).toBe("p0");
  }).toPass({ timeout: 2000 });
});

/** A touch drag across the scene, event by event as `swipeUpInside` does, but sideways. */
async function swipeAcrossTheScene(page: Page, y: number): Promise<void> {
  const session = await page.context().newCDPSession(page);
  const send = async (
    type: "touchStart" | "touchMove" | "touchEnd",
    x: number,
  ) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [{ x, y }],
    });
  const fromX = 60;
  const toX = 330;
  await send("touchStart", fromX);
  for (let x = fromX; x <= toX; x += 30) await send("touchMove", x);
  await send("touchEnd", toX);
  await session.detach();
  await page.waitForTimeout(SCENE_EASE_MS);
}

test("a swipe on the scene above the sheet orbits the camera and moves no cabinet", async ({
  page,
  seededDesign,
}) => {
  await pickTheSinkCabinet(page);
  const sheet = await boxOf(page.getByTestId("editor-panel"));
  const canvas = await boxOf(page.locator("canvas"));
  const before = await page.locator("canvas").screenshot();
  // The control: left alone, the scene draws the same pixels, so a difference below is the swipe's.
  await page.waitForTimeout(SCENE_EASE_MS);
  expect((await page.locator("canvas").screenshot()).equals(before)).toBe(true);

  await swipeAcrossTheScene(page, canvas.y + (sheet.y - canvas.y) / 2);

  const after = await page.locator("canvas").screenshot();
  expect(after.equals(before)).toBe(false);
  expect(await storedRevision(page, seededDesign.id)).toBe(
    seededDesign.revision,
  );
});

test("at 1440 x 900 every section is on screen with no button row, and the phone sheet is as it was when the width comes back", async ({
  page,
}, testInfo) => {
  await pickTheSinkCabinet(page);
  const kinds = await offeredKinds(page);
  await openSheetSection(page, "finish");

  await page.setViewportSize(DESKTOP_VIEWPORT);
  for (const kind of kinds) {
    await expect(
      page.getByTestId(SECTION_TEST_IDS[kind]),
      `${kind} is on the rail`,
    ).toBeVisible();
  }
  await attachScreenshot(page, testInfo, "desktop-rail-1440");
  await expect(page.getByTestId("section-nav")).toBeHidden();
  await expect(
    page.getByRole("navigation", { name: ro.panel.sectionNavLabel }),
  ).toHaveCount(0);

  await page.setViewportSize(VIEWPORT);
  await expect(page.getByTestId("editor-panel")).toHaveAttribute(
    "data-sheet",
    "open",
  );
  await expect(page.getByTestId("section-nav-finish")).toHaveAttribute(
    "aria-current",
    "true",
  );
  await expect(page.getByTestId("section-finish")).toBeVisible();
  await expectSectionAbsentFromTheSheet(page, "handle");
});
