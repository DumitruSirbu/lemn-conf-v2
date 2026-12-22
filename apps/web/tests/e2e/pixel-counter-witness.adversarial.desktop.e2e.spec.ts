import {
  freeColourFinish,
  KITCHEN_L_DESIGN,
  materialById,
  paletteFinish,
} from "@lemnaria/configurator-domain";
import type { Finish } from "@lemnaria/configurator-domain";
import {
  CAMERA_PRESETS,
  SELECTION_HIGHLIGHT_COLOR,
} from "@lemnaria/three-adapter";
import { expect, type Page } from "@playwright/test";

import { ro } from "../support/romanian-content.e2e";
import { recordIn, recordsOf, standFreshlyAt } from "./support/canvas-handles";
import { rectsOverlap } from "./support/corner-window";
import {
  FAR_BASE_CABINET,
  SINK_CABINET_FULL_WIDTH,
} from "./support/desktop-scene-points";
import { readSelection } from "./support/panel";
import {
  MARK_MIN_RED_EXCESS_OVER_ANY_FINISH,
  captureCanvasOnly,
  captureCanvasOnlyEach,
  countChangedPixels,
  countPixelsIn,
  toHex,
  type CapturedPatch,
} from "./support/pixels";
import {
  CORNERS_PER_FRONT,
  captureCorners,
  cornerWindowsOf,
  expectEveryCornerPaints,
  expectReferenceClearOfEveryWindow,
  frameBoxOfBody,
} from "./support/selection-corners";
import { frontRectangleInside } from "./support/selection-marks";
import {
  openSeededDesign,
  test,
  type SeededDesign,
} from "./support/seeded-design";

const SCENE_SETTLE_MS = 2500;
const RENDER_SETTLE_MS = 400;

/** `editor-rail.desktop.e2e.spec.ts`'s measured floor and its slack over a measured zero. */
const NOISE_FLOOR = 8;
const MAX_UNCHANGED_PIXELS = 10;

/** The face is compared inset by this much from the frame's projected front, past the width of a mark's line. */
const INSET_OF_THE_FACE_PX = 3;

/** `overflow-mark.e2e.spec.ts`'s slack for an absence, shared so the two files agree on what "no mark on screen"
 *  means. The threshold is not shared: see `support/pixels.ts`. */
const MAX_ABSENT_MARK_PIXELS = 40;

const MARK = {
  kind: "redTint",
  minExcess: MARK_MIN_RED_EXCESS_OVER_ANY_FINISH,
} as const;

const MDF = "material.painted-mdf";
const VENEER = "material.veneer";

/**
 * The two woods and where each one's red excess stops, so "under the threshold" is a separation. Each
 * `ceilingRedExcess` is a dense edge measured on the running app (oak max 76, 51 841 pixels at 72; walnut max 51,
 * 27 879 at 45). Counting at the edge and at the threshold brackets the wood: a tone-mapping change that pushes it up
 * fails the first, one that stops rendering it warm fails the second. One "under 80" would pass on a grey kitchen.
 */
const UNMARKED_WOODS = [
  {
    name: "oak, the veneer tier's own declared default",
    finish: materialById(VENEER).defaultFinish,
    ceilingRedExcess: 72,
  },
  {
    name: "walnut",
    finish: paletteFinish("veneer.nuc"),
    ceilingRedExcess: 45,
  },
] as const;

/** Under half of the smaller pile above, so a camera or tone-mapping nudge has room to move the population without
 *  hiding a regression. */
const MIN_WOOD_CEILING_PIXELS = 10_000;
/** The unpainted seeded design reads 16 at the lower of the two edges. */
const MAX_UNPAINTED_CEILING_PIXELS = 100;

/**
 * Repaints the stored seeded kitchen in one finish on one material, from the document the API returned, and returns
 * what the saved document then wears. It writes the colour at both levels (ADR 0099 Amendment B): a structural body
 * follows `settings.finish` and `drawnFinishOf` ignores `placement.body.finish` for it, so one level alone leaves the
 * structural bodies on the material's declared default (oak for veneer).
 */
async function storeAKitchenWearing(
  page: Page,
  stored: SeededDesign,
  wearing: { readonly materialTierId: string; readonly finish: Finish },
): Promise<StoredKitchenColour> {
  const result = await page.evaluate(
    async (target: {
      id: string;
      revision: string;
      materialTierId: string;
      finish: Finish;
    }) => {
      const loaded = await fetch(`/api/designs/${target.id}`);
      const { design } = (await loaded.json()) as {
        design: {
          settings?: Record<string, unknown>;
          placements: { body: Record<string, unknown> }[];
        };
      };
      const painted = {
        ...design,
        settings: {
          ...design.settings,
          materialTierId: target.materialTierId,
          finish: target.finish,
        },
        placements: design.placements.map((placement) => ({
          ...placement,
          body: { ...placement.body, finish: target.finish },
        })),
      };
      const saved = await fetch(`/api/designs/${target.id}`, {
        method: "PUT",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          "x-expected-revision": target.revision,
        },
        body: JSON.stringify(painted),
      });
      return {
        status: saved.status,
        placements: painted.placements.length,
        kitchenFinish: JSON.stringify(painted.settings.finish),
        finishes: [
          ...new Set(
            painted.placements.map((placement) =>
              JSON.stringify(placement.body.finish),
            ),
          ),
        ],
      };
    },
    { ...stored, ...wearing },
  );

  expect(result.status).toBe(200);
  return {
    placements: result.placements,
    kitchenFinish: result.kitchenFinish,
    finishes: result.finishes,
  };
}

/** What the repainted document says about colour, at both of the levels `drawnFinishOf` reads. */
interface StoredKitchenColour {
  readonly placements: number;
  readonly kitchenFinish: string;
  readonly finishes: string[];
}

/** The fixture property every colour-keyed count below rests on: the whole kitchen wears one known finish, at both
 *  levels, since a body that follows the kitchen reads only one of them (see `storeAKitchenWearing`). */
function expectTheWholeKitchenWears(
  stored: StoredKitchenColour,
  finish: Finish,
): void {
  expect(stored.placements).toBeGreaterThan(0);
  expect(stored.kitchenFinish).toBe(JSON.stringify(finish));
  expect(stored.finishes).toEqual([JSON.stringify(finish)]);
}

async function openAndSettle(page: Page, design: SeededDesign): Promise<void> {
  await openSeededDesign(page, design);
  await expect(async () => {
    expect((await readSelection(page)).probe).toBe("on");
  }).toPass({ timeout: 15_000 });
  await page.waitForTimeout(SCENE_SETTLE_MS);
}

async function clickScene(
  page: Page,
  position: { x: number; y: number },
): Promise<void> {
  await page.mouse.click(position.x, position.y);
  await page.waitForTimeout(RENDER_SETTLE_MS);
}

async function selectInRail(page: Page, id: string): Promise<void> {
  await expect(async () => {
    expect((await readSelection(page)).selectionId).toBe(id);
  }).toPass({ timeout: 5000 });
}

/** The scene's own pixels: the controls and the room card lie over the canvas, and their text would be counted as wood. */
async function wholeCanvas(page: Page): Promise<CapturedPatch> {
  const box = await page.locator("canvas").boundingBox();
  if (!box) throw new Error("the scene canvas has no layout box");
  return captureCanvasOnly(page, {
    x: Math.round(box.x),
    y: Math.round(box.y),
    width: Math.round(box.width),
    height: Math.round(box.height),
  });
}

/**
 * Owner ruling 2026-12-06: no outline, no tint, no rim. Four corner marks stand outside the front rectangle, so a front
 * painted the marks' own hex cannot hide them, and nothing of the selection lies on the front. This replaces the rim
 * case (ADR 0107 decision 5), whose subject, the near-black casing, is no longer drawn: the guarantee is now that the
 * marks stand off the front. On a kitchen painted the selection's own colour, each of the sink's four corner windows
 * changes when it is selected against another body selected, and its front rectangle, inset 3 px, does not.
 */
test("on a front painted the marks' own colour, the corner marks stand off the front: its corners change and its face does not", async ({
  page,
  seededDesign,
}) => {
  const finish = freeColourFinish(toHex(SELECTION_HIGHLIGHT_COLOR));
  expectTheWholeKitchenWears(
    await storeAKitchenWearing(page, seededDesign, {
      materialTierId: MDF,
      finish,
    }),
    finish,
  );
  await openAndSettle(page, seededDesign);

  await clickScene(page, SINK_CABINET_FULL_WIDTH);
  await selectInRail(page, "p0");
  await standFreshlyAt(page, ro.configure.cameraPresets.overview);
  const sink = frameBoxOfBody(KITCHEN_L_DESIGN, "p0");
  const far = frameBoxOfBody(KITCHEN_L_DESIGN, "p2");
  const windows = await cornerWindowsOf(page, KITCHEN_L_DESIGN, sink);
  await expectReferenceClearOfEveryWindow(page, {
    label:
      "the sink's corners on a kitchen painted the marks' colour, p2 as the reference",
    design: KITCHEN_L_DESIGN,
    reference: far,
    windows,
  });
  const face = await frontRectangleInside(
    page,
    KITCHEN_L_DESIGN,
    recordIn(recordsOf(KITCHEN_L_DESIGN), "p0").frame,
    INSET_OF_THE_FACE_PX,
  );
  const farWindows = await cornerWindowsOf(page, KITCHEN_L_DESIGN, far);
  for (const { name, window } of farWindows)
    expect(
      rectsOverlap(face, window),
      `p2's ${name} window does not reach the sink's face`,
    ).toBe(false);
  const cornersWhileSelected = await captureCorners(page, windows);
  const [faceWhileSelected] = await captureCanvasOnlyEach(page, [face]);

  await clickScene(page, FAR_BASE_CABINET);
  await selectInRail(page, "p2");
  const cornersWhileAnotherSelected = await captureCorners(page, windows);
  const [faceWhileAnotherSelected] = await captureCanvasOnlyEach(page, [face]);

  await expectEveryCornerPaints(page, {
    label: "p0 on a kitchen painted the marks' colour, against p2",
    windows,
    whileSelected: cornersWhileSelected,
    whileAnotherIsSelected: cornersWhileAnotherSelected,
    minimumWindows: CORNERS_PER_FRONT,
  });
  if (faceWhileSelected === undefined || faceWhileAnotherSelected === undefined)
    throw new Error("the sink's face has no capture");
  const faceChanged = await countChangedPixels(
    page,
    faceWhileAnotherSelected,
    faceWhileSelected,
    NOISE_FLOOR,
  );
  console.info(
    `[measured] the sink's face changed ${String(faceChanged)} pixels when selected`,
  );
  expect(faceChanged, "the sink's face, inset 3 px").toBeLessThanOrEqual(
    MAX_UNCHANGED_PIXELS,
  );
});

/**
 * Where each wood's red excess stops, against the threshold that has to clear it (ADR 0091 models 137, which the
 * renderer does not reach). Both woods are photographed on documents that say what their names claim, each bracketed.
 */
for (const wood of UNMARKED_WOODS) {
  test(`an unmarked kitchen in ${wood.name} stays under the mark counter in every preset`, async ({
    page,
    seededDesign,
  }) => {
    expectTheWholeKitchenWears(
      await storeAKitchenWearing(page, seededDesign, {
        materialTierId: VENEER,
        finish: wood.finish,
      }),
      wood.finish,
    );
    await openAndSettle(page, seededDesign);

    // Nothing is selected: the selection's own colour clears the mark's threshold and would be counted as a wash.
    expect((await readSelection(page)).selectionId).toBe("");

    const presetButtons = page.locator('[role="group"] button');
    const ceiling = {
      kind: "redTint",
      minExcess: wood.ceilingRedExcess,
    } as const;
    for (const [index, preset] of CAMERA_PRESETS.entries()) {
      if (index > 0) {
        await presetButtons.nth(index).click();
        await page.waitForTimeout(SCENE_SETTLE_MS);
      }
      const scene = await wholeCanvas(page);

      expect(
        await countPixelsIn(page, scene, MARK),
        `${preset.id}: the wood does not clear the mark's threshold`,
      ).toBeLessThanOrEqual(MAX_ABSENT_MARK_PIXELS);
      expect(
        await countPixelsIn(page, scene, ceiling),
        `${preset.id}: the wood is still rendered warm right up to its own edge`,
      ).toBeGreaterThanOrEqual(MIN_WOOD_CEILING_PIXELS);
    }
  });
}

/** The control for the cases above: the design the shipped mark gate photographs is nowhere near either wood's edge,
 *  so that gate lives on no margin. */
test("the design the mark gate photographs leaves both woods' bands empty", async ({
  page,
  seededDesign,
}) => {
  await openSeededDesign(page, seededDesign);
  await page.waitForTimeout(SCENE_SETTLE_MS);
  expect((await readSelection(page)).selectionId).toBe("");

  const scene = await wholeCanvas(page);
  expect(await countPixelsIn(page, scene, MARK)).toBeLessThanOrEqual(
    MAX_ABSENT_MARK_PIXELS,
  );
  for (const wood of UNMARKED_WOODS) {
    expect(
      await countPixelsIn(page, scene, {
        kind: "redTint",
        minExcess: wood.ceilingRedExcess,
      }),
      `the seeded design at ${wood.name}'s own edge`,
    ).toBeLessThanOrEqual(MAX_UNPAINTED_CEILING_PIXELS);
  }
});

/**
 * The noise floor's one measured non-zero: a preset switched away and back leaves 85 pixels different at a floor of
 * 0, each by less than 4, so the declared floor of 8 absorbs them. This notices if the drift grows.
 */
test("a camera preset round-trip leaves the canvas unchanged at the declared noise floor", async ({
  page,
  seededDesign,
}) => {
  await openSeededDesign(page, seededDesign);
  await page.waitForTimeout(SCENE_SETTLE_MS);

  const before = await wholeCanvas(page);
  const presetButtons = page.locator('[role="group"] button');
  expect(await presetButtons.count()).toBe(CAMERA_PRESETS.length);

  await presetButtons.nth(1).click();
  await page.waitForTimeout(SCENE_SETTLE_MS);
  await presetButtons.nth(0).click();
  await page.waitForTimeout(SCENE_SETTLE_MS);
  await expect(presetButtons.nth(0)).toHaveAttribute("aria-pressed", "true");

  const after = await wholeCanvas(page);
  expect(
    await countChangedPixels(page, before, after, NOISE_FLOOR),
  ).toBeLessThanOrEqual(MAX_UNCHANGED_PIXELS);
});
