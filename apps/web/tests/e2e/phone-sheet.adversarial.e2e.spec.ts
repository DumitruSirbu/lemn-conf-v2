// What `phone-sheet.e2e.spec.ts` does not reach, at 390 x 844 with real touch and keyboard: the dock's band, where no
// selecting tap can start, a sheet on a short phone, the keyboard path and the accessibility tree, the share view, a slot, and
// the width where the sheet becomes a rail. Measurements are attached to the test output; the assertions are the
// structural facts a rendered page can break and jsdom cannot see.
//
// **Must not run concurrently with any other persistence live run**: every test mints a row and deletes it (ADR 0006).
import { expect, type Locator, type Page } from "@playwright/test";

import { ro } from "../support/romanian-content.e2e";
import { SINK_CABINET_TAP, tapCanvas } from "./support/canvas-taps";
import {
  openSheetSection,
  readSelection,
  storedRevision,
  type SheetSectionKind,
} from "./support/panel";
import {
  issueShareLink,
  openSeededDesign,
  openSharedDesign,
  test,
} from "./support/seeded-design";

const SCENE_SETTLE_MS = 2000;
const LAYOUT_SETTLE_MS = 400;
const RAIL_FROM_WIDTH_PX = 900;
const PHONE = { width: 390, height: 844 } as const;
const BOX_SLACK_PX = 1;
/** The phone's `--panel-gap`, the space a notice leaves above the position row. */
const PHONE_PANEL_GAP_PX = 12;
/** The rail body's own top padding, which already spaces the notice from what follows. */
const RAIL_BODY_TOP_PADDING_PX = 20;
/** §10.1's touch scale: a control a finger is aimed at is at least this tall. */
const MIN_TOUCH_TARGET_PX = 44;

/** The two phones the dock-band guard holds at: the common one, and the short one, where the canvas is shortest. */
const GUARDED_PHONES = [PHONE, { width: 320, height: 568 }] as const;
/** The grid the dock's band is sampled on. */
const BAND_STEP_X_PX = 12;
const BAND_STEP_Y_PX = 8;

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

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("expected the element to have a layout box");
  return box;
}

function recordedWrites(page: Page): string[] {
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/designs") && request.method() !== "GET") {
      writes.push(`${request.method()} ${request.url()}`);
    }
  });
  return writes;
}

function recordedPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

function lastIndexWith(testIds: readonly string[], prefix: string): number {
  return testIds.map((id) => id.startsWith(prefix)).lastIndexOf(true);
}

async function offeredKinds(page: Page): Promise<SheetSectionKind[]> {
  const testIds = await page
    .getByTestId("section-nav")
    .locator("button")
    .evaluateAll((buttons) =>
      buttons.map((button) => button.getAttribute("data-testid") ?? ""),
    );
  return testIds.map(
    (id) => id.replace("section-nav-", "") as SheetSectionKind,
  );
}

// Until M19 this was a tap on a body that the opening sheet then put a section button under, asserting that no ghost
// click reached the button. Since ADR 0199 moved the section buttons to a dock at the sheet's foot, no canvas point
// lies under the dock's band, so no such tap exists: QA measured, M19 W1, the canvas ending at y 669 against the dock's
// 780 to 844 at 390 x 844 and at y 393 against the dock from 504 at 320 x 568, with no canvas point in the band in any
// camera. The old control assertion could no longer be met, and a test that cannot fail for the reason its title names
// is not kept (ADR 0152). What stays true, and can break, is the layout fact that made the old case impossible.
test.describe("a selecting tap that lands on the collapsed sheet", () => {
  test("cannot start where the dock stands: the canvas ends above the dock's band and no point of that band is canvas", async ({
    page,
  }, testInfo) => {
    await pickTheSinkCabinet(page);
    const docks = new Map<number, { top: number; bottom: number }>();
    for (const phone of GUARDED_PHONES) {
      await page.setViewportSize(phone);
      await page.waitForTimeout(LAYOUT_SETTLE_MS);
      await expect(page.getByTestId("editor-panel")).toHaveAttribute(
        "data-sheet",
        "collapsed",
      );
      const dock = await boxOf(page.getByTestId("section-nav"));
      docks.set(phone.width, { top: dock.y, bottom: dock.y + dock.height });
    }
    await page.getByTestId("panel-done").tap();
    await expect(page.getByTestId("editor-panel")).toHaveCount(0);

    const measured: Record<string, unknown> = {};
    for (const phone of GUARDED_PHONES) {
      await page.setViewportSize(phone);
      await page.waitForTimeout(LAYOUT_SETTLE_MS);
      const band = docks.get(phone.width);
      if (!band) throw new Error("no dock measured at this width");
      const canvas = await boxOf(page.locator("canvas"));
      const canvasPointsInTheBand = await page.evaluate(
        ({ top, bottom, width, stepX, stepY }) => {
          const hits: string[] = [];
          for (let y = top + 1; y < bottom; y += stepY) {
            for (let x = 1; x < width; x += stepX) {
              if (document.elementFromPoint(x, y)?.closest("canvas"))
                hits.push(`${String(x)},${String(y)}`);
            }
          }
          return hits;
        },
        {
          ...band,
          width: phone.width,
          stepX: BAND_STEP_X_PX,
          stepY: BAND_STEP_Y_PX,
        },
      );
      measured[String(phone.width)] = {
        dock: band,
        canvasBottom: canvas.y + canvas.height,
      };

      expect(
        canvas.y + canvas.height,
        `${String(phone.width)}: the canvas ends above the dock`,
      ).toBeLessThanOrEqual(band.top + BOX_SLACK_PX);
      expect(
        canvasPointsInTheBand,
        `${String(phone.width)}: canvas points in the dock's band`,
      ).toEqual([]);
    }
    await testInfo.attach("dock-band-against-canvas", {
      body: JSON.stringify(measured, null, 1),
      contentType: "application/json",
    });
  });
});

test.describe("an open section on a short phone", () => {
  /** Below 640 px of height the position row stops being sticky and scrolls with the open section, so the section has
   *  the body to itself and the header and the dock stay pinned; from 640 px up it stays pinned and leaves room. */
  const PINNED_PHONES = [
    { width: 360, height: 640 },
    { width: 390, height: 700 },
  ] as const;
  const UNPINNED_PHONES = [
    { width: 320, height: 568 },
    { width: 360, height: 639 },
    // A phone on its side is still below 900 px wide, so it gets the sheet.
    { width: 667, height: 375 },
    { width: 844, height: 390 },
  ] as const;

  for (const viewport of PINNED_PHONES) {
    test(`keeps the pinned rows and leaves a touch target of room under them at ${String(viewport.width)} x ${String(viewport.height)}, for every section`, async ({
      page,
    }, testInfo) => {
      await pickTheSinkCabinet(page);
      await page.setViewportSize(viewport);
      await page.waitForTimeout(SCENE_SETTLE_MS);
      await expect(page.getByTestId("editor-panel")).toHaveCount(1);
      expect((await readSelection(page)).selectionId).toBe("p0");
      const room: Record<string, number> = {};

      for (const kind of await offeredKinds(page)) {
        await openSheetSection(page, kind);
        expect(await pinnedRowsPosition(page)).toBe("sticky");
        room[kind] = await roomUnderThePinnedRows(page);
      }

      await testInfo.attach("room-under-the-pinned-rows-px", {
        body: JSON.stringify(room, null, 2),
        contentType: "application/json",
      });
      for (const [kind, px] of Object.entries(room)) {
        expect(
          px,
          `${kind} has ${String(px)} px of body under the pinned rows at ${String(viewport.height)} px high`,
        ).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX);
      }
    });
  }

  for (const viewport of UNPINNED_PHONES) {
    test(`scrolls the position row with the open section, and keeps the header's ✓ and the dock in view, at ${String(viewport.width)} x ${String(viewport.height)}`, async ({
      page,
    }) => {
      await pickTheSinkCabinet(page);
      await page.setViewportSize(viewport);
      await page.waitForTimeout(SCENE_SETTLE_MS);
      await expect(page.getByTestId("editor-panel")).toHaveCount(1);
      expect((await readSelection(page)).selectionId).toBe("p0");

      for (const kind of await offeredKinds(page)) {
        await openSheetSection(page, kind);
        expect(await pinnedRowsPosition(page), `${kind}: rows scroll`).toBe(
          "static",
        );

        // `trial` runs every actionability check of a tap (scrolled into view, visible, stable, not covered) without
        // pressing, so a control that cannot be reached fails here and the design is left alone.
        const firstControl = page
          .getByTestId(`section-${kind}`)
          .locator("button:not([disabled])")
          .first();
        await firstControl.scrollIntoViewIfNeeded();
        await firstControl.tap({ trial: true });
        for (const other of await offeredKinds(page)) {
          const dockButton = page.getByTestId(`section-nav-${other}`);
          const dockBox = await boxOf(dockButton);
          expect(dockBox.y).toBeGreaterThanOrEqual(0);
          expect(dockBox.y + dockBox.height).toBeLessThanOrEqual(
            viewport.height,
          );
          await dockButton.tap({ trial: true });
        }
        const done = await boxOf(page.getByTestId("panel-done"));
        expect(done.y).toBeGreaterThanOrEqual(0);
        expect(done.y + done.height).toBeLessThanOrEqual(viewport.height);
        await page.getByTestId("panel-done").tap({ trial: true });
      }
    });
  }
});

test.describe("the collapsed sheet on a short phone", () => {
  const CRAMPED_PHONES = [
    { width: 320, height: 568 },
    { width: 667, height: 375 },
    { width: 844, height: 390 },
  ] as const;

  for (const viewport of CRAMPED_PHONES) {
    test(`keeps every dock button wholly on screen, at least a touch target tall, and tappable, at ${String(viewport.width)} x ${String(viewport.height)}`, async ({
      page,
    }) => {
      await pickTheSinkCabinet(page);
      await page.setViewportSize(viewport);
      await page.waitForTimeout(SCENE_SETTLE_MS);
      await expect(page.getByTestId("editor-panel")).toHaveAttribute(
        "data-sheet",
        "collapsed",
      );

      for (const kind of await offeredKinds(page)) {
        const button = page.getByTestId(`section-nav-${kind}`);
        await button.tap({ trial: true });
        const box = await boxOf(button);
        expect(box.y, `${kind} starts on screen`).toBeGreaterThanOrEqual(
          -BOX_SLACK_PX,
        );
        expect(
          box.y + box.height,
          `${kind} ends on screen, all ${String(box.height)} px of it`,
        ).toBeLessThanOrEqual(viewport.height + BOX_SLACK_PX);
        expect(box.height).toBeGreaterThanOrEqual(
          MIN_TOUCH_TARGET_PX - BOX_SLACK_PX,
        );
      }
    });
  }
});

async function pinnedRowsPosition(page: Page): Promise<string> {
  return page.evaluate(() => {
    const pinned = document.querySelector(
      '[data-testid="section-position"]',
    )?.parentElement;
    if (!pinned) throw new Error("no pinned rows");
    return getComputedStyle(pinned).position;
  });
}

/** How much of the scrolling body is left for the open section once the sticky rows above it are drawn. */
async function roomUnderThePinnedRows(page: Page): Promise<number> {
  return page.evaluate(() => {
    const body = document.querySelector('[data-testid="panel-body"]');
    const position = document.querySelector('[data-testid="section-position"]');
    const pinned = position?.parentElement;
    if (!body || !pinned) throw new Error("no body or pinned rows");
    return (
      body.getBoundingClientRect().bottom -
      pinned.getBoundingClientRect().bottom
    );
  });
}

test.describe("the keyboard path through the sheet", () => {
  async function focusedTestId(page: Page): Promise<string> {
    return page.evaluate(
      () => document.activeElement?.getAttribute("data-testid") ?? "",
    );
  }

  /** The sheet's first stop is the header's bin: focus it, then step back once, so the next Tab lands on it. */
  async function focusJustBeforeTheSheet(page: Page): Promise<void> {
    await page.getByTestId("panel-remove").focus();
    await page.keyboard.press("Shift+Tab");
  }

  async function tabbedTestIds(page: Page, until: string): Promise<string[]> {
    const seen: string[] = [];
    for (let step = 0; step < 60; step += 1) {
      await page.keyboard.press("Tab");
      const testId = await focusedTestId(page);
      const isHidden = await page.evaluate(
        () => document.activeElement?.closest('[data-shown="false"]') !== null,
      );
      expect(isHidden, `Tab reached ${testId} inside a hidden section`).toBe(
        false,
      );
      seen.push(testId);
      if (testId === until) return seen;
    }
    throw new Error(`Tab never reached ${until}: ${seen.join(" > ")}`);
  }

  test("goes from the header's bin and ✓ to the position row to the dock, and never into a section that is not shown", async ({
    page,
  }) => {
    await pickTheSinkCabinet(page);
    const kinds = await offeredKinds(page);
    const lastKind = kinds.at(-1);
    if (lastKind === undefined) throw new Error("the sheet offers no section");
    await focusJustBeforeTheSheet(page);

    const collapsed = await tabbedTestIds(page, `section-nav-${lastKind}`);

    const remove = collapsed.findIndex((id) => id === "panel-remove");
    const done = collapsed.findIndex((id) => id === "panel-done");
    const firstPosition = collapsed.findIndex((id) =>
      id.startsWith("position-"),
    );
    const lastPosition = lastIndexWith(collapsed, "position-");
    const firstNav = collapsed.findIndex((id) => id.startsWith("section-nav-"));
    expect(remove, collapsed.join(" > ")).toBe(0);
    expect(done, collapsed.join(" > ")).toBe(1);
    expect(firstPosition, collapsed.join(" > ")).toBe(2);
    expect(firstNav, collapsed.join(" > ")).toBeGreaterThan(lastPosition);
    expect(
      collapsed.filter((id) => id.startsWith("section-nav-")),
    ).toHaveLength(kinds.length);
    expect(
      collapsed.filter((id) => /^(offer|finish|handle|width)/.test(id)),
      "nothing from a section is on the collapsed sheet's tab order",
    ).toEqual([]);
  });

  test("reaches the open section's own controls between the position row and the dock, after the header's buttons", async ({
    page,
  }) => {
    await pickTheSinkCabinet(page);
    await openSheetSection(page, "finish");
    const lastKind = (await offeredKinds(page)).at(-1);
    if (lastKind === undefined) throw new Error("the sheet offers no section");
    await focusJustBeforeTheSheet(page);

    const open = await tabbedTestIds(page, `section-nav-${lastKind}`);

    const done = open.findIndex((id) => id === "panel-done");
    const firstPosition = open.findIndex((id) => id.startsWith("position-"));
    const lastPosition = lastIndexWith(open, "position-");
    const firstFinish = open.findIndex((id) => id.startsWith("finish-"));
    const lastFinish = lastIndexWith(open, "finish-");
    const firstNav = open.findIndex((id) => id.startsWith("section-nav-"));
    expect(open.slice(0, 2), open.join(" > ")).toEqual([
      "panel-remove",
      "panel-done",
    ]);
    expect(firstPosition, open.join(" > ")).toBeGreaterThan(done);
    expect(firstFinish, open.join(" > ")).toBeGreaterThan(lastPosition);
    expect(firstNav, open.join(" > ")).toBeGreaterThan(lastFinish);
    expect(open.some((id) => id.startsWith("handle-"))).toBe(false);
  });

  test("opens a section on Enter and on Space, and leaves focus on the button that was pressed", async ({
    page,
  }) => {
    await pickTheSinkCabinet(page);
    const kinds = await offeredKinds(page);
    const [first, second] = kinds;
    if (first === undefined || second === undefined) {
      throw new Error("the sheet offers fewer than two sections");
    }

    await page.getByTestId(`section-nav-${first}`).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId(`section-nav-${first}`)).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(await focusedTestId(page)).toBe(`section-nav-${first}`);

    await page.getByTestId(`section-nav-${second}`).focus();
    await page.keyboard.press("Space");
    await expect(page.getByTestId(`section-nav-${second}`)).toHaveAttribute(
      "aria-current",
      "true",
    );
    await expect(page.getByTestId(`section-nav-${first}`)).not.toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(await focusedTestId(page)).toBe(`section-nav-${second}`);
  });

  test("moves no cabinet on the arrow keys while focus is on a section button", async ({
    page,
    seededDesign,
  }) => {
    const writes = recordedWrites(page);
    await pickTheSinkCabinet(page);
    await page.getByTestId("section-nav-finish").focus();

    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(LAYOUT_SETTLE_MS);

    expect(writes).toEqual([]);
    expect(await storedRevision(page, seededDesign.id)).toBe(
      seededDesign.revision,
    );
    await expect(page.getByTestId("panel-notice")).toHaveAttribute(
      "data-empty",
      "true",
    );
  });
});

test.describe("the accessibility tree", () => {
  test("names the button row, gives the replace button a separated count, and leaves the sections that are not shown out", async ({
    page,
  }) => {
    await pickTheSinkCabinet(page);
    const rowCount = await page.locator('[data-testid^="offer-"]').count();
    expect(rowCount).toBeGreaterThan(0);
    const nav = page.getByRole("navigation", {
      name: ro.panel.sectionNavLabel,
    });

    await expect(nav).toHaveCount(1);
    // The accessible name as assistive technology computes it, so a missing separator ("Înlocuiește8") fails here.
    for (const name of [
      `${ro.panel.replaceTitleOccupied} ${String(rowCount)}`,
      ro.panel.finishTitle,
      ro.panel.handleTitle,
      ro.panel.widthTitle,
    ]) {
      await expect(
        nav.getByRole("button", { name, exact: true }),
        `a button named "${name}"`,
      ).toHaveCount(1);
    }
    await expect(nav.getByRole("button")).toHaveCount(4);
    for (const hidden of [
      "section-finish",
      "section-handle",
      "section-width",
    ]) {
      await expect(
        page.getByTestId(hidden).getByRole("button"),
        `${hidden} is not in the accessibility tree while collapsed`,
      ).toHaveCount(0);
    }
  });

  test("marks only the pressed button as current, and nothing else in the panel", async ({
    page,
  }) => {
    await pickTheSinkCabinet(page);
    const current = page.getByTestId("editor-panel").locator("[aria-current]");
    await expect(current).toHaveCount(0);

    await openSheetSection(page, "handle");

    await expect(current).toHaveCount(1);
    await expect(current).toHaveAttribute("data-testid", "section-nav-handle");
    await expect(
      page
        .getByRole("navigation", { name: ro.panel.sectionNavLabel })
        .getByRole("button", { name: ro.panel.handleTitle }),
    ).toHaveAttribute("aria-current", "true");
  });

  test("reads in Russian too, with every dock button on screen", async ({
    page,
    seededDesign,
  }) => {
    await openSeededDesign(page, seededDesign, { locale: "ru" });
    await page.waitForTimeout(SCENE_SETTLE_MS);
    await pickTheSinkCabinet(page);

    const nav = page.getByTestId("section-nav");
    const buttons = nav.locator("button");
    const count = await buttons.count();
    expect(count).toBeGreaterThan(2);
    for (let index = 0; index < count; index += 1) {
      await buttons.nth(index).scrollIntoViewIfNeeded();
      const box = await boxOf(buttons.nth(index));
      expect(
        box.x,
        `button ${String(index)} starts on screen`,
      ).toBeGreaterThanOrEqual(-BOX_SLACK_PX);
      expect(
        box.x + box.width,
        `button ${String(index)} ends on screen once scrolled to`,
      ).toBeLessThanOrEqual(PHONE.width + BOX_SLACK_PX);
      expect(box.height).toBeGreaterThanOrEqual(
        MIN_TOUCH_TARGET_PX - BOX_SLACK_PX,
      );
    }
    await expect(page.getByRole("navigation", { name: "Разделы" })).toHaveCount(
      1,
    );
  });
});

test.describe("an empty slot", () => {
  test("opens expanded at its one section, whichever way it was reached", async ({
    page,
  }) => {
    await pickTheSinkCabinet(page);

    await page.getByTestId("panel-remove").tap();

    await expect
      .poll(async () => (await readSelection(page)).metaKind)
      .toBe("void");
    await expect(page.getByTestId("editor-panel")).toHaveAttribute(
      "data-sheet",
      "open",
    );
    expect(await offeredKinds(page)).toEqual(["replace"]);
    await expect(page.getByTestId("section-nav-replace")).toHaveAttribute(
      "aria-current",
      "true",
    );
    await expect(page.getByTestId("section-replace")).toBeVisible();
    const sheet = await boxOf(page.getByTestId("editor-panel"));
    expect(sheet.y + sheet.height).toBeCloseTo(PHONE.height, 0);
  });
});

test.describe("the read-only share view", () => {
  test("keeps every section button pressable while the controls inside carry the refusal", async ({
    page,
    seededDesign,
  }) => {
    const sharePath = await issueShareLink(page, seededDesign);
    const writes = recordedWrites(page);
    await openSharedDesign(page, sharePath);
    await page.waitForTimeout(SCENE_SETTLE_MS);

    await pickTheSinkCabinet(page);
    await expect(page.getByTestId("panel-notice")).toHaveAttribute(
      "data-notice",
      "read-only",
    );
    for (const kind of await offeredKinds(page)) {
      await expect(page.getByTestId(`section-nav-${kind}`)).toBeEnabled();
    }
    await openSheetSection(page, "finish");
    await expect(page.getByTestId("finish-pal.antracit")).toBeDisabled();
    await openSheetSection(page, "handle");
    await expect(page.getByTestId("section-handle")).toBeVisible();
    await expect(page.getByTestId("section-finish")).toBeHidden();
    expect(writes).toEqual([]);
  });

  test("draws its notice a panel gap above the position row on the phone, and adds nothing to the rail's own padding", async ({
    page,
    seededDesign,
  }) => {
    const sharePath = await issueShareLink(page, seededDesign);
    await openSharedDesign(page, sharePath);
    await page.waitForTimeout(SCENE_SETTLE_MS);
    await pickTheSinkCabinet(page);
    await expect(page.getByTestId("panel-notice")).toHaveAttribute(
      "data-notice",
      "read-only",
    );
    const gapUnderTheNotice = async () => {
      const notice = await boxOf(page.getByTestId("panel-notice"));
      const position = await boxOf(page.getByTestId("section-position"));
      return position.y - (notice.y + notice.height);
    };

    expect(await gapUnderTheNotice()).toBeCloseTo(PHONE_PANEL_GAP_PX, 0);

    await page.setViewportSize({
      width: RAIL_FROM_WIDTH_PX,
      height: PHONE.height,
    });
    await page.waitForTimeout(LAYOUT_SETTLE_MS);
    expect(await gapUnderTheNotice()).toBeCloseTo(RAIL_BODY_TOP_PADDING_PX, 0);
  });
});

test.describe("where the sheet becomes a rail", () => {
  test("is a sheet at 899 px and a rail at 900 px, with the sections and the button row to match", async ({
    page,
  }) => {
    await pickTheSinkCabinet(page);
    const kinds = await offeredKinds(page);

    await page.setViewportSize({ width: RAIL_FROM_WIDTH_PX - 1, height: 844 });
    await page.waitForTimeout(LAYOUT_SETTLE_MS);
    await expect(page.getByTestId("section-nav")).toBeVisible();
    await expect(page.getByTestId("section-handle")).toBeHidden();

    await page.setViewportSize({ width: RAIL_FROM_WIDTH_PX, height: 844 });
    await page.waitForTimeout(LAYOUT_SETTLE_MS);
    await expect(page.getByTestId("section-nav")).toBeHidden();
    for (const kind of kinds) {
      await expect(page.getByTestId(`section-${kind}`)).toBeVisible();
    }
  });

  test("survives a focused section button being hidden by a rotation, and the sheet works again on the way back", async ({
    page,
  }) => {
    const errors = recordedPageErrors(page);
    await pickTheSinkCabinet(page);
    await openSheetSection(page, "width");
    await page.getByTestId("section-nav-width").focus();

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(LAYOUT_SETTLE_MS);
    await page.keyboard.press("Tab");
    const focusedWhileRail = await page.evaluate(() => {
      const active = document.activeElement;
      return {
        testId: active?.getAttribute("data-testid") ?? "",
        isVisible: active
          ? active.getClientRects().length > 0 &&
            getComputedStyle(active).visibility !== "hidden"
          : false,
      };
    });
    await page.setViewportSize(PHONE);
    await page.waitForTimeout(LAYOUT_SETTLE_MS);

    expect(
      focusedWhileRail.isVisible || focusedWhileRail.testId === "",
      `Tab on the rail landed on ${focusedWhileRail.testId}, which is not drawn`,
    ).toBe(true);
    expect(errors).toEqual([]);
    await expect(page.getByTestId("section-nav-width")).toHaveAttribute(
      "aria-current",
      "true",
    );
    await openSheetSection(page, "finish");
    await expect(page.getByTestId("section-finish")).toBeVisible();
    await expect(page.getByTestId("section-width")).toBeHidden();
  });
});
