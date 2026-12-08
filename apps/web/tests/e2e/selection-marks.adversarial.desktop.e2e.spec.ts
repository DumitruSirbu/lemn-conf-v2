// Adversarial QA of the selection's corner marks at 1440 x 900 with a pointer. The invariant (M16 plan §3.2): four amber
// L's outside the front rectangle of the selected record's frame, anchored to the frame and not the mesh, depth test
// off, nothing on the body; a selected opening dashed in its own rhythm and unmarked.
//
// Every position is derived from the record's frame and the camera the scene published, never read back from the scene's
// own geometry. Where a selection is counted by colour, the document wears no amber (asserted by the fixture); where a
// front is painted amber the count is a difference between two captures. Every capture holds the canvas alone.
import {
  buildKitchenLBodyCatalog,
  KITCHEN_L_DESIGN,
  cabinetDepthMmOf,
  cornerOf,
  NARROWED_ROOM_OVERFLOWING_DESIGN,
  freeColourFinish,
  paletteFinish,
  type Design,
  type PlacementRecord,
} from "@lemnaria/configurator-domain";
import { SELECTION_HIGHLIGHT_COLOR } from "@lemnaria/three-adapter";
import { expect, type Page } from "@playwright/test";

import { ro } from "../support/romanian-content.e2e";
import {
  pageBoxOf,
  pagePointOfWorld,
  standFreshlyAt,
  standStillAt,
  whatIsAt,
  type PagePoint,
} from "./support/canvas-handles";
import { rectsOverlap } from "./support/corner-window";
import { paintTheStoredKitchen } from "./support/kitchen-paint";
import { deleteMintedDesigns } from "./support/minted-designs";
import { readScene } from "./support/mirror-flow";
import { readSelection, waitForFirstSave } from "./support/panel";
import {
  CAPTURE_NOISE_FLOOR,
  captureCanvasOnly,
  captureCanvasOnlyEach,
  countChangedPixels,
  countPixelsIn,
  toHex,
  toRgb,
  type PixelRect,
} from "./support/pixels";
import {
  AMBER_TOLERANCE,
  amberAround,
  frontPointWorld,
  frontRectangleInside,
  markCornersOf,
  squareAround,
} from "./support/selection-marks";
import {
  capture,
  describeMarks,
  expectEveryUncoveredMarkIsDrawn,
  expectNoMarkStraddlesTheFront,
  isCanvasAt,
  MARK_VERTEX_TOLERANCE_PX,
  MIN_MARK_PIXELS,
  parkThePointer,
  pressAt,
  readMarks,
  selectByPressingItsFront,
} from "./support/selection-marks-journey";
import {
  CORNERS_PER_FRONT,
  MAX_UNCHANGED_PIXELS,
  captureCorners,
  cornerWindowsOf,
  expectEveryCornerPaints,
  expectReferenceClearOfEveryWindow,
  type FrameBox,
} from "./support/selection-corners";
import { openSeededDesign, test } from "./support/seeded-design";
import {
  composeKitchen,
  composeU,
  recordsByPlacementId,
  seedDesign,
  voidsOf,
} from "./support/u-design";
import { segmentCrossesBody, eyeOf } from "./support/u-cutaway-scene";

const OVERVIEW = ro.configure.cameraPresets.overview;
const WALL_A = ro.configure.cameraPresets.wallA;
const WALL_B = ro.configure.cameraPresets.wallB;

const SCENE_SETTLE_MS = 2500;
const SETTLE_AFTER_PRESS_MS = 1400;
const INSET_OF_THE_UNCHANGED_FRONT_PX = 3;
const EDGE_MIDPOINT_HALF_PX = 8;

const mintedIds: string[] = [];

test.afterAll(async () => {
  await deleteMintedDesigns(mintedIds);
});

test.setTimeout(240_000);

async function openAndSettle(
  page: Page,
  design: { id: string; revision: string },
): Promise<void> {
  await openSeededDesign(page, design);
  await page.waitForTimeout(SCENE_SETTLE_MS);
}

async function seedAndOpen(page: Page, document: Design): Promise<void> {
  const seeded = await seedDesign(page, document);
  mintedIds.push(seeded.id);
  await openAndSettle(page, seeded);
}

function frameBoxOf(record: PlacementRecord): FrameBox {
  return { wall: record.wall, frame: record.frame };
}

async function projectedFrontEdgeMidpoints(
  page: Page,
  design: Design,
  record: PlacementRecord,
): Promise<PagePoint[]> {
  const points: PagePoint[] = [];
  for (const fractions of [
    { along: 0, up: 1 },
    { along: 0, up: -1 },
    { along: 1, up: 0 },
    { along: -1, up: 0 },
  ])
    points.push(
      await pagePointOfWorld(
        page,
        frontPointWorld(design, record.frame, fractions, 0),
      ),
    );
  return points;
}

// ---------------------------------------------------------------------------------------------------------------
// The marks stand outside the front, and nothing of the front moves.
// ---------------------------------------------------------------------------------------------------------------

/** The two-door bodies of the seeded L: the sink base `p0` and the wall unit `p11`. Each is differenced against a body
 *  far from it, so the reference's own marks stand in none of the target's rectangles (asserted from the geometry). */
const TWO_DOOR_TARGETS = [
  ["p0", "p6"],
  ["p11", "p6"],
] as const;

for (const [targetId, referenceId] of TWO_DOOR_TARGETS) {
  test(`${targetId} selected: its front rectangle, inset 3 px, is pixel-identical to a capture of another body selected; its corners are not`, async ({
    page,
    seededDesign,
  }) => {
    await openAndSettle(page, seededDesign);
    const design = KITCHEN_L_DESIGN;
    const records = recordsByPlacementId(design, cabinetDepthMmOf(design));
    const target = required(records.get(targetId), targetId);
    const reference = required(records.get(referenceId), referenceId);
    await standStillAt(page, OVERVIEW);
    await selectByPressingItsFront(page, design, target);
    await standFreshlyAt(page, OVERVIEW);
    await parkThePointer(page);
    await page.waitForTimeout(SETTLE_AFTER_PRESS_MS);

    const windows = await cornerWindowsOf(page, design, frameBoxOf(target));
    await expectReferenceClearOfEveryWindow(page, {
      label: `${targetId} against ${referenceId}`,
      design,
      reference: frameBoxOf(reference),
      windows,
    });
    const insets = [0, 1, INSET_OF_THE_UNCHANGED_FRONT_PX];
    const rectangles = await Promise.all(
      insets.map((inset) =>
        frontRectangleInside(page, design, target.frame, inset),
      ),
    );
    const midpoints = await projectedFrontEdgeMidpoints(page, design, target);
    const canvas = await pageBoxOf(page.locator("canvas"));
    const midpointWindows = midpoints.map((point) =>
      required(
        squareAround(point, EDGE_MIDPOINT_HALF_PX, canvas),
        "an edge midpoint on the canvas",
      ),
    );
    const clips = [...rectangles, ...midpointWindows];
    const whileSelected = await captureCanvasOnlyEach(page, clips);
    const cornersWhileSelected = await captureCorners(page, windows);

    // The reference's marks must stand clear of the rectangles being compared, from its own frame.
    const referenceMarks = await markCornersOf(page, design, reference.frame);
    const referenceReach = boundsOf(
      referenceMarks.map(({ point }) => point),
      12,
    );
    for (const clip of clips)
      expect(rectsOverlap(referenceReach, clip), "reference clear").toBe(false);

    await pressAt(
      page,
      await pagePointOfWorld(
        page,
        frontPointWorld(design, reference.frame, { along: 0, up: 0 }, 0),
      ),
    );
    await expect(async () => {
      expect((await readSelection(page)).selectionId).toBe(referenceId);
    }).toPass({ timeout: 5000 });
    await parkThePointer(page);
    await page.waitForTimeout(SETTLE_AFTER_PRESS_MS);
    const whileAnotherSelected = await captureCanvasOnlyEach(page, clips);
    const cornersWhileAnotherSelected = await captureCorners(page, windows);

    const counts: number[] = [];
    for (const [index, patch] of whileSelected.entries())
      counts.push(
        await countChangedPixels(
          page,
          required(whileAnotherSelected[index], "a second capture"),
          patch,
          CAPTURE_NOISE_FLOOR,
        ),
      );
    console.info(
      `[measured] ${targetId} front rectangle changed pixels at inset ${insets.join("/")} px: ` +
        `${counts.slice(0, insets.length).join("/")}; at the four edge midpoints: ${counts.slice(insets.length).join("/")}`,
    );

    expect(
      counts[2],
      `${targetId}: the front rectangle inset ${String(INSET_OF_THE_UNCHANGED_FRONT_PX)} px changed`,
    ).toBeLessThanOrEqual(MAX_UNCHANGED_PIXELS);
    for (const [index, count] of counts.slice(insets.length).entries())
      expect(
        count,
        `${targetId}: an edge midpoint (${String(index)}) changed`,
      ).toBeLessThanOrEqual(MAX_UNCHANGED_PIXELS);
    await expectEveryCornerPaints(page, {
      label: `${targetId} against ${referenceId}`,
      windows,
      whileSelected: cornersWhileSelected,
      whileAnotherIsSelected: cornersWhileAnotherSelected,
      minimumWindows: CORNERS_PER_FRONT,
    });
  });
}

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

// ---------------------------------------------------------------------------------------------------------------
// The body, not the mesh: the sink base's marks stand at the carcass top, not at its tap.
// ---------------------------------------------------------------------------------------------------------------

test("the sink base's top marks stand at the carcass top and none of the selection rises to the tap", async ({
  page,
  seededDesign,
}) => {
  await openAndSettle(page, seededDesign);
  const design = KITCHEN_L_DESIGN;
  const sink = required(
    recordsByPlacementId(design, cabinetDepthMmOf(design)).get("p0"),
    "p0",
  );
  await standStillAt(page, OVERVIEW);
  await selectByPressingItsFront(page, design, sink);
  await standFreshlyAt(page, OVERVIEW);
  await parkThePointer(page);

  const readings = await readMarks(page, design, sink);
  console.info(describeMarks("the sink base at the overview", readings));
  await capture(page, "sink-base-overview");
  const scene = await readScene(page);
  const mounted = required(
    scene.bodies.find((body) => body.placementId === "p0"),
    "the mounted sink",
  );
  const carcassTop = sink.frame.y0 + sink.frame.h;
  const canvas = await pageBoxOf(page.locator("canvas"));
  for (const reading of readings.filter(({ sign }) => sign[1] === 1)) {
    expect(reading.amberPixels, "a top mark is drawn").toBeGreaterThanOrEqual(
      MIN_MARK_PIXELS,
    );
    expect(reading.nearestPx).toBeLessThanOrEqual(MARK_VERTEX_TOLERANCE_PX);
    // The same column of the picture, at the height the mounted body (its tap) reaches: nothing of the selection there.
    const atTheTap = await pagePointOfWorld(page, [
      sink.frame.x + reading.sign[0] * (sink.frame.w / 2 + 0.02),
      mounted.max[1],
      sink.frame.z + sink.frame.d / 2,
    ]);
    const separation = reading.vertex.y - atTheTap.y;
    console.info(
      `[measured] the sink's tap reaches ${(mounted.max[1] - carcassTop).toFixed(3)} m over the carcass top: ${separation.toFixed(1)} px above the top mark`,
    );
    expect(
      separation,
      "the tap stands visibly above the marks, or this proves nothing",
    ).toBeGreaterThan(2 * 6);
    const aboveTheMark = await amberAround(page, atTheTap, 5, canvas);
    expect(aboveTheMark.count, "no mark at the tap's height").toBe(0);
  }
});

// ---------------------------------------------------------------------------------------------------------------
// A covered corner is still drawn: depth test off.
// ---------------------------------------------------------------------------------------------------------------

test("a corner that the worktop or a neighbour covers from the camera still shows its mark", async ({
  page,
  seededDesign,
}) => {
  await openAndSettle(page, seededDesign);
  const design = KITCHEN_L_DESIGN;
  const records = recordsByPlacementId(design, cabinetDepthMmOf(design));
  let coveredCornersChecked = 0;
  const unseen: string[] = [];

  for (const [index, id] of ["p0", "p1", "p2", "p4", "p25"].entries()) {
    const record = required(records.get(id), id);
    await standStillAt(page, OVERVIEW);
    if (index > 0) await standFreshlyAt(page, OVERVIEW);
    await selectByPressingItsFront(page, design, record);
    await standFreshlyAt(page, OVERVIEW);
    await parkThePointer(page);
    await page.waitForTimeout(SETTLE_AFTER_PRESS_MS);

    const eye = await eyeOf(page);
    const bodies = (await readScene(page)).bodies;
    const readings = await readMarks(page, design, record);
    console.info(describeMarks(`${id} at the overview`, readings));
    for (const reading of readings) {
      const vertex = frontPointWorld(
        design,
        record.frame,
        { along: reading.sign[0], up: reading.sign[1] },
        0.02,
      );
      const coveredBy = bodies.filter((body) =>
        segmentCrossesBody(eye, vertex, body),
      );
      if (coveredBy.length === 0) continue;
      coveredCornersChecked += 1;
      if (reading.amberPixels < MIN_MARK_PIXELS || reading.nearestPx > 4)
        unseen.push(
          `${id} ${String(reading.sign)} covered by ${coveredBy.map((body) => body.placementId).join(",")}`,
        );
    }
  }

  expect(
    coveredCornersChecked,
    "the premise: at least one mark's corner is covered by a body from the camera",
  ).toBeGreaterThan(0);
  expect(unseen, "a covered corner whose mark is not drawn").toEqual([]);
});

// ---------------------------------------------------------------------------------------------------------------
// Picking: a side leg drawn over a neighbour does not take the click, and an open slot is still selectable.
// ---------------------------------------------------------------------------------------------------------------

test("a click where a side leg is drawn over the neighbour selects the neighbour, on either side", async ({
  page,
  seededDesign,
}) => {
  await openAndSettle(page, seededDesign);
  const design = KITCHEN_L_DESIGN;
  const records = recordsByPlacementId(design, cabinetDepthMmOf(design));
  const middle = required(records.get("p1"), "p1");
  await standStillAt(page, OVERVIEW);
  await selectByPressingItsFront(page, design, middle);
  await standFreshlyAt(page, OVERVIEW);
  await parkThePointer(page);

  for (const [side, neighbourId] of [
    [1, "p2"],
    [-1, "p0"],
  ] as const) {
    // A vertical leg runs 66 mm down from the corner, parallel to the edge and 20 mm outside it.
    const pressed: string[] = [];
    let selectedNeighbour = "";
    for (const dropFromTopM of [0.03, 0.05, 0.015]) {
      const upFraction =
        (middle.frame.h - dropFromTopM - middle.frame.h / 2) /
        (middle.frame.h / 2 + 0.02);
      const onLeg = await pagePointOfWorld(
        page,
        frontPointWorld(
          design,
          middle.frame,
          { along: side, up: upFraction },
          0.02,
        ),
      );
      if (!(await isCanvasAt(page, onLeg))) continue;
      const amberThere = await amberAround(
        page,
        onLeg,
        1,
        await pageBoxOf(page.locator("canvas")),
      );
      pressed.push(
        `${onLeg.x.toFixed(0)},${onLeg.y.toFixed(0)} amber ${String(amberThere.count)}`,
      );
      await pressAt(page, onLeg);
      selectedNeighbour = (await readSelection(page)).selectionId;
      break;
    }
    console.info(
      `[measured] a press on p1's ${side > 0 ? "right" : "left"} side leg: ${pressed.join(" | ")} selected ${selectedNeighbour}`,
    );

    expect(
      pressed.length,
      "a point of the leg the canvas (not a handle) owns",
    ).toBeGreaterThan(0);
    expect(selectedNeighbour).toBe(neighbourId);

    await standFreshlyAt(page, OVERVIEW);
    await selectByPressingItsFront(page, design, middle);
    await parkThePointer(page);
  }
});

test("with a body selected, a press on the open slot a delete left selects that slot", async ({
  page,
  seededDesign,
}) => {
  await openAndSettle(page, seededDesign);
  const design = KITCHEN_L_DESIGN;
  const records = recordsByPlacementId(design, cabinetDepthMmOf(design));
  await standStillAt(page, OVERVIEW);
  await selectByPressingItsFront(
    page,
    design,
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

  const afterRecords = recordsByPlacementId(
    afterTheDelete,
    cabinetDepthMmOf(afterTheDelete),
  );
  const tower = required(afterRecords.get("p5"), "p5");
  const pantry = required(afterRecords.get("p6"), "p6");
  // At the wall B preset the column the delete left is in plain view, so a press on it can reach the slot.
  const onTheSlot: readonly {
    label: string;
    at: (frame: PlacementRecord["frame"]) => readonly [number, number, number];
  }[] = [
    ...[
      { along: 0, up: 0.5 },
      { along: 0, up: 0 },
      { along: 0, up: -0.5 },
    ].map((fractions) => ({
      label: `the slot's front at ${JSON.stringify(fractions)}`,
      at: () => frontPointWorld(afterTheDelete, opening, fractions, 0),
    })),
    {
      // The pantry's own side leg, 20 mm outside its edge and near its foot, which is drawn over the open slot.
      label: "the pantry's side leg over the slot",
      at: (frame) =>
        frontPointWorld(
          afterTheDelete,
          { ...pantry.frame, ...frame },
          { along: -1, up: -0.9 },
          0.02,
        ),
    },
  ];

  const hit = async (
    selected: PlacementRecord,
    at: (frame: PlacementRecord["frame"]) => readonly [number, number, number],
  ): Promise<string> => {
    await standFreshlyAt(page, WALL_B);
    await selectByPressingItsFront(page, afterTheDelete, selected);
    await standFreshlyAt(page, WALL_B);
    const point = await pagePointOfWorld(page, at(pantry.frame));
    // A DOM handle over the point takes the press and leaves the selection as it was: that is not a pick.
    if (!(await isCanvasAt(page, point)))
      return `covered by ${await whatIsAt(page, point)}`;
    await pressAt(page, point);
    const after = await readSelection(page);
    return `${after.selectionKind}:${after.selectionId}`;
  };
  const results: string[] = [];
  for (const { label, at } of onTheSlot) {
    const withTheTowerSelected = await hit(tower, at);
    const withThePantrySelected = await hit(pantry, at);
    results.push(
      `${label} -> ${withTheTowerSelected} | ${withThePantrySelected}`,
    );
    if (
      withTheTowerSelected.startsWith("covered") ||
      withThePantrySelected.startsWith("covered")
    )
      continue;
    expect(
      withThePantrySelected,
      `a press at ${label} with the pantry selected, as with the tower, which stands apart from the slot`,
    ).toBe(withTheTowerSelected);
  }
  console.info(
    `[measured] presses on the open slot ${opening.id}, tower selected | pantry selected: ${results.join(" ; ")}`,
  );

  const reached = results.filter((line) =>
    line.includes(`-> void:${opening.id} | void:${opening.id}`),
  );
  expect(
    reached.length,
    "the open slot is selected by a press on it, with a neighbouring body selected",
  ).toBeGreaterThan(0);
});

// ---------------------------------------------------------------------------------------------------------------
// Right-hand L, a U's wall C, the corner base and the corner wall unit: four marks within 4 px of the predicted corner.
// ---------------------------------------------------------------------------------------------------------------

const RIGHT_L = composeKitchen({
  shape: "L",
  widthMm: 3560,
  depthMm: 2920,
  heightMm: 2600,
  cornerDirection: "right",
});
const LEFT_L = composeKitchen({
  shape: "L",
  widthMm: 3560,
  depthMm: 2920,
  heightMm: 2600,
});
const U_DESIGN = composeU({
  widthMm: 4500,
  depthMm: 3000,
  wallCMm: 3600,
  heightMm: 2600,
});

function idsWhere(
  design: Design,
  wanted: (record: PlacementRecord) => boolean,
): string[] {
  return [...recordsByPlacementId(design, cabinetDepthMmOf(design)).values()]
    .filter(wanted)
    .map((record) => record.id);
}

function rightCornerIds(design: Design): string[] {
  const catalogue = buildKitchenLBodyCatalog(cabinetDepthMmOf(design));
  return design.placements
    .filter(
      (placement) => cornerOf(placement, design.room, catalogue) === "right",
    )
    .map((placement) => placement.id);
}

function firstOf(ids: readonly string[], what: string): string {
  return required(ids[0], `${what} in the design`);
}

const CASES: readonly (readonly [string, Design, readonly string[]])[] = [
  [
    "a left-hand L",
    LEFT_L,
    [
      firstOf(
        idsWhere(
          LEFT_L,
          (r) =>
            r.wall === "A" &&
            r.frame.y0 === 0 &&
            r.buildId.startsWith("base-sink"),
        ),
        "a sink base",
      ),
      firstOf(
        idsWhere(LEFT_L, (r) => r.buildId.startsWith("base-corner-x")),
        "the corner base",
      ),
      firstOf(
        idsWhere(
          LEFT_L,
          (r) => r.buildId.startsWith("wall-corner-return") && r.frame.y0 < 2,
        ),
        "the corner wall unit",
      ),
    ],
  ],
  [
    "a right-hand L",
    RIGHT_L,
    [
      firstOf(
        idsWhere(
          RIGHT_L,
          (r) =>
            r.wall === "A" &&
            r.frame.y0 === 0 &&
            r.buildId.startsWith("base-sink"),
        ),
        "a sink base",
      ),
      firstOf(
        idsWhere(RIGHT_L, (r) => r.wall === "B" && r.frame.y0 === 0),
        "a wall B base",
      ),
      firstOf(
        idsWhere(RIGHT_L, (r) => r.buildId.startsWith("base-corner-x")),
        "the corner base",
      ),
      firstOf(
        idsWhere(
          RIGHT_L,
          (r) => r.buildId.startsWith("wall-corner-return") && r.frame.y0 < 2,
        ),
        "the corner wall unit",
      ),
    ],
  ],
  [
    "a U",
    U_DESIGN,
    [
      firstOf(
        idsWhere(U_DESIGN, (r) => r.wall === "C" && r.frame.y0 === 0),
        "a wall C base",
      ),
      firstOf(
        rightCornerIds(U_DESIGN).filter((id) =>
          (recordsByPlacementId(U_DESIGN, 600).get(id)?.buildId ?? "").includes(
            "base-corner",
          ),
        ),
        "the right-corner base",
      ),
      firstOf(
        rightCornerIds(U_DESIGN).filter((id) =>
          (recordsByPlacementId(U_DESIGN, 600).get(id)?.buildId ?? "").includes(
            "wall-corner",
          ),
        ),
        "the right-corner wall unit",
      ),
    ],
  ],
];

for (const [label, document, ids] of CASES) {
  for (const id of ids) {
    test(`${label}: ${id} shows four marks, each within ${String(MARK_VERTEX_TOLERANCE_PX)} px of its predicted corner, none culled`, async ({
      page,
    }) => {
      await seedAndOpen(page, document);
      const records = recordsByPlacementId(
        document,
        cabinetDepthMmOf(document),
      );
      const record = required(records.get(id), id);
      await standStillAt(page, OVERVIEW);
      await selectByPressingItsFront(page, document, record);
      await standFreshlyAt(page, OVERVIEW);
      await parkThePointer(page);
      await page.waitForTimeout(SETTLE_AFTER_PRESS_MS);

      const readings = await readMarks(page, document, record);
      await capture(page, `${label}-${id}`.replaceAll(" ", "-"));
      console.info(
        describeMarks(
          `${label}, ${id} (${record.wall}, ${record.buildId})`,
          readings,
        ),
      );

      expect(readings).toHaveLength(4);
      expectEveryUncoveredMarkIsDrawn(`${label}, ${id}`, readings);
      for (const reading of readings) {
        expect(
          reading.isOnCanvas,
          `${id} ${String(reading.sign)} is on the canvas`,
        ).toBe(true);
        expect(
          reading.amberPixels,
          `${id} ${String(reading.sign)}: a mark is drawn`,
        ).toBeGreaterThanOrEqual(MIN_MARK_PIXELS);
        expect(
          reading.nearestPx,
          `${id} ${String(reading.sign)}: its nearest pixel`,
        ).toBeLessThanOrEqual(MARK_VERTEX_TOLERANCE_PX);
      }
    });
  }
}

// ---------------------------------------------------------------------------------------------------------------
// An overflowing selected body wears the wash over its front and the marks outside it.
// ---------------------------------------------------------------------------------------------------------------

test("an overflowing selected body shows the red wash on its front and four amber marks outside it, each told apart", async ({
  page,
}) => {
  const document = NARROWED_ROOM_OVERFLOWING_DESIGN;
  await seedAndOpen(page, document);
  const records = recordsByPlacementId(document, cabinetDepthMmOf(document));
  const record = required(records.get("p2"), "p2");
  await standStillAt(page, OVERVIEW);
  await selectByPressingItsFront(page, document, record);
  await standFreshlyAt(page, OVERVIEW);
  await parkThePointer(page);
  await page.waitForTimeout(SETTLE_AFTER_PRESS_MS);

  const inside = await frontRectangleInside(page, document, record.frame, 3);
  const washed = await captureCanvasOnly(page, inside);
  const redTint = { kind: "redTint", minExcess: 50 } as const;
  const wash = await countPixelsIn(page, washed, redTint);
  const fitting = required(records.get("p0"), "p0");
  const fittingFront = await frontRectangleInside(
    page,
    document,
    fitting.frame,
    3,
  );
  const washOnAFittingBody = await countPixelsIn(
    page,
    await captureCanvasOnly(page, fittingFront),
    redTint,
  );
  const amberOnTheFront = await countPixelsIn(page, washed, {
    kind: "near",
    color: toRgb(SELECTION_HIGHLIGHT_COLOR),
    tolerance: AMBER_TOLERANCE,
  });
  const readings = await readMarks(page, document, record);
  console.info(describeMarks("the overflowing p2", readings));
  console.info(
    `[measured] p2's front, inset 3 px (${String(inside.width)} x ${String(inside.height)}): ${String(wash)} wash pixels, ${String(amberOnTheFront)} read as the selection`,
  );

  console.info(
    `[measured] the wash on a fitting body's front (p0): ${String(washOnAFittingBody)} pixels`,
  );
  await capture(page, "overflowing-selected-p2");
  expect(
    washOnAFittingBody,
    "the control: a fitting body is not washed",
  ).toBeLessThanOrEqual(MAX_UNCHANGED_PIXELS);
  expect(wash, "the wash is on the front").toBeGreaterThan(100);
  expect(
    amberOnTheFront,
    "the wash is not read as the marks' colour",
  ).toBeLessThanOrEqual(MAX_UNCHANGED_PIXELS);
  for (const reading of readings)
    expect(
      reading.amberPixels,
      `mark ${String(reading.sign)}`,
    ).toBeGreaterThanOrEqual(MIN_MARK_PIXELS);
});

// ---------------------------------------------------------------------------------------------------------------
// One colour on every front, and the legs on a front painted the marks' own colour.
// ---------------------------------------------------------------------------------------------------------------

const MELAMINE = "material.melamine";
const MDF = "material.painted-mdf";
const FRONTS = [
  ["Alb", MELAMINE, paletteFinish("pal.alb")],
  ["Stejar Bardolino", MELAMINE, paletteFinish("pal.stejar-bardolino")],
  ["Antracit", MELAMINE, paletteFinish("pal.antracit")],
] as const;

for (const [name, materialTierId, finish] of FRONTS) {
  test(`the four marks read the same on ${name}`, async ({
    page,
    seededDesign,
  }) => {
    await openAndSettle(page, seededDesign);
    await paintTheStoredKitchen(page, seededDesign, { materialTierId, finish });
    await openAndSettle(page, seededDesign);
    const design = KITCHEN_L_DESIGN;
    const sink = required(
      recordsByPlacementId(design, cabinetDepthMmOf(design)).get("p0"),
      "p0",
    );
    await standStillAt(page, OVERVIEW);
    await selectByPressingItsFront(page, design, sink);
    await standFreshlyAt(page, OVERVIEW);
    await parkThePointer(page);
    await page.waitForTimeout(SETTLE_AFTER_PRESS_MS);

    const readings = await readMarks(page, design, sink);
    await capture(page, `front-${name}`.replaceAll(" ", "-"));
    console.info(describeMarks(`p0 on ${name}`, readings));

    expectEveryUncoveredMarkIsDrawn(`p0 on ${name}`, readings);
    for (const reading of readings) {
      expect(
        reading.amberPixels,
        `${name}: mark ${String(reading.sign)}`,
      ).toBeGreaterThanOrEqual(MIN_MARK_PIXELS);
      expect(reading.nearestPx).toBeLessThanOrEqual(MARK_VERTEX_TOLERANCE_PX);
    }
  });
}

test("on a kitchen painted the marks' own colour the corners still change when the body is selected, and the front does not", async ({
  page,
  seededDesign,
}) => {
  const finish = freeColourFinish(toHex(SELECTION_HIGHLIGHT_COLOR));
  await openAndSettle(page, seededDesign);
  await paintTheStoredKitchen(page, seededDesign, {
    materialTierId: MDF,
    finish,
  });
  await openAndSettle(page, seededDesign);
  const design = KITCHEN_L_DESIGN;
  const records = recordsByPlacementId(design, cabinetDepthMmOf(design));
  const sink = required(records.get("p0"), "p0");
  const reference = required(records.get("p6"), "p6");
  await standStillAt(page, OVERVIEW);
  await selectByPressingItsFront(page, design, sink);
  await standFreshlyAt(page, OVERVIEW);
  await parkThePointer(page);
  await page.waitForTimeout(SETTLE_AFTER_PRESS_MS);
  await capture(page, "amber-kitchen-p0-selected");
  const windows = await cornerWindowsOf(page, design, frameBoxOf(sink));
  await expectReferenceClearOfEveryWindow(page, {
    label: "p0 on amber, p6 as the reference",
    design,
    reference: frameBoxOf(reference),
    windows,
  });
  const inside = await frontRectangleInside(
    page,
    design,
    sink.frame,
    INSET_OF_THE_UNCHANGED_FRONT_PX,
  );
  const [frontSelected] = await captureCanvasOnlyEach(page, [inside]);
  const cornersSelected = await captureCorners(page, windows);

  await pressAt(
    page,
    await pagePointOfWorld(
      page,
      frontPointWorld(design, reference.frame, { along: 0, up: 0 }, 0),
    ),
  );
  await expect(async () => {
    expect((await readSelection(page)).selectionId).toBe("p6");
  }).toPass({ timeout: 5000 });
  await parkThePointer(page);
  await page.waitForTimeout(SETTLE_AFTER_PRESS_MS);
  const [frontOther] = await captureCanvasOnlyEach(page, [inside]);
  const cornersOther = await captureCorners(page, windows);

  await expectEveryCornerPaints(page, {
    label: "p0 on an amber kitchen, against p6",
    windows,
    whileSelected: cornersSelected,
    whileAnotherIsSelected: cornersOther,
    minimumWindows: CORNERS_PER_FRONT,
  });
  expect(
    await countChangedPixels(
      page,
      required(frontOther, "a capture"),
      required(frontSelected, "a capture"),
      CAPTURE_NOISE_FLOOR,
    ),
  ).toBeLessThanOrEqual(MAX_UNCHANGED_PIXELS);
});

// ---------------------------------------------------------------------------------------------------------------
// All three camera presets: the number of marks on the canvas is recorded, and none is a finding.
// ---------------------------------------------------------------------------------------------------------------

const PRESET_BODIES = [
  [OVERVIEW, "p0"],
  [WALL_A, "p0"],
  [WALL_B, "p6"],
] as const;

for (const [preset, id] of PRESET_BODIES) {
  test(`at "${preset}" a selected ${id} shows its marks, and the number is recorded`, async ({
    page,
    seededDesign,
  }) => {
    await openAndSettle(page, seededDesign);
    const design = KITCHEN_L_DESIGN;
    const record = required(
      recordsByPlacementId(design, cabinetDepthMmOf(design)).get(id),
      id,
    );
    await standStillAt(page, OVERVIEW);
    await selectByPressingItsFront(page, design, record);
    await standFreshlyAt(page, preset);
    await parkThePointer(page);
    await page.waitForTimeout(SETTLE_AFTER_PRESS_MS);

    const readings = await readMarks(page, design, record);
    await capture(page, `preset-${preset}-${id}`.replaceAll(" ", "-"));
    console.info(describeMarks(`${id} at ${preset}`, readings));
    const visible = readings.filter(({ isVisible }) => isVisible);

    test.info().annotations.push({
      type: "marks on the canvas",
      description: `${id} at ${preset}: ${String(visible.length)} of 4`,
    });

    expect(visible.length, "marks on the canvas").toBeGreaterThan(0);
    expectEveryUncoveredMarkIsDrawn(`${id} at ${preset}`, readings);
    await expectNoMarkStraddlesTheFront(page, design, record);
  });
}
