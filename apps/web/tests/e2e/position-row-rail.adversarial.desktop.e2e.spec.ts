// M19 W1 adversarial QA on the 1440 x 900 rail (ADR 0199 decision 11, OQ-1 (a); plan §6 AC-P4, AC-P7's rail clause,
// AC-D6, AC-K1 on both shells). Since the owner's ruling of 2026-12-13 the rail draws the phone's segmented move control
// at its own `--chip-height`, and a refused move's reason whole on the line under the row; the extension keeps the
// rail's tokens (the word *Extinde* drawn, the double arrow not), and there is no dock. Real state: the sink cabinet
// `p0` narrowed by 50 mm, refused to the left for the corner, `+50 mm` to the right.
//
// **Must not run concurrently with any other persistence live run**: every test mints a row and deletes it (ADR 0006).
import { expect, type Locator, type Page } from "@playwright/test";

import { openEditor, selectByTap } from "./support/cabinet-move-extend";
import { readingOrderBreaks } from "./support/reading-order";
import { test } from "./support/seeded-design";

const COMMAND_SETTLE_MS = 1200;
const SLACK_PX = 1;
/** Today's rail token for every Poziție control (`--chip-height` at ≥ 900 px). */
const RAIL_CHIP_HEIGHT_PX = 52;
const LONG_TEST_MS = 180_000;

/* eslint-disable no-restricted-syntax -- AC-P4 allow-list: literals, so the names cannot follow a change in the function that builds them. */
/** Literals, so the names cannot follow a change in the function that builds them (AC-P4). */
const SINK_REFUSAL =
  "„Dulap pentru chiuvetă” poate trece peste colț doar în locul unei coloane de aceeași lățime: aici sunt 750 mm, dincolo de colț 600 mm.";
const SINK_REFUSED_NAME = `Mută la stânga. ${SINK_REFUSAL}`;
const SINK_EXTEND_NAME = "Extinde dulapul cu 50 mm, până la 800 mm";
/* eslint-enable no-restricted-syntax */

async function narrowTheSinkCabinet(page: Page): Promise<void> {
  await selectByTap(page, "p0", "A");
  await page.getByTestId("width-step-narrower").click();
  await expect(page.getByTestId("position-extend-right")).toHaveCount(1);
  await page.waitForTimeout(COMMAND_SETTLE_MS);
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("expected the element to have a layout box");
  return box;
}

test.describe("the rail's position row (ADR 0199 decision 11)", () => {
  test.setTimeout(LONG_TEST_MS);

  test("draws the phone's segmented control at the rail's chip height, then the extension with its word and no icon, and the refusal whole on the line under the row", async ({
    page,
    seededDesign,
  }) => {
    await openEditor(page, seededDesign);
    await narrowTheSinkCabinet(page);
    const left = page.getByTestId("position-move-left");
    const right = page.getByTestId("position-move-right");
    const extension = page.getByTestId("position-extend-right");

    await expect(left).toHaveAccessibleName(SINK_REFUSED_NAME);
    await expect(extension).toHaveAccessibleName(SINK_EXTEND_NAME);
    const control = await page.getByTestId("position-row").evaluate((row) => {
      const box = (element: Element | null | undefined) =>
        element?.getBoundingClientRect().toJSON() as DOMRect | undefined;
      const segmented = row.firstElementChild;
      return {
        row: box(row),
        control: box(segmented),
        word: box(segmented?.children[1]),
        wordIsHidden:
          segmented?.children[1]?.getAttribute("aria-hidden") === "true",
      };
    });
    const leftBox = await boxOf(left);
    const rightBox = await boxOf(right);
    const extensionBox = await boxOf(extension);
    expect(rightBox.y).toBeCloseTo(leftBox.y, 0);
    for (const box of [leftBox, rightBox]) {
      expect(box.width).toBeCloseTo(RAIL_CHIP_HEIGHT_PX, 0);
      expect(box.height).toBeCloseTo(RAIL_CHIP_HEIGHT_PX, 0);
    }
    expect(control.wordIsHidden).toBe(true);
    expect(control.word?.left ?? 0).toBeGreaterThanOrEqual(
      leftBox.x + leftBox.width - SLACK_PX,
    );
    expect(
      (control.word?.left ?? 0) + (control.word?.width ?? 0),
    ).toBeLessThanOrEqual(rightBox.x + SLACK_PX);
    expect(control.control?.width ?? 0).toBeLessThan(
      (control.row?.width ?? 0) / 2,
    );
    expect(extensionBox.height).toBeGreaterThanOrEqual(
      RAIL_CHIP_HEIGHT_PX - SLACK_PX,
    );
    // AC-P3: the extension shares the control's line or starts below it, never astride it.
    const isOnTheControlsLine =
      Math.abs(extensionBox.y - leftBox.y) <= SLACK_PX;
    if (!isOnTheControlsLine)
      expect(extensionBox.y).toBeGreaterThanOrEqual(
        leftBox.y + leftBox.height - SLACK_PX,
      );
    expect(extensionBox.x).toBeGreaterThanOrEqual(
      isOnTheControlsLine ? rightBox.x + rightBox.width - SLACK_PX : 0,
    );
    expect(extensionBox.x + extensionBox.width).toBeLessThanOrEqual(
      (control.row?.x ?? 0) + (control.row?.width ?? 0) + SLACK_PX,
    );

    const pill = await extension.evaluate((element) => ({
      drawnText: (element as HTMLElement).innerText,
      iconBox: element.querySelector("svg")?.getClientRects().length ?? 0,
    }));
    expect(pill.drawnText).toContain("Extinde");
    expect(pill.drawnText).toContain("+50 mm");
    expect(pill.iconBox).toBe(0);
    expect((await left.textContent()) ?? "").not.toContain(SINK_REFUSAL);

    const reasons = page.getByTestId("position-reasons");
    await expect(reasons).toBeVisible();
    await expect(reasons).toContainText(SINK_REFUSAL);
    const line = await reasons.locator("p").evaluate((element) => ({
      isCut:
        element.scrollHeight > element.clientHeight + 1 ||
        element.scrollWidth > element.clientWidth + 1,
      clamp: getComputedStyle(element).webkitLineClamp,
      top: element.getBoundingClientRect().top,
    }));
    expect(line.isCut).toBe(false);
    expect(line.clamp).toBe("none");
    expect(line.top).toBeGreaterThanOrEqual(
      (control.row?.y ?? 0) + (control.row?.height ?? 0) - SLACK_PX,
    );
    expect(await page.getByTestId("section-nav").count()).toBeLessThanOrEqual(
      1,
    );
    expect(await page.getByTestId("section-nav").boundingBox()).toBeNull();
  });

  test("gives a reader the refusal once, in the button's name, though the line under the row draws it", async ({
    page,
    seededDesign,
  }) => {
    await openEditor(page, seededDesign);
    await narrowTheSinkCabinet(page);

    const snapshot = await page.getByTestId("editor-panel").ariaSnapshot();

    expect(snapshot.split(SINK_REFUSAL).length - 1).toBe(1);
    await expect(
      page
        .getByTestId("editor-panel")
        .getByRole("button", { name: SINK_REFUSED_NAME }),
    ).toHaveCount(1);
  });

  test("visits the rail in the order it is drawn, pair by pair, the arrows adjacent with a ring on each and the centre word never a stop", async ({
    page,
    seededDesign,
  }) => {
    await openEditor(page, seededDesign);
    await narrowTheSinkCabinet(page);
    await page.getByTestId("panel-remove").focus();

    const ids: string[] = [];
    const rings = new Map<string, string>();
    for (let step = 0; step < 120; step += 1) {
      const stop = await page.evaluate(() => {
        const active = document.activeElement;
        if (!active?.closest('[data-testid="editor-panel"]')) return undefined;
        return {
          id: active.getAttribute("data-testid") ?? active.tagName,
          outline: getComputedStyle(active).outlineStyle,
        };
      });
      if (stop === undefined) break;
      ids.push(stop.id);
      rings.set(stop.id, stop.outline);
      await page.keyboard.press("Tab");
    }

    expect(ids.slice(0, 5), ids.join(" > ")).toEqual([
      "panel-remove",
      "panel-done",
      "position-move-left",
      "position-move-right",
      "position-extend-right",
    ]);
    const outOfOrder = await readingOrderBreaks(page, ids);
    expect(outOfOrder, ids.join(" > ")).toEqual([]);
    // Each arrow of the segmented control shows its ring while it holds keyboard focus (drawn inset, inside the
    // control's rounded edge).
    for (const id of ["position-move-left", "position-move-right"]) {
      expect(rings.get(id), `${id}'s focus ring`).not.toBe("none");
    }
  });
});
