import {
  KITCHEN_L_DESIGN,
  NARROWED_ROOM_OVERFLOWING_DESIGN,
  freeColourFinish,
  paletteFinish,
  type Design,
  type Finish,
} from "@lemnaria/configurator-domain";
import {
  CAMERA_PRESETS,
  OVERFLOW_MARK_COLOR,
  SELECTION_HIGHLIGHT_COLOR,
} from "@lemnaria/three-adapter";
import { expect, type Page } from "@playwright/test";

import { ro } from "../support/romanian-content.e2e";
import { standFreshlyAt } from "./support/canvas-handles";
import {
  FAR_BASE_CABINET,
  FRIDGE,
  NARROWED_ROOM,
  SINK_CABINET_FULL_WIDTH,
  SINK_PATCH,
} from "./support/desktop-scene-points";
import {
  CAPTURE_NOISE_FLOOR,
  MARK_MIN_RED_EXCESS_OVER_ANY_FINISH,
  capturePatch,
  captureCanvasOnly,
  countChangedPixels,
  countPixelsIn,
  toHex,
  toRgb,
  type CapturedPatch,
  type PixelRect,
} from "./support/pixels";
import { readSelection } from "./support/panel";
import {
  CORNERS_PER_FRONT,
  MAX_UNCHANGED_PIXELS,
  captureCorners,
  changedPixelsPerCorner,
  cornerWindowsOf,
  expectEveryCornerPaints,
  expectReferenceClearOfEveryWindow,
  frameBoxOfBody,
  type CornerWindow,
} from "./support/selection-corners";
import {
  FIRST_FRAME_FREEZE_TIMEOUT_MS,
  openSeededDesign,
  test,
  type SeededDesign,
} from "./support/seeded-design";

/**
 * Each case stores a kitchen painted a colour the seeded design never wears, measures what a retired counter
 * (`near`, `redTint`, `blueTint`) reports with the counted thing not on screen, and measures the differencing
 * counter on the same captures: the seeded design alone never broke the old counters.
 *
 * The fixture writes only `placement.body.finish`; a structural body follows the kitchen's colour (ADR 0099
 * Amendment B), so fronts wear the named finish over structural bodies in `material.veneer`'s default. Oak reaches a
 * red excess of 76, hence the mark threshold of 80 (`support/pixels.ts`). Every design minted here is deleted
 * afterwards (ADR 0006).
 */

/** `p2`'s region on the narrowed-room document, projected identically by both documents; the taps and the sink patch
 *  are `editor-rail.desktop.e2e.spec.ts`'s, so a patch of its own would measure a different thing. */
const MARKED_BODY_PATCH: PixelRect = NARROWED_ROOM.markedBodyPatch;

const SCENE_SETTLE_MS = 2500;
const RENDER_SETTLE_MS = 400;

/** What a retired counter must report before it is called broken: above the 3 603 `near` reads on the seeded design
 *  when the sink cabinet really is selected, so each witness is a false positive larger than a true one. */
const MIN_WITNESS_PIXELS = 5000;

/**
 * The fronts that break a colour counter are derived from the constant the scene paints the selection with, never
 * typed: a literal would go on describing a colour the product has stopped using. The exact colour, and a neighbour
 * of it that is 20 % darker in every channel.
 */
const SELECTION_COLOUR_HEX = toHex(SELECTION_HIGHLIGHT_COLOR);
const NEAR_NEIGHBOUR_SCALE = 0.8;
const NEAR_NEIGHBOUR_HEX = toHex(
  toRgb(SELECTION_HIGHLIGHT_COLOR).reduce(
    (packed, channel) =>
      packed * 256 + Math.round(channel * NEAR_NEIGHBOUR_SCALE),
    0,
  ),
);

/**
 * A loud red the selection never wears, for the one counter that keys on red excess alone (the overflow mark's). It is
 * not derived from the selection's constant on purpose: the mark's counter has to be broken by a finish whatever the
 * selection looks like.
 */
const LOUD_RED_HEX = "#d00000";

const HIGHLIGHT = {
  kind: "near",
  color: toRgb(SELECTION_HIGHLIGHT_COLOR),
  tolerance: 60,
} as const;
const VOID_FILL = { kind: "blueTint", minExcess: 25 } as const;
/** Read from `support/pixels.ts`: every document photographed here wears a finish, including two woods. */
const MARK = {
  kind: "redTint",
  minExcess: MARK_MIN_RED_EXCESS_OVER_ANY_FINISH,
} as const;

/** `overflow-mark.e2e.spec.ts`'s own slack for an absence; the slack is shared, the threshold is not (see `MARK`). */
const MAX_ABSENT_MARK_PIXELS = 40;
const MIN_MARK_PIXELS = 2000;
/**
 * The least the selection adds, in one corner window, to the mark counter's total. A presence floor, not the size of
 * the selection: the counter reads a pixel as the mark only from a red excess of 80, and the selection's own colour
 * clears it (asserted below from the exported constant, which the scene paints without tone mapping), but only a pixel
 * the stroke covers wholly is that colour. An antialiased edge pixel is a blend with whatever stands behind it and may
 * fall short. A stroke 3 px wide leaves at least two wholly covered pixels across at any sub-pixel offset, so one leg
 * of three pixels or more adds 6 or more, whatever the outline, or the corner marks (legs of about 14 px, two to a
 * corner), draw.
 */
const MIN_SELECTION_READ_AS_MARK_PIXELS = 6;

const MDF = "material.painted-mdf";
const VENEER = "material.veneer";

/** The three states of the sink, captured with the rail open in all three so canvas size, camera and design are
 *  identical between them: the patch the colour counters read, and the sink's four corner windows the differencing
 *  counter reads. */
interface SinkStates {
  readonly windows: readonly CornerWindow[];
  readonly patches: {
    readonly whileSelected: CapturedPatch;
    readonly whileAnotherSelected: CapturedPatch;
    readonly whileAThirdSelected: CapturedPatch;
  };
  readonly corners: {
    readonly whileSelected: readonly CapturedPatch[];
    readonly whileAnotherSelected: readonly CapturedPatch[];
    readonly whileAThirdSelected: readonly CapturedPatch[];
  };
}

/**
 * Repaints the stored seeded kitchen in one finish on one material and, given a width, narrows wall A under the run
 * standing on it. Returns the ids past the wall's end. `materialTierId` lives in `settings`: `CurrentDesignSchema`
 * is strict, so a sibling key at the top level is a 400, not a save.
 */
async function storeAKitchenWearing(
  page: Page,
  seededDesign: SeededDesign,
  wearing: {
    readonly materialTierId: string;
    readonly finish: Finish;
    readonly roomWidthMm?: number;
  },
): Promise<readonly string[]> {
  const result = await page.evaluate(
    async (target: {
      id: string;
      revision: string;
      materialTierId: string;
      finish: Finish;
      roomWidthMm?: number;
    }) => {
      const loaded = await fetch(`/api/designs/${target.id}`);
      const { design } = (await loaded.json()) as {
        design: {
          room: { widthMm: number; depthMm: number };
          settings?: Record<string, unknown>;
          placements: {
            id: string;
            wall: string;
            alongMm: number;
            body: Record<string, unknown> & { widthMm: number };
          }[];
        };
      };
      const painted = {
        ...design,
        room: {
          ...design.room,
          widthMm: target.roomWidthMm ?? design.room.widthMm,
        },
        // The stamped whole-kitchen colour (R4b3) belongs to the melamine tier; each body wears its own finish here, so
        // the global one is left out (JSON drops `undefined`) as it was when a new kitchen carried none.
        settings: {
          ...design.settings,
          materialTierId: target.materialTierId,
          finish: undefined,
        },
        placements: design.placements.map((placement) => ({
          ...placement,
          body: { ...placement.body, finish: target.finish },
        })),
      };
      const overflowing = painted.placements
        .filter(
          (placement) =>
            placement.alongMm + placement.body.widthMm / 2 >
            (placement.wall === "A"
              ? painted.room.widthMm
              : painted.room.depthMm),
        )
        .map((placement) => placement.id);

      const saved = await fetch(`/api/designs/${target.id}`, {
        method: "PUT",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          "x-expected-revision": target.revision,
        },
        body: JSON.stringify(painted),
      });
      return { status: saved.status, overflowing };
    },
    { ...seededDesign, ...wearing },
  );

  expect(result.status).toBe(200);
  return result.overflowing;
}

/** The counterpart of `editor-rail.desktop.e2e.spec.ts`'s fixture assertion, negated: this is the
 *  state that file's blue counter is not allowed to be measured in, reached deliberately. */
async function expectEveryPlacementWears(
  page: Page,
  designId: string,
  finish: Finish,
): Promise<void> {
  const worn = await page.evaluate(async (id: string) => {
    const loaded = await fetch(`/api/designs/${id}`);
    const { design } = (await loaded.json()) as {
      design: { placements: { body: { finish?: unknown } }[] };
    };
    return {
      placements: design.placements.length,
      finishes: [
        ...new Set(
          design.placements.map((placement) =>
            JSON.stringify(placement.body.finish),
          ),
        ),
      ],
    };
  }, designId);

  expect(worn.placements).toBeGreaterThan(0);
  expect(worn.finishes).toEqual([JSON.stringify(finish)]);
}

async function openAndSettle(page: Page, design: SeededDesign): Promise<void> {
  await openSeededDesign(page, design);
  await expect(async () => {
    expect((await readSelection(page)).probe).toBe("on");
  }).toPass({ timeout: FIRST_FRAME_FREEZE_TIMEOUT_MS });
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

async function changedPixels(
  page: Page,
  before: CapturedPatch,
  after: CapturedPatch,
): Promise<number> {
  return countChangedPixels(page, before, after, CAPTURE_NOISE_FLOOR);
}

/**
 * Selects the sink cabinet, then two other bodies, capturing the sink in each state. The first tap is full-width and
 * the two after it are rail-open: the same world point is not the same pixel once the rail has taken its 420 px, so
 * the order is fixed. The camera is republished at the narrowed canvas before the windows are projected.
 */
async function captureSinkStates(
  page: Page,
  design: Design = KITCHEN_L_DESIGN,
): Promise<SinkStates> {
  await clickScene(page, SINK_CABINET_FULL_WIDTH);
  await selectInRail(page, "p0");
  await standFreshlyAt(page, ro.configure.cameraPresets.overview);
  const windows = await cornerWindowsOf(
    page,
    design,
    frameBoxOfBody(design, "p0"),
  );
  for (const referenceId of ["p2", "p7"])
    await expectReferenceClearOfEveryWindow(page, {
      label: `the sink's corners, ${referenceId} as the reference`,
      design,
      reference: frameBoxOfBody(design, referenceId),
      windows,
    });
  const whileSelected = await captureSink(page, windows);

  await clickScene(page, FAR_BASE_CABINET);
  await selectInRail(page, "p2");
  const whileAnotherSelected = await captureSink(page, windows);

  await clickScene(page, FRIDGE);
  await selectInRail(page, "p7");
  const whileAThirdSelected = await captureSink(page, windows);

  return {
    windows,
    patches: {
      whileSelected: whileSelected.patch,
      whileAnotherSelected: whileAnotherSelected.patch,
      whileAThirdSelected: whileAThirdSelected.patch,
    },
    corners: {
      whileSelected: whileSelected.corners,
      whileAnotherSelected: whileAnotherSelected.corners,
      whileAThirdSelected: whileAThirdSelected.corners,
    },
  };
}

async function captureSink(
  page: Page,
  windows: readonly CornerWindow[],
): Promise<{ patch: CapturedPatch; corners: CapturedPatch[] }> {
  return {
    patch: await captureCanvasOnly(page, SINK_PATCH),
    corners: await captureCorners(page, windows),
  };
}

/**
 * Moves, in every corner window of the sink, when this body's selection changes, and does not move between two states
 * that both leave it unselected.
 */
async function expectTheDifferencingCounterIsUnmoved(
  page: Page,
  states: SinkStates,
): Promise<void> {
  await expectEveryCornerPaints(page, {
    label: "the sink selected against another body selected",
    windows: states.windows,
    whileSelected: states.corners.whileSelected,
    whileAnotherIsSelected: states.corners.whileAnotherSelected,
    minimumWindows: CORNERS_PER_FRONT,
  });
  const unmoved = await changedPixelsPerCorner(
    page,
    states.corners.whileAnotherSelected,
    states.corners.whileAThirdSelected,
  );
  for (const count of unmoved)
    expect(count).toBeLessThanOrEqual(MAX_UNCHANGED_PIXELS);
  expect(
    await changedPixels(
      page,
      states.patches.whileAnotherSelected,
      states.patches.whileAThirdSelected,
    ),
  ).toBeLessThanOrEqual(MAX_UNCHANGED_PIXELS);
}

/**
 * The outline stays visible against a front painted close to its own colour: a near neighbour of the highlight's hex
 * and one wood (the exact hex is the next case, which ends on the same measurement). `selection-outline.ts` adds a
 * near-black casing under the red core; this measures it on the running app, where tone mapping, the real materials
 * and the real line widths are involved.
 */
for (const [label, materialTierId, finish] of [
  [
    "a near neighbour of the highlight's own hex",
    MDF,
    freeColourFinish(NEAR_NEIGHBOUR_HEX),
  ],
  ["a wood", VENEER, paletteFinish("veneer.nuc")],
] as const) {
  test(`the outline is still counted over a front wearing ${label}`, async ({
    page,
    seededDesign,
  }) => {
    await storeAKitchenWearing(page, seededDesign, { materialTierId, finish });
    await expectEveryPlacementWears(page, seededDesign.id, finish);
    await openAndSettle(page, seededDesign);

    await expectTheDifferencingCounterIsUnmoved(
      page,
      await captureSinkStates(page),
    );
  });
}

test("a front painted the highlight's own colour breaks the colour counter and not the differencing one", async ({
  page,
  seededDesign,
}) => {
  const finish = freeColourFinish(SELECTION_COLOUR_HEX);
  await storeAKitchenWearing(page, seededDesign, {
    materialTierId: MDF,
    finish,
  });
  await expectEveryPlacementWears(page, seededDesign.id, finish);
  await openAndSettle(page, seededDesign);

  const states = await captureSinkStates(page);

  // The witness: neither state has the sink cabinet selected, yet the retired counter reports a full patch of
  // highlight in both.
  expect(
    await countPixelsIn(page, states.patches.whileAnotherSelected, HIGHLIGHT),
  ).toBeGreaterThanOrEqual(MIN_WITNESS_PIXELS);
  expect(
    await countPixelsIn(page, states.patches.whileAThirdSelected, HIGHLIGHT),
  ).toBeGreaterThanOrEqual(MIN_WITNESS_PIXELS);

  await expectTheDifferencingCounterIsUnmoved(page, states);
});

/**
 * The overflow mark's counter keys on red excess alone, so a front that is loudly red breaks it on a document with no
 * mark anywhere. The finish is a red of its own and not the selection's colour: this witness does not depend on what
 * the selection looks like.
 */
test("a loud red front breaks the mark's counter and not the differencing one", async ({
  page,
  seededDesign,
}) => {
  const finish = freeColourFinish(LOUD_RED_HEX);
  await storeAKitchenWearing(page, seededDesign, {
    materialTierId: MDF,
    finish,
  });
  await expectEveryPlacementWears(page, seededDesign.id, finish);
  await openAndSettle(page, seededDesign);

  const states = await captureSinkStates(page);

  expect(
    await countPixelsIn(page, states.patches.whileAnotherSelected, MARK),
  ).toBeGreaterThanOrEqual(MIN_WITNESS_PIXELS);

  await expectTheDifferencingCounterIsUnmoved(page, states);
});

test("a blue front breaks the void's fill counter and not the differencing one", async ({
  page,
  seededDesign,
}) => {
  const finish = freeColourFinish("#2d5fff");
  await storeAKitchenWearing(page, seededDesign, {
    materialTierId: MDF,
    finish,
  });
  // The premise `editor-rail.desktop.e2e.spec.ts` asserts before it counts blue, reached from the other side.
  await expectEveryPlacementWears(page, seededDesign.id, finish);
  await openAndSettle(page, seededDesign);

  const states = await captureSinkStates(page);

  // The sink patch is a cabinet's region on a fully occupied kitchen — `KITCHEN_L_DESIGN` has no
  // opening in it and nothing here deletes a body — so every blue pixel the counter finds is a void
  // that is not there.
  expect((await readSelection(page)).selectionKind).toBe("placement");
  expect(
    await countPixelsIn(page, states.patches.whileAnotherSelected, VOID_FILL),
  ).toBeGreaterThanOrEqual(MIN_WITNESS_PIXELS);

  await expectTheDifferencingCounterIsUnmoved(page, states);
});

test("a wood kitchen does not reach the mark's red excess on the real render, in any preset", async ({
  page,
  seededDesign,
}) => {
  const finish = paletteFinish("veneer.nuc");
  await storeAKitchenWearing(page, seededDesign, {
    materialTierId: VENEER,
    finish,
  });
  await expectEveryPlacementWears(page, seededDesign.id, finish);
  await openAndSettle(page, seededDesign);

  // Nothing is selected, so no outline is on screen and the whole canvas is the kitchen — which is
  // the state `overflow-mark.e2e.spec.ts` counts its control in.
  const presetButtons = page.locator('[role="group"] button');
  for (const [index, preset] of CAMERA_PRESETS.entries()) {
    if (index > 0) {
      await presetButtons.nth(index).click();
      await page.waitForTimeout(SCENE_SETTLE_MS);
    }
    await expect(presetButtons.nth(index)).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    const canvas = await page.locator("canvas").boundingBox();
    if (!canvas) throw new Error("the scene canvas has no layout box");
    const scene = await capturePatch(page, {
      x: Math.round(canvas.x),
      y: Math.round(canvas.y),
      width: Math.round(canvas.width),
      height: Math.round(canvas.height),
    });

    // The fronts are walnut and the structural bodies oak, so this covers the higher of the two woods too; oak
    // reaches 76, hence the threshold of 80.
    expect(
      await countPixelsIn(page, scene, MARK),
      `${preset.id}: veneer.nuc red excess`,
    ).toBeLessThanOrEqual(MAX_ABSENT_MARK_PIXELS);
  }
});

test("on a marked walnut kitchen the mark and the selection are each attributed to the right body", async ({
  page,
  seededDesign,
}) => {
  const finish = paletteFinish("veneer.nuc");
  const overflowing = await storeAKitchenWearing(page, seededDesign, {
    materialTierId: VENEER,
    finish,
    roomWidthMm: NARROWED_ROOM_OVERFLOWING_DESIGN.room.widthMm,
  });
  // `p2` is past the end of its wall, `p0` is not; read off the document rather than restated.
  expect(overflowing).toContain("p2");
  expect(overflowing).not.toContain("p0");
  await openAndSettle(page, seededDesign);

  const narrowed = NARROWED_ROOM_OVERFLOWING_DESIGN;
  await clickScene(page, NARROWED_ROOM.sinkCabinetFullWidth);
  await selectInRail(page, "p0");
  await standFreshlyAt(page, ro.configure.cameraPresets.overview);
  const sinkWindows = await cornerWindowsOf(
    page,
    narrowed,
    frameBoxOfBody(narrowed, "p0"),
  );
  const markedWindows = await cornerWindowsOf(
    page,
    narrowed,
    frameBoxOfBody(narrowed, "p2"),
  );
  await expectReferenceClearOfEveryWindow(page, {
    label: "the sink's corners, the marked body as the reference",
    design: narrowed,
    reference: frameBoxOfBody(narrowed, "p2"),
    windows: sinkWindows,
  });
  await expectReferenceClearOfEveryWindow(page, {
    label: "the marked body's corners, the sink as the reference",
    design: narrowed,
    reference: frameBoxOfBody(narrowed, "p0"),
    windows: markedWindows,
  });
  const sinkCornersWithTheSinkSelected = await captureCorners(
    page,
    sinkWindows,
  );
  const markedCornersWithTheSinkSelected = await captureCorners(
    page,
    markedWindows,
  );
  const markedCornersAgain = await captureCorners(page, markedWindows);
  const markedWithTheSinkSelected = await captureCanvasOnly(
    page,
    MARKED_BODY_PATCH,
  );

  await clickScene(page, NARROWED_ROOM.farBaseCabinet);
  await selectInRail(page, "p2");
  const sinkCornersWithTheMarkedBodySelected = await captureCorners(
    page,
    sinkWindows,
  );
  const markedCornersWithTheMarkedBodySelected = await captureCorners(
    page,
    markedWindows,
  );
  const sinkWithTheMarkedBodySelected = await captureCanvasOnly(
    page,
    NARROWED_ROOM.sinkPatch,
  );
  const markedWithTheMarkedBodySelected = await captureCanvasOnly(
    page,
    MARKED_BODY_PATCH,
  );

  // The noise floor on this document, in this state: a wash on screen changes nothing about it.
  for (const count of await changedPixelsPerCorner(
    page,
    markedCornersWithTheSinkSelected,
    markedCornersAgain,
  ))
    expect(count).toBe(0);

  // The selection is attributed by difference: each body's corners move when that body's selection changes.
  await expectEveryCornerPaints(page, {
    label: "the sink selected against the marked body selected",
    windows: sinkWindows,
    whileSelected: sinkCornersWithTheSinkSelected,
    whileAnotherIsSelected: sinkCornersWithTheMarkedBodySelected,
    minimumWindows: CORNERS_PER_FRONT,
  });
  await expectEveryCornerPaints(page, {
    label: "the marked body selected against the sink selected",
    windows: markedWindows,
    whileSelected: markedCornersWithTheMarkedBodySelected,
    whileAnotherIsSelected: markedCornersWithTheSinkSelected,
    minimumWindows: CORNERS_PER_FRONT,
  });

  // The mark is attributed by colour: the marked body carries it in both frames, the unmarked body none while the
  // marked one is selected.
  expect(
    await countPixelsIn(page, markedWithTheSinkSelected, MARK),
  ).toBeGreaterThanOrEqual(MIN_MARK_PIXELS);
  expect(
    await countPixelsIn(page, markedWithTheMarkedBodySelected, MARK),
  ).toBeGreaterThanOrEqual(MIN_MARK_PIXELS);
  expect(
    await countPixelsIn(page, sinkWithTheMarkedBodySelected, MARK),
  ).toBeLessThanOrEqual(MAX_ABSENT_MARK_PIXELS);

  // What `redTint` cannot tell apart: the selection's own colour clears the mark counter's red excess, so the counter
  // reads a selected body as marked, and is sound only because it counts with nothing selected. Measured, in the sink's
  // four corner windows, as the mark pixels the selection adds over another body being selected; and not asserted as
  // a whole-body total, which would move with how much of the body the selection draws.
  const [selectionRed, selectionGreen, selectionBlue] = toRgb(
    SELECTION_HIGHLIGHT_COLOR,
  );
  expect(
    Math.min(selectionRed - selectionGreen, selectionRed - selectionBlue),
    "the selection colour's red excess, against the mark counter's threshold",
  ).toBeGreaterThanOrEqual(MARK_MIN_RED_EXCESS_OVER_ANY_FINISH);
  for (const [index, window] of sinkWindows.entries()) {
    const selected = sinkCornersWithTheSinkSelected[index];
    const another = sinkCornersWithTheMarkedBodySelected[index];
    if (selected === undefined || another === undefined)
      throw new Error(`the ${window.name} corner has no capture`);
    const added =
      (await countPixelsIn(page, selected, MARK)) -
      (await countPixelsIn(page, another, MARK));
    console.info(
      `[measured] mark pixels the selection adds at the ${window.name} corner: ${String(added)}`,
    );
    expect(
      added,
      `mark pixels the selection adds at the ${window.name} corner`,
    ).toBeGreaterThanOrEqual(MIN_SELECTION_READ_AS_MARK_PIXELS);
  }
  expect(OVERFLOW_MARK_COLOR).not.toBe(SELECTION_HIGHLIGHT_COLOR);
});
