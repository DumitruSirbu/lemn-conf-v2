// The selected cabinet's width label at 1440 x 900, second half: an edit made while the label is up, the pointer on and
// around the pill, the handles beside it, the share view, and the canvas's edges. What the label says and where it
// stands is in `selection-width-label.adversarial.desktop.e2e.spec.ts`; the two are separate files because a CI shard is
// whole files, and together they took longer than a shard's 30 minutes.
import {
  KITCHEN_L_DESIGN,
  type Design,
  type PlacementRecord,
} from "@lemnaria/configurator-domain";
import { expect, test as base, type Page } from "@playwright/test";
import { capturePatch, countChangedPixels } from "./support/pixels";
import {
  countDesignWrites,
  everyHandle,
  extendHandle,
  moveHandle,
  pageBoxOf,
  settledCentreOf,
  widthTag,
  type PagePoint,
} from "./support/canvas-handles";
import {
  pressAndAwaitSave,
  seededKitchenWithout,
} from "./support/cabinet-move-extend";
import { deleteMintedDesigns } from "./support/minted-designs";
import { readSelection, storedRevision } from "./support/panel";
import { projectedCorners } from "./support/selection-marks";
import {
  capture,
  MIN_MARK_PIXELS,
  parkThePointer,
  readMarks,
} from "./support/selection-marks-journey";
import {
  issueShareLink,
  openSharedDesign,
  test,
  type SeededDesign,
} from "./support/seeded-design";
import {
  boxOfSelector,
  amberBoundsOnCanvas,
  expectLineOnMarks,
  captureLabelPage,
  centreOfBox,
  DESKTOP_DROP_PX,
  expectLabelUnder,
  LAYER_TEST_ID,
  PILL_TEST_ID,
  readLabel,
  recordOf,
  storedDesignOf,
  widthTextOf,
} from "./support/selection-width-label";
import {
  expectLabelForBody,
  OVERVIEW,
  PRESETS,
  SCENE_SETTLE_MS,
  selectAt,
  selectBodyAt,
  SETTLE_AFTER_PRESS_MS,
  WALL_A,
  WALL_B,
  openAndSettle,
  recordsOfDesign,
  required,
} from "./support/selection-width-label-journeys";
import { seedDesign } from "./support/u-design";

test.setTimeout(240_000);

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
// Live: a move, an extension, a hover, with no re-selection.
// ---------------------------------------------------------------------------------------------------------------

const GAP_DESIGN = seededKitchenWithout(["p7", "p24"]);

test("a hover on +N keeps the label at the current width while the handle's tag predicts, and the applied extension changes the label with no re-selection", async ({
  page,
}) => {
  const seeded = await seedAndOpen(page, GAP_DESIGN);
  const record = await selectBodyAt(page, GAP_DESIGN, "p6", OVERVIEW);
  const before = await readLabel(page);
  expect(before.text).toBe(widthTextOf("ro", record.widthMm));

  await extendHandle(page, "higher").hover();
  await expect(widthTag(page)).toBeVisible();
  const predicted = Number(
    ((await widthTag(page).textContent()) ?? "").replace(/\D/g, ""),
  );
  expect(predicted, "the handle's tag predicts a wider body").toBeGreaterThan(
    record.widthMm,
  );
  await page.waitForTimeout(400);
  const whileHovered = await readLabel(page);
  expect(
    whileHovered.text,
    "the label keeps the current width under a hover",
  ).toBe(before.text);
  expect(whileHovered.pill, "and stands where it stood").toEqual(before.pill);

  const revision = await storedRevision(page, seeded.id);
  await pressAndAwaitSave(page, seeded, extendHandle(page, "higher"), revision);
  const stored = await storedDesignOf(page, seeded.id);
  const widened = recordOf(stored, "p6");
  expect(
    widened.widthMm,
    "the extension applied the width the tag predicted",
  ).toBe(predicted);
  await expect
    .poll(async () => (await readLabel(page)).text)
    .toBe(widthTextOf("ro", predicted));
  expect((await readSelection(page)).selectionId, "no re-selection").toBe("p6");
  await parkThePointer(page);
  await expectLabelUnder(page, stored, widened.frame, "p6 widened");
  await capture(page, "label-desktop-extended");
});

test("a move shifts the label with the body, at the same width, with no re-selection", async ({
  page,
}) => {
  const seeded = await seedAndOpen(page, GAP_DESIGN);
  const record = await selectBodyAt(page, GAP_DESIGN, "p6", OVERVIEW);
  const before = centreOfBox((await readLabel(page)).pill);
  const revision = await storedRevision(page, seeded.id);

  await pressAndAwaitSave(page, seeded, moveHandle(page, "higher"), revision);
  const stored = await storedDesignOf(page, seeded.id);
  const moved = recordOf(stored, "p6");
  expect(moved.frame.z, "the move changed the record").not.toBe(record.frame.z);
  await parkThePointer(page);
  const anchor = await expectLabelUnder(page, stored, moved.frame, "p6 moved");
  const after = centreOfBox((await readLabel(page)).pill);
  expect(
    Math.hypot(after.x - before.x, after.y - before.y),
    "the pill moved with the body",
  ).toBeGreaterThan(2);
  expect((await readLabel(page)).text).toBe(widthTextOf("ro", record.widthMm));
  expect((await readSelection(page)).selectionId).toBe("p6");
  console.info(
    `[measured] p6 moved: the pill shifted ${Math.hypot(after.x - before.x, after.y - before.y).toFixed(1)} px, now ${anchor.pillCentreOffsetPx.toFixed(2)} px from its mark`,
  );
});

// ---------------------------------------------------------------------------------------------------------------
// Pointer events: a tap on the pill selects what is beneath; a drag from it orbits and follows the camera.
// ---------------------------------------------------------------------------------------------------------------

/** The front of `record` as a quad on the page, corners in drawing order. */
async function frontQuadOf(
  page: Page,
  design: Design,
  record: PlacementRecord,
): Promise<PagePoint[]> {
  const corners = await projectedCorners(page, design, record.frame, 0);
  const at = (a: number, b: number) =>
    required(
      corners.find(({ sign }) => sign[0] === a && sign[1] === b),
      "a corner",
    ).point;
  return [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)];
}

function isInside(point: PagePoint, quad: readonly PagePoint[]): boolean {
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

test("a click on the pill selects the body beneath it, never the pill's own owner", async ({
  page,
}) => {
  const records = recordsOfDesign(KITCHEN_L_DESIGN);
  const tried: string[] = [];
  let tapped = 0;
  for (const id of ["p17", "p18", "p19", "p22", "p23", "p8", "p11"]) {
    const record = required(
      records.find((candidate) => candidate.id === id),
      id,
    );
    await selectAt(page, KITCHEN_L_DESIGN, record, WALL_A);
    const reading = await readLabel(page);
    if (!reading.isAttached || !reading.isShown) {
      tried.push(`${id}: no shown label`);
      continue;
    }
    const centre = centreOfBox(reading.pill);
    const beneath: string[] = [];
    for (const other of records) {
      if (other.id === id) continue;
      if (isInside(centre, await frontQuadOf(page, KITCHEN_L_DESIGN, other)))
        beneath.push(other.id);
    }
    if (beneath.length === 0) {
      tried.push(`${id}: nothing of the kitchen's fronts under the pill`);
      continue;
    }
    expect(
      await page.evaluate(
        ({ x, y }) => document.elementFromPoint(x, y)?.tagName,
        centre,
      ),
      `${id}: the canvas, not the pill, is what the pointer reaches`,
    ).toBe("CANVAS");
    await page.mouse.click(centre.x, centre.y);
    await page.waitForTimeout(SETTLE_AFTER_PRESS_MS);
    const selected = (await readSelection(page)).selectionId;
    tried.push(
      `${id}: pill at ${centre.x.toFixed(0)},${centre.y.toFixed(0)} over ${beneath.join("/")}, selected ${selected}`,
    );
    expect(
      beneath,
      `${id}: a click through the pill selects a body whose front stands there`,
    ).toContain(selected);
    tapped += 1;
    if (tapped === 2) break;
  }
  console.info(`[measured] clicks through the pill: ${tried.join(" | ")}`);
  expect(
    tapped,
    "the premise: a pill over another front was found",
  ).toBeGreaterThan(0);
});

test("pressing on the pill and dragging orbits the camera, keeps the selection, and the label stays on the marks it was under", async ({
  page,
}) => {
  const record = await selectBodyAt(page, KITCHEN_L_DESIGN, "p0", WALL_A);
  const pillBefore = centreOfBox((await readLabel(page)).pill);
  const marksBefore = await amberBoundsOnCanvas(page);

  await page.mouse.move(pillBefore.x, pillBefore.y);
  await page.mouse.down();
  await page.mouse.move(pillBefore.x - 100, pillBefore.y - 10, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(1500);

  expect(
    (await readSelection(page)).selectionId,
    "a drag does not select or deselect",
  ).toBe(record.id);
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
  expect(pillMoved, "the drag orbited, so the pill moved").toBeGreaterThan(20);
  expect(marksMoved, "and the marks moved with the scene").toBeGreaterThan(20);
  expect(
    after.hasLine,
    "the control: the line is still drawn after the orbit, so the line comparison ran",
  ).toBe(true);
  expect(marksAfter.count, "the marks are still drawn").toBeGreaterThan(
    MIN_MARK_PIXELS,
  );
  console.info(
    `[measured] after an orbit from the pill: the pill moved ${pillMoved.toFixed(1)} px, the marks' middle ${marksMoved.toFixed(1)} px; ${expectLineOnMarks("orbit", after, marksAfter, DESKTOP_DROP_PX, await pageBoxOf(page.locator("canvas")))}`,
  );
  await capture(page, "label-desktop-after-orbit");
});

// ---------------------------------------------------------------------------------------------------------------
// Stacking: the pill is under the handles' layer, so a handle is whole and clickable where they meet.
// ---------------------------------------------------------------------------------------------------------------

/** An inscribed square of a 44 px round handle: all of it is the handle's own, none of it the canvas beside the circle. */
const HANDLE_INNER_HALF_PX = 12;

test("a pill laid on top of a handle leaves every pixel inside the handle as it is, and the handle still takes the click", async ({
  page,
}) => {
  await selectBodyAt(page, KITCHEN_L_DESIGN, "p1", OVERVIEW);
  const handle = moveHandle(page, "higher");
  const handleCentre = await settledCentreOf(handle);

  // The control: the pill alone, where it is, is seen by the instrument (its pixels differ with the layer hidden).
  const pillBox = (await readLabel(page)).pill;
  const pillClip = {
    x: Math.floor(pillBox.left),
    y: Math.floor(pillBox.top),
    width: Math.ceil(pillBox.right - pillBox.left),
    height: Math.ceil(pillBox.bottom - pillBox.top),
  };
  const withPill = await capturePatch(page, pillClip);
  await page.addStyleTag({
    content: `[data-testid="${LAYER_TEST_ID}"]{visibility:hidden !important}`,
  });
  const withoutPill = await capturePatch(page, pillClip);
  const seenPixels = await countChangedPixels(page, withPill, withoutPill, 8);
  expect(seenPixels, "the instrument sees the pill").toBeGreaterThan(200);

  // Lay the pill's centre on the handle's centre, over the stylesheet's own placement.
  const layer = await boxOfSelector(page, `[data-testid="${LAYER_TEST_ID}"]`);
  await page.addStyleTag({
    content: `[data-testid="${PILL_TEST_ID}"]{left:${String(handleCentre.x - layer.left)}px !important;top:${String(handleCentre.y - layer.top - DESKTOP_DROP_PX)}px !important}[data-testid="${LAYER_TEST_ID}"]{visibility:visible !important}`,
  });
  const laid = centreOfBox((await readLabel(page)).pill);
  expect(
    Math.hypot(laid.x - handleCentre.x, laid.y - handleCentre.y),
    "the pill is on the handle",
  ).toBeLessThan(2);
  const clip = {
    x: Math.round(handleCentre.x - HANDLE_INNER_HALF_PX),
    y: Math.round(handleCentre.y - HANDLE_INNER_HALF_PX),
    width: 2 * HANDLE_INNER_HALF_PX,
    height: 2 * HANDLE_INNER_HALF_PX,
  };
  await captureLabelPage(page, "stacking-pill-on-handle");
  const handleWithPill = await capturePatch(page, clip);
  await page.addStyleTag({
    content: `[data-testid="${LAYER_TEST_ID}"]{visibility:hidden !important}`,
  });
  const handleAlone = await capturePatch(page, clip);
  const changed = await countChangedPixels(
    page,
    handleWithPill,
    handleAlone,
    8,
  );
  console.info(
    `[measured] the handle's inner ${String(clip.width)} x ${String(clip.height)} px differs ${String(changed)} px with a pill laid on it`,
  );
  expect(changed, "the pill never draws over a handle").toBe(0);

  await page.addStyleTag({
    content: `[data-testid="${LAYER_TEST_ID}"]{visibility:visible !important}`,
  });
  const writes = countDesignWrites(page);
  await handle.click();
  await page.waitForTimeout(1500);
  expect(
    writes.count(),
    "a click on the handle under the pill moves the cabinet",
  ).toBeGreaterThan(0);
  writes.stop();
});

/** The corner body is structural: the panel offers it no *Extinde*, so with its neighbour taken away there is still no +N
 *  beside it. The listed graze needs a +N there, so it cannot be reached in the product; the stacking it would test is
 *  proved by laying a pill on a handle in the test above. */
const GRAZE_DESIGN = seededKitchenWithout(["p0"]);

test("the corner body offers no +N from Perete B even with its neighbour taken away, so the pinned graze cannot be reached", async ({
  page,
}) => {
  await seedAndOpen(page, GRAZE_DESIGN);
  const record = await selectBodyAt(page, GRAZE_DESIGN, "p25", WALL_B);
  const reading = await readLabel(page);
  const offered = await extendHandle(page, "higher").count();
  console.info(
    `[measured] p25 at ${WALL_B} with p0 gone: ${String(offered)} +N handles on its higher side, label ${reading.isAttached ? `"${reading.text}" ${reading.isShown ? "shown" : "hidden"}` : "absent"}, ${String(await everyHandle(page).count())} handles in all`,
  );
  await captureLabelPage(page, "graze-p25-wall-b");
  expect(reading.text).toBe(widthTextOf("ro", record.widthMm));
  expect(
    offered,
    "no +N beside the corner body: the pinned graze is a sweep's invention, not a state the product draws",
  ).toBe(0);
});

// ---------------------------------------------------------------------------------------------------------------
// The share view: the marks and the label stand together.
// ---------------------------------------------------------------------------------------------------------------

test("in a shared link the label and the marks are drawn together, and the handles are not", async ({
  page,
  seededDesign,
}) => {
  const sharePath = await issueShareLink(page, seededDesign);
  await openSharedDesign(page, sharePath, { locale: "ro" });
  await expect(page.getByTestId("selection-debug")).toBeAttached();
  await page.waitForTimeout(SCENE_SETTLE_MS);

  const record = await selectBodyAt(page, KITCHEN_L_DESIGN, "p1", OVERVIEW);
  expect(
    await everyHandle(page).count(),
    "the share view draws no handle",
  ).toBe(0);
  const marks = (await readMarks(page, KITCHEN_L_DESIGN, record)).filter(
    ({ isVisible }) => isVisible,
  ).length;
  expect(marks, "the marks are drawn in the share view").toBeGreaterThan(0);
  const outcome = await expectLabelForBody(
    page,
    KITCHEN_L_DESIGN,
    record,
    "p1 in the share view",
  );
  expect(outcome.reading.isAttached).toBe(true);
  await capture(page, "label-desktop-share-view");
});

// ---------------------------------------------------------------------------------------------------------------
// Where the label meets the canvas's edge and the rail.
// ---------------------------------------------------------------------------------------------------------------

// One test per camera preset, eight picks each: the three presets in one test sat at about 90 % of the 240 s budget on
// a free machine and past it under load (M19 W1b QA timing), so the split keeps each under the same per-test timeout.
for (const preset of PRESETS) {
  test(`a pill is never half drawn at "${preset}": where the canvas or the rail would clip it, it is whole or it is not shown`, async ({
    page,
  }) => {
    const records = recordsOfDesign(KITCHEN_L_DESIGN);
    const halved: string[] = [];
    let shownCount = 0;
    for (const record of records
      .filter((candidate) => candidate.frame.y0 === 0)
      .slice(0, 8)) {
      try {
        await selectAt(page, KITCHEN_L_DESIGN, record, preset);
      } catch {
        continue;
      }
      const reading = await readLabel(page);
      if (!reading.isAttached || !reading.isShown) continue;
      shownCount += 1;
      const canvas = await pageBoxOf(page.locator("canvas"));
      const outside = Math.max(
        canvas.x - reading.pill.left,
        reading.pill.right - (canvas.x + canvas.width),
        canvas.y - reading.pill.top,
        reading.pill.bottom - (canvas.y + canvas.height),
      );
      if (outside > 0.5)
        halved.push(
          `${record.id} at ${preset}: pill ${outside.toFixed(1)} px past the canvas`,
        );
    }
    console.info(
      `[measured] ${preset}: ${String(shownCount)} shown pills; clipped: ${halved.join(" | ") || "none"}`,
    );
    expect(shownCount).toBeGreaterThan(0);
    expect(halved, "a shown pill stands wholly on the canvas").toEqual([]);
  });
}
