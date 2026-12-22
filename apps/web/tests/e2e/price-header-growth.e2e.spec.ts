import { expect, type Page } from "@playwright/test";

import { ro } from "../support/romanian-content.e2e";
import { SINK_CABINET_TAP, tapCanvas } from "./support/canvas-taps";
import { openSheetSection } from "./support/panel";
import { openSeededDesign, test } from "./support/seeded-design";

/**
 * **What happens to §9's sheet when its header grows a row**, at 390 × 844 and 320 × 568.
 *
 * The flagged-total warning (ADR 0065 decision 7b) is a full-width block under the sheet header's row, beneath the
 * bin and the ✓ (ADR 0199 decision 3). Open, the sheet is fixed at 78 dvh, so the header growing takes its height out
 * of the scrolling body; collapsed, the sheet is content-sized and anchored to the screen's bottom edge, so it grows
 * upward and nothing under the header moves (decision 5's rule, applied to the flag).
 *
 * The flagged state cannot be produced by driving the app on the seeded design, so it is produced the way the visual
 * verification produced it on the price bar: the **real** element is injected at runtime — the shipped class from the
 * shipped stylesheet, the owner's ruled sentence from `src/messages/ro.json` — and what must not break is measured.
 * Nothing here asserts that the warning renders; `price-bar-states.adversarial.test.ts` does that. This asserts that
 * the sheet survives it.
 *
 * **What injection cannot tell us**, stated so this file is not read as more than it is: it proves the layout absorbs
 * an element of that size and content at that width. It does not prove the application ever puts one there. That is
 * the model's job, and it is asserted at the model.
 */

const SCENE_SETTLE_MS = 2000;
const SETTLE_MS = 400;
/** A tolerance for sub-pixel layout, not for a real difference. */
const PIXEL_SLACK = 1;
const PHONES = [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
] as const;

test.beforeEach(async ({ page, seededDesign }) => {
  await openSeededDesign(page, seededDesign);
  await page.waitForTimeout(SCENE_SETTLE_MS);
  await tapCanvas(page, SINK_CABINET_TAP);
  await expect(page.getByTestId("editor-panel")).toHaveCount(1);
});

interface Box {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

interface SheetMetrics {
  readonly sheet: Box;
  readonly header: Box;
  /** The header's box less its horizontal padding: the width a full-width row inside it spans. */
  readonly headerContent: { readonly left: number; readonly right: number };
  readonly position: Box;
  readonly dock: Box;
  readonly bodyScrollHeight: number;
  readonly bodyClientHeight: number;
  readonly documentOverflow: number;
  /** The lower of the two buttons' bottoms. */
  readonly buttonsBottom: number;
  /** Whether a tap at each button's centre would actually reach it. */
  readonly areButtonsReachable: boolean;
  readonly warning?: {
    readonly box: Box;
    readonly lineHeight: number;
    readonly isClipped: boolean;
    readonly isEllipsised: boolean;
  };
}

async function measure(page: Page): Promise<SheetMetrics> {
  return page.evaluate(() => {
    const boxOf = (element: Element): Box => {
      const { top, bottom, left, right } = element.getBoundingClientRect();
      return { top, bottom, left, right };
    };
    const sheet = document.querySelector('[data-testid="editor-panel"]');
    const header = sheet?.querySelector(":scope > header");
    const body = sheet?.querySelector('[data-testid="panel-body"]');
    const position = sheet?.querySelector('[data-testid="section-position"]');
    const dock = sheet?.querySelector('[data-testid="section-nav"]');
    const buttons = ["panel-remove", "panel-done"].map((testId) =>
      header?.querySelector(`[data-testid="${testId}"]`),
    );
    if (!sheet || !header || !body || !position || !dock)
      throw new Error("the sheet is not laid out as this spec expects");
    const pressable = buttons.filter(
      (button): button is Element => button !== null && button !== undefined,
    );
    if (pressable.length !== 2) throw new Error("the header lacks a button");

    const isReachable = (button: Element) => {
      const box = button.getBoundingClientRect();
      const hit = document.elementFromPoint(
        box.x + box.width / 2,
        box.y + box.height / 2,
      );
      return hit === button || button.contains(hit);
    };
    const headerStyle = getComputedStyle(header);
    const headerBox = header.getBoundingClientRect();
    const injected = header.querySelector(
      '[data-testid="panel-price-overflow"]',
    );

    return {
      sheet: boxOf(sheet),
      header: boxOf(header),
      headerContent: {
        left: headerBox.left + Number.parseFloat(headerStyle.paddingLeft),
        right: headerBox.right - Number.parseFloat(headerStyle.paddingRight),
      },
      position: boxOf(position),
      dock: boxOf(dock),
      bodyScrollHeight: body.scrollHeight,
      bodyClientHeight: body.clientHeight,
      documentOverflow:
        document.documentElement.scrollHeight - window.innerHeight,
      buttonsBottom: Math.max(
        ...pressable.map((button) => button.getBoundingClientRect().bottom),
      ),
      areButtonsReachable: pressable.every(isReachable),
      ...(injected
        ? {
            warning: {
              box: boxOf(injected),
              lineHeight: Number.parseFloat(
                getComputedStyle(injected).lineHeight,
              ),
              isClipped: injected.scrollHeight > injected.clientHeight + 1,
              isEllipsised:
                getComputedStyle(injected).textOverflow === "ellipsis",
            },
          }
        : {}),
    };
  });
}

/** Injects the shipped element: the hashed class read off the shipped stylesheet, and the owner's
 *  ruled sentence. Nothing here invents markup — a hand-written `<span>` with hand-written padding
 *  would measure a layout the application does not have. */
async function injectTheWarning(page: Page, sentence: string): Promise<void> {
  await page.evaluate((text) => {
    function findClass(name: string): string | null {
      for (const sheet of Array.from(document.styleSheets)) {
        let rules: CSSRuleList;
        try {
          rules = sheet.cssRules;
        } catch {
          continue;
        }
        for (const rule of Array.from(rules)) {
          const selector = (rule as CSSStyleRule).selectorText;
          const match = selector
            ? new RegExp(`\\.([\\w-]*${name}[\\w-]*)`).exec(selector)
            : null;
          if (match?.[1]) return match[1];
        }
      }
      return null;
    }

    const region = document.querySelector(
      '[data-testid="panel-price-flag-region"]',
    );
    const className = findClass("headerPriceWarning");
    if (!region || !className)
      throw new Error("the header has no live region or no warning class");

    const warning = document.createElement("span");
    warning.className = className;
    warning.dataset.testid = "panel-price-overflow";
    warning.textContent = text;
    region.appendChild(warning);
  }, sentence);
  await page.waitForTimeout(SETTLE_MS);
}

test("the open sheet absorbs a header that grows by the flagged-total warning", async ({
  page,
}) => {
  await openSheetSection(page, "replace");
  await page.waitForTimeout(SETTLE_MS);
  const before = await measure(page);
  expect(before.warning).toBeUndefined();

  await injectTheWarning(page, ro.price.overflowingTotalWarning);
  const after = await measure(page);

  // The injection did something, or everything below would pass vacuously.
  expect(after.warning).toBeDefined();
  const growth =
    after.header.bottom -
    after.header.top -
    (before.header.bottom - before.header.top);
  expect(growth).toBeGreaterThan(0);

  // The sheet does not grow with its header: 78 dvh is 78 dvh, and the room comes out of the body.
  expect(
    Math.abs(
      after.sheet.bottom -
        after.sheet.top -
        (before.sheet.bottom - before.sheet.top),
    ),
  ).toBeLessThanOrEqual(PIXEL_SLACK);
  expect(after.bodyClientHeight).toBeLessThan(before.bodyClientHeight);
  // And the body is still a scrolling region rather than a clipped one.
  expect(after.bodyScrollHeight).toBeGreaterThan(after.bodyClientHeight);
  // The dock does not move.
  expect(Math.abs(after.dock.top - before.dock.top)).toBeLessThanOrEqual(
    PIXEL_SLACK,
  );
  // Nothing pushed the page itself out of shape.
  expect(after.documentOverflow).toBeLessThanOrEqual(PIXEL_SLACK);
});

test("a collapsed sheet grows upward by the warning, and the position row and the dock keep their boxes", async ({
  page,
}) => {
  const before = await measure(page);
  await injectTheWarning(page, ro.price.overflowingTotalWarning);
  const after = await measure(page);
  if (!after.warning) throw new Error("the warning was not injected");

  // The sheet grows by the warning's row and nothing more (ADR 0199 AC-C5), upward from the screen's bottom edge.
  const sheetGrowth =
    after.sheet.bottom -
    after.sheet.top -
    (before.sheet.bottom - before.sheet.top);
  const headerGrowth =
    after.header.bottom -
    after.header.top -
    (before.header.bottom - before.header.top);
  expect(sheetGrowth).toBeGreaterThan(0);
  expect(Math.abs(sheetGrowth - headerGrowth)).toBeLessThanOrEqual(PIXEL_SLACK);
  expect(
    Math.abs(after.sheet.bottom - before.sheet.bottom),
  ).toBeLessThanOrEqual(PIXEL_SLACK);
  for (const [name, beforeBox, afterBox] of [
    ["position", before.position, after.position],
    ["dock", before.dock, after.dock],
  ] as const) {
    expect(Math.abs(afterBox.top - beforeBox.top), name).toBeLessThanOrEqual(
      PIXEL_SLACK,
    );
  }
  expect(after.dock.bottom).toBeLessThanOrEqual(
    page.viewportSize()?.height ?? 0,
  );
});

test("the header's bin and ✓ stay whole and hittable above it", async ({
  page,
}) => {
  await openSheetSection(page, "replace");
  await injectTheWarning(page, ro.price.overflowingTotalWarning);
  const after = await measure(page);

  // Fully on screen, and actually reachable: nothing is lying over either button.
  expect(after.header.top).toBeGreaterThanOrEqual(0);
  expect(after.areButtonsReachable).toBe(true);
  for (const testId of ["panel-remove", "panel-done"]) {
    await expect(page.getByTestId(testId)).toBeVisible();
    await expect(page.getByTestId(testId)).toBeInViewport();
  }
});

for (const phone of PHONES) {
  test(`the warning is a full-width row under the buttons and wraps rather than being cut off, at ${String(phone.width)} x ${String(phone.height)}`, async ({
    page,
  }) => {
    await page.setViewportSize(phone);
    await page.waitForTimeout(SETTLE_MS);
    await injectTheWarning(page, ro.price.overflowingTotalWarning);
    const { warning, header, headerContent, buttonsBottom } =
      await measure(page);
    if (!warning) throw new Error("the warning was not injected");

    // Wrapped: the owner's sentence does not fit one line at this width, and it is not being asked to.
    expect(warning.box.bottom - warning.box.top).toBeGreaterThan(
      warning.lineHeight * 1.5,
    );
    // Whole: nothing is scrolled out of its own box, and no ellipsis is hiding the rest of a sentence the customer
    // needs all of.
    expect(warning.isClipped).toBe(false);
    expect(warning.isEllipsised).toBe(false);
    // Under the header row, across both its columns, inside the header (ADR 0199 decision 3).
    expect(warning.box.top).toBeGreaterThanOrEqual(buttonsBottom);
    expect(Math.abs(warning.box.left - headerContent.left)).toBeLessThanOrEqual(
      PIXEL_SLACK,
    );
    expect(
      Math.abs(warning.box.right - headerContent.right),
    ).toBeLessThanOrEqual(PIXEL_SLACK);
    expect(warning.box.bottom).toBeLessThanOrEqual(header.bottom + PIXEL_SLACK);
  });
}
