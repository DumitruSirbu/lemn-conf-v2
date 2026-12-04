// **Adversarial QA for M7 wave 7F2, slice S4, in a real browser** — what the fits spec leaves open.
//
// - **1C's colours after `--refusal-*` moved to `.screen`**, computed on a refused field, its reason and
//   the badge.
// - **The empty refusal region costs nothing**, measured to the pixel: the form's column has slack enough
//   that a forgotten `:empty` rule would hide entirely. The shape rows share the form's screen now (frame C1),
//   so the region is measured under the rows, before a shape is chosen and after each choice.
// - **Targets**: every control of a U keeps 44 px, at 1B and 1D.
//
// **Restated at M7B U6 S1 (census E3-E6).** The approved policy builds all three shapes, so no card,
// card or URL in the shipped app draws the shape refusal any more, and a seam to draw it is barred. The
// tests that measured that region's colours (E3), its one gap at 1B (E4's U half) and the 1A column
// under it (E5) are removed with no replacement: there is nothing left to measure, and the tokens they
// checked are the ones the 1C field test below measures. The unit suites keep the refusal's logic under
// a fabricated policy that states no U (ADR 0116).
import { expect, test, type Page } from "@playwright/test";

import { openStepOne } from "./support/open-step-one";

const LOCALES = ["ro", "ru"] as const;
const TOUCH_TARGET_PX = 44;
const SCAN_STEP_PX = 1;
const SCAN_MARGIN_PX = 24;
const SUB_PIXEL_PX = 1;

/** `.dimensionsBody`'s `--column-gap`, written out. */
const DIMENSIONS_GAP_PX = 16;

/** Frame 1C's colours (`Mobil.dc.html:210-211`, `:224-229`), as the browser computes them. */
const FRAME_RED = "rgb(220, 38, 38)";
const FRAME_SURFACE = "rgb(253, 243, 243)";
const FRAME_INK = "rgb(143, 32, 32)";
const BADGE_INK = "rgb(255, 255, 255)";

const THE_FRAMES_ROOM =
  "shape=L&wallA=3.6&wallB=0.45&height=2.6&direction=left";

test("a refused field, its reason and its badge keep frame 1C's colours after the move to .screen", async ({
  page,
}) => {
  await page.goto(`/ro/configurator/room?${THE_FRAMES_ROOM}`);
  await expect(page.getByTestId("room-length-reason-wallB")).toBeVisible();

  const colours = await page.evaluate(() => {
    const input = document.querySelector("[data-testid='room-length-wallB']");
    const reason = document.querySelector(
      "[data-testid='room-length-reason-wallB']",
    );
    const box = input?.parentElement;
    const label = document.querySelector(`label[for='${input?.id ?? ""}']`);
    if (!input || !reason || !box || !label)
      throw new Error("1C's field is not drawn");
    const badge = getComputedStyle(reason, "::before");
    return {
      reasonBackground: getComputedStyle(reason).backgroundColor,
      reasonInk: getComputedStyle(reason).color,
      boxBackground: getComputedStyle(box).backgroundColor,
      boxBorder: getComputedStyle(box).borderTopColor,
      boxBorderWidth: getComputedStyle(box).borderTopWidth,
      labelInk: getComputedStyle(label).color,
      badgeBackground: badge.backgroundColor,
      badgeInk: badge.color,
    };
  });

  expect(colours).toEqual({
    reasonBackground: FRAME_SURFACE,
    reasonInk: FRAME_INK,
    boxBackground: FRAME_SURFACE,
    boxBorder: FRAME_RED,
    boxBorderWidth: "2px",
    labelInk: FRAME_RED,
    badgeBackground: FRAME_RED,
    badgeInk: BADGE_INK,
  });
});

for (const locale of LOCALES) {
  test(`the empty refusal region costs the form's column nothing, on the default room and under each shape chosen, in ${locale}`, async ({
    page,
  }) => {
    await openStepOne(page, `/${locale}/configurator/room`);
    await expect(page.getByTestId("room-shapes")).toBeVisible();
    const beforeAChoice = await regionAfter(page, "room-shapes");

    await page.getByTestId("room-shape-card-linear").click();
    await expect(page.getByTestId("room-corner")).toHaveCount(0);
    const underLinear = await regionAfter(page, "room-shapes");

    await page.getByTestId("room-shape-card-L").click();
    await expect(page.getByTestId("room-corner")).toHaveCount(1);
    const underL = await regionAfter(page, "room-shapes");

    for (const placement of [beforeAChoice, underLinear, underL]) {
      const detail = JSON.stringify(placement);
      expect(placement.regionHeightPx, detail).toBe(0);
      expect(
        Math.abs(placement.regionTopPx - placement.previousBottomPx),
        detail,
      ).toBeLessThan(SUB_PIXEL_PX);
      expect(
        Math.abs(
          placement.nextTopPx - placement.previousBottomPx - DIMENSIONS_GAP_PX,
        ),
        detail,
      ).toBeLessThan(SUB_PIXEL_PX);
    }
  });

  test(`the empty refusal region costs an L's 1B column nothing, in ${locale}`, async ({
    page,
  }) => {
    await page.goto(`/${locale}/configurator/room?shape=L&direction=left`);
    await expect(page.getByTestId("room-lengths-hint")).toBeVisible();
    const underL = await regionAfter(page, "room-shapes");
    const detailL = JSON.stringify(underL);
    expect(underL.regionHeightPx, detailL).toBe(0);
    expect(
      Math.abs(underL.nextTopPx - underL.previousBottomPx - DIMENSIONS_GAP_PX),
      detailL,
    ).toBeLessThan(SUB_PIXEL_PX);
  });

  // Census E6, restated at M7B U6 S1: the same 44 px scan on a U at 1B and at 1D (3.6 / 2.4 / 2.4 is a
  // room the approved policy accepts), where it used to wait for the shape refusal.
  for (const [name, query] of [
    ["an empty U", "shape=U&direction=left"],
    [
      "a filled U",
      "shape=U&wallA=3.6&wallB=2.4&wallC=2.4&height=2.6&direction=left",
    ],
  ] as const) {
    test(`every control of ${name} is ${String(TOUCH_TARGET_PX)} px and nothing scrolls sideways, in ${locale}`, async ({
      page,
    }) => {
      await page.goto(`/${locale}/configurator/room?${query}`);
      await expect(page.getByTestId("room-shape-refusal")).toHaveCount(0);

      const sides = await targetSides(page, [
        "input[data-testid^='room-shape-']",
        "[data-testid^='room-corner-control-']",
        "[data-testid^='room-length-help-wall']",
        "[data-testid='room-continue']",
      ]);
      expectEveryTargetFull(sides);
      expect(await documentScrollsSideways(page)).toBe(false);
      const column = await page
        .getByTestId("room-fields")
        .evaluate((fields) => {
          let scroller: HTMLElement | null = fields.parentElement;
          while (
            scroller !== null &&
            getComputedStyle(scroller).overflowY === "visible"
          ) {
            scroller = scroller.parentElement;
          }
          if (scroller === null)
            throw new Error("no column scrolls the fields");
          return {
            scrollWidth: scroller.scrollWidth,
            clientWidth: scroller.clientWidth,
          };
        });
      expect(column.scrollWidth, JSON.stringify(column)).toBeLessThanOrEqual(
        column.clientWidth,
      );
    });
  }
}

interface RegionPlacement {
  readonly previousBottomPx: number;
  readonly regionTopPx: number;
  readonly regionHeightPx: number;
  readonly nextTopPx: number;
}

/** The refusal region's box against the element drawn before it and the first form control drawn after it: the
 *  picture is the region's next sibling in the markup but stands above the rows on the phone, so it is not the
 *  neighbour a customer sees. */
async function regionAfter(
  page: Page,
  previousTestId: string,
): Promise<RegionPlacement> {
  return page
    .getByTestId("room-shape-refusal-status")
    .evaluate((region, previousId) => {
      const previous = document.querySelector(`[data-testid='${previousId}']`);
      const next =
        document.querySelector("[data-testid='room-corner']") ??
        document.querySelector("[data-testid='room-fields']");
      if (previous === null || next === null)
        throw new Error("the region has no neighbours");
      const box = region.getBoundingClientRect();
      return {
        previousBottomPx: previous.getBoundingClientRect().bottom,
        regionTopPx: box.top,
        regionHeightPx: box.height,
        nextTopPx: next.getBoundingClientRect().top,
      };
    }, previousTestId);
}

async function documentScrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth,
  );
}

type Sides = Readonly<
  Record<string, { readonly width: number; readonly height: number }>
>;

function expectEveryTargetFull(sides: Sides): void {
  expect(Object.keys(sides).length).toBeGreaterThan(0);
  for (const [testId, side] of Object.entries(sides)) {
    const detail = `${testId} ${JSON.stringify(side)}`;
    expect(side.width, detail).toBeGreaterThanOrEqual(
      TOUCH_TARGET_PX - SCAN_STEP_PX,
    );
    expect(side.height, detail).toBeGreaterThanOrEqual(
      TOUCH_TARGET_PX - SCAN_STEP_PX,
    );
  }
}

/** Each control scrolled to and measured by what `elementFromPoint` answers with it (ADR 0104
 *  decision 5); a visually hidden radio is answered for by its label. */
async function targetSides(
  page: Page,
  selectors: readonly string[],
): Promise<Sides> {
  const sides: Record<string, { width: number; height: number }> = {};
  for (const target of await page.locator(selectors.join(", ")).all()) {
    await target.scrollIntoViewIfNeeded();
    const measured = await target.evaluate(
      (control, { step, margin }) => {
        const owner = control.closest("label") ?? control;
        const box = owner.getBoundingClientRect();
        let left = Infinity;
        let top = Infinity;
        let right = -Infinity;
        let bottom = -Infinity;
        for (let y = box.top - margin; y < box.bottom + margin; y += step) {
          for (let x = box.left - margin; x < box.right + margin; x += step) {
            const answered = document.elementFromPoint(x, y);
            if (answered === null || !owner.contains(answered)) continue;
            left = Math.min(left, x);
            top = Math.min(top, y);
            right = Math.max(right, x + step);
            bottom = Math.max(bottom, y + step);
          }
        }
        return {
          id: control.getAttribute("data-testid") ?? "",
          width: Math.max(0, right - left),
          height: Math.max(0, bottom - top),
        };
      },
      { step: SCAN_STEP_PX, margin: SCAN_MARGIN_PX },
    );
    sides[measured.id] = { width: measured.width, height: measured.height };
  }
  return sides;
}
