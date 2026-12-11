// What `phone-sheet.e2e.spec.ts` does not reach, at 390 x 844 with real touch and keyboard: a selecting tap that lands on
// a section button, a sheet on a short phone, the keyboard path and the accessibility tree, the share view, a slot, and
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
import { revealedCameraChip } from "./support/camera-row";

const SCENE_SETTLE_MS = 2000;
const CAMERA_SETTLE_MS = 1500;
const LAYOUT_SETTLE_MS = 400;
const RAIL_FROM_WIDTH_PX = 900;
const PHONE = { width: 390, height: 844 } as const;
const BOX_SLACK_PX = 1;
/** §10.1's touch scale: a control a finger is aimed at is at least this tall. */
const MIN_TOUCH_TARGET_PX = 44;

/** A page point that, in the "Perete B" camera, picks the fridge `p7` while the sheet is closed and lands on the
 *  collapsed sheet's *Înlocuiește* button once it opens. Found by walking a grid of real taps (x 30 to 360, y 620 to 760)
 *  with `elementFromPoint` as the witness: in the overview camera no pick lands under a button, and in "Perete B" only
 *  x 30 to 60, y 640 does (y 440 to 660 in "Perete A" found bodies only above the buttons, under the move buttons;
 *  "Perete C" was not scanned to the end). */
const PICK_UNDER_A_SECTION_BUTTON = { x: 45, y: 640 };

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

test.describe("a selecting tap that lands on the collapsed sheet", () => {
  test("is not delivered to the section button now under the finger", async ({
    page,
    seededDesign,
  }) => {
    const writes = recordedWrites(page);
    await (await revealedCameraChip(page, "Perete B")).tap();
    await page.waitForTimeout(CAMERA_SETTLE_MS);

    await page.touchscreen.tap(
      PICK_UNDER_A_SECTION_BUTTON.x,
      PICK_UNDER_A_SECTION_BUTTON.y,
    );
    await expect(page.getByTestId("editor-panel")).toHaveCount(1);
    await page.waitForTimeout(1000);

    // What the selecting tap must not do, asserted before the control below: a ghost click opens the section, and the
    // opened sheet then covers the point the control reads.
    expect((await readSelection(page)).selectionId).toBe("p7");
    await expect(page.getByTestId("editor-panel")).toHaveAttribute(
      "data-sheet",
      "collapsed",
    );
    await expect(
      page.getByTestId("section-nav").locator('[aria-current="true"]'),
    ).toHaveCount(0);
    expect(writes).toEqual([]);

    // The control: the finger is over a section button of the sheet as it stands, so a ghost click would have reached
    // it. Without this a pass would mean only that the tap missed the sheet.
    const underTheFinger = await page.evaluate(({ x, y }) => {
      const hit = document.elementFromPoint(x, y)?.closest("button");
      return hit?.getAttribute("data-testid") ?? "";
    }, PICK_UNDER_A_SECTION_BUTTON);
    expect(underTheFinger).toBe("section-nav-replace");
    expect(await storedRevision(page, seededDesign.id)).toBe(
      seededDesign.revision,
    );
  });
});

test.describe("an open section on a short phone", () => {
  /** Below 640 px of height the position row and the buttons stop being sticky and scroll with the open section, so the
   *  section has the body to itself and the footer stays pinned; from 640 px up they stay pinned and leave room. */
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
    test(`scrolls the position row and the buttons with the open section, and keeps the footer in view, at ${String(viewport.width)} x ${String(viewport.height)}`, async ({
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
          await page.getByTestId(`section-nav-${other}`).tap({ trial: true });
        }
        const footer = await boxOf(page.getByTestId("panel-done"));
        expect(footer.y).toBeGreaterThanOrEqual(0);
        expect(footer.y + footer.height).toBeLessThanOrEqual(viewport.height);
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
    test(`scrolls so that every section button can be brought fully into view and tapped, at ${String(viewport.width)} x ${String(viewport.height)}`, async ({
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
        await button.scrollIntoViewIfNeeded();
        await button.tap({ trial: true });
        const body = await boxOf(page.getByTestId("panel-body"));
        const box = await boxOf(button);
        expect(box.y, `${kind} starts inside the body`).toBeGreaterThanOrEqual(
          body.y - BOX_SLACK_PX,
        );
        expect(
          box.y + box.height,
          `${kind} ends inside the body, all ${String(box.height)} px of it`,
        ).toBeLessThanOrEqual(body.y + body.height + BOX_SLACK_PX);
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
      '[data-testid="section-nav"]',
    )?.parentElement;
    if (!pinned) throw new Error("no pinned rows");
    return getComputedStyle(pinned).position;
  });
}

/** How much of the scrolling body is left for the open section once the sticky rows above it are drawn. */
async function roomUnderThePinnedRows(page: Page): Promise<number> {
  return page.evaluate(() => {
    const body = document.querySelector('[data-testid="panel-body"]');
    const nav = document.querySelector('[data-testid="section-nav"]');
    const pinned = nav?.parentElement;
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

  test("goes from the position row to the section buttons to the footer, and never into a section that is not shown", async ({
    page,
  }) => {
    await pickTheSinkCabinet(page);
    await page.getByTestId("panel-close").focus();

    const collapsed = await tabbedTestIds(page, "panel-done");

    const firstNav = collapsed.findIndex((id) => id.startsWith("section-nav-"));
    const lastPosition = lastIndexWith(collapsed, "position-");
    const firstFooter = collapsed.findIndex((id) => id === "panel-remove");
    expect(firstNav, collapsed.join(" > ")).toBeGreaterThan(lastPosition);
    expect(firstFooter, collapsed.join(" > ")).toBeGreaterThan(firstNav);
    expect(
      collapsed.filter((id) => id.startsWith("section-nav-")),
    ).toHaveLength((await offeredKinds(page)).length);
    expect(
      collapsed.filter((id) => /^(offer|finish|handle|width)/.test(id)),
      "nothing from a section is on the collapsed sheet's tab order",
    ).toEqual([]);
  });

  test("reaches the open section's own controls between the section buttons and the footer", async ({
    page,
  }) => {
    await pickTheSinkCabinet(page);
    await openSheetSection(page, "finish");
    await page.getByTestId("panel-close").focus();

    const open = await tabbedTestIds(page, "panel-done");

    const lastNav = lastIndexWith(open, "section-nav-");
    const finish = open.findIndex((id) => id.startsWith("finish-"));
    expect(finish, open.join(" > ")).toBeGreaterThan(lastNav);
    expect(open.findIndex((id) => id === "panel-remove")).toBeGreaterThan(
      finish,
    );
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

  test("reads in Russian too, with every button on screen, wrapped onto a second row where the first is full", async ({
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
