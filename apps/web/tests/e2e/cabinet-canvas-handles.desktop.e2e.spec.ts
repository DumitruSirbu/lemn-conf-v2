// The canvas handles of the selected cabinet at 1440 x 900 (DEVELOPMENT-SPEC §9, §6.1; mockup `Configurare actiuni
// dulap.dc.html` frame B2, lines 31, 43, 56, 68, 112): where ‹ › and *+N* stand in each camera preset, that they are
// real 44 px targets nothing covers, what hovering one paints and writes, what a pointer down, a drag and a click on
// one do to the camera and the document, and that a neighbour is still selectable while the outline is up.
//
// Every expected position is projected here from the document's own frame through the camera the scene published, with
// the wall's axes written out: nothing is read back from the code that placed the handle.
//
// **Must not run concurrently with any other persistence live run**: every test mints a row and deletes it (ADR 0006).
import {
  KITCHEN_L_DESIGN,
  type Design,
  type DesignWall,
} from "@lemnaria/configurator-domain";
import { expect, type Page } from "@playwright/test";

import { ro } from "../support/romanian-content.e2e";
import {
  alongOf,
  captureTheScene,
  countDesignWrites,
  extendHandle,
  everyHandle,
  handleLayer,
  moveHandle,
  pageBoxOf,
  pagePointOfWorld,
  pixelsChangedBetween,
  pixelsChangedSince,
  publishedCameraOf,
  recordIn,
  recordsOf,
  settleCounterOf,
  settledCentreOf,
  standFreshlyAt,
  standStillAt,
  storedPlacements,
  THREE_PRESET_LABELS,
  whatIsAt,
  widthTag,
  worldPointOnWall,
  type DomainSide,
  type PagePoint,
} from "./support/canvas-handles";
import {
  idsOnWall,
  noticeText,
  openEditor,
  seededKitchenWithout,
  selectAMovableBody,
  selectByTap,
  updatedAtOf,
} from "./support/cabinet-move-extend";
import { deleteMintedDesigns } from "./support/minted-designs";
import { readScene } from "./support/mirror-flow";
import { storedRevision, waitForFirstSave } from "./support/panel";
import {
  captureCanvasOnlyEach,
  type CapturedPatch,
  type PixelRect,
} from "./support/pixels";
import {
  CORNERS_PER_FRONT,
  MAX_UNCHANGED_PIXELS,
  captureSceneAndCorners,
  cornerWindowsOf,
  expectEveryCornerPaints,
  expectReferenceClearOfEveryWindow,
  frameBoxOfBody,
  pixelsChangedOutsideTheCorners,
  type CornerWindow,
} from "./support/selection-corners";
import {
  issueShareLink,
  openSharedDesign,
  test,
  type SeededDesign,
} from "./support/seeded-design";
import { selectedId } from "./support/u-cutaway-scene";
import { composeKitchen, seedDesign } from "./support/u-design";

const LONG_TEST_MS = 240_000;
/** How long the applied outline lasts (`apps/web/src/scene/position-outline.ts`), stated here and not imported: the
 *  spec reads no store. */
const APPLIED_OUTLINE_MS = 1_200;
/** Well past `APPLIED_OUTLINE_MS`. */
const APPLIED_OUTLINE_GONE_MS = 2_000;
/** Page time let pass between applying a move and capturing it, with the page's clock held: about what an unloaded run
 *  took, and a third of the outline's life. On real time a loaded machine took 1.8-2.1 s, past the outline's end. */
const PAGE_MS_FROM_APPLY_TO_CAPTURE = APPLIED_OUTLINE_MS / 3;
/** How far the page's clock is moved on when it is held, so every timer already due fires before the move. */
const CLOCK_HOLD_LEAD_MS = 50;
/** The tolerance the criterion states: a handle's centre against the projected anchor. */
const ANCHOR_TOLERANCE_PX = 4;
/** A handle's half-size and the gap it keeps above the room card when the card would cover its edge: the owner's ruling
 *  of 2026-12-09, stated here and not imported. */
const HANDLE_HALF_PX = 22;
const ROOM_CARD_GAP_PX = 8;
/** The smallest a finger or a pointer can be asked to aim at (DEVELOPMENT-SPEC §10.1). */
const TARGET_PX = 44;
/** An anchor this far outside the canvas has no handle; closer to its edge the handle may or may not be drawn. */
const EDGE_BAND_PX = 24;
/** How many pixels of the scene change when the dotted outline of two columns is drawn over a scene that already has
 *  the selection on it: measured, with the floor well under it (the tests print what they saw: 5 339, 9 207 and 6 107
 *  outside the selected body's corner windows for ‹, › and +N). The preview is told by difference, so the selection,
 *  in both captures, cancels. */
const MIN_OUTLINE_PIXELS = 400;
/** The 16 x 36 window, well clear of the selected cabinet, in which nothing may change between two selections. */
const OUTSIDE_WINDOW_PX = { widthPx: 16, heightPx: 36 };
/** How far beyond a handle, on its outer side, that window stands: a whole cabinet away. */
const OUTSIDE_OFFSET_PX = 140;
/** A body on the other wall, selected as the reference the selected body's corners are differenced against. */
const REFERENCE_BODY_ID = "p6";
const REFERENCE_BODY_WALL: DesignWall = "B";
/** Edges that project closer than this on one screen axis (a wall seen almost edge-on) have no left and right to name. */
const MIN_GLYPH_SEPARATION_PX = 8;
/** The drag threshold of a click on the canvas (DEVELOPMENT-SPEC §6.1), and a drag well past it. */
const CLICK_SLOP_PX = 7;
const ORBIT_DRAG_PX = 160;

const RIGHT_HAND_L = composeKitchen({
  shape: "L",
  widthMm: 3560,
  depthMm: 4250,
  heightMm: 2700,
  cornerDirection: "right",
});

/** `p6` on wall B with the fridge strip beside it deleted: ‹ and › on its two edges, a swap on one side, a gap and an
 *  *Extinde* on the other. */
const GAP_DESIGN = seededKitchenWithout(["p7", "p24"]);
const GAP_BODY_ID = "p6";
const GAP_NEIGHBOUR_ID = "p5";
const GAP_WALL: DesignWall = "B";
/** The fridge's own place in the seeded kitchen, which is the empty column's range once it is deleted. */
const DELETED_FRIDGE_ID = "p7";

function note(description: string): void {
  console.info(`[measured] ${description}`);
}

async function withSeeded(
  page: Page,
  document: Design,
  run: (design: SeededDesign) => Promise<void>,
): Promise<void> {
  const design = await seedDesign(page, document);
  try {
    await run(design);
  } finally {
    await deleteMintedDesigns([design.id]);
  }
}

/**
 * Where a handle's centre stands for an edge that projects to `anchor`: on it, unless its 44 px box (with the gap) would
 * meet the room card, which is drawn over the scene. It then sits at the same x, just above the card's top edge.
 */
async function expectedHandleCentre(
  page: Page,
  anchor: PagePoint,
): Promise<PagePoint> {
  const card = await page.getByTestId("room-card").boundingBox();
  if (!card) return anchor;
  const reach = HANDLE_HALF_PX + ROOM_CARD_GAP_PX;
  const isCovered =
    anchor.x > card.x - reach &&
    anchor.x < card.x + card.width + reach &&
    anchor.y > card.y - reach &&
    anchor.y < card.y + card.height + reach;
  return isCovered ? { x: anchor.x, y: card.y - reach } : anchor;
}

function distance(first: PagePoint, second: PagePoint): number {
  return Math.hypot(first.x - second.x, first.y - second.y);
}

async function isOffCanvasBeyondTheBand(
  page: Page,
  anchor: PagePoint,
): Promise<boolean> {
  const canvas = (await readScene(page)).canvasBox;
  return (
    anchor.x < canvas.x - EDGE_BAND_PX ||
    anchor.x > canvas.x + canvas.width + EDGE_BAND_PX ||
    anchor.y < canvas.y - EDGE_BAND_PX ||
    anchor.y > canvas.y + canvas.height + EDGE_BAND_PX
  );
}

async function isInsideTheCanvas(
  page: Page,
  anchor: PagePoint,
): Promise<boolean> {
  const canvas = (await readScene(page)).canvasBox;
  return (
    anchor.x >= canvas.x &&
    anchor.x <= canvas.x + canvas.width &&
    anchor.y >= canvas.y &&
    anchor.y <= canvas.y + canvas.height
  );
}

async function isCanvasAt(page: Page, point: PagePoint): Promise<boolean> {
  return page.evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)?.tagName === "CANVAS",
    point,
  );
}

test.describe("the handles stand on the selected frame's edges", () => {
  test.setTimeout(LONG_TEST_MS);

  async function expectEdgeHandlesAtEveryPreset(
    page: Page,
    scenario: {
      readonly design: SeededDesign;
      readonly kitchen: Design;
      readonly wall: DesignWall;
    },
  ): Promise<void> {
    const { design, kitchen, wall } = scenario;
    await openEditor(page, design);
    const found = await selectAMovableBody(
      page,
      idsOnWall(kitchen, wall),
      wall,
    );
    if (found.id === undefined)
      throw new Error(
        `no movable body on wall ${wall}: ${found.refusals.join("; ")}`,
      );
    const record = recordIn(recordsOf(kitchen), found.id);
    const midHeightM = record.frame.y0 + record.frame.h / 2;

    for (const label of THREE_PRESET_LABELS) {
      await standFreshlyAt(page, label);
      const anchors: Record<DomainSide, PagePoint> = {
        lower: await pagePointOfWorld(
          page,
          worldPointOnWall({
            design: kitchen,
            record,
            alongM: alongOf(record) - record.frame.w / 2,
            yM: midHeightM,
            depthM: record.frame.d,
          }),
        ),
        higher: await pagePointOfWorld(
          page,
          worldPointOnWall({
            design: kitchen,
            record,
            alongM: alongOf(record) + record.frame.w / 2,
            yM: midHeightM,
            depthM: record.frame.d,
          }),
        ),
      };
      for (const side of ["lower", "higher"] as const) {
        const handle = moveHandle(page, side);
        const anchor = anchors[side];
        if (await isOffCanvasBeyondTheBand(page, anchor)) {
          await expect(
            handle,
            `${label}: ${found.id}'s ${side} edge is off the canvas, so its handle is not drawn`,
          ).toHaveCount(0);
          note(
            `${found.id} ${label} ${side}: edge beyond the canvas, absent asserted`,
          );
          continue;
        }
        if (!(await isInsideTheCanvas(page, anchor))) {
          note(
            `${found.id} ${label} ${side}: edge in the canvas's edge band, nothing asserted`,
          );
          continue;
        }

        await expect(
          handle,
          `${label}: ${found.id}'s ${side} edge is on the canvas, so its handle is drawn`,
        ).toBeVisible();
        const centre = await settledCentreOf(handle);
        const expectedCentre = await expectedHandleCentre(page, anchor);
        const miss = distance(centre, expectedCentre);
        note(
          `${scenario.design.id} wall ${wall} ${found.id} ${label} ${side}: handle ${miss.toFixed(1)} px from ${expectedCentre === anchor ? "the projected edge" : "the place above the room card"}`,
        );
        expect(
          miss,
          `${label} ${side}: distance to the projected edge, or to the place above the room card where the card covers it`,
        ).toBeLessThanOrEqual(ANCHOR_TOLERANCE_PX);
        const box = await pageBoxOf(handle);
        if (expectedCentre !== anchor)
          note(
            `${label} ${side}: lifted handle box ${JSON.stringify(box)}, room card box ${JSON.stringify(await pageBoxOf(page.getByTestId("room-card")))}`,
          );
        expect(box.width, `${label} ${side}: width`).toBeGreaterThanOrEqual(
          TARGET_PX,
        );
        expect(box.height, `${label} ${side}: height`).toBeGreaterThanOrEqual(
          TARGET_PX,
        );
        expect(
          await whatIsAt(page, centre),
          `${label} ${side}: what a pointer at the handle's centre lands on`,
        ).toBe("canvas-handle-move");
      }

      const edgesSeparation = Math.abs(anchors.lower.x - anchors.higher.x);
      if (
        edgesSeparation >= MIN_GLYPH_SEPARATION_PX &&
        (await moveHandle(page, "lower").count()) === 1 &&
        (await moveHandle(page, "higher").count()) === 1
      ) {
        const lowerIsLeft = anchors.lower.x < anchors.higher.x;
        await expect(
          moveHandle(page, "lower"),
          `${label}: the glyph of the edge that projects further left`,
        ).toHaveAttribute("data-glyph", lowerIsLeft ? "‹" : "›");
        const leftName = lowerIsLeft
          ? await moveHandle(page, "lower").getAttribute("aria-label")
          : await moveHandle(page, "higher").getAttribute("aria-label");
        expect(
          leftName,
          `${label}: the handle on the screen's left is named for the left`,
        ).toContain(ro.panel.position.moveLeft);
      }
    }
  }

  test("wall A of a left-hand L, at all three camera presets", async ({
    page,
    seededDesign,
  }) => {
    await expectEdgeHandlesAtEveryPreset(page, {
      design: seededDesign,
      kitchen: KITCHEN_L_DESIGN,
      wall: "A",
    });
  });

  test("wall B of a left-hand L, at all three camera presets", async ({
    page,
    seededDesign,
  }) => {
    await expectEdgeHandlesAtEveryPreset(page, {
      design: seededDesign,
      kitchen: KITCHEN_L_DESIGN,
      wall: "B",
    });
  });

  test("wall A of a right-hand L, where the room is reflected, at all three camera presets", async ({
    page,
  }) => {
    await withSeeded(page, RIGHT_HAND_L, (design) =>
      expectEdgeHandlesAtEveryPreset(page, {
        design,
        kitchen: RIGHT_HAND_L,
        wall: "A",
      }),
    );
  });
});

/** What one camera preset measured of the selected cabinet: its corner windows, the two windows a cabinet beyond its
 *  handles, where the handles stood, and the canvas as it was drawn with the cabinet selected. */
interface PresetMeasure {
  readonly label: string;
  readonly windows: readonly CornerWindow[];
  readonly outside: readonly PixelRect[];
  readonly handles: Record<DomainSide, PagePoint>;
  readonly whileSelected: readonly CapturedPatch[];
}

function outsideWindowAt(centre: PagePoint): PixelRect {
  return {
    x: Math.round(centre.x - OUTSIDE_WINDOW_PX.widthPx / 2),
    y: Math.round(centre.y - OUTSIDE_WINDOW_PX.heightPx / 2),
    width: OUTSIDE_WINDOW_PX.widthPx,
    height: OUTSIDE_WINDOW_PX.heightPx,
  };
}

function distanceToSegment(
  point: PagePoint,
  from: PagePoint,
  to: PagePoint,
): number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const along =
    ((point.x - from.x) * dx + (point.y - from.y) * dy) / (dx * dx + dy * dy);
  const foot = {
    x: from.x + Math.min(1, Math.max(0, along)) * dx,
    y: from.y + Math.min(1, Math.max(0, along)) * dy,
  };
  return distance(point, foot);
}

/** The corner a side's edge ends in, by the window's name: `lower-top` and `lower-bottom` are the two ends of one edge. */
function endsOfTheEdgeOn(
  side: DomainSide,
  windows: readonly CornerWindow[],
): [PagePoint, PagePoint] {
  const ends = windows.filter(({ name }) => name.startsWith(side));
  const [first, second] = ends;
  if (first === undefined || second === undefined)
    throw new Error(`the ${side} edge has a corner off the canvas`);
  return [first.corner, second.corner];
}

test.describe("the handles stand on the cabinet's own edges, and the selection reaches them", () => {
  test.setTimeout(LONG_TEST_MS);

  /**
   * The criterion asks for a capture, not a computation. The selected cabinet is captured in the four windows that
   * straddle its front corners and in a window a cabinet beyond each handle, then another body is selected and the same
   * windows are captured again: the selection reaches every corner, and the windows beyond the cabinet do not move. Each
   * handle's centre is then shown to lie on the edge between its two corners, so the selection and the handle meet on one
   * edge. The camera is re-eased between the two selections, and a third capture proves it came back to the same pixels.
   */
  test("the selection reaches the corners of the edge each handle stands on, in the canvas pixels, at the overview and at wall A", async ({
    page,
    seededDesign,
  }) => {
    await openEditor(page, seededDesign);
    const found = await selectAMovableBody(
      page,
      idsOnWall(KITCHEN_L_DESIGN, "A"),
      "A",
    );
    if (found.id === undefined) throw new Error("no movable body on wall A");
    const box = frameBoxOfBody(KITCHEN_L_DESIGN, found.id);
    const presets = [
      ro.configure.cameraPresets.overview,
      ro.configure.cameraPresets.wallA,
    ];

    const measures: PresetMeasure[] = [];
    for (const label of presets) {
      await standFreshlyAt(page, label);
      const handles: Record<DomainSide, PagePoint> = {
        lower: await settledCentreOf(moveHandle(page, "lower")),
        higher: await settledCentreOf(moveHandle(page, "higher")),
      };
      const windows = await cornerWindowsOf(page, KITCHEN_L_DESIGN, box);
      const outwards = handles.lower.x < handles.higher.x ? [-1, 1] : [1, -1];
      const outside = [
        outsideWindowAt({
          x: handles.lower.x + (outwards[0] ?? 1) * OUTSIDE_OFFSET_PX,
          y: handles.lower.y,
        }),
        outsideWindowAt({
          x: handles.higher.x + (outwards[1] ?? 1) * OUTSIDE_OFFSET_PX,
          y: handles.higher.y,
        }),
      ];
      measures.push({
        label,
        windows,
        outside,
        handles,
        whileSelected: await captureCanvasOnlyEach(page, [
          ...windows.map((corner) => corner.window),
          ...outside,
        ]),
      });
    }

    await selectByTap(page, REFERENCE_BODY_ID, REFERENCE_BODY_WALL);
    for (const measure of measures) {
      await standFreshlyAt(page, measure.label);
      const clips = [
        ...measure.windows.map((corner) => corner.window),
        ...measure.outside,
      ];
      const whileAnotherIsSelected = await captureCanvasOnlyEach(page, clips);
      const corners = measure.windows.length;
      await expectReferenceClearOfEveryWindow(page, {
        label: `${measure.label}, ${REFERENCE_BODY_ID}`,
        design: KITCHEN_L_DESIGN,
        reference: frameBoxOfBody(KITCHEN_L_DESIGN, REFERENCE_BODY_ID),
        windows: measure.windows,
      });
      await expectEveryCornerPaints(page, {
        label: `${measure.label}, ${found.id} against ${REFERENCE_BODY_ID}`,
        windows: measure.windows,
        whileSelected: measure.whileSelected.slice(0, corners),
        whileAnotherIsSelected: whileAnotherIsSelected.slice(0, corners),
        minimumWindows: CORNERS_PER_FRONT,
      });
      for (const [index, window] of measure.outside.entries()) {
        const before = whileAnotherIsSelected[corners + index];
        const after = measure.whileSelected[corners + index];
        if (before === undefined || after === undefined)
          throw new Error("an outside window has no capture");
        expect(
          await pixelsChangedBetween(page, before, after),
          `${measure.label}: pixels the selection moved a cabinet beyond a handle, at ${JSON.stringify(window)}`,
        ).toBeLessThanOrEqual(MAX_UNCHANGED_PIXELS);
      }

      // The camera is eased once more: the reference must come back to the same pixels, or a difference above could be a
      // shifted frame and not the selection.
      await standFreshlyAt(page, measure.label);
      const again = await captureCanvasOnlyEach(page, clips);
      for (const [index, patch] of whileAnotherIsSelected.entries()) {
        const counterpart = again[index];
        if (counterpart === undefined)
          throw new Error("a window has no capture");
        expect(
          await pixelsChangedBetween(page, patch, counterpart),
          `${measure.label}: pixels that moved when the camera eased again, window ${String(index)}`,
        ).toBeLessThanOrEqual(MAX_UNCHANGED_PIXELS);
      }

      for (const side of ["lower", "higher"] as const) {
        const [bottom, top] = endsOfTheEdgeOn(side, measure.windows);
        expect(
          distanceToSegment(measure.handles[side], bottom, top),
          `${measure.label} ${side}: how far the handle stands from the edge between its corners`,
        ).toBeLessThanOrEqual(ANCHOR_TOLERANCE_PX);
      }
    }
  });
});

test.describe("the +N stands in the gap it spends", () => {
  test.setTimeout(LONG_TEST_MS);

  test("inside the gap's projected extent at every camera preset, a real target nothing covers", async ({
    page,
  }) => {
    await withSeeded(page, GAP_DESIGN, async (design) => {
      await openEditor(page, design);
      await selectByTap(page, GAP_BODY_ID, GAP_WALL);
      const records = recordsOf(KITCHEN_L_DESIGN);
      const fridge = recordIn(records, DELETED_FRIDGE_ID);
      const body = recordIn(records, GAP_BODY_ID);
      const gapStartM = alongOf(fridge) - fridge.frame.w / 2;
      const gapEndM = alongOf(fridge) + fridge.frame.w / 2;
      const midHeightM = body.frame.y0 + body.frame.h / 2;

      let assertedPresets = 0;
      for (const label of THREE_PRESET_LABELS) {
        await standFreshlyAt(page, label);
        const corners: PagePoint[] = [];
        // The gap's sheet from the body's underside to its mid-height: +N starts at mid-height and steps down its
        // centre line where it would cover a move handle, so the floor-level corners belong to the gap it may stand in.
        for (const alongM of [gapStartM, gapEndM])
          for (const depthM of [0, 0.8])
            for (const yM of [midHeightM, body.frame.y0])
              corners.push(
                await pagePointOfWorld(
                  page,
                  worldPointOnWall({
                    design: KITCHEN_L_DESIGN,
                    record: body,
                    alongM,
                    yM,
                    depthM,
                  }),
                ),
              );
        const handle = extendHandle(page, "higher");
        const centreOfGap = {
          x:
            corners.reduce((sum, corner) => sum + corner.x, 0) / corners.length,
          y:
            corners.reduce((sum, corner) => sum + corner.y, 0) / corners.length,
        };
        if (await isOffCanvasBeyondTheBand(page, centreOfGap)) {
          await expect(
            handle,
            `${label}: the gap is off the canvas`,
          ).toHaveCount(0);
          note(`+N ${label}: gap beyond the canvas, absent asserted`);
          continue;
        }
        if (!(await isInsideTheCanvas(page, centreOfGap))) {
          note(`+N ${label}: gap in the canvas's edge band, nothing asserted`);
          continue;
        }

        await expect(
          handle,
          `${label}: the gap is in view, so +N is drawn`,
        ).toBeVisible();
        const centre = await settledCentreOf(handle);
        expect(
          isInsideHull(centre, corners, ANCHOR_TOLERANCE_PX),
          `${label}: +N at ${centre.x.toFixed(0)},${centre.y.toFixed(0)} against the gap's corners ${JSON.stringify(corners.map((corner) => [Math.round(corner.x), Math.round(corner.y)]))}`,
        ).toBe(true);
        const box = await pageBoxOf(handle);
        expect(box.width).toBeGreaterThanOrEqual(TARGET_PX);
        expect(box.height).toBeGreaterThanOrEqual(TARGET_PX);
        expect(
          await whatIsAt(page, centre),
          `${label}: what is at +N's centre`,
        ).toBe("canvas-handle-extend");
        assertedPresets += 1;
        note(
          `+N ${label}: drawn inside the gap hull, ${String(box.width)} x ${String(box.height)} px`,
        );
      }
      expect(
        assertedPresets,
        "presets at which +N was found and checked",
      ).toBeGreaterThan(0);
    });
  });
});

/** Whether `point` lies in the convex hull of `corners`, widened by `marginPx`. */
function isInsideHull(
  point: PagePoint,
  corners: readonly PagePoint[],
  marginPx: number,
): boolean {
  const hull = convexHullOf(corners);
  return hull.every((from, index) => {
    const to = hull[(index + 1) % hull.length];
    if (!to) return true;
    const edgeLength = Math.hypot(to.x - from.x, to.y - from.y);
    const cross =
      (to.x - from.x) * (point.y - from.y) -
      (to.y - from.y) * (point.x - from.x);
    return cross / edgeLength >= -marginPx;
  });
}

/** Counter-clockwise in screen axes (y down), by the monotone chain. */
function convexHullOf(points: readonly PagePoint[]): PagePoint[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const turn = (o: PagePoint, a: PagePoint, b: PagePoint) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const build = (input: readonly PagePoint[]) => {
    const chain: PagePoint[] = [];
    for (const candidate of input) {
      while (chain.length >= 2) {
        const [second, last] = [
          chain[chain.length - 2],
          chain[chain.length - 1],
        ];
        if (!second || !last || turn(second, last, candidate) > 0) break;
        chain.pop();
      }
      chain.push(candidate);
    }
    chain.pop();
    return chain;
  };
  return [...build(sorted), ...build([...sorted].reverse())];
}

test.describe("hovering a handle previews, and writes nothing", () => {
  test.setTimeout(LONG_TEST_MS);

  test("a hover or a focus on ‹, › and +N paints the outline, leaving removes it, and the stored document does not move", async ({
    page,
  }) => {
    await withSeeded(page, GAP_DESIGN, async (design) => {
      await openEditor(page, design);
      await selectByTap(page, GAP_BODY_ID, GAP_WALL);
      await standFreshlyAt(page, ro.configure.cameraPresets.overview);
      const revisionBefore = await storedRevision(page, design.id);
      const updatedBefore = await updatedAtOf(page);
      const writes = countDesignWrites(page);
      const windows = await cornerWindowsOf(
        page,
        GAP_DESIGN,
        frameBoxOfBody(GAP_DESIGN, GAP_BODY_ID),
      );
      expect(windows, "the selected body's corners on the canvas").toHaveLength(
        CORNERS_PER_FRONT,
      );
      // The scene with the selection on it and nothing hovered. Every later count is how far the scene has moved from
      // this one, so the selection, in both, is not counted, and no colour is named.
      const quiet = await captureSceneAndCorners(page, windows);
      expect(
        await pixelsChangedSince(page, quiet.scene),
        "pixels that moved with nothing hovered",
      ).toBeLessThanOrEqual(MIN_OUTLINE_PIXELS / 8);

      // Two kinds of claim. That the outline is *there* is counted outside the selected body's corner windows, where the
      // dotted box paints along the edges and the selection, whatever it is drawn as, never does: a selection that
      // appeared, vanished or flickered while the pointer was on a handle cannot make the count. That it is *gone* is
      // counted over the whole canvas, which is the stricter claim: nothing anywhere may have moved.
      const outlineOutsideTheCorners = async () =>
        pixelsChangedOutsideTheCorners(
          page,
          quiet,
          await captureSceneAndCorners(page, windows),
        );
      const farFromEveryHandle = await emptyCanvasPointAwayFrom(page);
      const hoverTargets = [
        { name: "‹/› (higher)", handle: moveHandle(page, "higher") },
        { name: "‹/› (lower)", handle: moveHandle(page, "lower") },
        { name: "+N (higher)", handle: extendHandle(page, "higher") },
      ];
      for (const { name, handle } of hoverTargets) {
        await handle.hover();
        await expect
          .poll(outlineOutsideTheCorners, {
            message: `${name}: pixels of the outline while hovered`,
          })
          .toBeGreaterThan(MIN_OUTLINE_PIXELS);
        note(
          `${name} hovered: ${String(await outlineOutsideTheCorners())} pixels moved outside the corner windows, ${String(await pixelsChangedSince(page, quiet.scene))} in all`,
        );

        await page.mouse.move(farFromEveryHandle.x, farFromEveryHandle.y);
        await expect
          .poll(() => pixelsChangedSince(page, quiet.scene), {
            message: `${name}: pixels of the outline once the pointer left`,
          })
          .toBeLessThanOrEqual(MIN_OUTLINE_PIXELS / 8);

        await handle.focus();
        await expect
          .poll(outlineOutsideTheCorners, {
            message: `${name}: pixels of the outline while focused`,
          })
          .toBeGreaterThan(MIN_OUTLINE_PIXELS);
        await handle.blur();
        await expect
          .poll(() => pixelsChangedSince(page, quiet.scene), {
            message: `${name}: pixels of the outline once blurred`,
          })
          .toBeLessThanOrEqual(MIN_OUTLINE_PIXELS / 8);
      }

      await page.waitForTimeout(1500);
      expect(
        writes.count(),
        "design writes sent by hovering and focusing",
      ).toBe(0);
      writes.stop();
      expect(await storedRevision(page, design.id)).toBe(revisionBefore);
      expect(await updatedAtOf(page)).toBe(updatedBefore);
    });
  });

  test("a hover on +N labels the width the column would reach, and a click confirms that same width", async ({
    page,
  }) => {
    await withSeeded(page, GAP_DESIGN, async (design) => {
      await openEditor(page, design);
      await selectByTap(page, GAP_BODY_ID, GAP_WALL);
      await standStillAt(page, ro.configure.cameraPresets.overview);

      await extendHandle(page, "higher").hover();
      await expect(widthTag(page)).toBeVisible();
      const label = (await widthTag(page).textContent()) ?? "";
      const labelledMm = Number(label.replace(/\D/g, ""));
      expect(labelledMm, `the label "${label}" states a width`).toBeGreaterThan(
        0,
      );

      await extendHandle(page, "higher").click();

      await expect
        .poll(() => noticeText(page))
        .toBe(ro.panel.position.confirmExtended(labelledMm));
    });
  });

  test("a refused move shows no outline and a click on it writes nothing", async ({
    page,
    seededDesign,
  }) => {
    await openEditor(page, seededDesign);
    await selectByTap(page, "p0", "A");
    await standStillAt(page, ro.configure.cameraPresets.overview);
    const refused = page.locator(
      '[data-testid="canvas-handle-move"][aria-disabled="true"]',
    );
    expect(
      await refused.count(),
      "p0 beside the corner has a refused move",
    ).toBeGreaterThan(0);
    const quiet = await captureTheScene(page);
    const writes = countDesignWrites(page);

    await refused.first().hover();
    await page.waitForTimeout(400);
    // An absence, so the whole canvas: nothing anywhere may have moved, which is stricter than any window.
    const hovered = await pixelsChangedSince(page, quiet);
    await refused.first().click({ force: true });
    await page.waitForTimeout(1500);

    expect(hovered).toBeLessThanOrEqual(MIN_OUTLINE_PIXELS / 8);
    expect(writes.count()).toBe(0);
    expect(await noticeText(page)).toBe("");
    writes.stop();
  });
});

/** A point on the canvas, away from every handle and over the room's own empty air or wall, to leave a hover at. */
async function emptyCanvasPointAwayFrom(page: Page): Promise<PagePoint> {
  const canvas = (await readScene(page)).canvasBox;
  const candidates: PagePoint[] = [
    { x: canvas.x + 40, y: canvas.y + 120 },
    { x: canvas.x + canvas.width - 40, y: canvas.y + 120 },
    { x: canvas.x + canvas.width / 2, y: canvas.y + 60 },
  ];
  for (const candidate of candidates)
    if (await isCanvasAt(page, candidate)) return candidate;
  throw new Error("no point of the canvas is free of the page's own controls");
}

test.describe("a pointer on a handle", () => {
  test.setTimeout(LONG_TEST_MS);

  test("starts no orbit, a drag beside it does, and a click on it applies exactly one action", async ({
    page,
  }) => {
    await withSeeded(page, GAP_DESIGN, async (design) => {
      await openEditor(page, design);
      await selectByTap(page, GAP_BODY_ID, GAP_WALL);
      await standStillAt(page, ro.configure.cameraPresets.overview);
      const handle = moveHandle(page, "higher");
      const home = await settledCentreOf(handle);
      const revisionBefore = await storedRevision(page, design.id);
      const writes = countDesignWrites(page);

      // Pressed on the handle and dragged away: no orbit, so the handle (which follows the camera) has not moved.
      await page.mouse.move(home.x, home.y);
      await page.mouse.down();
      await page.mouse.move(home.x + ORBIT_DRAG_PX / 2, home.y + 40, {
        steps: 8,
      });
      await page.mouse.move(home.x + ORBIT_DRAG_PX, home.y + 80, { steps: 8 });
      await page.mouse.up();
      await page.waitForTimeout(600);
      const afterHandleDrag = await settledCentreOf(handle);
      expect(
        distance(afterHandleDrag, home),
        "how far the handle moved after a drag that began on it",
      ).toBeLessThan(1);
      expect(writes.count(), "writes after a drag that began on a handle").toBe(
        0,
      );
      expect(await selectedId(page)).toBe(GAP_BODY_ID);

      // Pressed on the canvas beside it and dragged: an orbit, so the projection (and the handle) moves.
      const start = await canvasPointBeside(page, afterHandleDrag);
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(start.x + ORBIT_DRAG_PX / 2, start.y, { steps: 8 });
      await page.mouse.move(start.x + ORBIT_DRAG_PX, start.y, { steps: 8 });
      await page.mouse.up();
      await page.waitForTimeout(800);
      const afterOrbit = await settledCentreOf(handle);
      const orbitedBy = distance(afterOrbit, afterHandleDrag);
      note(
        `a ${String(ORBIT_DRAG_PX)} px drag beside the handle moved it ${orbitedBy.toFixed(0)} px`,
      );
      expect(
        orbitedBy,
        "how far the handle moved after a drag on the canvas beside it",
      ).toBeGreaterThan(20);
      expect(writes.count(), "writes after the orbit").toBe(0);
      expect(
        await selectedId(page),
        "a drag is not a click on the canvas",
      ).toBe(GAP_BODY_ID);
      expect(await storedRevision(page, design.id)).toBe(revisionBefore);

      // A click (under the 7 px slop) on the handle: exactly one write, the body kept selected.
      const target = await settledCentreOf(handle);
      await page.mouse.move(target.x, target.y);
      await page.mouse.down();
      await page.mouse.move(target.x + CLICK_SLOP_PX / 3, target.y);
      await page.mouse.up();
      await waitForFirstSave(page, design, revisionBefore);
      await page.waitForTimeout(1500);
      expect(writes.count(), "writes after one click on a handle").toBe(1);
      expect(await selectedId(page)).toBe(GAP_BODY_ID);
      writes.stop();
    });
  });

  test("a click applies once, confirms it, keeps the camera where it was, and moves the body the way its glyph says", async ({
    page,
  }) => {
    await withSeeded(page, GAP_DESIGN, async (design) => {
      await openEditor(page, design);
      await selectByTap(page, GAP_BODY_ID, GAP_WALL);
      await standFreshlyAt(page, ro.configure.cameraPresets.overview);
      const body = recordIn(recordsOf(KITCHEN_L_DESIGN), GAP_BODY_ID);
      let revision = await storedRevision(page, design.id);

      for (const glyph of ["‹", "›"] as const) {
        const handle = page.locator(
          `[data-testid="canvas-handle-move"][data-glyph="${glyph}"]`,
        );
        if ((await handle.count()) === 0) continue;
        if ((await handle.getAttribute("aria-disabled")) === "true") continue;
        const before = await storedAlongOf(page, design.id, GAP_BODY_ID);
        const camera = await publishedCameraOf(page);
        const settles = await settleCounterOf(page);
        const writes = countDesignWrites(page);

        await handle.click();
        revision = await waitForFirstSave(page, design, revision);
        await page.waitForTimeout(1500);

        const after = await storedAlongOf(page, design.id, GAP_BODY_ID);
        expect(writes.count(), `${glyph}: writes for one click`).toBe(1);
        writes.stop();
        expect(
          await publishedCameraOf(page),
          `${glyph}: the camera after the action`,
        ).toBe(camera);
        expect(
          await settleCounterOf(page),
          `${glyph}: scene settles after the action`,
        ).toBe(settles);
        expect(await selectedId(page)).toBe(GAP_BODY_ID);
        await expect(page.getByTestId("editor-panel")).toBeVisible();
        expect(await noticeText(page)).toBe(
          glyph === "‹"
            ? ro.panel.position.confirmMovedLeft
            : ro.panel.position.confirmMovedRight,
        );

        const shift = await projectedShiftPx(page, {
          record: body,
          fromAlongMm: before,
          toAlongMm: after,
        });
        note(
          `${glyph} moved ${GAP_BODY_ID} ${String(after - before)} mm along the wall, ${shift.toFixed(0)} px on screen`,
        );
        expect(
          Math.sign(shift),
          `${glyph}: the way the body moved on screen`,
        ).toBe(glyph === "‹" ? -1 : 1);
      }
    });
  });
});

async function storedAlongOf(
  page: Page,
  designId: string,
  placementId: string,
): Promise<number> {
  const placement = (await storedPlacements(page, designId)).find(
    ({ id }) => id === placementId,
  );
  if (!placement) throw new Error(`the stored design has no ${placementId}`);
  return placement.alongMm;
}

/** How far the body's centre moved on the page, left negative, between two stored positions along its wall. */
async function projectedShiftPx(
  page: Page,
  input: {
    readonly record: ReturnType<typeof recordIn>;
    readonly fromAlongMm: number;
    readonly toAlongMm: number;
  },
): Promise<number> {
  const at = (alongMm: number) =>
    pagePointOfWorld(
      page,
      worldPointOnWall({
        design: KITCHEN_L_DESIGN,
        record: input.record,
        alongM: alongMm / 1000,
        yM: input.record.frame.y0 + input.record.frame.h / 2,
        depthM: input.record.frame.d,
      }),
    );
  return (await at(input.toAlongMm)).x - (await at(input.fromAlongMm)).x;
}

/** A point on the bare canvas a little way from `handle`, where a drag can begin without touching any control. */
async function canvasPointBeside(
  page: Page,
  handle: PagePoint,
): Promise<PagePoint> {
  const offsets = [
    [-110, -110],
    [110, -110],
    [-110, 110],
    [110, 110],
    [0, -150],
    [0, 150],
  ] as const;
  for (const [dx, dy] of offsets) {
    const candidate = { x: handle.x + dx, y: handle.y + dy };
    if (await isCanvasAt(page, candidate)) return candidate;
  }
  throw new Error("no bare canvas within reach of the handle");
}

test.describe("a neighbour is still selectable while the outline is up", () => {
  test.setTimeout(LONG_TEST_MS);

  /**
   * The click that applies a move leaves the moved body's outline up for a moment. Whether it is up at the tap is told by
   * difference, against the very scene without it: a second minting of the same document, moved by the same click and
   * left until the outline has gone, with the camera and the selection where they were. The two scenes are the same in
   * everything but the outline, so no colour is named and the selection, in both, cancels.
   *
   * The move is applied from the panel's row, so the pointer is in the same place in both scenes and over no handle. A
   * pointer left on a handle draws the hover preview, an outline of its own, which cleared the floor with the applied
   * outline long gone (measured: 6 253 changed pixels with the outline given 2 s to expire and the pointer left on the
   * handle). The capture and the tap follow at once, inside the outline's lifetime, which the test also measures.
   */
  test("a click on the neighbour's front while the outline is up selects it", async ({
    page,
  }) => {
    const [withoutOutline] = await sceneWithoutTheAppliedOutline(
      page,
      applyTheGapMoveFromTheRow,
    );
    if (withoutOutline === undefined) throw new Error("no reference scene");

    await withSeeded(page, GAP_DESIGN, async (design) => {
      await selectTheGapBody(page, design);
      const neighbour = recordIn(recordsOf(KITCHEN_L_DESIGN), GAP_NEIGHBOUR_ID);
      const tap = await neighbourTapPoint(page, neighbour);

      const { scene, appliedAt } = await captureJustAfterApplying(
        page,
        applyTheGapMoveFromTheRow,
      );
      await page.mouse.click(tap.x, tap.y);
      const msFromApplyToTap = (await pageNow(page)) - appliedAt;
      await page.clock.resume();

      const outlined = await pixelsChangedBetween(page, withoutOutline, scene);
      note(`pixels the applied outline drew at the tap: ${String(outlined)}`);
      expect(
        outlined,
        "the applied outline is on the canvas, with the pointer where the reference had it",
      ).toBeGreaterThan(MIN_OUTLINE_PIXELS);
      expect(
        msFromApplyToTap,
        "the tap came while the applied outline was still up",
      ).toBeLessThan(APPLIED_OUTLINE_MS);

      await expect
        .poll(() => selectedId(page), { message: "what the tap selected" })
        .toBe(GAP_NEIGHBOUR_ID);
    });
  });
});

test.describe("the outline of an applied move", () => {
  test.setTimeout(LONG_TEST_MS);

  /**
   * The move a customer makes on the canvas: the click that applies it is followed by the pointer
   * leaving the handle, and `clearPositionPreview` is documented never to cut the outline that click earned
   * (`position-outline.ts`). The reference is the same click and the same departure with the outline given 2 s to
   * expire.
   */
  test("an applied move from a handle keeps its outline up once the pointer has left", async ({
    page,
  }) => {
    const [withoutOutline] = await sceneWithoutTheAppliedOutline(
      page,
      applyTheGapMoveFromTheHandle,
    );
    if (withoutOutline === undefined) throw new Error("no reference scene");

    await withSeeded(page, GAP_DESIGN, async (design) => {
      await selectTheGapBody(page, design);
      const { scene, appliedAt } = await captureJustAfterApplying(
        page,
        applyTheGapMoveFromTheHandle,
      );
      const msFromApplyToCapture = (await pageNow(page)) - appliedAt;

      const outlined = await pixelsChangedBetween(page, withoutOutline, scene);
      note(
        `pixels the applied outline drew once the pointer had left the handle: ${String(outlined)}`,
      );
      expect(
        msFromApplyToCapture,
        "the capture came while the applied outline was still due",
      ).toBeLessThan(APPLIED_OUTLINE_MS);
      expect(
        outlined,
        "the applied outline is on the canvas after the pointer left the handle",
      ).toBeGreaterThan(MIN_OUTLINE_PIXELS);
    });
  });
});

type ApplyTheGapMove = (page: Page) => Promise<void>;

/** The move the panel's row makes into the gap, pressed with the pointer left on the row. The handle's own side, read
 *  from its glyph, names which of the row's two buttons is the same move. */
const applyTheGapMoveFromTheRow: ApplyTheGapMove = async (page) => {
  const glyph = await moveHandle(page, "higher").getAttribute("data-glyph");
  const screenSide = glyph === "‹" ? "left" : "right";
  await page.getByTestId(`position-move-${screenSide}`).click();
};

/** The same move from the canvas handle, then the pointer on to bare canvas, where a click leaves it. */
const applyTheGapMoveFromTheHandle: ApplyTheGapMove = async (page) => {
  const away = await emptyCanvasPointAwayFrom(page);
  await moveHandle(page, "higher").click();
  await page.mouse.move(away.x, away.y);
};

/** The scene on a fresh minting after the move is applied and its outline has had time to expire. Returned in a list
 *  so the one capture outlives the minted design it was taken on. */
async function sceneWithoutTheAppliedOutline(
  page: Page,
  apply: ApplyTheGapMove,
): Promise<CapturedPatch[]> {
  const scenes: CapturedPatch[] = [];
  await withSeeded(page, GAP_DESIGN, async (design) => {
    await selectTheGapBody(page, design);
    await apply(page);
    await page.waitForTimeout(APPLIED_OUTLINE_GONE_MS);
    scenes.push(await captureTheScene(page));
  });
  return scenes;
}

/**
 * Applies the move and captures the scene with the page's clock held, so the outline's timer and the frames that draw
 * it run on page time: a slow machine can no longer let the outline expire before the capture. `appliedAt` is page
 * time too. The clock stays held; a caller that waits on the page afterwards resumes it.
 */
async function captureJustAfterApplying(
  page: Page,
  apply: ApplyTheGapMove,
): Promise<{ scene: CapturedPatch; appliedAt: number }> {
  await holdThePageClock(page);
  const appliedAt = await pageNow(page);
  await apply(page);
  await page.clock.runFor(PAGE_MS_FROM_APPLY_TO_CAPTURE);
  return { scene: await captureTheScene(page), appliedAt };
}

async function holdThePageClock(page: Page): Promise<void> {
  await page.clock.install();
  await page.clock.pauseAt((await pageNow(page)) + CLOCK_HOLD_LEAD_MS);
}

/** The page's own clock, which `page.clock` controls once installed. */
async function pageNow(page: Page): Promise<number> {
  return page.evaluate(() => Date.now());
}

async function selectTheGapBody(
  page: Page,
  design: SeededDesign,
): Promise<void> {
  await openEditor(page, design);
  await selectByTap(page, GAP_BODY_ID, GAP_WALL);
  await standFreshlyAt(page, ro.configure.cameraPresets.overview);
}

/** A point on the neighbour's front that is bare canvas (no handle over it), found through the published camera. */
async function neighbourTapPoint(
  page: Page,
  neighbour: ReturnType<typeof recordIn>,
): Promise<PagePoint> {
  for (const heightM of [0.65, 0.4, 0.8, 1.2, 1.8]) {
    const point = await pagePointOfWorld(
      page,
      worldPointOnWall({
        design: KITCHEN_L_DESIGN,
        record: neighbour,
        alongM: alongOf(neighbour),
        yM: heightM,
        depthM: neighbour.frame.d - 0.02,
      }),
    );
    if (await isCanvasAt(page, point)) return point;
  }
  throw new Error(`no part of ${neighbour.id}'s front is bare canvas`);
}

test.describe("a confirmation does not outlive the screen it was shown on", () => {
  test.setTimeout(LONG_TEST_MS);

  test("coming back from the review, the line of an earlier action is not on the panel", async ({
    page,
  }) => {
    await withSeeded(page, GAP_DESIGN, async (design) => {
      await openEditor(page, design);
      await selectByTap(page, GAP_BODY_ID, GAP_WALL);
      await standStillAt(page, ro.configure.cameraPresets.overview);
      const revision = await storedRevision(page, design.id);
      await moveHandle(page, "higher").click();
      await waitForFirstSave(page, design, revision);
      expect(await noticeText(page)).not.toBe("");

      await page.getByTestId("review-cta").click();
      await page.waitForURL(/\/review/);
      await page.goBack();
      await expect(page.getByTestId("selection-debug")).toBeAttached();
      await page.waitForTimeout(1000);

      const stillSelected = await selectedId(page);
      note(
        `back from the review: selection "${stillSelected}", notice "${await noticeText(page).catch(() => "(no notice)")}"`,
      );
      expect(
        stillSelected,
        "the test only means something if the selection survived the round trip",
      ).toBe(GAP_BODY_ID);
      expect(await page.getByTestId("panel-notice").textContent()).toBe("");
    });
  });
});

test.describe("where the browser cannot write", () => {
  test.setTimeout(LONG_TEST_MS);

  test("a shared link, which can only look, draws no handle over a selected cabinet, while its panel still shows the row", async ({
    page,
    seededDesign,
  }) => {
    await openEditor(page, seededDesign);
    const sharePath = await issueShareLink(page, seededDesign);
    await openSharedDesign(page, sharePath, { locale: "ro" });
    await expect(page.getByTestId("selection-debug")).toBeAttached();
    const id = idsOnWall(KITCHEN_L_DESIGN, "A")[1];
    if (id === undefined)
      throw new Error("the document has no second body on wall A");

    await selectByTap(page, id, "A");

    await expect(page.getByTestId("position-row")).toBeVisible();
    await standStillAt(page, ro.configure.cameraPresets.wallA);
    await page.waitForTimeout(500);
    expect(await everyHandle(page).count()).toBe(0);
    expect(await handleLayer(page).count()).toBe(0);
  });
});
