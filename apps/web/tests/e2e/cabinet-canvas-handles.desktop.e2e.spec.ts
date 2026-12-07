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
  amberPixelsOnCanvas,
  alongOf,
  countDesignWrites,
  extendHandle,
  everyHandle,
  handleLayer,
  moveHandle,
  pageBoxOf,
  pagePointOfWorld,
  publishedCameraOf,
  recordIn,
  recordsOf,
  selectionRedPixelsAround,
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
  issueShareLink,
  openSharedDesign,
  test,
  type SeededDesign,
} from "./support/seeded-design";
import { selectedId } from "./support/u-cutaway-scene";
import { composeKitchen, seedDesign } from "./support/u-design";

const LONG_TEST_MS = 240_000;
/** The tolerance the criterion states: a handle's centre against the projected anchor. */
const ANCHOR_TOLERANCE_PX = 4;
/** The smallest a finger or a pointer can be asked to aim at (DEVELOPMENT-SPEC §10.1). */
const TARGET_PX = 44;
/** An anchor this far outside the canvas has no handle; closer to its edge the handle may or may not be drawn. */
const EDGE_BAND_PX = 24;
/** What the dotted outline of two columns paints over a canvas with nothing else amber in it: measured, with the floor
 *  well under it (the tests print what they saw). */
const MIN_OUTLINE_PIXELS = 400;
/** Pixels of the selection outline's red inside a 16 x 36 window the cabinet's own vertical edge crosses. */
const MIN_EDGE_PIXELS = 30;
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
        const miss = distance(centre, anchor);
        note(
          `${scenario.design.id} wall ${wall} ${found.id} ${label} ${side}: handle ${miss.toFixed(1)} px from the projected edge`,
        );
        expect(
          miss,
          `${label} ${side}: distance to the projected edge`,
        ).toBeLessThanOrEqual(ANCHOR_TOLERANCE_PX);
        const box = await pageBoxOf(handle);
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

test.describe("the handles stand on the cabinet's own drawn edges", () => {
  test.setTimeout(LONG_TEST_MS);

  /** The criterion asks for a capture, not a computation: the selected cabinet's red outline, read off the canvas's
   *  pixels, passes through each handle's centre, and does not pass through a window one cabinet away on the outer side. */
  test("the selection outline crosses each handle's centre in the canvas pixels, at the overview and at wall A", async ({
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

    for (const label of [
      ro.configure.cameraPresets.overview,
      ro.configure.cameraPresets.wallA,
    ]) {
      await standFreshlyAt(page, label);
      const centres: Record<DomainSide, PagePoint> = {
        lower: await settledCentreOf(moveHandle(page, "lower")),
        higher: await settledCentreOf(moveHandle(page, "higher")),
      };
      for (const side of ["lower", "higher"] as const) {
        const own = centres[side];
        const other = centres[side === "lower" ? "higher" : "lower"];
        const outward = own.x < other.x ? -1 : 1;
        const onTheEdge = await selectionRedPixelsAround(page, own, {
          widthPx: 16,
          heightPx: 36,
        });
        const beyond = await selectionRedPixelsAround(
          page,
          { x: own.x + outward * 140, y: own.y },
          { widthPx: 16, heightPx: 36 },
        );
        note(
          `${label} ${side}: ${String(onTheEdge)} outline pixels at the handle, ${String(beyond)} 140 px beyond it`,
        );
        expect(
          onTheEdge,
          `${label} ${side}: outline pixels at the handle`,
        ).toBeGreaterThanOrEqual(MIN_EDGE_PIXELS);
        expect(
          beyond,
          `${label} ${side}: outline pixels beyond the cabinet`,
        ).toBeLessThan(MIN_EDGE_PIXELS / 4);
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
      await standStillAt(page, ro.configure.cameraPresets.overview);
      const revisionBefore = await storedRevision(page, design.id);
      const updatedBefore = await updatedAtOf(page);
      const writes = countDesignWrites(page);
      const quiet = await amberPixelsOnCanvas(page);
      note(`amber pixels with nothing hovered: ${String(quiet)}`);

      const farFromEveryHandle = await emptyCanvasPointAwayFrom(page);
      const hoverTargets = [
        { name: "‹/› (higher)", handle: moveHandle(page, "higher") },
        { name: "‹/› (lower)", handle: moveHandle(page, "lower") },
        { name: "+N (higher)", handle: extendHandle(page, "higher") },
      ];
      for (const { name, handle } of hoverTargets) {
        await handle.hover();
        await expect
          .poll(() => amberPixelsOnCanvas(page), {
            message: `${name}: pixels of the outline while hovered`,
          })
          .toBeGreaterThan(quiet + MIN_OUTLINE_PIXELS);
        note(
          `${name} hovered: ${String(await amberPixelsOnCanvas(page))} amber pixels`,
        );

        await page.mouse.move(farFromEveryHandle.x, farFromEveryHandle.y);
        await expect
          .poll(() => amberPixelsOnCanvas(page), {
            message: `${name}: pixels of the outline once the pointer left`,
          })
          .toBeLessThanOrEqual(quiet + MIN_OUTLINE_PIXELS / 8);

        await handle.focus();
        await expect
          .poll(() => amberPixelsOnCanvas(page), {
            message: `${name}: pixels of the outline while focused`,
          })
          .toBeGreaterThan(quiet + MIN_OUTLINE_PIXELS);
        await handle.blur();
        await expect
          .poll(() => amberPixelsOnCanvas(page), {
            message: `${name}: pixels of the outline once blurred`,
          })
          .toBeLessThanOrEqual(quiet + MIN_OUTLINE_PIXELS / 8);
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
    const quiet = await amberPixelsOnCanvas(page);
    const writes = countDesignWrites(page);

    await refused.first().hover();
    await page.waitForTimeout(400);
    const hovered = await amberPixelsOnCanvas(page);
    await refused.first().click({ force: true });
    await page.waitForTimeout(1500);

    expect(hovered).toBeLessThanOrEqual(quiet + MIN_OUTLINE_PIXELS / 8);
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

  test("a click on the neighbour's front inside the applied outline's moment selects it", async ({
    page,
  }) => {
    await withSeeded(page, GAP_DESIGN, async (design) => {
      await openEditor(page, design);
      await selectByTap(page, GAP_BODY_ID, GAP_WALL);
      await standFreshlyAt(page, ro.configure.cameraPresets.overview);
      const neighbour = recordIn(recordsOf(KITCHEN_L_DESIGN), GAP_NEIGHBOUR_ID);
      const tap = await neighbourTapPoint(page, neighbour);
      const quiet = await amberPixelsOnCanvas(page);

      await moveHandle(page, "higher").click();
      const outlined = await amberPixelsOnCanvas(page);
      note(
        `amber pixels in the applied window: ${String(outlined)} (quiet ${String(quiet)})`,
      );
      expect(
        outlined,
        "the applied outline is on the canvas at the moment of the tap",
      ).toBeGreaterThan(quiet + MIN_OUTLINE_PIXELS);
      await page.mouse.click(tap.x, tap.y);

      await expect
        .poll(() => selectedId(page), { message: "what the tap selected" })
        .toBe(GAP_NEIGHBOUR_ID);
    });
  });
});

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
