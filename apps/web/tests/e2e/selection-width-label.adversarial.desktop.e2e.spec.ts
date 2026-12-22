// Adversarial QA of the selected cabinet's width label at 1440 x 900 with a pointer: a pill on a dimension line under the
// foot of the selected front, drawn exactly when the selection's marks are, reading the body's width in the panel's own
// words, following the record and the camera, taking no pointer event, and standing under the canvas handles.
//
// Every position is derived from the document's frame and the camera the scene published, never read back from the
// label's own code. The label's drop below the foot is the stylesheet's own 32 px (the mockup draws 26).
import {
  cabinetDepthMmOf,
  KITCHEN_L_DESIGN,
  toMillimetres,
  type Design,
} from "@lemnaria/configurator-domain";
import { cutawayWallsFor } from "@lemnaria/three-adapter";
import { expect, test as base, type Page } from "@playwright/test";
import {
  pageBoxOf,
  standFreshlyAt,
  standStillAt,
} from "./support/canvas-handles";
import { deleteMintedDesigns } from "./support/minted-designs";
import { readSelection, waitForFirstSave } from "./support/panel";
import {
  capture,
  MIN_MARK_PIXELS,
  isPhone,
  parkThePointer,
  selectByPressingItsFront,
} from "./support/selection-marks-journey";
import {
  openSeededDesign,
  test,
  type SeededDesign,
} from "./support/seeded-design";
import {
  amberBoundsOnCanvas,
  expectLineOnMarks,
  captureLabelPage,
  centreOfBox,
  DESKTOP_DROP_PX,
  PHONE_DROP_PX,
  coveringThePill,
  expectLabelUnder,
  LAYER_TEST_ID,
  LINE_TEST_ID,
  PILL_TEST_ID,
  readLabel,
  readChrome,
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
  WALL_A,
  WALL_B,
  openAndSettle,
  recordsOfDesign,
  required,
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

/** The bodies of the seeded L the label is read under: a base, a tall pantry, a fridge, a narrow corner base (330 mm, so
 *  narrower than its own pill), a wall cabinet and the top row. */
const BODIES = ["p0", "p25", "p26", "p6", "p7", "p9", "p17", "p22"] as const;

const mintedIds: string[] = [];

base.afterAll(async () => {
  await deleteMintedDesigns(mintedIds);
});

async function seedAndOpen(
  page: Page,
  document: Design,
): Promise<SeededDesign> {
  const seeded = await seedDesign(page, document);
  mintedIds.push(seeded.id);
  await openAndSettle(page, seeded);
  return seeded;
}

test.beforeEach(async ({ page, seededDesign }) => {
  await openAndSettle(page, seededDesign);
});

// ---------------------------------------------------------------------------------------------------------------
// Nothing selected, nothing drawn; selected, a label standing under the foot, in every preset; cleared, gone.
// ---------------------------------------------------------------------------------------------------------------

test("with nothing selected there is no label, and a selection brings one that its dismissal takes away", async ({
  page,
}) => {
  await standStillAt(page, OVERVIEW);
  await expect(page.getByTestId(LAYER_TEST_ID)).toHaveCount(0);
  expect((await readLabel(page)).isAttached).toBe(false);

  await selectBodyAt(page, KITCHEN_L_DESIGN, "p1", OVERVIEW);
  await expect(page.getByTestId(PILL_TEST_ID)).toHaveCount(1);
  await expect(page.getByTestId(LAYER_TEST_ID)).toHaveCount(1);

  await clearSelection(page);
  await expect(page.getByTestId(LAYER_TEST_ID)).toHaveCount(0);
  expect((await readSelection(page)).selectionId).toBe("");
});

for (const preset of PRESETS) {
  test(`at "${preset}" every selected body has its width under its foot, with the line and its ticks, and no other chrome over it`, async ({
    page,
  }) => {
    const coverings: string[] = [];
    let shown = 0;
    let withLine = 0;
    for (const id of BODIES) {
      const record = await selectBodyAt(page, KITCHEN_L_DESIGN, id, preset);
      const description = `${id} at ${preset}`;
      const outcome = await expectLabelForBody(
        page,
        KITCHEN_L_DESIGN,
        record,
        description,
      );
      await capture(page, `label-desktop-${preset}-${id}`.replaceAll(" ", "-"));
      if (outcome.anchor === undefined) {
        // The foot is off the canvas: no label, and no mark may claim otherwise.
        continue;
      }
      if (outcome.reading.hasLine) {
        withLine += 1;
        expect(
          outcome.reading.tickDisplays,
          `${description}: two ticks, drawn on the desktop`,
        ).toHaveLength(2);
        for (const display of outcome.reading.tickDisplays)
          expect(display).not.toBe("none");
      } else {
        expect(
          outcome.reading.tickDisplays,
          `${description}: no line, so no tick`,
        ).toEqual([]);
      }
      expect(
        outcome.reading.pointerEvents,
        `${description}: layer, pill and the line, where it is drawn, take no pointer events`,
      ).toEqual(
        outcome.reading.hasLine
          ? ["none", "none", "none"]
          : ["none", "none", ""],
      );
      expect(outcome.reading.ariaHidden).toBe("true");
      expect(
        outcome.reading.pillScrollWidth,
        `${description}: the text fits its pill`,
      ).toBeLessThanOrEqual(outcome.reading.pillClientWidth);
      if (outcome.reading.isShown) {
        shown += 1;
        const covering = (await coveringThePill(page)).filter(
          (testId) => !testId.startsWith("canvas-handle"),
        );
        if (covering.length > 0)
          coverings.push(`${description}: ${covering.join(", ")}`);
      }
      if (outcome.reading.isShown)
        expect(
          outcome.markCount,
          `${description}: a shown label has marks beside it`,
        ).toBeGreaterThanOrEqual(1);
    }
    console.info(
      `[measured] chrome over a shown pill at "${preset}": ${coverings.join(" | ") || "none"}`,
    );
    console.info(
      `[measured] ${String(shown)} of ${String(BODIES.length)} labels shown at "${preset}"`,
    );
    expect(
      shown,
      "the control: a label that is hidden everywhere would pass every rule above",
    ).toBeGreaterThan(0);
    console.info(
      `[measured] ${String(withLine)} labels draw a line at "${preset}"`,
    );
    expect(
      withLine,
      "the control: a line that is never drawn would pass every rule above",
    ).toBeGreaterThan(0);
    expect(coverings, "no page chrome stands over a shown pill").toEqual([]);
  });
}

test("a line is drawn only where it runs past its pill: a narrow body's pill stands alone, a wide body's has its line and ticks", async ({
  page,
}) => {
  const trail: string[] = [];
  let aloneCases = 0;
  let lineCases = 0;
  for (const [id, preset] of [
    ["p26", WALL_B],
    ["p26", OVERVIEW],
    ["p0", OVERVIEW],
    ["p25", OVERVIEW],
  ] as const) {
    const record = await selectBodyAt(page, KITCHEN_L_DESIGN, id, preset);
    const reading = await readLabel(page);
    expect(reading.text).toBe(widthTextOf("ro", record.widthMm));
    const anchor = await expectLabelUnder(
      page,
      KITCHEN_L_DESIGN,
      record.frame,
      `${id} at ${preset}`,
    );
    const lineElements = await page.getByTestId(LINE_TEST_ID).count();
    expect(
      lineElements,
      "the line is in the DOM exactly when it is drawn",
    ).toBe(anchor.hasLine ? 1 : 0);
    trail.push(
      `${id} at ${preset}: foot ${anchor.footLengthPx.toFixed(1)} px, pill ${anchor.pillWidthPx.toFixed(1)} px, ${anchor.hasLine ? "line" : "pill alone"}`,
    );
    if (anchor.hasLine) {
      lineCases += 1;
      expect(reading.tickDisplays).toHaveLength(2);
    } else {
      aloneCases += 1;
      expect(reading.tickDisplays, "no line, no tick").toEqual([]);
    }
  }
  console.info(`[measured] ${trail.join(" | ")}`);
  expect(
    aloneCases,
    "the premise: a body narrower than its pill",
  ).toBeGreaterThan(0);
  expect(
    lineCases,
    "the control: a wide body does draw its line",
  ).toBeGreaterThan(0);
});

// ---------------------------------------------------------------------------------------------------------------
// The canvas changes size with no camera ease: the rail opens, the window resizes, the shell changes at 900 px.
// ---------------------------------------------------------------------------------------------------------------

test("the label follows the canvas when the rail opens and the window resizes, and changes shell at 900 px, always on the marks", async ({
  page,
}) => {
  await standStillAt(page, OVERVIEW);
  await selectByPressingItsFront(
    page,
    KITCHEN_L_DESIGN,
    recordOf(KITCHEN_L_DESIGN, "p1"),
  );
  await parkThePointer(page);
  const trail: string[] = [];
  let windowsWithLine = 0;
  const windows = [
    { label: "rail just opened", size: undefined },
    { label: "1200 x 800", size: { width: 1200, height: 800 } },
    { label: "1440 x 900", size: { width: 1440, height: 900 } },
    { label: "1000 x 700", size: { width: 1000, height: 700 } },
    {
      label: "800 x 900, the sheet's shell",
      size: { width: 800, height: 900 },
    },
    { label: "1440 x 900 again", size: { width: 1440, height: 900 } },
  ];
  for (const { label, size } of windows) {
    if (size) await page.setViewportSize(size);
    await page.waitForTimeout(1500);
    const marks = await amberBoundsOnCanvas(page);
    const reading = await readLabel(page);
    expect(reading.isAttached, `${label}: a label under the selection`).toBe(
      true,
    );
    if (reading.hasLine) windowsWithLine += 1;
    expect(marks.count, `${label}: the marks are drawn`).toBeGreaterThan(
      MIN_MARK_PIXELS,
    );
    trail.push(
      `${expectLineOnMarks(label, reading, marks, isPhone(page) ? PHONE_DROP_PX : DESKTOP_DROP_PX, await pageBoxOf(page.locator("canvas")))}, ${reading.isShown ? "shown" : "hidden"}, ticks ${reading.tickDisplays.join("/")}`,
    );
    await expectLabelVerdictIsRight(page, label);
    await capture(
      page,
      `label-desktop-resize-${label}`.replaceAll(/[ ,']/g, "-"),
    );
  }
  console.info(`[measured] ${trail.join(" | ")}`);
  expect(
    windowsWithLine,
    "the control: some window draws the line, so the line checks above ran",
  ).toBeGreaterThan(0);
});

// ---------------------------------------------------------------------------------------------------------------
// The rule's edges, with the room card moved to where each one is decided: a shared edge, a box with no area, a real meeting.
// ---------------------------------------------------------------------------------------------------------------

/** The overlay the room card stands in, laid by the stylesheet override as a fixed box: `left`/`top`/`width`/`height` in
 *  page pixels. The card resizes with it, which is what tells the label to measure again. */
async function layOverlayAt(
  page: Page,
  box: { left: number; top: number; width: number; height: number },
): Promise<void> {
  await page.addStyleTag({
    content: `[data-over-scene="true"]:has([data-testid="room-card"]){position:fixed !important;left:${String(box.left)}px !important;top:${String(box.top)}px !important;right:auto !important;bottom:auto !important;width:${String(box.width)}px !important;height:${String(box.height)}px !important;min-width:0 !important;min-height:0 !important;overflow:hidden !important;z-index:2 !important}`,
  });
  await page.waitForTimeout(600);
}

/** The next 1/64 px at or above `value`: layout's own grain, so a box laid at it never reaches back into the pill. */
function ceilToLayoutGrain(value: number): number {
  return Math.ceil(value * 64) / 64;
}

test("an overlay that only shares an edge with the pill, or has no area, hides nothing, and one that meets it hides the whole label", async ({
  page,
}) => {
  await selectBodyAt(page, KITCHEN_L_DESIGN, "p17", WALL_A);
  const before = await readLabel(page);
  expect(before.isShown, "the premise: the label is shown").toBe(true);
  const { pill } = before;
  const widthPx = pill.right - pill.left;
  const heightPx = pill.bottom - pill.top;
  const overlayLeft = pill.left - 60;
  const overlayWidth = widthPx + 120;

  // Laid under the pill, from its bottom edge down: an edge laid exactly on it. The line runs at the pill's middle, so
  // it stays clear of a box that starts below the pill.
  await layOverlayAt(page, {
    left: overlayLeft,
    top: ceilToLayoutGrain(pill.bottom),
    width: overlayWidth,
    height: 80,
  });
  const abutting = await expectLabelVerdictIsRight(
    page,
    "overlay sharing the pill's bottom edge",
  );
  expect(abutting.isShown, "a shared edge is shown").toBe(true);

  // Over the whole pill, but a box of no height.
  await layOverlayAt(page, {
    left: overlayLeft,
    top: pill.top,
    width: overlayWidth,
    height: 0,
  });
  const empty = await expectLabelVerdictIsRight(
    page,
    "overlay with no height across the pill",
  );
  expect(empty.isShown, "a box with no area is ignored").toBe(true);

  // Three pixels up into the pill.
  await layOverlayAt(page, {
    left: overlayLeft,
    top: pill.bottom - 3,
    width: overlayWidth,
    height: 80,
  });
  const meeting = await expectLabelVerdictIsRight(
    page,
    "overlay 3 px into the pill",
  );
  expect(meeting.isShown, "a meeting hides the whole label").toBe(false);
  expect(meeting.verdict.clauses.join(" ")).toContain("pill meets");
  expect(heightPx).toBeGreaterThan(3);
  await captureLabelPage(page, "overlay-meets-pill");
});

test("the rail beside the canvas never hides a label, whatever its line does at the canvas's edge", async ({
  page,
}) => {
  const record = await selectBodyAt(page, KITCHEN_L_DESIGN, "p17", WALL_B);
  const reading = await readLabel(page);
  const chrome = await readChrome(page);
  const rail = required(
    chrome.overlays.find(({ name }) => name.startsWith("sheet")),
    "the rail, which carries the sheet attribute",
  );
  console.info(
    `[measured] ${record.id} at ${WALL_B}: line ${reading.line.left.toFixed(0)}..${reading.line.right.toFixed(0)}, canvas right edge ${chrome.layer.right.toFixed(0)}, rail left edge ${rail.box.left.toFixed(0)}`,
  );
  expect(
    reading.line.right,
    "the premise: the line runs past the canvas into the rail",
  ).toBeGreaterThan(rail.box.left);
  expect(
    reading.pill.right,
    "and the pill is wholly in the canvas",
  ).toBeLessThanOrEqual(chrome.layer.right);
  expect(
    reading.isShown,
    "the rail is beside the canvas, so the label is shown",
  ).toBe(true);
});

// ---------------------------------------------------------------------------------------------------------------
// The words: the panel's own format, in each locale; a four-digit width fits.
// ---------------------------------------------------------------------------------------------------------------

test("in Russian the label reads the same millimetres in Russian's own words", async ({
  page,
  seededDesign,
}) => {
  await openSeededDesign(page, seededDesign, { locale: "ru" });
  await page.waitForTimeout(SCENE_SETTLE_MS);
  const record = await selectBodyInRussian(
    page,
    KITCHEN_L_DESIGN,
    "p6",
    "overview",
  );
  const reading = await readLabel(page);
  expect(reading.text).toBe(widthTextOf("ru", record.widthMm));
  expect(reading.text, "not the Romanian unit").not.toBe(
    widthTextOf("ro", record.widthMm),
  );
  await expectLabelUnder(page, KITCHEN_L_DESIGN, record.frame, "p6 in Russian");
  await capture(page, "label-desktop-ru-p6");
});

/** Four digits and more, in the two locales: the catalogue's cabinet rows stop at 800 mm and the widest body of a generated L or U measured is the 900 mm corner
 *  piece, so no document measured reaches one and the figure is written into the pill the way the component writes it. */
const FOUR_DIGIT_WIDTHS_MM = [1000, 1200, 1300, 9999];

test("a four-digit figure, which no body or space of the catalogue reaches, still fits the pill and leaves its centre where it was", async ({
  page,
}) => {
  await selectBodyAt(page, KITCHEN_L_DESIGN, "p1", OVERVIEW);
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
    `[measured] four-digit figures in the desktop pill: ${trail.join(" | ")}`,
  );
  await capture(page, "label-desktop-four-digit-injected");
});

test("an emptied slot is selected and its width is the slot's, standing under the slot", async ({
  page,
  seededDesign,
}) => {
  await selectBodyAt(page, KITCHEN_L_DESIGN, "p7", OVERVIEW);
  await page.getByTestId("panel-remove").click();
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
  await standFreshlyAt(page, OVERVIEW);
  await parkThePointer(page);
  await page.waitForTimeout(SETTLE_AFTER_PRESS_MS);
  const reading = await readLabel(page);
  expect(reading.text).toBe(widthTextOf("ro", toMillimetres(slot.w)));
  await expectLabelUnder(
    page,
    stored,
    { ...slot } as never,
    "the emptied fridge slot",
  );
  await capture(page, "label-desktop-slot");
});

// ---------------------------------------------------------------------------------------------------------------
// Mirrored rooms and the far wall of a U.
// ---------------------------------------------------------------------------------------------------------------

const RIGHT_HAND_L = composeKitchen({
  shape: "L",
  widthMm: 3560,
  depthMm: 4250,
  heightMm: 2700,
  cornerDirection: "right",
});

test("in a right-hand L the label stands under the foot of a wall A body and of a wall B body, at every preset", async ({
  page,
}) => {
  await seedAndOpen(page, RIGHT_HAND_L);
  const records = [...recordsOfDesign(RIGHT_HAND_L)];
  const onA = required(
    records.find((record) => record.wall === "A" && record.frame.y0 === 0),
    "a wall A base",
  );
  const onB = required(
    records.find((record) => record.wall === "B" && record.frame.y0 === 0),
    "a wall B base",
  );
  let measured = 0;
  for (const record of [onA, onB])
    for (const preset of PRESETS) {
      await selectAt(page, RIGHT_HAND_L, record, preset);
      const outcome = await expectLabelForBody(
        page,
        RIGHT_HAND_L,
        record,
        `right-hand ${record.id} (wall ${record.wall}) at ${preset}`,
      );
      if (outcome.anchor !== undefined) measured += 1;
      await capture(
        page,
        `label-desktop-right-${record.wall}-${preset}`.replaceAll(" ", "-"),
      );
    }
  expect(
    measured,
    "the premise: most of the six cases have the foot in view",
  ).toBeGreaterThanOrEqual(4);
});

const U_DESIGN = composeU(U_3000);

test("on a U's wall C and wall B bases the label stands under the foot wherever the wall is not cut away", async ({
  page,
}) => {
  await seedAndOpen(page, U_DESIGN);
  const records = recordsOfDesign(U_DESIGN);
  let present = 0;
  let cutCases = 0;
  for (const wall of ["C", "B"] as const) {
    const record = required(
      records.find(
        (candidate) => candidate.wall === wall && candidate.frame.y0 === 0,
      ),
      `a base on wall ${wall}`,
    );
    for (const preset of PRESETS) {
      await clearSelection(page);
      await standFreshlyAt(page, OVERVIEW);
      await selectByPressingItsFront(page, U_DESIGN, record);
      await parkThePointer(page);
      await standFreshlyAt(page, preset);
      await page.waitForTimeout(SETTLE_AFTER_PRESS_MS);
      const cut = cutawayWallsFor(
        await eyeOf(page),
        U_DESIGN.room,
        cabinetDepthMmOf(U_DESIGN),
      );
      const selectionNow = (await readSelection(page)).selectionId;
      const label = await readLabel(page);
      console.info(
        `[measured] U ${record.id} (wall ${wall}) at ${preset}: cut ${cut.join("") || "nothing"}, selection "${selectionNow}", label ${label.isAttached ? `"${label.text}"` : "absent"}`,
      );
      if (cut.includes(wall)) {
        cutCases += 1;
        expect(selectionNow, "a hidden body is not an editable one").toBe("");
        expect(
          label.isAttached,
          `${record.id} at ${preset}: a cut-away run has no label`,
        ).toBe(false);
        continue;
      }
      expect(selectionNow).toBe(record.id);
      const outcome = await expectLabelForBody(
        page,
        U_DESIGN,
        record,
        `U ${record.id} (wall ${wall}) at ${preset}`,
      );
      if (outcome.reading.isAttached) present += 1;
      await capture(
        page,
        `label-desktop-u-${wall}-${preset}`.replaceAll(" ", "-"),
      );
    }
  }
  expect(present, "the premise: the label was read on the U").toBeGreaterThan(
    0,
  );
  expect(
    cutCases,
    "the premise: some preset cuts a selected body's wall",
  ).toBeGreaterThan(0);
});
