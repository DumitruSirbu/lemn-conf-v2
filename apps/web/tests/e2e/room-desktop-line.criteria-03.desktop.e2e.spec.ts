// **Step 1's desktop line** — M7 wave 7L, slice S5 (`docs/decisions/0104`, decision 1 and
// Amendment B), restated for frame C1 of `docs/design/mockups/Camera - forme 3D.dc.html` (owner ruling 2026-12-03):
// the **layout contract** of the form, asserted at the `desktop` project's 1440 x 900 unless a test names another
// viewport.
//
// **This file carries criterion 3.** The contract is one spec split in three by criterion, so that no
// file outgrows an e2e shard; the other two are
// `room-desktop-line.criteria-04-10.desktop.e2e.spec.ts` and
// `room-desktop-line.criteria-12-17.desktop.e2e.spec.ts`, and what all three share is
// `support/room-desktop-line.ts`. Desktop project only: the `.desktop.` in the name is what
// `playwright.config.ts` routes by.
//
// **Not a desktop replay of the 7K journey** (D12). The rules are one implementation (§10.1), 7K
// proves the journey by touch, and `linear-flow.desktop` and `mirror-real-flow.desktop` already walk
// Step 1 at this viewport. What is asserted here is geometry, boundaries, reach and the suggestion
// card — each measured against the page's own boxes.
//
// **A width lives in CSS only** (D2, criterion 2): nothing under `src/room` reads `matchMedia` or
// `innerWidth`. That is a grep over the source, not a claim this spec makes — every viewport below is
// set with `setViewportSize` and read back off the layout, never off a breakpoint the test knows.
//
// A defect this spec finds stays red: the product is fixed in its own dispatch, never by weakening
// an assertion here.
import { expect, test } from "@playwright/test";

import {
  LAST_PHONE_WIDTH,
  FIRST_DESKTOP_WIDTH,
  LAYOUT_TOLERANCE_PX,
  FRAME_ONE_C_ROOM,
  FORM_COLUMN_PX,
  openRoom,
  openDefaultRoom,
  nth,
  width,
  readShapeCards,
  readFormLayout,
} from "./support/room-desktop-line";

// ===========================================================================================
// Criterion 3 — one breakpoint, the codebase's.
// ===========================================================================================

test.describe("criterion 3: 899 px is the phone and 900 px is the desktop", () => {
  test("the shapes: at 899 px three tiles stand in one row under the picture, above a full-width Continue; at 900 px three rows stack in one column beside the picture", async ({
    page,
  }) => {
    await page.setViewportSize(LAST_PHONE_WIDTH);
    await openDefaultRoom(page, "ro");
    const phoneCards = await readShapeCards(page);
    const phone = await readFormLayout(page);
    const phoneDetail = JSON.stringify({ phoneCards, phone });
    const tops = phoneCards.cards.map((card) => card.top);
    expect(
      Math.max(...tops) - Math.min(...tops),
      phoneDetail,
    ).toBeLessThanOrEqual(LAYOUT_TOLERANCE_PX);
    for (const [index, card] of phoneCards.cards.entries()) {
      if (index === 0) continue;
      expect(card.left, phoneDetail).toBeGreaterThan(
        nth(phoneCards.cards, index - 1).right - LAYOUT_TOLERANCE_PX,
      );
    }
    expect(phone.picture.bottom, phoneDetail).toBeLessThanOrEqual(
      nth(phoneCards.cards, 0).top + LAYOUT_TOLERANCE_PX,
    );
    expect(phone.cta.left, phoneDetail).toBeCloseTo(phone.footerContentLeft, 0);
    expect(phone.cta.right, phoneDetail).toBeCloseTo(
      phone.footerContentRight,
      0,
    );

    await page.setViewportSize(FIRST_DESKTOP_WIDTH);
    const desktopCards = await readShapeCards(page);
    const desktop = await readFormLayout(page);
    const desktopDetail = JSON.stringify({ desktopCards, desktop });
    for (const [index, card] of desktopCards.cards.entries()) {
      expect(card.left, desktopDetail).toBeCloseTo(
        nth(desktopCards.cards, 0).left,
        0,
      );
      expect(width(card), desktopDetail).toBeLessThanOrEqual(
        FORM_COLUMN_PX + LAYOUT_TOLERANCE_PX,
      );
      if (index === 0) continue;
      expect(card.top, desktopDetail).toBeGreaterThanOrEqual(
        nth(desktopCards.cards, index - 1).bottom - LAYOUT_TOLERANCE_PX,
      );
    }
    expect(desktop.picture.left, desktopDetail).toBeGreaterThanOrEqual(
      desktop.fields.right,
    );
    expect(width(desktop.cta), desktopDetail).toBeLessThan(
      desktop.footerContentWidth / 2,
    );
  });

  test("1C: at 899 px the picture is above the fields in one column with no Sugestii card; at 900 px the picture is beside them and the card shows", async ({
    page,
  }) => {
    await page.setViewportSize(LAST_PHONE_WIDTH);
    await openRoom(page, "ro", FRAME_ONE_C_ROOM.query);
    await expect(page.getByTestId("room-length-reason-wallB")).toBeVisible();
    const phone = await readFormLayout(page);
    const phoneDetail = JSON.stringify(phone);
    expect(phone.picture.bottom, phoneDetail).toBeLessThanOrEqual(
      phone.fields.top + LAYOUT_TOLERANCE_PX,
    );
    expect(phone.picture.left, phoneDetail).toBeCloseTo(phone.fields.left, 0);
    expect(
      await page.getByTestId("room-suggestion-card").boundingBox(),
    ).toBeNull();

    await page.setViewportSize(FIRST_DESKTOP_WIDTH);
    await expect(page.getByTestId("room-suggestion-card")).toBeVisible();
    const desktop = await readFormLayout(page);
    const desktopDetail = JSON.stringify(desktop);
    expect(desktop.picture.left, desktopDetail).toBeGreaterThanOrEqual(
      desktop.fields.right,
    );
    expect(width(desktop.cta), desktopDetail).toBeLessThan(
      desktop.footerContentWidth / 2,
    );
  });
});
