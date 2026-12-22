// Adversarial QA of the selected cabinet's width label at 390 x 844 with touch. The phone's sheet opens collapsed over the
// bottom of the scene and a section button opens it to 78 dvh; the label is whole above it or it is not shown. The phone
// draws no handle and no tick on the line, and the label's drop below the foot is the stylesheet's own 17 px.
//
// Every position is derived from the document's frame and the camera the scene published, never read back from the
// label's own code.
import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  derivePlacementRecords,
  KITCHEN_L_DESIGN,
  toMillimetres,
  type Design,
  type PlacementRecord,
} from "@lemnaria/configurator-domain";
import { cutawayWallsFor } from "@lemnaria/three-adapter";
import { expect, test as base, type Page } from "@playwright/test";

import { deleteMintedDesigns } from "./support/minted-designs";
import {
  pageBoxOf,
  standFreshlyAt,
  standStillAt,
} from "./support/canvas-handles";
import {
  readSelection,
  storedRevision,
  waitForFirstSave,
} from "./support/panel";
import { pressAndAwaitSave } from "./support/cabinet-move-extend";
import { projectedCorners } from "./support/selection-marks";
import {
  capture,
  MIN_MARK_PIXELS,
  readMarks,
  selectByPressingItsFront,
} from "./support/selection-marks-journey";
import {
  issueShareLink,
  openSeededDesign,
  openSharedDesign,
  test,
  type SeededDesign,
} from "./support/seeded-design";
import {
  amberBoundsOnCanvas,
  expectLabelUnder,
  expectLineOnMarks,
  judgeLabel,
  readChrome,
  boxOfSelector,
  captureLabelPage,
  PHONE_DROP_PX,
  centreOfBox,
  coveringThePill,
  footOf,
  LAYER_TEST_ID,
  PILL_TEST_ID,
  readLabel,
  recordOf,
  storedDesignOf,
  widthTextOf,
} from "./support/selection-width-label";
import {
  clearSelection,
  expectLabelForBody,
  expectLabelVerdictIsRight,
  OVERVIEW,
  PRESETS,
  SCENE_SETTLE_MS,
  selectAt,
  selectBodyAt,
  selectBodyInRussian,
  SETTLE_AFTER_PRESS_MS,
  SHEET_SELECTOR,
  sheetVerdictOf,
  WALL_A,
  WALL_B,
} from "./support/selection-width-label-journeys";
import { eyeOf } from "./support/u-cutaway-scene";
import {
  composeKitchen,
  composeU,
  seedDesign,
  U_3000,
  voidsOf,
} from "./support/u-design";

test.setTimeout(240_000);

const BODIES = ["p0", "p25", "p26", "p6", "p7", "p9", "p17", "p22"] as const;
const mintedIds: string[] = [];

base.afterAll(async () => {
  await deleteMintedDesigns(mintedIds);
});

async function openAndSettle(page: Page, design: SeededDesign): Promise<void> {
  await openSeededDesign(page, design);
  await page.waitForTimeout(SCENE_SETTLE_MS);
}

async function seedAndOpen(
  page: Page,
  document: Design,
): Promise<SeededDesign> {
  const seeded = await seedDesign(page, document);
  mintedIds.push(seeded.id);
  await openAndSettle(page, seeded);
  return seeded;
}

function required<Value>(value: Value | null | undefined, what: string): Value {
  if (value === null || value === undefined)
    throw new Error(`expected ${what}`);
  return value;
}

function recordsOfDesign(design: Design): PlacementRecord[] {
  return derivePlacementRecords(
    design,
    buildKitchenLBodyCatalog(cabinetDepthMmOf(design)),
  );
}

test.beforeEach(async ({ page, seededDesign }) => {
  await openAndSettle(page, seededDesign);
});

// ---------------------------------------------------------------------------------------------------------------
// Presence, text, anchor and the sheet, at every preset.
// ---------------------------------------------------------------------------------------------------------------

test("with nothing selected there is no label, and a selection brings one that its dismissal takes away", async ({
  page,
}) => {
  await standStillAt(page, OVERVIEW);
  await expect(page.getByTestId(LAYER_TEST_ID)).toHaveCount(0);
  await selectBodyAt(page, KITCHEN_L_DESIGN, "p1", OVERVIEW);
  await expect(page.getByTestId(LAYER_TEST_ID)).toHaveCount(1);
  await clearSelection(page);
  await expect(page.getByTestId(LAYER_TEST_ID)).toHaveCount(0);
});

const shownByPreset = new Map<string, number>();

for (const preset of PRESETS) {
  test(`at "${preset}" every selected body's label is whole above the sheet or not shown, never over it, and no chrome stands over it`, async ({
    page,
  }) => {
    const coverings: string[] = [];
    let shown = 0;
    let withLine = 0;
    for (const id of BODIES) {
      let record: PlacementRecord;
      try {
        record = await selectBodyAt(page, KITCHEN_L_DESIGN, id, preset);
      } catch (error) {
        console.info(
          `[measured] ${id} at ${preset}: could not be pressed (${String(error).slice(0, 120)})`,
        );
        continue;
      }
      const description = `${id} at ${preset}`;
      const outcome = await expectLabelForBody(
        page,
        KITCHEN_L_DESIGN,
        record,
        description,
      );
      await capture(page, `label-phone-${preset}-${id}`.replaceAll(" ", "-"));
      if (outcome.anchor === undefined) continue;
      const reading = outcome.reading;
      if (reading.hasLine) withLine += 1;
      expect(
        reading.tickDisplays,
        `${description}: the phone's line has its ticks hidden, and no line has none`,
      ).toEqual(reading.hasLine ? ["none", "none"] : []);
      expect(reading.pointerEvents).toEqual(
        reading.hasLine ? ["none", "none", "none"] : ["none", "none", ""],
      );
      expect(reading.ariaHidden).toBe("true");
      expect(reading.pillScrollWidth).toBeLessThanOrEqual(
        reading.pillClientWidth,
      );
      if (reading.isShown) {
        shown += 1;
        const sheet = required(
          await sheetVerdictOf(page, reading),
          "the sheet",
        );
        expect(
          sheet.marginPx,
          `${description}: a shown pill is wholly above the sheet`,
        ).toBeGreaterThanOrEqual(-0.5);
        const covering = await coveringThePill(page);
        if (covering.length > 0)
          coverings.push(`${description}: ${covering.join(", ")}`);
      }
    }
    shownByPreset.set(preset, shown);
    console.info(
      `[measured] ${String(shown)} shown pills at "${preset}"; chrome over a shown pill: ${coverings.join(" | ") || "none"}`,
    );
    expect(coverings, "no page chrome stands over a shown pill").toEqual([]);
    console.info(
      `[measured] ${String(withLine)} labels draw a line at "${preset}"`,
    );
    expect(
      withLine,
      "the control: a line that is never drawn would pass every rule above",
    ).toBeGreaterThan(0);
  });
}

test("on the phone the label is shown for at least one body in some preset: a label always hidden is no label", async ({
  page,
}) => {
  const shownAt: string[] = [];
  for (const preset of PRESETS)
    for (const id of ["p17", "p22", "p9", "p0", "p6"]) {
      let record: PlacementRecord;
      try {
        record = await selectBodyAt(page, KITCHEN_L_DESIGN, id, preset);
      } catch {
        continue;
      }
      const reading = await readLabel(page);
      const foot = await footOf(page, KITCHEN_L_DESIGN, record.frame);
      if (reading.isAttached && reading.isShown)
        shownAt.push(`${id} at ${preset} (foot ${foot.y.toFixed(0)} px)`);
    }
  console.info(
    `[measured] shown on the phone: ${shownAt.join(" | ") || "nowhere"}`,
  );
  expect(
    shownAt.length,
    "the label is drawn somewhere on the phone",
  ).toBeGreaterThan(0);
});

test("in Russian the label reads the same millimetres in Russian's own words", async ({
  page,
  seededDesign,
}) => {
  await openSeededDesign(page, seededDesign, { locale: "ru" });
  await page.waitForTimeout(SCENE_SETTLE_MS);
  const record = await selectBodyInRussian(
    page,
    KITCHEN_L_DESIGN,
    "p17",
    "wallA",
  );
  const reading = await readLabel(page);
  expect(reading.text).toBe(widthTextOf("ru", record.widthMm));
  expect(reading.text).not.toBe(widthTextOf("ro", record.widthMm));
  await capture(page, "label-phone-ru-p17");
});

// ---------------------------------------------------------------------------------------------------------------
// The sheet: opening a section hides what it would cover, with no render of the label to say so.
// ---------------------------------------------------------------------------------------------------------------

test("opening a section hides a label the larger sheet now meets, and a fresh selection brings the collapsed sheet's verdict back", async ({
  page,
}) => {
  const trail: string[] = [];
  let sawItShownThenHidden = false;
  for (const preset of PRESETS)
    for (const id of ["p17", "p22", "p9", "p0"]) {
      let record: PlacementRecord;
      try {
        record = await selectBodyAt(page, KITCHEN_L_DESIGN, id, preset);
      } catch {
        continue;
      }
      const collapsed = await readLabel(page);
      if (!collapsed.isAttached || !collapsed.isShown) {
        trail.push(`${id} at ${preset}: not shown while collapsed`);
        continue;
      }
      expect(
        await page.locator(SHEET_SELECTOR).getAttribute("data-sheet"),
      ).toBe("collapsed");
      const firstSection = page
        .locator('[data-testid^="section-nav-"]')
        .first();
      await expect(firstSection, "the sheet offers a section").toBeVisible();
      await firstSection.tap();
      expect(
        await page.locator(SHEET_SELECTOR).getAttribute("data-sheet"),
      ).toBe("open");
      const sheetNow = await boxOfSelector(page, SHEET_SELECTOR);
      await expect
        .poll(
          async () => {
            const reading = await readLabel(page);
            const chrome = await readChrome(page);
            const owed = judgeLabel(chrome).expectedClear;
            return owed === undefined || owed === reading.isShown;
          },
          {
            message: `${id} at ${preset}: the label agrees with the opened sheet`,
            timeout: 3000,
          },
        )
        .toBe(true);
      const opened = await readLabel(page);
      trail.push(
        `${id} at ${preset}: collapsed shown -> open ${opened.isShown ? "shown" : "hidden"} (sheet top ${sheetNow.top.toFixed(0)}, pill bottom ${opened.pill.bottom.toFixed(0)})`,
      );
      await captureLabelPage(
        page,
        `phone-sheet-open-${preset}-${id}`.replaceAll(" ", "-"),
      );
      if (!opened.isShown) sawItShownThenHidden = true;

      await selectBodyAt(page, KITCHEN_L_DESIGN, id, preset);
      const description = `${id} at ${preset}, selected afresh after the sheet was opened`;
      expect(
        await page.locator(SHEET_SELECTOR).getAttribute("data-sheet"),
        `${description}: the sheet is collapsed again`,
      ).toBe("collapsed");
      const afresh = await expectLabelForBody(
        page,
        KITCHEN_L_DESIGN,
        record,
        description,
      );
      expect(
        afresh.reading.isShown,
        `${description}: the collapsed sheet's verdict is back, the label is shown as it was before the section opened`,
      ).toBe(true);
      expect(afresh.reading.clearAttribute, description).toBe("true");
    }
  console.info(`[measured] ${trail.join(" | ")}`);
  expect(
    sawItShownThenHidden,
    "the premise: a label that the opened sheet covers was found shown while collapsed",
  ).toBe(true);
});

/** Four digits and more, in the two locales: the catalogue's cabinet rows stop at 800 mm and the widest body of a generated L or U measured is the 900 mm corner
 *  piece, so no document measured reaches one and the figure is written into the pill the way the component writes it. */
const FOUR_DIGIT_WIDTHS_MM = [1000, 1200, 1300, 9999];

test("a four-digit figure, which no body or space of the catalogue reaches, still fits the phone's smaller pill and leaves its centre where it was", async ({
  page,
}) => {
  await selectBodyAt(page, KITCHEN_L_DESIGN, "p17", WALL_A);
  const pill = page.getByTestId(PILL_TEST_ID);
  const centreBefore = centreOfBox((await readLabel(page)).pill);
  const trail: string[] = [];
  for (const locale of ["ro", "ru"] as const)
    for (const widthMm of FOUR_DIGIT_WIDTHS_MM) {
      const text = widthTextOf(locale, widthMm);
      await pill.evaluate((element, written) => {
        element.textContent = written;
      }, text);
      const reading = await readLabel(page);
      const centre = centreOfBox(reading.pill);
      trail.push(
        `"${reading.text}": ${(reading.pill.right - reading.pill.left).toFixed(1)} px wide, text ${String(reading.pillScrollWidth)}/${String(reading.pillClientWidth)}`,
      );
      expect(reading.text).toMatch(/^\d{4} /);
      expect(
        reading.pillScrollWidth,
        `${text} fits its pill`,
      ).toBeLessThanOrEqual(reading.pillClientWidth);
      expect(
        Math.abs(centre.x - centreBefore.x),
        `${text}: still centred`,
      ).toBeLessThanOrEqual(0.6);
    }
  console.info(
    `[measured] four-digit figures in the phone pill: ${trail.join(" | ")}`,
  );
  await captureLabelPage(page, "phone-four-digit-injected");
});

// ---------------------------------------------------------------------------------------------------------------
// A move, and an emptied space, on the phone: the sheet gains a confirmation row, and a void opens its section.
// ---------------------------------------------------------------------------------------------------------------

test("a move on the phone shifts the label with the body at the same width, and the sheet's verdict holds once the confirmation row is drawn", async ({
  page,
  seededDesign,
}) => {
  const record = await selectBodyAt(page, KITCHEN_L_DESIGN, "p17", WALL_A);
  const before = await readLabel(page);
  const sheetBefore = await boxOfSelector(page, SHEET_SELECTOR);
  expect(
    before.isShown,
    "the premise: the label is shown before the move",
  ).toBe(true);

  const revision = await storedRevision(page, seededDesign.id);
  await pressAndAwaitSave(
    page,
    seededDesign,
    page.getByTestId("position-move-right"),
    revision,
  );
  const stored = await storedDesignOf(page, seededDesign.id);
  const moved = recordOf(stored, "p17");
  expect(moved.frame.x, "the move changed the record").not.toBe(record.frame.x);
  await page.waitForTimeout(SETTLE_AFTER_PRESS_MS);

  const after = await readLabel(page);
  const sheetAfter = await boxOfSelector(page, SHEET_SELECTOR);
  console.info(
    `[measured] p17 moved on the phone: sheet top ${sheetBefore.top.toFixed(1)} -> ${sheetAfter.top.toFixed(1)} px, label ${after.isShown ? "shown" : "hidden"}, pill moved ${Math.hypot(centreOfBox(after.pill).x - centreOfBox(before.pill).x, centreOfBox(after.pill).y - centreOfBox(before.pill).y).toFixed(1)} px`,
  );
  expect(after.text).toBe(widthTextOf("ro", record.widthMm));
  await expectLabelUnder(page, stored, moved.frame, "p17 moved");
  await expectLabelVerdictIsRight(page, "p17 moved");
  expect((await readSelection(page)).selectionId).toBe("p17");
});

test("an emptied top-row space opens the sheet's section at once, and its label says the space's width and is hidden or whole above the sheet", async ({
  page,
  seededDesign,
}) => {
  await selectBodyAt(page, KITCHEN_L_DESIGN, "p17", WALL_A);
  await page.getByTestId("panel-remove").tap();
  await expect
    .poll(async () => (await readSelection(page)).selectionKind)
    .toBe("void");
  await waitForFirstSave(page, seededDesign);
  const stored = await storedDesignOf(page, seededDesign.id);
  const vacated = (await readSelection(page)).selectionId;
  const slot = required(
    voidsOf(stored, cabinetDepthMmOf(stored)).find(({ id }) => id === vacated),
    "the void the delete left",
  );
  await page.waitForTimeout(SETTLE_AFTER_PRESS_MS);
  const reading = await readLabel(page);
  const sheet = await page.locator(SHEET_SELECTOR).getAttribute("data-sheet");
  console.info(
    `[measured] the emptied p17 space on the phone: sheet ${String(sheet)}, label ${reading.isAttached ? `"${reading.text}" ${reading.isShown ? "shown" : "hidden"}` : "absent"}`,
  );
  await captureLabelPage(page, "phone-void-top-row");
  expect(reading.text).toBe(widthTextOf("ro", toMillimetres(slot.w)));
  await expectLabelUnder(
    page,
    stored,
    { ...slot } as never,
    "the emptied space",
  );
  await expectLabelVerdictIsRight(page, "the emptied space");
});

// ---------------------------------------------------------------------------------------------------------------
// Taps and drags.
// ---------------------------------------------------------------------------------------------------------------

async function frontQuadOf(
  page: Page,
  design: Design,
  record: PlacementRecord,
) {
  const corners = await projectedCorners(page, design, record.frame, 0);
  const at = (a: number, b: number) =>
    required(
      corners.find(({ sign }) => sign[0] === a && sign[1] === b),
      "a corner",
    ).point;
  return [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)];
}

function isInside(
  point: { x: number; y: number },
  quad: readonly { x: number; y: number }[],
): boolean {
  let inside = false;
  for (
    let index = 0, previous = quad.length - 1;
    index < quad.length;
    previous = index++
  ) {
    const a = quad[index];
    const b = quad[previous];
    if (!a || !b) continue;
    if (
      a.y > point.y !== b.y > point.y &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x
    )
      inside = !inside;
  }
  return inside;
}

test("a tap on the pill selects the body beneath it", async ({ page }) => {
  const records = recordsOfDesign(KITCHEN_L_DESIGN);
  const tried: string[] = [];
  let tapped = 0;
  for (const preset of PRESETS) {
    for (const id of ["p17", "p18", "p19", "p22", "p23", "p8", "p11", "p20"]) {
      const record = required(
        records.find((candidate) => candidate.id === id),
        id,
      );
      try {
        await selectAt(page, KITCHEN_L_DESIGN, record, preset);
      } catch {
        continue;
      }
      const reading = await readLabel(page);
      if (!reading.isAttached || !reading.isShown) {
        tried.push(`${id} at ${preset}: no shown label`);
        continue;
      }
      const centre = centreOfBox(reading.pill);
      const beneath: string[] = [];
      for (const other of records)
        if (
          other.id !== id &&
          isInside(centre, await frontQuadOf(page, KITCHEN_L_DESIGN, other))
        )
          beneath.push(other.id);
      if (beneath.length === 0) {
        tried.push(`${id} at ${preset}: no front under the pill`);
        continue;
      }
      expect(
        await page.evaluate(
          ({ x, y }) => document.elementFromPoint(x, y)?.tagName,
          centre,
        ),
      ).toBe("CANVAS");
      await page.touchscreen.tap(centre.x, centre.y);
      await page.waitForTimeout(SETTLE_AFTER_PRESS_MS);
      const selected = (await readSelection(page)).selectionId;
      tried.push(
        `${id} at ${preset}: pill ${centre.x.toFixed(0)},${centre.y.toFixed(0)} over ${beneath.join("/")}, selected ${selected}`,
      );
      expect(
        beneath,
        `${id}: a tap through the pill selects a body whose front stands there`,
      ).toContain(selected);
      tapped += 1;
      if (tapped === 2) break;
    }
    if (tapped >= 2) break;
  }
  console.info(`[measured] taps through the pill: ${tried.join(" | ")}`);
  expect(
    tapped,
    "the premise: a shown pill over another front was found",
  ).toBeGreaterThan(0);
});

async function dragWithOneFinger(
  page: Page,
  from: { x: number; y: number },
  byX: number,
  byY: number,
): Promise<void> {
  const session = await page.context().newCDPSession(page);
  const send = async (
    type: "touchStart" | "touchMove" | "touchEnd",
    x: number,
    y: number,
  ) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [{ x, y }],
    });
  await send("touchStart", from.x, from.y);
  const steps = 10;
  for (let step = 1; step <= steps; step += 1)
    await send(
      "touchMove",
      from.x + (byX * step) / steps,
      from.y + (byY * step) / steps,
    );
  await send("touchEnd", from.x + byX, from.y + byY);
  await session.detach();
}

test("a one-finger drag that starts on the pill orbits the camera, keeps the selection, and the label stays on the marks", async ({
  page,
}) => {
  let target: { id: string; preset: string } | undefined;
  for (const preset of PRESETS)
    for (const id of ["p17", "p22", "p9", "p0"]) {
      if (target) continue;
      try {
        await selectBodyAt(page, KITCHEN_L_DESIGN, id, preset);
      } catch {
        continue;
      }
      const reading = await readLabel(page);
      const marks = await amberBoundsOnCanvas(page);
      if (
        reading.isAttached &&
        reading.isShown &&
        marks.count > MIN_MARK_PIXELS
      )
        target = { id, preset };
    }
  const found = required(target, "a body whose pill and marks are shown");
  const pillBefore = centreOfBox((await readLabel(page)).pill);
  const marksBefore = await amberBoundsOnCanvas(page);
  await dragWithOneFinger(page, pillBefore, -40, 0);
  await page.waitForTimeout(1500);
  expect((await readSelection(page)).selectionId).toBe(found.id);
  const after = await readLabel(page);
  const pillAfter = centreOfBox(after.pill);
  const marksAfter = await amberBoundsOnCanvas(page);
  const pillMoved = Math.hypot(
    pillAfter.x - pillBefore.x,
    pillAfter.y - pillBefore.y,
  );
  const marksMoved = Math.abs(
    (marksAfter.left + marksAfter.right) / 2 -
      (marksBefore.left + marksBefore.right) / 2,
  );
  expect(pillMoved, "the drag orbited the scene").toBeGreaterThan(8);
  expect(marksMoved, "the marks moved with it").toBeGreaterThan(8);
  expect(
    after.hasLine,
    "the control: the line is still drawn after the orbit, so the line comparison ran",
  ).toBe(true);
  expect(marksAfter.count, "the marks are still drawn").toBeGreaterThan(
    MIN_MARK_PIXELS,
  );
  console.info(
    `[measured] after a touch drag from the ${found.id} pill at ${found.preset}: pill moved ${pillMoved.toFixed(1)} px, marks' middle ${marksMoved.toFixed(1)} px, label ${after.isShown ? "shown" : "hidden"}; ${expectLineOnMarks("orbit", after, marksAfter, PHONE_DROP_PX, await pageBoxOf(page.locator("canvas")))}`,
  );
});

// ---------------------------------------------------------------------------------------------------------------
// Mirrored rooms, the U's cutaway, the share view, the canvas's edge.
// ---------------------------------------------------------------------------------------------------------------

const RIGHT_HAND_L = composeKitchen({
  shape: "L",
  widthMm: 3560,
  depthMm: 4250,
  heightMm: 2700,
  cornerDirection: "right",
});

test("in a right-hand L the label stands under the foot of a wall A body and a wall B body", async ({
  page,
}) => {
  await seedAndOpen(page, RIGHT_HAND_L);
  const records = recordsOfDesign(RIGHT_HAND_L);
  let measured = 0;
  for (const wall of ["A", "B"] as const) {
    const candidates = records.filter(
      (record) => record.wall === wall && record.frame.y0 >= 1.4,
    );
    for (const record of candidates.slice(0, 2))
      for (const preset of PRESETS) {
        try {
          await selectAt(page, RIGHT_HAND_L, record, preset);
        } catch {
          continue;
        }
        const outcome = await expectLabelForBody(
          page,
          RIGHT_HAND_L,
          record,
          `right-hand ${record.id} (wall ${wall}) at ${preset}`,
        );
        if (outcome.anchor !== undefined) measured += 1;
      }
  }
  expect(
    measured,
    "the premise: the label was measured in the mirrored room",
  ).toBeGreaterThanOrEqual(4);
});

const U_DESIGN = composeU(U_3000);

test("on a U the label is gone with a cut-away run's selection and stands under the foot elsewhere", async ({
  page,
}) => {
  // The cut-away witness needs the canvas it was found on: 390 x 653. M19 W2b's compact price block (2026-12-13)
  // made the phone canvas 697 tall at 390 x 844, and there the narrower horizontal field leaves no preset whose eye
  // cuts wall B or C. A 390 x 800 viewport gives back the 653 px canvas (ADR 0152: the witness re-found, not dropped).
  await page.setViewportSize({ width: 390, height: 800 });
  await seedAndOpen(page, U_DESIGN);
  const records = recordsOfDesign(U_DESIGN);
  let cutCases = 0;
  let measured = 0;
  for (const wall of ["B", "C"] as const) {
    const record = required(
      records.find(
        (candidate) => candidate.wall === wall && candidate.frame.y0 >= 1.4,
      ),
      `a wall cabinet on wall ${wall}`,
    );
    for (const preset of PRESETS) {
      await clearSelection(page);
      await standFreshlyAt(page, OVERVIEW);
      try {
        await selectByPressingItsFront(page, U_DESIGN, record);
      } catch {
        continue;
      }
      await standFreshlyAt(page, preset);
      await page.waitForTimeout(SETTLE_AFTER_PRESS_MS);
      const cut = cutawayWallsFor(
        await eyeOf(page),
        U_DESIGN.room,
        cabinetDepthMmOf(U_DESIGN),
      );
      const label = await readLabel(page);
      const selectionNow = (await readSelection(page)).selectionId;
      console.info(
        `[measured] U ${record.id} (wall ${wall}) at ${preset}: cut ${cut.join("") || "nothing"}, selection "${selectionNow}", label ${label.isAttached ? `"${label.text}"` : "absent"}`,
      );
      if (cut.includes(wall)) {
        cutCases += 1;
        expect(label.isAttached).toBe(false);
        continue;
      }
      const outcome = await expectLabelForBody(
        page,
        U_DESIGN,
        record,
        `U ${record.id} (wall ${wall}) at ${preset}`,
      );
      if (outcome.anchor !== undefined) measured += 1;
    }
  }
  expect(
    cutCases,
    "the premise: some preset cuts a selected body's wall",
  ).toBeGreaterThan(0);
  expect(measured).toBeGreaterThan(0);
});

test("in a shared link the label and the marks are drawn together", async ({
  page,
  seededDesign,
}) => {
  const sharePath = await issueShareLink(page, seededDesign);
  await openSharedDesign(page, sharePath, { locale: "ro" });
  await expect(page.getByTestId("selection-debug")).toBeAttached();
  await page.waitForTimeout(SCENE_SETTLE_MS);
  const record = await selectBodyAt(page, KITCHEN_L_DESIGN, "p17", WALL_A);
  const marks = (await readMarks(page, KITCHEN_L_DESIGN, record)).filter(
    ({ isVisible }) => isVisible,
  ).length;
  const outcome = await expectLabelForBody(
    page,
    KITCHEN_L_DESIGN,
    record,
    "p17 in the share view",
  );
  console.info(
    `[measured] share view: ${String(marks)} marks, label ${outcome.reading.isAttached ? "attached" : "absent"}`,
  );
  expect(
    outcome.reading.isAttached,
    "the label is drawn wherever the selection is",
  ).toBe(true);
  expect(marks).toBeGreaterThan(0);
});

const WALL_CABINETS = recordsOfDesign(KITCHEN_L_DESIGN)
  .filter((candidate) => candidate.frame.y0 >= 1.4)
  .slice(0, 9);

/** Selecting one body and standing at every preset takes about 20 s on a phone's software renderer: nine bodies fill
 *  one test's budget and three leave room. Every group shows a pill, or its own count below fails. */
const PILL_BODIES_PER_TEST = 3;

const PILL_GROUPS = Array.from(
  { length: Math.ceil(WALL_CABINETS.length / PILL_BODIES_PER_TEST) },
  (_, group) =>
    WALL_CABINETS.slice(
      group * PILL_BODIES_PER_TEST,
      (group + 1) * PILL_BODIES_PER_TEST,
    ),
);

for (const group of PILL_GROUPS) {
  const ids = group.map(({ id }) => id).join(", ");
  test(`a shown pill stands wholly on the canvas, never half cut by its edge (${ids})`, async ({
    page,
  }) => {
    const halved: string[] = [];
    let shownCount = 0;
    for (const record of group) {
      // Selected once and carried through the presets: an L cuts no wall away, so no preset clears the selection.
      try {
        await selectAt(page, KITCHEN_L_DESIGN, record, OVERVIEW);
      } catch {
        continue;
      }
      for (const preset of PRESETS) {
        await standStillAt(page, preset);
        await page.waitForTimeout(SETTLE_AFTER_PRESS_MS);
        expect((await readSelection(page)).selectionId).toBe(record.id);
        const reading = await readLabel(page);
        if (!reading.isAttached || !reading.isShown) continue;
        shownCount += 1;
        const canvas = await pageBoxOf(page.locator("canvas"));
        const outside = Math.max(
          canvas.x - reading.pill.left,
          reading.pill.right - (canvas.x + canvas.width),
          canvas.y - reading.pill.top,
        );
        if (outside > 0.5) {
          halved.push(
            `${record.id} at ${preset}: ${outside.toFixed(1)} px past the canvas`,
          );
          await captureLabelPage(
            page,
            `half-cut-pill-${record.id}-${preset}`.replaceAll(" ", "-"),
          );
        }
      }
    }
    console.info(
      `[measured] ${ids}: ${String(shownCount)} shown pills; clipped: ${halved.join(" | ") || "none"}`,
    );
    expect(shownCount).toBeGreaterThan(0);
    expect(halved).toEqual([]);
    void WALL_B;
    void PILL_TEST_ID;
    void storedDesignOf;
  });
}

test("the label follows the canvas through a narrower and a wider phone window, always on the marks", async ({
  page,
}) => {
  await selectBodyAt(page, KITCHEN_L_DESIGN, "p17", WALL_A);
  const trail: string[] = [];
  for (const size of [
    { width: 360, height: 740 },
    { width: 430, height: 932 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(1500);
    const marks = await amberBoundsOnCanvas(page);
    const reading = await readLabel(page);
    const label = `${String(size.width)} x ${String(size.height)}`;
    expect(reading.isAttached, `${label}: a label under the selection`).toBe(
      true,
    );
    expect(marks.count, `${label}: the marks are drawn`).toBeGreaterThan(
      MIN_MARK_PIXELS,
    );
    trail.push(
      `${expectLineOnMarks(label, reading, marks, PHONE_DROP_PX, await pageBoxOf(page.locator("canvas")))}, ${reading.isShown ? "shown" : "hidden"}`,
    );
    await expectLabelVerdictIsRight(page, label);
  }
  console.info(`[measured] ${trail.join(" | ")}`);
});
