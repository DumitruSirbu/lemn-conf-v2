// Adversarial QA of the selection's corner marks at 390 x 844 with touch, the phone sheet collapsed over the bottom of the
// scene (the invariant, M16 plan §3.2: four amber L's outside the front rectangle of the selected record's frame; nothing
// on the body). The phone does not resize its canvas when a body is selected, so here the selected capture and the
// unselected capture are of one canvas at one camera, and the claim "the body is untouched" is a plain difference.
import {
  cabinetDepthMmOf,
  KITCHEN_L_DESIGN,
  type Design,
  type PlacementRecord,
} from "@lemnaria/configurator-domain";
import { expect, type Page } from "@playwright/test";

import { ro } from "../support/romanian-content.e2e";
import {
  pageBoxOf,
  pagePointOfWorld,
  standFreshlyAt,
  standStillAt,
} from "./support/canvas-handles";
import { readScene } from "./support/mirror-flow";
import { dismissPanel, readSelection, waitForFirstSave } from "./support/panel";
import {
  CAPTURE_NOISE_FLOOR,
  captureCanvasOnlyEach,
  countChangedPixels,
  type CapturedPatch,
  type PixelRect,
} from "./support/pixels";
import {
  MAX_UNCHANGED_PIXELS,
  captureSceneAndCorners,
  cornerWindowsOf,
  pixelsChangedOutsideTheCorners,
} from "./support/selection-corners";
import {
  amberAround,
  frontPointWorld,
  frontRectangleInside,
} from "./support/selection-marks";
import {
  capture,
  describeMarks,
  expectEveryUncoveredMarkIsDrawn,
  expectNoMarkStraddlesTheFront,
  isCanvasAt,
  MIN_MARK_PIXELS,
  parkThePointer,
  pressAt,
  readMarks,
  selectByPressingItsFront,
} from "./support/selection-marks-journey";
import { openSeededDesign, test } from "./support/seeded-design";
import { deleteMintedDesigns } from "./support/minted-designs";
import { composeU, recordsByPlacementId, seedDesign } from "./support/u-design";

const OVERVIEW = ro.configure.cameraPresets.overview;
const WALL_A = ro.configure.cameraPresets.wallA;
const WALL_B = ro.configure.cameraPresets.wallB;

const SCENE_SETTLE_MS = 2500;
const SETTLE_AFTER_PRESS_MS = 1400;
const INSET_PX = 3;

test.setTimeout(240_000);

const RECORDS = recordsByPlacementId(
  KITCHEN_L_DESIGN,
  cabinetDepthMmOf(KITCHEN_L_DESIGN),
);

function required<Value>(value: Value | null | undefined, what: string): Value {
  if (value === null || value === undefined)
    throw new Error(`expected ${what}`);
  return value;
}

function recordOf(id: string): PlacementRecord {
  const found = RECORDS.get(id);
  if (found === undefined) throw new Error(`the seeded kitchen has no ${id}`);
  return found;
}

test.beforeEach(async ({ page, seededDesign }) => {
  await openSeededDesign(page, seededDesign);
  await page.waitForTimeout(SCENE_SETTLE_MS);
});

async function selectAt(
  page: Page,
  record: PlacementRecord,
  preset: string,
): Promise<void> {
  await standStillAt(page, OVERVIEW);
  await selectByPressingItsFront(page, KITCHEN_L_DESIGN, record);
  await standFreshlyAt(page, preset);
  await parkThePointer(page);
  await page.waitForTimeout(SETTLE_AFTER_PRESS_MS);
}

// ---------------------------------------------------------------------------------------------------------------
// Every preset: how many marks are on the canvas and under no sheet, recorded; none on the canvas is a finding.
// ---------------------------------------------------------------------------------------------------------------

const PRESET_BODIES = [
  [OVERVIEW, "p0"],
  [WALL_A, "p0"],
  [WALL_B, "p6"],
] as const;

for (const [preset, id] of PRESET_BODIES) {
  test(`at "${preset}" a selected ${id} puts its marks on the canvas, and the number is recorded`, async ({
    page,
  }) => {
    const record = recordOf(id);
    await selectAt(page, record, preset);

    const readings = await readMarks(page, KITCHEN_L_DESIGN, record);
    console.info(describeMarks(`${id} at ${preset} on the phone`, readings));
    const sheet = await page.getByTestId("editor-panel").boundingBox();
    console.info(
      `[measured] the collapsed sheet's top edge: ${sheet === null ? "none" : sheet.y.toFixed(1)} px; marks beneath it: ` +
        String(
          readings.filter(
            ({ isOnCanvas, isVisible }) => isOnCanvas && !isVisible,
          ).length,
        ),
    );
    const visible = readings.filter(({ isVisible }) => isVisible);
    test.info().annotations.push({
      type: "marks on the canvas",
      description: `${id} at ${preset}: ${String(visible.length)} of 4`,
    });
    await capture(page, `phone-${preset}-${id}`.replaceAll(" ", "-"));

    expectEveryUncoveredMarkIsDrawn(`${id} at ${preset}`, readings);
    if (visible.length === 0) {
      // Nothing of the selection on the canvas is a finding (a customer who cannot see what is selected) only if the body itself is
      // there to be marked: with the whole body beneath the sheet, it is the sheet's cover and not the marks'.
      const centre = await pagePointOfWorld(
        page,
        frontPointWorld(KITCHEN_L_DESIGN, record.frame, { along: 0, up: 0 }, 0),
      );
      expect(
        centre.isOnCanvas && (await isCanvasAt(page, centre)),
        `${id} at ${preset}: no mark on the canvas while the body's own front is in view`,
      ).toBe(false);
    }
    await expectNoMarkStraddlesTheFront(page, KITCHEN_L_DESIGN, record);
  });
}

// ---------------------------------------------------------------------------------------------------------------
// The body untouched: one canvas, one camera, selected against unselected.
// ---------------------------------------------------------------------------------------------------------------

test("selecting a body changes the canvas only inside its four corner windows, and not its front", async ({
  page,
}) => {
  const record = recordOf("p0");
  await standStillAt(page, OVERVIEW);
  const canvasBefore = await pageBoxOf(page.locator("canvas"));
  const cameraBefore = (await readScene(page)).camera;
  await page.waitForTimeout(SETTLE_AFTER_PRESS_MS);

  const windowsBeforeSelecting = await cornerWindowsOf(
    page,
    KITCHEN_L_DESIGN,
    record,
  );
  const unselectedFront = await frontRectangleInside(
    page,
    KITCHEN_L_DESIGN,
    record.frame,
    INSET_PX,
  );
  const unselected = await captureSceneAndCorners(page, windowsBeforeSelecting);
  const [frontUnselected] = await captureCanvasOnlyEach(page, [
    unselectedFront,
  ]);

  await selectByPressingItsFront(page, KITCHEN_L_DESIGN, record);
  await parkThePointer(page);
  await page.waitForTimeout(SETTLE_AFTER_PRESS_MS);
  const canvasAfter = await pageBoxOf(page.locator("canvas"));
  const cameraAfter = (await readScene(page)).camera;
  expect(canvasAfter, "the phone's canvas does not resize").toEqual(
    canvasBefore,
  );
  expect(cameraAfter, "the camera did not move").toEqual(cameraBefore);

  const selected = await captureSceneAndCorners(page, windowsBeforeSelecting);
  const [frontSelected] = await captureCanvasOnlyEach(page, [unselectedFront]);
  const outsideTheCorners = await pixelsChangedOutsideTheCorners(
    page,
    unselected,
    selected,
  );
  const frontChanged = await countChangedPixels(
    page,
    frontUnselected ?? unselected.scene,
    frontSelected ?? selected.scene,
    CAPTURE_NOISE_FLOOR,
  );
  console.info(
    `[measured] selecting p0 on the phone: ${String(outsideTheCorners)} pixels moved outside its four corner windows, ` +
      `${String(frontChanged)} inside its front inset ${String(INSET_PX)} px`,
  );

  expect(frontChanged, "the front rectangle").toBeLessThanOrEqual(
    MAX_UNCHANGED_PIXELS,
  );
  expect(
    outsideTheCorners,
    "the scene outside the four corner windows",
  ).toBeLessThanOrEqual(MAX_UNCHANGED_PIXELS);
});

// ---------------------------------------------------------------------------------------------------------------
// Picking with a touch: a leg drawn over a neighbour does not take the touch.
// ---------------------------------------------------------------------------------------------------------------

test("a touch where a side leg is drawn over a neighbour selects the neighbour", async ({
  page,
}) => {
  const middle = recordOf("p1");
  await selectAt(page, middle, OVERVIEW);
  const canvas = await pageBoxOf(page.locator("canvas"));
  const tried: string[] = [];
  let selected = "";

  for (const dropFromTopM of [0.03, 0.05, 0.015, 0.1, 0.2]) {
    const upFraction =
      (middle.frame.h - dropFromTopM - middle.frame.h / 2) /
      (middle.frame.h / 2 + 0.02);
    const onLeg = await pagePointOfWorld(
      page,
      frontPointWorld(
        KITCHEN_L_DESIGN,
        middle.frame,
        { along: 1, up: upFraction },
        0.02,
      ),
    );
    const isReachable = onLeg.isOnCanvas && (await isCanvasAt(page, onLeg));
    const amber = await amberAround(page, onLeg, 1, canvas);
    tried.push(
      `${onLeg.x.toFixed(0)},${onLeg.y.toFixed(0)} reachable ${String(isReachable)} amber ${String(amber.count)}`,
    );
    if (!isReachable) continue;
    await pressAt(page, onLeg);
    selected = (await readSelection(page)).selectionId;
    break;
  }
  console.info(
    `[measured] touches on p1's right side leg: ${tried.join(" | ")}; selected ${selected}`,
  );

  expect(selected, "a point of the leg the canvas owns was found").not.toBe("");
  expect(selected).toBe("p2");
  await dismissPanel(page);
});

// ---------------------------------------------------------------------------------------------------------------
// The marks' colour is the only amber on a default kitchen: unselected, none of the canvas reads as it.
// ---------------------------------------------------------------------------------------------------------------

test("with nothing selected no corner of any body reads as the marks' colour", async ({
  page,
}) => {
  await standStillAt(page, OVERVIEW);
  const canvas = await pageBoxOf(page.locator("canvas"));
  for (const id of ["p0", "p1", "p2", "p25"]) {
    const record = recordOf(id);
    const windows = await cornerWindowsOf(page, KITCHEN_L_DESIGN, record);
    for (const { corner, name } of windows) {
      const amber = await amberAround(page, corner, 12, canvas);
      expect(
        amber.count,
        `${id} ${name}: amber with nothing selected`,
      ).toBeLessThanOrEqual(MIN_MARK_PIXELS);
    }
  }
});

// ---------------------------------------------------------------------------------------------------------------
// An open slot selected: the dashes are depth-tested and, at the head-on preset, lie beside the pantry rather than over it, so
// the pantry's face must still read as unselected. (From an oblique view the slot, 120 mm proud, is drawn in front of it.)
// ---------------------------------------------------------------------------------------------------------------

test("with the fridge column's open slot selected, the pantry beside it is pixel-identical to the same canvas with nothing selected", async ({
  page,
  seededDesign,
}) => {
  // At the overview on the phone the fridge column stands past the canvas's left edge: wall B's view is where it is in view.
  await standStillAt(page, WALL_B);
  await selectByPressingItsFront(page, KITCHEN_L_DESIGN, recordOf("p7"));
  await page.getByTestId("panel-remove").tap();
  await waitForFirstSave(page, seededDesign);
  expect((await readSelection(page)).selectionKind).toBe("void");
  const stored = await page.evaluate(async (id) => {
    const loaded = await fetch(`/api/designs/${id}`);
    return ((await loaded.json()) as { design: unknown }).design;
  }, seededDesign.id);
  const afterTheDelete = stored as Design;
  const pantry = required(
    recordsByPlacementId(afterTheDelete, cabinetDepthMmOf(afterTheDelete)).get(
      "p6",
    ),
    "p6",
  );
  const presets = [WALL_B];
  const withTheSlot = new Map<
    string,
    { face: PixelRect; patch: CapturedPatch }
  >();

  for (const preset of presets) {
    await standFreshlyAt(page, preset);
    await page.waitForTimeout(SETTLE_AFTER_PRESS_MS);
    const face = await frontRectangleInside(
      page,
      afterTheDelete,
      pantry.frame,
      INSET_PX,
    );
    const [patch] = await captureCanvasOnlyEach(page, [face]);
    withTheSlot.set(preset, { face, patch: required(patch, "a capture") });
    await capture(page, `phone-void-selected-${preset}`.replaceAll(" ", "-"));
  }
  await dismissPanel(page);
  const changed: string[] = [];
  for (const preset of presets) {
    await standStillAt(page, preset);
    await page.waitForTimeout(SETTLE_AFTER_PRESS_MS);
    const before = required(withTheSlot.get(preset), "the slot's capture");
    const [unselected] = await captureCanvasOnlyEach(page, [before.face]);
    changed.push(
      `${preset}: ${String(await countChangedPixels(page, required(unselected, "a capture"), before.patch, CAPTURE_NOISE_FLOOR))}`,
    );
  }
  console.info(
    `[measured] the pantry's face, inset ${String(INSET_PX)} px, with the open slot selected against nothing selected: ${changed.join(" ; ")}`,
  );
  for (const entry of changed)
    expect(Number(entry.split(": ")[1]), entry).toBeLessThanOrEqual(
      MAX_UNCHANGED_PIXELS,
    );
});

// ---------------------------------------------------------------------------------------------------------------
// A big room at the far preset: the offset is millimetres, the line is pixels.
// ---------------------------------------------------------------------------------------------------------------

const BIG_U = composeU({
  widthMm: 6000,
  depthMm: 5000,
  wallCMm: 5000,
  heightMm: 2600,
});
const bigRoomRows: string[] = [];

test.afterAll(async () => {
  await deleteMintedDesigns(bigRoomRows);
});

test("in a 6000 x 5000 x 5000 U at the overview, a mark's centre line still stands outside the front by more than half its line", async ({
  page,
}) => {
  const seeded = await seedDesign(page, BIG_U);
  bigRoomRows.push(seeded.id);
  await openSeededDesign(page, seeded);
  await page.waitForTimeout(SCENE_SETTLE_MS);
  const records = recordsByPlacementId(BIG_U, cabinetDepthMmOf(BIG_U));
  await standStillAt(page, OVERVIEW);
  const inView: PlacementRecord[] = [];
  for (const record of records.values()) {
    if (record.wall !== "A" || record.frame.y0 !== 0) continue;
    const centre = await pagePointOfWorld(
      page,
      frontPointWorld(BIG_U, record.frame, { along: 0, up: 0 }, 0),
    );
    if (centre.isOnCanvas) inView.push(record);
  }
  console.info(
    `[measured] the 6000 mm U's wall A bases whose front is on the phone's overview canvas: ${inView.map(({ id }) => id).join(", ")}`,
  );
  const base = inView[Math.floor(inView.length / 2)];
  if (base === undefined) throw new Error("no base of wall A is in view");
  await selectByPressingItsFront(page, BIG_U, base);
  await parkThePointer(page);
  await page.waitForTimeout(SETTLE_AFTER_PRESS_MS);

  await capture(page, "phone-big-u-overview");
  await expectNoMarkStraddlesTheFront(page, BIG_U, base);
});
