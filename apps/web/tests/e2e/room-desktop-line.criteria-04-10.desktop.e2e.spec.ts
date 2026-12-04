// **Step 1's desktop line** — M7 wave 7L, slice S5 (`docs/decisions/0104`, decision 1 and
// Amendment B), restated for frame C1 of `docs/design/mockups/Camera - forme 3D.dc.html` (owner ruling 2026-12-03):
// the **layout contract** of the form, asserted at the `desktop` project's 1440 x 900 unless a test names another
// viewport.
//
// **This file carries criteria 4 to 6, 9 and 10.** The contract is one spec split in three by criterion, so that no
// file outgrows an e2e shard; the other two are
// `room-desktop-line.criteria-03.desktop.e2e.spec.ts` and
// `room-desktop-line.criteria-12-17.desktop.e2e.spec.ts`, and what all three share is
// `support/room-desktop-line.ts`. Desktop project only: the `.desktop.` in the name is what
// `playwright.config.ts` routes by.
//
// **Criteria 7 and 8 are gone with their subject.** They measured the large live plan on the form (its fit to a
// measured box, the scale of every wall, the paints before hydration); the form carries a picture with pins now, whose
// size is the stylesheet's and not a computation, and the plan lives on 1F only (`criteria-12-17`, criterion 15).
// Criterion 5 is the shape rows and *Continuă* that replace the shape screen's cards.
//
// **Not a desktop replay of the 7K journey** (D12). What is asserted here is geometry, boundaries, reach and the
// suggestion card — each measured against the page's own boxes.
//
// A defect this spec finds stays red: the product is fixed in its own dispatch, never by weakening
// an assertion here.
import { expect, test } from "@playwright/test";

import {
  expectContinueNotReady,
  expectContinueReady,
} from "./support/open-step-one";
import { requiredSentence } from "./support/room-copy";
import {
  LOCALES,
  DESKTOP,
  SHORT_DESKTOP,
  CTA_HEIGHT_PX,
  FORM_COLUMN_PX,
  PICTURE_GAP_PX,
  LAYOUT_TOLERANCE_PX,
  FRAME_ONE_C_ROOM,
  WORST_CASE_ROOM,
  TYPED_L_ROOM,
  ONE_B_STATES,
  DRAWS_THE_CORNER_TOGGLE,
  FIELD_ORDER,
  titlesFor,
  expectTheTopBarOfD1A,
  expectEveryTargetReachable,
  roomScreen,
  continueButton,
  openRoom,
  openDefaultRoom,
  nth,
  present,
  width,
  height,
  readShapeCards,
  readFormLayout,
  readOneCColumn,
  readPinPaint,
  documentScrollsSideways,
  footerBox,
  recordPageErrors,
} from "./support/room-desktop-line";

/** A shape card's border at its widest (the chosen row's 2 px), the only margin the stretched radio leaves. */
const CARD_BORDER_MAX_PX = 2;

// ===========================================================================================
// Criterion 4 — the top bar is D1A's.
// ===========================================================================================

test.describe("criterion 4: the top bar is D1A's", () => {
  for (const locale of LOCALES) {
    for (const witness of [
      { name: "the default room", query: "", substate: "1B" },
      { name: "1B", query: "shape=L&direction=left", substate: "1B" },
      { name: "1C", query: FRAME_ONE_C_ROOM.query, substate: "1C" },
      { name: "1D", query: TYPED_L_ROOM.query, substate: "1D" },
    ]) {
      test(`${witness.name} in ${locale}: a 76 px band, the step pill, the room title, the locale chip 40 px from the edge and nothing painted before it`, async ({
        page,
      }) => {
        await openRoom(page, locale, witness.query);
        await expect(roomScreen(page)).toHaveAttribute(
          "data-room-substate",
          witness.substate,
        );

        await expectTheTopBarOfD1A(page, {
          locale,
          title: titlesFor(locale).room.title,
        });
      });
    }
  }
});

// ===========================================================================================
// Criterion 5 — the shape rows and *Continuă*.
// ===========================================================================================

test.describe("criterion 5: the shape rows and Continue", () => {
  for (const locale of LOCALES) {
    test(`three rows in one column, in frame order, inside the form column, each radio stretched over its row, in ${locale}`, async ({
      page,
    }) => {
      await openDefaultRoom(page, locale);
      const layout = await readShapeCards(page);
      const detail = JSON.stringify(layout);

      expect(layout.cardIds, detail).toEqual([
        "room-shape-card-linear",
        "room-shape-card-L",
        "room-shape-card-U",
      ]);
      for (const [index, card] of layout.cards.entries()) {
        expect(card.left, detail).toBeCloseTo(nth(layout.cards, 0).left, 0);
        expect(width(card), detail).toBeLessThanOrEqual(
          FORM_COLUMN_PX + LAYOUT_TOLERANCE_PX,
        );
        if (index > 0) {
          expect(card.top, detail).toBeGreaterThanOrEqual(
            nth(layout.cards, index - 1).bottom - LAYOUT_TOLERANCE_PX,
          );
        }
        // The radio fills the card's padding box: the card's border (1 px, 2 px on the chosen row) is the only
        // margin it leaves, so a tap anywhere on the row lands on the control.
        const radio = nth(layout.radios, index);
        expect(radio.left - card.left, detail).toBeGreaterThanOrEqual(0);
        expect(radio.left - card.left, detail).toBeLessThanOrEqual(
          CARD_BORDER_MAX_PX + LAYOUT_TOLERANCE_PX,
        );
        expect(radio.top - card.top, detail).toBeGreaterThanOrEqual(0);
        expect(radio.top - card.top, detail).toBeLessThanOrEqual(
          CARD_BORDER_MAX_PX + LAYOUT_TOLERANCE_PX,
        );
        expect(card.right - radio.right, detail).toBeGreaterThanOrEqual(0);
        expect(card.right - radio.right, detail).toBeLessThanOrEqual(
          CARD_BORDER_MAX_PX + LAYOUT_TOLERANCE_PX,
        );
        expect(card.bottom - radio.bottom, detail).toBeGreaterThanOrEqual(0);
        expect(card.bottom - radio.bottom, detail).toBeLessThanOrEqual(
          CARD_BORDER_MAX_PX + LAYOUT_TOLERANCE_PX,
        );
      }
    });

    test(`Continue is right-aligned in the footer beside the status line, 52 px tall and narrower than it; it is never disabled and is ready only for a complete room, in ${locale}`, async ({
      page,
    }) => {
      await openDefaultRoom(page, locale);
      const layout = await readFormLayout(page);
      const detail = JSON.stringify(layout);

      expect(layout.cta.right, detail).toBeCloseTo(
        layout.footerContentRight,
        0,
      );
      expect(height(layout.cta), detail).toBeCloseTo(CTA_HEIGHT_PX, 0);
      expect(width(layout.cta), detail).toBeLessThan(layout.footerContentWidth);
      expect(layout.status.right, detail).toBeLessThanOrEqual(layout.cta.left);
      await expect(continueButton(page)).not.toBeDisabled();
      await expectContinueNotReady(page);

      // The approved policy builds the U, so its row draws no refusal and still asks for its walls.
      await page.getByTestId("room-shape-card-U").click();
      await expect(page.getByTestId("room-shape-refusal")).toHaveCount(0);
      await expectContinueNotReady(page);

      await openRoom(page, locale, TYPED_L_ROOM.query);
      await expect(roomScreen(page)).toHaveAttribute(
        "data-room-substate",
        "1D",
      );
      await expectContinueReady(page);
    });

    test(`Continue pressed over empty fields marks them, names them in the status line, focuses the first and stays on the form, in ${locale}`, async ({
      page,
    }) => {
      await openDefaultRoom(page, locale);
      const urlBefore = page.url();

      await continueButton(page).click();

      await expect(page.getByTestId("room-status-line")).toHaveText(
        requiredSentence(locale, ["wallA", "wallB", "height"]),
      );
      for (const field of ["wallA", "wallB", "height"] as const) {
        await expect(page.getByTestId(`room-length-${field}`)).toHaveAttribute(
          "aria-invalid",
          "true",
        );
      }
      await expect(page.getByTestId("room-length-wallA")).toBeFocused();
      await expect(roomScreen(page)).toHaveAttribute(
        "data-room-substate",
        "1B",
      );
      await expect(page.getByTestId("room-compose")).toHaveCount(0);
      expect(page.url()).toBe(urlBefore);
    });
  }
});

// ===========================================================================================
// Criterion 6 — the form beside its picture.
// ===========================================================================================

test.describe("criterion 6: the form column beside the picture", () => {
  for (const locale of LOCALES) {
    for (const state of ONE_B_STATES) {
      test(`${state.name} in ${locale}: a 480 px form column, 36 px from a picture that fills the body's height, fields in field order, the toggle above them`, async ({
        page,
      }) => {
        await openRoom(page, locale, state.query);
        await expect(page.getByTestId("room-lengths-hint")).toBeVisible();

        const layout = await readFormLayout(page);
        const detail = JSON.stringify(layout);

        expect(width(layout.fields), detail).toBeCloseTo(FORM_COLUMN_PX, 0);
        expect(width(layout.shapes), detail).toBeCloseTo(FORM_COLUMN_PX, 0);
        expect(
          Math.abs(layout.picture.left - layout.fields.right - PICTURE_GAP_PX),
          detail,
        ).toBeLessThanOrEqual(LAYOUT_TOLERANCE_PX);
        expect(
          Math.abs(layout.picture.bottom - layout.bodyContentBottom),
          detail,
        ).toBeLessThanOrEqual(LAYOUT_TOLERANCE_PX);
        expect(layout.bodyScrollWidth, detail).toBeLessThanOrEqual(
          layout.bodyClientWidth,
        );

        expect(layout.fieldOrder, detail).toEqual([
          ...FIELD_ORDER[state.shape],
        ]);
        expectLabelsInRows(state.shape, layout.labels, detail);

        if (!DRAWS_THE_CORNER_TOGGLE[state.shape]) {
          expect(layout.corner, detail).toBeNull();
        } else {
          expect(layout.corner, detail).not.toBeNull();
          expect(
            present(layout.corner, "the corner toggle").bottom,
            detail,
          ).toBeLessThanOrEqual(layout.fields.top + LAYOUT_TOLERANCE_PX);
        }
      });
    }
  }
});

/** An L or a straight room asks for its walls and the height in one row; a U's four stand two by two. */
function expectLabelsInRows(
  shape: (typeof ONE_B_STATES)[number]["shape"],
  labels: readonly { readonly left: number; readonly top: number }[],
  detail: string,
): void {
  const rowSize = shape === "U" ? 2 : labels.length;
  for (const [index, label] of labels.entries()) {
    const rowStart = nth(labels, index - (index % rowSize));
    expect(Math.abs(label.top - rowStart.top), detail).toBeLessThanOrEqual(
      LAYOUT_TOLERANCE_PX,
    );
    if (index % rowSize !== 0) {
      expect(label.left, detail).toBeGreaterThan(nth(labels, index - 1).left);
    }
  }
  if (shape === "U") {
    expect(nth(labels, 2).top, detail).toBeGreaterThan(nth(labels, 0).top);
  }
}

// ===========================================================================================
// Criterion 9 — never a throw, and never a wider document.
// ===========================================================================================

test.describe("criterion 9: never a throw", () => {
  test("at 900 x 400 the page raises no error, the body scrolls to every control, and the document is no wider than the viewport", async ({
    page,
  }) => {
    const pageErrors = recordPageErrors(page);
    await page.setViewportSize({ width: 900, height: 400 });
    await openRoom(page, "ro", WORST_CASE_ROOM.query);
    await expect(page.getByTestId("room-picture")).toBeVisible();

    expect(await documentScrollsSideways(page)).toBe(false);
    await expectEveryTargetReachable(page);
    expect(pageErrors).toEqual([]);
  });
});

// ===========================================================================================
// Criterion 10 — D1C.
// ===========================================================================================

test.describe("criterion 10: D1C", () => {
  for (const locale of LOCALES) {
    test(`${FRAME_ONE_C_ROOM.name} in ${locale}: wall B red in its box and on the picture; the reason below the row, spanning it; then the clause, the card and the note; Continue not ready`, async ({
      page,
    }) => {
      await openRoom(page, locale, FRAME_ONE_C_ROOM.query);
      await expect(roomScreen(page)).toHaveAttribute(
        "data-room-substate",
        "1C",
      );

      await expect(page.getByTestId("room-length-wallB")).toHaveAttribute(
        "aria-invalid",
        "true",
      );
      const flaggedPin = await readPinPaint(page, "B");
      const calmPin = await readPinPaint(page, "A");
      const pinDetail = JSON.stringify({ flaggedPin, calmPin });
      expect(flaggedPin.flagged, pinDetail).toBe("true");
      expect(calmPin.flagged, pinDetail).toBe("false");
      // The flag is painted, not only an attribute: some colour of the pin differs from a calm one's.
      expect(
        [
          flaggedPin.ink !== calmPin.ink,
          flaggedPin.background !== calmPin.background,
          flaggedPin.border !== calmPin.border,
        ],
        pinDetail,
      ).toContain(true);

      const column = await readOneCColumn(page);
      const detail = JSON.stringify(column);
      expect(column.reasons.length, detail).toBe(1);
      const reason = nth(column.reasons, 0);
      expect(reason.top, detail).toBeGreaterThanOrEqual(
        column.fieldRowBottom - LAYOUT_TOLERANCE_PX,
      );
      expect(
        Math.abs(reason.left - column.firstFieldLeft),
        detail,
      ).toBeLessThanOrEqual(LAYOUT_TOLERANCE_PX);
      expect(
        Math.abs(reason.right - column.lastFieldRight),
        detail,
      ).toBeLessThanOrEqual(LAYOUT_TOLERANCE_PX);
      expect(column.clause, detail).not.toBeNull();
      expect(column.card, detail).not.toBeNull();
      expect(column.note, detail).not.toBeNull();
      expect(
        present(column.clause, "the clause").top,
        detail,
      ).toBeGreaterThanOrEqual(reason.bottom);
      expect(
        present(column.card, "the card").top,
        detail,
      ).toBeGreaterThanOrEqual(present(column.clause, "the clause").bottom);
      expect(
        present(column.note, "the note").top,
        detail,
      ).toBeGreaterThanOrEqual(present(column.card, "the card").bottom);
      await expectContinueNotReady(page);
    });

    for (const viewport of [DESKTOP, SHORT_DESKTOP]) {
      test(`${WORST_CASE_ROOM.name} at ${String(viewport.width)} x ${String(viewport.height)} in ${locale}: every reason under the row, every field and Continue reachable, the footer fixed, nothing sideways`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        await openRoom(page, locale, WORST_CASE_ROOM.query);
        await expect(
          page.getByTestId("room-length-reason-height"),
        ).toBeVisible();

        const column = await readOneCColumn(page);
        const detail = JSON.stringify(column);
        expect(column.reasons.length, detail).toBe(3);
        for (const reason of column.reasons) {
          expect(reason.top, detail).toBeGreaterThanOrEqual(
            column.fieldRowBottom - LAYOUT_TOLERANCE_PX,
          );
          expect(
            Math.abs(reason.left - column.firstFieldLeft),
            detail,
          ).toBeLessThanOrEqual(LAYOUT_TOLERANCE_PX);
          expect(
            Math.abs(reason.right - column.lastFieldRight),
            detail,
          ).toBeLessThanOrEqual(LAYOUT_TOLERANCE_PX);
        }

        const footerBefore = await footerBox(page);
        await expectEveryTargetReachable(page);
        const footerAfter = await footerBox(page);
        expect(
          footerAfter,
          JSON.stringify({ footerBefore, footerAfter }),
        ).toEqual(footerBefore);
        expect(footerAfter.bottom).toBeCloseTo(viewport.height, 0);
      });
    }
  }
});
