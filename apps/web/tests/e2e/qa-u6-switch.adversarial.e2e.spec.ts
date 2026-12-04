// M7B U6 adversarial QA (docs/WORKFLOW.md step 3), at 390 x 844 (mobile). Two claims the switch's own
// specs leave open:
// - the U's real flow through a room too small for its kitchen, to a stranger's share view
//   (`support/qa-u6-journey.ts`; the desktop half is `qa-u6-switch.adversarial.desktop.e2e.spec.ts`);
// - the 1B reach for a U, which census rows E7 and E10 left "to be re-measured": with the shape
//   refusal gone and no corner toggle (ADR 0132 decision 8), a U's fourth field can be scrolled to in full and
//   nothing scrolls sideways. Restated for frame C1 (2026-12-03): the phone's body scrolls by design (the picture
//   stands on top of the tiles and the fields), so "holds its fields without scrolling" is no longer the claim.
//
// **Must not run concurrently with any other persistence live run**: the journey mints a real row,
// and `deleteMintedDesigns` in `afterAll` deletes it (ADR 0006).
import { expect, test, type Page } from "@playwright/test";

import { deleteMintedDesigns } from "./support/minted-designs";
import { runTooSmallUJourney } from "./support/qa-u6-journey";

const LOCALES = ["ro", "ru"] as const;

/** Less than one pixel of an element cut by the column is layout rounding, not an unreachable field. */
const SUB_PIXEL_PX = 1;

test.describe("a too-small U, fixed, composed, reloaded and shared (U6 QA, mobile)", () => {
  test.setTimeout(120_000);
  const mintedIds: string[] = [];

  test.afterAll(async () => {
    await deleteMintedDesigns(mintedIds);
  });

  test("the U tile -> 1B -> 1C for its kitchen -> 1D -> the editor -> reload -> a stranger's share view", async ({
    page,
    browser,
  }) => {
    await runTooSmallUJourney(page, browser, mintedIds);
  });
});

interface ColumnReach {
  readonly lastFieldTopPx: number;
  readonly lastFieldBottomPx: number;
  readonly columnTopPx: number;
  readonly columnBottomPx: number;
  readonly scrollWidthPx: number;
  readonly clientWidthPx: number;
}

/** The height field's box against the scrolling column it stands in, once scrolled to. */
async function lastFieldReach(page: Page): Promise<ColumnReach> {
  const lastField = page.getByTestId("room-length-height");
  await lastField.scrollIntoViewIfNeeded();
  return page.getByTestId("room-fields").evaluate((fields) => {
    let column: HTMLElement | null = fields.parentElement;
    while (
      column !== null &&
      getComputedStyle(column).overflowY === "visible"
    ) {
      column = column.parentElement;
    }
    if (column === null) throw new Error("no column scrolls the fields");
    const lastBox = [...fields.querySelectorAll("input")]
      .map((input) => (input.parentElement ?? input).getBoundingClientRect())
      .reduce((lowest, box) => (box.bottom > lowest.bottom ? box : lowest));
    const columnBox = column.getBoundingClientRect();
    return {
      lastFieldTopPx: lastBox.top,
      lastFieldBottomPx: lastBox.bottom,
      columnTopPx: columnBox.top,
      columnBottomPx: columnBox.bottom,
      scrollWidthPx: column.scrollWidth,
      clientWidthPx: column.clientWidth,
    };
  });
}

for (const locale of LOCALES) {
  test(`a U room's last length field can be scrolled to in full and nothing scrolls sideways, with no shape refusal, in ${locale}`, async ({
    page,
  }) => {
    await page.goto(`/${locale}/configurator/room?shape=U`);
    await expect(page.getByTestId("room-length-wallC")).toBeVisible();
    await expect(
      page.getByTestId("room-shape-refusal-status").locator("*"),
    ).toHaveCount(0);

    const reach = await lastFieldReach(page);
    const detail = JSON.stringify(reach);

    expect(reach.lastFieldBottomPx, detail).toBeLessThanOrEqual(
      reach.columnBottomPx + SUB_PIXEL_PX,
    );
    expect(reach.lastFieldTopPx, detail).toBeGreaterThanOrEqual(
      reach.columnTopPx - SUB_PIXEL_PX,
    );
    expect(reach.scrollWidthPx, detail).toBeLessThanOrEqual(
      reach.clientWidthPx,
    );
  });
}
