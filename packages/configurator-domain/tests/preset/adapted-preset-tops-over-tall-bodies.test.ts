// ADR 0193 decision 6: a preset becomes a design only by adaptation, so the cabinet generation hangs over every tall
// body (the columns and the freestanding fridge) is hung over the preset's own tall bodies too, where the author left
// the opening empty. These tests state the rule from the adapted design alone, and judge the step against the same
// adaptation with the step switched off (`withoutThePresetTops`): the author's work is kept, and nothing is added where
// the author placed anything over a body, however narrow.
import { fc } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";

import type { Design, DesignPlacement, DesignRoom } from "../../src/index.js";
import {
  ADAPTATIONS_BY_SHAPE,
  describeAdaptation,
} from "../support/adapted-preset-rooms.js";
import {
  adaptedOrThrow,
  adaptTo,
  generatedKitchen,
  generatedKitchenOrUndefined,
} from "../support/adapted-preset-kitchens.js";
import {
  bodiesOwedATopIn,
  cabinetsExactlyOver,
  expectOnlyTheTopsDiffer,
  MODULE_GRID_TOP_MM,
  required,
  savedWithoutAnyTop,
  standingOver,
} from "../support/preset-tops.js";
import { withoutThePresetTops } from "../support/preset-tops-switch.js";
import {
  COLUMN_TOP_MM,
  pantryOf,
  withThePantryTopNarrowed,
} from "../support/preset-tops-witnesses.js";

vi.mock("../../src/preset/over-tall-tops.js", async (importOriginal) => {
  const { withTheTopsStepSwitchable } = await import(
    "../support/preset-tops-switch.js"
  );
  return withTheTopsStepSwitchable(await importOriginal());
});

const SEED = 20_261_208;
const RUNS = 70;
const COLUMN_TOP_HEIGHT_MM = 400;
const FRIDGE_TOP_FULL_HEIGHT_MM = 750;
const FRIDGE_FLOOR_MM = 1850;
const LOWEST_CEILING_WITH_A_FRIDGE_TOP_MM = 2501;
const FRIDGE_BUILD_ID = "fridge-free";
const PANTRY_BUILD_ID = "tall-pantry";
const CEILINGS_MM = [2500, 2599, 2600, 2900] as const;

const LINEAR_ROOM: DesignRoom = {
  shape: "linear",
  widthMm: 4600,
  depthMm: 3400,
  heightMm: 2600,
};

/** What ADR 0183 Amendment A and ADR 0193 decision 3 say stands over a body, by ceiling, written out here and not read
 *  from the code: a column's 400 mm from a 2600 mm ceiling; the fridge's 750 mm from 2600 and a shortened cabinet from
 *  2501 to 2599. `undefined` where nothing fits. */
function expectedTopHeightMm(
  body: DesignPlacement,
  ceilingMm: number,
): number | undefined {
  if (body.body.buildId !== FRIDGE_BUILD_ID) {
    return ceilingMm >= MODULE_GRID_TOP_MM ? COLUMN_TOP_HEIGHT_MM : undefined;
  }
  if (ceilingMm >= MODULE_GRID_TOP_MM) return FRIDGE_TOP_FULL_HEIGHT_MM;
  return ceilingMm >= LOWEST_CEILING_WITH_A_FRIDGE_TOP_MM
    ? ceilingMm - FRIDGE_FLOOR_MM
    : undefined;
}

/** The rule at one tall body of an adapted design, from the design alone. True where a cabinet was owed and stands.
 *  `ceilingMm` is the room's, whatever ceiling the preset was saved under: the owner ruled that a preset saved lower
 *  gets its tops in a taller room (ADR 0193 decision 6, 2026-12-06), though its recorded space never rises above the
 *  ceiling it was saved under (ADR 0109 Amendment B). */
function expectTheTopOver(
  design: Design,
  owed: { readonly body: DesignPlacement; readonly topMm: number },
  ceilingMm: number,
  label: string,
): boolean {
  const { body, topMm } = owed;
  const over = standingOver(design, body, topMm);
  const expectedHeightMm = expectedTopHeightMm(body, ceilingMm);
  if (expectedHeightMm === undefined) {
    expect(over, label).toEqual([]);
    return false;
  }
  expect(over, label).toHaveLength(1);
  expect(cabinetsExactlyOver(design, body, topMm), label).toEqual(over);
  expect(over[0]?.body.buildId, label).toBe("wall-cabinet");
  expect(over[0]?.body.heightMm, label).toBe(expectedHeightMm);
  return true;
}

/** The step judges a span by the placement ids the preset had in the room, so a tall body must come out of the
 *  adaptation under the id it went in with. */
function expectEveryTallBodyKeepsItsId(
  preset: Design,
  adapted: Design,
  label: string,
): void {
  for (const { body } of bodiesOwedATopIn(adapted)) {
    const was = preset.placements.find(({ id }) => id === body.id);
    expect(was?.body.buildId, label).toBe(body.body.buildId);
  }
}

describe.each(ADAPTATIONS_BY_SHAPE)(
  "a %s preset saved with nothing over its tall bodies, adapted to rooms across its window",
  (_shape, adaptations) => {
    it("is given one cabinet over each tall body the ceiling and the back wall allow, and nothing else over it", () => {
      let toppedBodies = 0;
      fc.assert(
        fc.property(adaptations, (adaptation) => {
          const { presetAt, room } = adaptation;
          const kitchen = generatedKitchenOrUndefined(
            presetAt.room,
            presetAt.cabinetDepthMm,
          );
          if (kitchen === undefined) return;
          const adapted = adaptTo(savedWithoutAnyTop(kitchen), room);
          if (!adapted.ok) return;

          for (const owed of bodiesOwedATopIn(adapted.design)) {
            const label = describeAdaptation(adaptation);
            if (expectTheTopOver(adapted.design, owed, room.heightMm, label)) {
              toppedBodies += 1;
            }
          }
        }),
        { seed: SEED, numRuns: RUNS },
      );
      expect(toppedBodies).toBeGreaterThanOrEqual(30);
    });

    it("is the same adaptation as without the step, plus only the cabinets over its tall bodies", () => {
      let toppedBodies = 0;
      fc.assert(
        fc.property(adaptations, (adaptation) => {
          const { presetAt, room } = adaptation;
          const kitchen = generatedKitchenOrUndefined(
            presetAt.room,
            presetAt.cabinetDepthMm,
          );
          if (kitchen === undefined) return;
          const preset = savedWithoutAnyTop(kitchen);
          const live = adaptTo(preset, room);
          const off = withoutThePresetTops(() => adaptTo(preset, room));

          expectOnlyTheTopsDiffer(live, off, describeAdaptation(adaptation));
          if (live.ok) {
            expectEveryTallBodyKeepsItsId(
              preset,
              live.design,
              describeAdaptation(adaptation),
            );
          }
          if (live.ok && off.ok) {
            toppedBodies +=
              live.design.placements.length - off.design.placements.length;
          }
        }),
        { seed: SEED, numRuns: RUNS },
      );
      expect(toppedBodies).toBeGreaterThanOrEqual(30);
    });
  },
);

describe("the ceilings that decide what fits over a tall body", () => {
  const preset = savedWithoutAnyTop(generatedKitchen(LINEAR_ROOM));

  it.each(CEILINGS_MM)(
    "hangs what the bands allow at a %i mm ceiling, and the preset is offered either way",
    (ceilingMm) => {
      const adapted = adaptedOrThrow(preset, {
        ...LINEAR_ROOM,
        heightMm: ceilingMm,
      });
      const owed = bodiesOwedATopIn(adapted.design);

      expect(owed.map(({ body }) => body.body.buildId).sort()).toEqual([
        FRIDGE_BUILD_ID,
        "tall-oven-tower",
        PANTRY_BUILD_ID,
      ]);
      const hung = owed.map((one) =>
        expectTheTopOver(
          adapted.design,
          one,
          ceilingMm,
          `${String(ceilingMm)} mm`,
        ),
      );
      expect(hung.some(Boolean)).toBe(
        ceilingMm >= LOWEST_CEILING_WITH_A_FRIDGE_TOP_MM,
      );
    },
  );

  it("shortens the fridge's cabinet to the opening at 2599 mm and leaves the columns bare", () => {
    const adapted = adaptedOrThrow(preset, { ...LINEAR_ROOM, heightMm: 2599 });
    const heightsOver = Object.fromEntries(
      bodiesOwedATopIn(adapted.design).map(({ body, topMm }) => [
        body.body.buildId,
        standingOver(adapted.design, body, topMm).map(
          (over) => over.body.heightMm,
        ),
      ]),
    );

    expect(heightsOver).toEqual({
      [FRIDGE_BUILD_ID]: [749],
      "tall-oven-tower": [],
      [PANTRY_BUILD_ID]: [],
    });
  });

  it("adds nothing where the ceiling leaves no room, and the preset is still offered with the same changes", () => {
    const room = { ...LINEAR_ROOM, heightMm: 2500 };

    const live = adaptTo(preset, room);
    const off = withoutThePresetTops(() => adaptTo(preset, room));

    expect(live.ok).toBe(true);
    expect(live).toStrictEqual(off);
  });
});

describe("a fridge cabinet the room's ceiling took away", () => {
  const generated = generatedKitchen(LINEAR_ROOM);
  const room = { ...LINEAR_ROOM, heightMm: 2599 };

  // The owner's ruling, ADR 0193 decision 6, 2026-12-06: the removal stays declared, and the fridge is hung the cabinet
  // of the opening that is left, as for a preset saved without its own.
  it("is replaced by one of the opening that is left, and the card still declares the removal", () => {
    const live = adaptedOrThrow(generated, room);
    const off = withoutThePresetTops(() => adaptedOrThrow(generated, room));
    const fridge = required(
      bodiesOwedATopIn(live.design).find(
        ({ body }) => body.body.buildId === FRIDGE_BUILD_ID,
      ),
      "the fridge",
    );

    expectOnlyTheTopsDiffer(live, off, "2599");
    expect(
      live.changes.removed.some(
        ({ buildId, widthMm }) =>
          buildId === "wall-cabinet" && widthMm === fridge.body.body.widthMm,
      ),
    ).toBe(true);
    expect(
      standingOver(live.design, fridge.body, fridge.topMm).map(({ body }) => [
        body.buildId,
        body.heightMm,
      ]),
    ).toEqual([["wall-cabinet", 2599 - FRIDGE_FLOOR_MM]]);
  });
});

describe("a preset that already has something over a tall body", () => {
  const generated = generatedKitchen(LINEAR_ROOM);

  it("is given nothing where the author's own cabinets already stand over the columns and the fridge", () => {
    const live = adaptedOrThrow(generated, LINEAR_ROOM);
    const off = withoutThePresetTops(() =>
      adaptedOrThrow(generated, LINEAR_ROOM),
    );

    expect(live.design).toStrictEqual(off.design);
    expect(bodiesOwedATopIn(live.design)).toHaveLength(3);
  });

  it.each([200, 300, 450])(
    "is given nothing over a column the author topped with a cabinet %i mm wide",
    (narrowMm) => {
      const preset = withThePantryTopNarrowed(generated, {
        widthMm: narrowMm,
        sitsAt: "centre",
      });
      const pantry = pantryOf(preset);

      const live = adaptTo(preset, LINEAR_ROOM);
      const off = withoutThePresetTops(() => adaptTo(preset, LINEAR_ROOM));

      expect(live.ok).toBe(true);
      expect(live).toStrictEqual(off);
      expect(
        standingOver(preset, pantry, COLUMN_TOP_MM).map(
          ({ body }) => body.widthMm,
        ),
      ).toEqual([narrowMm]);
    },
  );
});
