// Adversarial QA of what the corner marks share the canvas with, at 1440 x 900 with a pointer: a selected opening (a line
// along every edge, no marks), the hover preview drawn over a selected body's marks, and the cutaway of a U (a body whose
// wall is cut away shows no marks). The invariant (M16 plan §3.2): four amber corner marks only; a selected void is dashed
// amber in its own rhythm.
import {
  cabinetDepthMmOf,
  KITCHEN_L_DESIGN,
  type Design,
  type PlacementRecord,
  type VoidRecord,
} from "@lemnaria/configurator-domain";
import { cutawayWallsFor } from "@lemnaria/three-adapter";
import { expect, test as base, type Page } from "@playwright/test";

import { ro } from "../support/romanian-content.e2e";
import {
  moveHandle,
  pageBoxOf,
  pagePointOfWorld,
  settledCentreOf,
  type PagePoint,
  standFreshlyAt,
  standStillAt,
} from "./support/canvas-handles";
import { deleteMintedDesigns } from "./support/minted-designs";
import { readSelection, waitForFirstSave } from "./support/panel";
import {
  CORNERS_PER_FRONT,
  MAX_UNCHANGED_PIXELS,
  captureSceneAndCorners,
  cornerWindowsOf,
  pixelsChangedOutsideTheCorners,
} from "./support/selection-corners";
import {
  amberAround,
  amberStatsIn,
  changedPointsIn,
  distanceToSegmentsPx,
  frontPointWorld,
  frontRectangleInside,
  markCornersOf,
  projectedBoxEdges,
  type PageSegment,
} from "./support/selection-marks";
import {
  capture,
  describeMarks,
  MARK_VERTEX_TOLERANCE_PX,
  MIN_MARK_PIXELS,
  parkThePointer,
  readMarks,
  selectByPressingItsFront,
} from "./support/selection-marks-journey";
import {
  CAPTURE_NOISE_FLOOR,
  captureCanvasOnly,
  captureCanvasOnlyEach,
  type CapturedPatch,
  type PixelRect,
} from "./support/pixels";
import { rectsOverlap } from "./support/corner-window";
import { eyeOf } from "./support/u-cutaway-scene";
import {
  openSeededDesign,
  test,
  type SeededDesign,
} from "./support/seeded-design";
import {
  composeU,
  idsOnWall,
  recordsByPlacementId,
  seedDesign,
  U_3000,
  voidsOf,
} from "./support/u-design";

const OVERVIEW = ro.configure.cameraPresets.overview;
const WALL_B = ro.configure.cameraPresets.wallB;
const SCENE_SETTLE_MS = 2500;
const SETTLE_AFTER_PRESS_MS = 1400;
const MIDPOINT_HALF_PX = 10;
/** A 3 px dash, its antialiased fringe and the rounding of a projected corner: a pixel the dashes changed stands this near
 *  a projected edge of the slot's box. */
const DASH_REACH_PX = 8;
/** A preview paints a dotted box along every edge, so far more than a stray pixel. */
const MIN_PREVIEW_PIXELS = 500;

test.setTimeout(240_000);

const EDGE_MIDPOINTS: readonly { along: number; up: number }[] = [
  { along: 0, up: 1 },
  { along: 0, up: -1 },
  { along: 1, up: 0 },
  { along: -1, up: 0 },
];

function boundsOf(points: readonly PagePoint[], padPx: number): PixelRect {
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  const left = Math.min(...xs) - padPx;
  const top = Math.min(...ys) - padPx;
  return {
    x: left,
    y: top,
    width: Math.max(...xs) + padPx - left,
    height: Math.max(...ys) + padPx - top,
  };
}

function required<Value>(value: Value | null | undefined, what: string): Value {
  if (value === null || value === undefined)
    throw new Error(`expected ${what}`);
  return value;
}

test.beforeEach(async ({ page, seededDesign }) => {
  await openSeededDesign(page, seededDesign);
  await page.waitForTimeout(SCENE_SETTLE_MS);
});

async function amberAtTheEdgeMidpoints(
  page: Page,
  design: Design,
  frame: Parameters<typeof frontPointWorld>[1],
): Promise<number[]> {
  const canvas = await pageBoxOf(page.locator("canvas"));
  const counts: number[] = [];
  for (const fractions of EDGE_MIDPOINTS) {
    const point = await pagePointOfWorld(
      page,
      frontPointWorld(design, frame, fractions, 0),
    );
    counts.push(
      (await amberAround(page, point, MIDPOINT_HALF_PX, canvas)).count,
    );
  }
  return counts;
}

test("a selected opening is amber along every edge, and a selected body is amber at its corners only", async ({
  page,
  seededDesign,
}) => {
  const records = recordsByPlacementId(
    KITCHEN_L_DESIGN,
    cabinetDepthMmOf(KITCHEN_L_DESIGN),
  );
  await standStillAt(page, OVERVIEW);
  await selectByPressingItsFront(
    page,
    KITCHEN_L_DESIGN,
    required(records.get("p7"), "p7"),
  );
  await page.getByTestId("panel-remove").click();
  await waitForFirstSave(page, seededDesign);
  const vacated = await readSelection(page);
  expect(vacated.selectionKind).toBe("void");
  const stored = await page.evaluate(async (id) => {
    const loaded = await fetch(`/api/designs/${id}`);
    return ((await loaded.json()) as { design: unknown }).design;
  }, seededDesign.id);
  const afterTheDelete = stored as Design;
  const opening = required(
    voidsOf(afterTheDelete, cabinetDepthMmOf(afterTheDelete)).find(
      (candidate) => candidate.id === vacated.selectionId,
    ),
    "the void the delete left",
  );

  await standFreshlyAt(page, OVERVIEW);
  await parkThePointer(page);
  await page.waitForTimeout(SETTLE_AFTER_PRESS_MS);
  await capture(page, "void-selected-overview");
  const alongTheVoid = await amberAtTheEdgeMidpoints(
    page,
    afterTheDelete,
    opening,
  );

  const afterRecords = recordsByPlacementId(
    afterTheDelete,
    cabinetDepthMmOf(afterTheDelete),
  );
  await selectByPressingItsFront(
    page,
    afterTheDelete,
    required(afterRecords.get("p1"), "p1"),
  );
  await standFreshlyAt(page, OVERVIEW);
  await parkThePointer(page);
  await page.waitForTimeout(SETTLE_AFTER_PRESS_MS);
  const alongTheBody = await amberAtTheEdgeMidpoints(
    page,
    afterTheDelete,
    required(afterRecords.get("p1"), "p1").frame,
  );

  console.info(
    `[measured] amber at the four edge midpoints (top/bottom/higher/lower): the opening ${alongTheVoid.join("/")}, a selected body ${alongTheBody.join("/")}`,
  );

  for (const [index, count] of alongTheVoid.entries())
    expect(
      count,
      `the opening's edge midpoint ${String(index)}`,
    ).toBeGreaterThanOrEqual(MIN_MARK_PIXELS);
  for (const [index, count] of alongTheBody.entries())
    expect(
      count,
      `a body's edge midpoint ${String(index)}`,
    ).toBeLessThanOrEqual(2);
});

// The open slot stands 120 mm proud of the pantry beside it, so from the overview its front-plane dashes lie in front of
// the pantry's face and are drawn over it. What a selected void must not do is show a dash through a body that stands
// in front of it: the dashes are depth-tested.
interface FridgeSlotScene {
  readonly design: Design;
  readonly slot: VoidRecord;
  readonly pantry: PlacementRecord;
  readonly far: PlacementRecord;
}

interface PantryFaceReading {
  readonly changedPoints: readonly PagePoint[];
  readonly slotEdges: readonly PageSegment[];
}

/** Takes the fridge column's slot out, leaving the void it selects, and reads the design the save stored. */
async function vacateTheFridgeSlot(
  page: Page,
  seededDesign: SeededDesign,
): Promise<FridgeSlotScene> {
  const records = recordsByPlacementId(
    KITCHEN_L_DESIGN,
    cabinetDepthMmOf(KITCHEN_L_DESIGN),
  );
  await standStillAt(page, OVERVIEW);
  await selectByPressingItsFront(
    page,
    KITCHEN_L_DESIGN,
    required(records.get("p7"), "p7"),
  );
  await page.getByTestId("panel-remove").click();
  await waitForFirstSave(page, seededDesign);
  const vacated = await readSelection(page);
  expect(vacated.selectionKind).toBe("void");
  const stored = await page.evaluate(async (id) => {
    const loaded = await fetch(`/api/designs/${id}`);
    return ((await loaded.json()) as { design: unknown }).design;
  }, seededDesign.id);
  const design = stored as Design;
  const depthMm = cabinetDepthMmOf(design);
  const afterRecords = recordsByPlacementId(design, depthMm);
  return {
    design,
    slot: required(
      voidsOf(design, depthMm).find(({ id }) => id === vacated.selectionId),
      "the void the delete left",
    ),
    pantry: required(afterRecords.get("p6"), "p6"),
    far: required(afterRecords.get("p26"), "p26"),
  };
}

/** Where the pantry's face differs between the slot selected and a far body selected, at each camera preset. */
async function readThePantryFaceAtEachPreset(
  page: Page,
  scene: FridgeSlotScene,
  presets: readonly string[],
): Promise<Map<string, PantryFaceReading>> {
  const { design, slot, pantry, far } = scene;
  const whileTheSlotIsSelected = new Map<
    string,
    { face: PixelRect; patch: CapturedPatch; slotEdges: PageSegment[] }
  >();

  for (const preset of presets) {
    await standFreshlyAt(page, preset);
    await parkThePointer(page);
    await page.waitForTimeout(SETTLE_AFTER_PRESS_MS);
    const face = await frontRectangleInside(page, design, pantry.frame, 3);
    const reach = boundsOf(
      (await markCornersOf(page, design, far.frame)).map(({ point }) => point),
      12,
    );
    expect(
      rectsOverlap(reach, face),
      `${preset}: the far body's marks clear of the pantry's face`,
    ).toBe(false);
    const [patch] = await captureCanvasOnlyEach(page, [face]);
    whileTheSlotIsSelected.set(preset, {
      face,
      patch: required(patch, "a capture"),
      slotEdges: await projectedBoxEdges(page, design, slot),
    });
    await capture(page, `void-selected-${preset}`.replaceAll(" ", "-"));
  }

  await standFreshlyAt(page, OVERVIEW);
  await selectByPressingItsFront(page, design, far);
  const readings = new Map<string, PantryFaceReading>();
  for (const preset of presets) {
    await standFreshlyAt(page, preset);
    await parkThePointer(page);
    await page.waitForTimeout(SETTLE_AFTER_PRESS_MS);
    const before = required(
      whileTheSlotIsSelected.get(preset),
      "the slot's capture",
    );
    const [other] = await captureCanvasOnlyEach(page, [before.face]);
    readings.set(preset, {
      changedPoints: await changedPointsIn(
        page,
        before.patch,
        required(other, "a capture"),
        CAPTURE_NOISE_FLOOR,
      ),
      slotEdges: before.slotEdges,
    });
  }
  return readings;
}

/** Draws every instanced draw call without a depth test, which is the dashes as they would look if their material
 *  stopped testing depth. That it reaches them is what the control below asserts; nothing here assumes the scene has
 *  no other instanced geometry. */
async function drawInstancedLinesWithoutADepthTest(page: Page): Promise<void> {
  await page.evaluate(() => {
    const prototype = WebGL2RenderingContext.prototype;
    // eslint-disable-next-line @typescript-eslint/unbound-method -- kept to be called on the context the wrapper receives.
    const drawDepthTested = prototype.drawElementsInstanced;
    prototype.drawElementsInstanced = function (
      this: WebGL2RenderingContext,
      ...args: Parameters<typeof drawDepthTested>
    ) {
      const wasTesting = this.isEnabled(this.DEPTH_TEST);
      this.disable(this.DEPTH_TEST);
      drawDepthTested.apply(this, args);
      if (wasTesting) this.enable(this.DEPTH_TEST);
    };
  });
}

function changedPixelsOf(reading: PantryFaceReading | undefined): number {
  return required(reading, "a reading").changedPoints.length;
}

function changedPixelsOutsideTheSlotsEdges(
  reading: PantryFaceReading | undefined,
): number {
  const { changedPoints, slotEdges } = required(reading, "a reading");
  return changedPoints.filter(
    (point) => distanceToSegmentsPx(point, slotEdges) > DASH_REACH_PX,
  ).length;
}

test("with the fridge column's open slot selected, the pantry beside it shows no dash that is not on the slot's own box", async ({
  page,
  seededDesign,
}) => {
  const scene = await vacateTheFridgeSlot(page, seededDesign);

  const readings = await readThePantryFaceAtEachPreset(page, scene, [
    OVERVIEW,
    WALL_B,
  ]);

  console.info(
    `[measured] the pantry's face, inset 3 px, changed by the open slot's dashes: ${[
      ...readings,
    ]
      .map(
        ([preset, reading]) =>
          `${preset}: ${String(changedPixelsOf(reading))} (${String(changedPixelsOutsideTheSlotsEdges(reading))} beyond ${String(DASH_REACH_PX)} px of the slot's box)`,
      )
      .join(" ; ")}`,
  );
  expect(
    changedPixelsOf(readings.get(WALL_B)),
    `${WALL_B}: head-on the slot's dashes stay off the pantry's face`,
  ).toBeLessThanOrEqual(MAX_UNCHANGED_PIXELS);
  expect(
    changedPixelsOutsideTheSlotsEdges(readings.get(OVERVIEW)),
    `${OVERVIEW}: what changes on the pantry's face is the slot's own box edges, 120 mm in front of it`,
  ).toBeLessThanOrEqual(MAX_UNCHANGED_PIXELS);
});

// Head-on only: the overview's reading counts pixels beyond the slot's own box edges, and depth-blind dashes land on
// those edges there (measured: 278 pixels changed on the pantry's face, none beyond `DASH_REACH_PX`), so only
// `WALL_B`'s reading can tell the sabotage from the real thing.
test("the pantry-face reading at Perete B sees the open slot's dashes when they are drawn without a depth test", async ({
  page,
  seededDesign,
}) => {
  const scene = await vacateTheFridgeSlot(page, seededDesign);
  await drawInstancedLinesWithoutADepthTest(page);

  const readings = await readThePantryFaceAtEachPreset(page, scene, [WALL_B]);

  console.info(
    `[measured] the pantry's face, inset 3 px, changed by depth-blind dashes: ${WALL_B}: ${String(changedPixelsOf(readings.get(WALL_B)))}`,
  );
  expect(
    changedPixelsOf(readings.get(WALL_B)),
    `${WALL_B}: dashes that ignore the pantry in front of them show on its face`,
  ).toBeGreaterThan(MAX_UNCHANGED_PIXELS);
});

test("the dotted preview of a hovered handle is drawn while the four marks stay on the canvas", async ({
  page,
}) => {
  const records = recordsByPlacementId(
    KITCHEN_L_DESIGN,
    cabinetDepthMmOf(KITCHEN_L_DESIGN),
  );
  const middle = required(records.get("p1"), "p1");
  await standStillAt(page, OVERVIEW);
  await selectByPressingItsFront(page, KITCHEN_L_DESIGN, middle);
  await standFreshlyAt(page, OVERVIEW);
  await parkThePointer(page);
  await page.waitForTimeout(SETTLE_AFTER_PRESS_MS);
  const windows = await cornerWindowsOf(page, KITCHEN_L_DESIGN, middle);
  const quiet = await captureSceneAndCorners(page, windows);
  const marksBefore = await readMarks(page, KITCHEN_L_DESIGN, middle);

  const handle = await settledCentreOf(moveHandle(page, "higher"));
  await page.mouse.move(handle.x, handle.y);
  await page.waitForTimeout(800);
  const hovered = await captureSceneAndCorners(page, windows);
  const marksWhileHovered = await readMarks(page, KITCHEN_L_DESIGN, middle);
  const painted = await pixelsChangedOutsideTheCorners(page, quiet, hovered);
  console.info(describeMarks("p1, quiet", marksBefore));
  console.info(describeMarks("p1, a handle hovered", marksWhileHovered));
  console.info(
    `[measured] the preview moved ${String(painted)} pixels outside the corner windows`,
  );

  expect(painted, "the preview is drawn").toBeGreaterThanOrEqual(
    MIN_PREVIEW_PIXELS,
  );
  expect(marksWhileHovered.filter(({ isOnCanvas }) => isOnCanvas)).toHaveLength(
    CORNERS_PER_FRONT,
  );
  for (const reading of marksWhileHovered) {
    expect(
      reading.amberPixels,
      `mark ${String(reading.sign)} under a hovered handle`,
    ).toBeGreaterThanOrEqual(MIN_MARK_PIXELS);
    expect(reading.nearestPx).toBeLessThanOrEqual(MARK_VERTEX_TOLERANCE_PX);
  }
});

// ---------------------------------------------------------------------------------------------------------------
// A U's cutaway: a body whose wall is cut away loses its selection and shows no marks anywhere on the canvas.
// ---------------------------------------------------------------------------------------------------------------

const U_DESIGN = composeU(U_3000);
const PRESETS = [
  ro.configure.cameraPresets.overview,
  ro.configure.cameraPresets.wallA,
  ro.configure.cameraPresets.wallB,
];
const mintedIds: string[] = [];

base.afterAll(async () => {
  await deleteMintedDesigns(mintedIds);
});

test("in a U, going to a preset that cuts the selected body's wall leaves no mark on the canvas", async ({
  page,
}) => {
  const seeded = await seedDesign(page, U_DESIGN);
  mintedIds.push(seeded.id);
  await openSeededDesign(page, seeded);
  await page.waitForTimeout(SCENE_SETTLE_MS);
  const records = recordsByPlacementId(U_DESIGN, cabinetDepthMmOf(U_DESIGN));
  let cutCasesSeen = 0;

  for (const wall of ["B", "C"] as const) {
    const id = required(
      idsOnWall(records, wall).find(
        (candidate) => (records.get(candidate)?.frame.y0 ?? 1) === 0,
      ),
      `a base on wall ${wall}`,
    );
    const record = required(records.get(id), id);
    let shownAtTheOverview = 0;
    for (const preset of PRESETS) {
      // One selection is carried through the presets until a cut clears it.
      if ((await readSelection(page)).selectionId !== id) {
        await standFreshlyAt(page, OVERVIEW);
        await selectByPressingItsFront(page, U_DESIGN, record);
        await parkThePointer(page);
        await standFreshlyAt(page, OVERVIEW);
        shownAtTheOverview = (await readMarks(page, U_DESIGN, record)).filter(
          ({ isVisible }) => isVisible,
        ).length;
      }
      await standStillAt(page, preset);
      const cut = cutawayWallsFor(
        await eyeOf(page),
        U_DESIGN.room,
        cabinetDepthMmOf(U_DESIGN),
      );
      await page.waitForTimeout(SETTLE_AFTER_PRESS_MS);
      const canvas = await pageBoxOf(page.locator("canvas"));
      const amberAnywhere = (
        await amberStatsIn(page, await captureCanvasOnly(page, canvas), {
          x: canvas.x,
          y: canvas.y,
        })
      ).count;
      const selectionNow = (await readSelection(page)).selectionId;
      console.info(
        `[measured] U, ${id} (wall ${wall}) at "${preset}": cut ${cut.join("") || "nothing"}, ${String(shownAtTheOverview)} marks at the overview, selection "${selectionNow}", ${String(amberAnywhere)} amber pixels on the canvas`,
      );

      expect(
        shownAtTheOverview,
        `${id} shows its marks at the overview`,
      ).toBeGreaterThan(0);
      if (cut.includes(wall)) {
        cutCasesSeen += 1;
        expect(selectionNow, "a hidden body is not an editable one").toBe("");
        expect(amberAnywhere, "no mark of a cut-away body").toBeLessThanOrEqual(
          MIN_MARK_PIXELS,
        );
      }
    }
  }
  expect(
    cutCasesSeen,
    "the premise: some preset cuts a selected body's wall",
  ).toBeGreaterThan(0);
});
