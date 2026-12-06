// The rule of ADR 0193 decision 6 tried from outside the step: against what generation itself hangs, against its
// literal statement over rooms across a preset's window, over every ceiling that decides what fits, and for the one
// thing the step matches on, a placement id. The oracles are written in `support/preset-tops-oracles.ts` from the
// rule's text and the adapted design alone.
import { fc } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";

import {
  cabinetDepthMmOf,
  type Design,
  type DesignPlacement,
  type DesignRoom,
} from "../../src/index.js";
import { ROOM_SHAPES_AT_DEPTH } from "../support/approved-room-arbitraries.js";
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
  isOverABodyOwedOne,
  bodiesOwedOneIn,
} from "../support/over-owed-body.js";
import {
  deepFrozen,
  expectEveryOwedBodyToppedAndTheBackWallBare,
  FRIDGE_BUILD_ID,
  FRIDGE_TOP_HEIGHT_MM,
  hasUniqueIds,
  overlappingPairsIn,
  whereItStands,
} from "../support/preset-tops-oracles.js";
import { recordedWhile } from "../support/preset-tops-recorder.js";
import { withoutThePresetTops } from "../support/preset-tops-switch.js";
import {
  bodiesOwedATopIn,
  expectOnlyTheTopsDiffer,
  MODULE_GRID_TOP_MM,
  placementsDifferingBetween,
  required,
  savedWithoutAnyTop,
  standingOver,
} from "../support/preset-tops.js";

vi.mock("../../src/preset/over-tall-tops.js", async (importOriginal) => {
  const { withTheTopsStepRecorded } = await import(
    "../support/preset-tops-recorder.js"
  );
  return withTheTopsStepRecorded(await importOriginal());
});

const SEED = 20_261_209;
const FRIDGE_FLOOR_MM = 1850;
const LOWEST_CEILING_WITH_A_FRIDGE_TOP_MM = 2501;
const LINEAR_ROOM: DesignRoom = {
  shape: "linear",
  widthMm: 4600,
  depthMm: 3400,
  heightMm: 2600,
};

/** The cabinets over the tall bodies of `design`, the way generation itself leaves them, as comparable text. */
function topsOf(design: Design): readonly string[] {
  return design.placements
    .filter((placement) => isOverABodyOwedOne(design, placement))
    .map(({ wall, alongMm, y0Mm, body }) =>
      JSON.stringify([wall, alongMm, y0Mm, body]),
    )
    .sort();
}

describe("the cabinets a preset is given over its tall bodies", () => {
  it.each(ROOM_SHAPES_AT_DEPTH)(
    "are, for %s saved without them and adapted to its own room, the very cabinets generation hangs there",
    (_shape, rooms) => {
      let compared = 0;
      fc.assert(
        fc.property(rooms, ({ room, cabinetDepthMm }) => {
          const kitchen = generatedKitchenOrUndefined(room, cabinetDepthMm);
          if (kitchen === undefined) return;
          const adapted = adaptTo(savedWithoutAnyTop(kitchen), room);
          if (!adapted.ok) return;

          expect(topsOf(adapted.design), JSON.stringify(room)).toEqual(
            topsOf(kitchen),
          );
          expect(adapted.changes.isUnchanged).toBe(true);
          compared += topsOf(kitchen).length;
        }),
        { seed: SEED, numRuns: 150 },
      );
      expect(compared).toBeGreaterThan(100);
    },
  );
});

describe.each(ADAPTATIONS_BY_SHAPE)(
  "a %s preset adapted to rooms across its window",
  (_shape, adaptations) => {
    // A preset saved under a lower ceiling is included: the room's ceiling decides, not the one it was saved under
    // (the owner's ruling, ADR 0193 decision 6, 2026-12-06).
    it("holds, at every ceiling from 2600 mm, one cabinet exactly over each tall body the author left bare, whatever ceiling it was saved under, and none over a large U's back wall", () => {
      let topped = 0;
      fc.assert(
        fc.property(adaptations, (adaptation) => {
          const { presetAt, room } = adaptation;
          if (room.heightMm < MODULE_GRID_TOP_MM) return;
          const kitchen = generatedKitchenOrUndefined(
            presetAt.room,
            presetAt.cabinetDepthMm,
          );
          if (kitchen === undefined) return;
          const adapted = adaptTo(savedWithoutAnyTop(kitchen), room);
          if (!adapted.ok) return;

          topped += expectEveryOwedBodyToppedAndTheBackWallBare(
            adapted,
            describeAdaptation(adaptation),
          );
          expect(cabinetDepthMmOf(adapted.design)).toBe(
            presetAt.cabinetDepthMm,
          );
        }),
        { seed: SEED, numRuns: 160 },
      );
      expect(topped).toBeGreaterThan(40);
    });

    it("keeps every tall body the room left it as the author stood it, under its own id, and leaves no overlap and no repeated id", () => {
      let checked = 0;
      let convertedFromAnotherDepth = 0;
      fc.assert(
        fc.property(adaptations, (adaptation) => {
          const { presetAt, room } = adaptation;
          const kitchen = generatedKitchenOrUndefined(
            presetAt.room,
            presetAt.cabinetDepthMm,
          );
          if (kitchen === undefined) return;
          const label = describeAdaptation(adaptation);

          for (const preset of [kitchen, savedWithoutAnyTop(kitchen)]) {
            const { answer, calls } = recordedWhile(() =>
              adaptTo(preset, room),
            );
            if (!answer.ok) continue;
            expect(calls, label).toHaveLength(1);
            const call = required(calls[0], "the step's one call");
            if (
              cabinetDepthMmOf(call.beforeTheTops) !== presetAt.cabinetDepthMm
            ) {
              convertedFromAnotherDepth += 1;
            }
            for (const { body } of bodiesOwedOneIn(call.beforeTheTops)) {
              const was = required(
                preset.placements.find(({ id }) => id === body.id),
                `${label}: ${body.id} in the authored design`,
              );
              const kept = required(
                call.afterTheTops.placements.find(({ id }) => id === body.id),
                `${label}: ${body.id} after the step`,
              );
              expect(whereItStands(body), label).toEqual(whereItStands(was));
              expect(kept.alongMm, `${label}: ${body.id} along`).toBe(
                body.alongMm,
              );
              expect(whereItStands(kept), label).toEqual(whereItStands(body));
              checked += 1;
            }
            expect(hasUniqueIds(answer.design), label).toBe(true);
            expect(overlappingPairsIn(answer.design), label).toEqual([]);
          }
        }),
        { seed: SEED, numRuns: 80 },
      );
      expect(checked).toBeGreaterThan(100);
      expect(convertedFromAnotherDepth).toBeGreaterThan(0);
    });

    it("is the same adaptation as without the step in every field of its changes, whatever the author left over the tall bodies", () => {
      let compared = 0;
      fc.assert(
        fc.property(adaptations, (adaptation) => {
          const { presetAt, room } = adaptation;
          const kitchen = generatedKitchenOrUndefined(
            presetAt.room,
            presetAt.cabinetDepthMm,
          );
          if (kitchen === undefined) return;
          for (const preset of [kitchen, savedWithoutAnyTop(kitchen)]) {
            const live = adaptTo(preset, room);
            const off = withoutThePresetTops(() => adaptTo(preset, room));
            expectOnlyTheTopsDiffer(live, off, describeAdaptation(adaptation));
            compared += 1;
          }
        }),
        { seed: SEED, numRuns: 80 },
      );
      expect(compared).toBeGreaterThan(100);
    });
  },
);

describe("a preset saved at 2600 mm, in a linear room at every ceiling that decides what fits over its tall bodies", () => {
  const ceilingsMm = [
    2200,
    2300,
    2400,
    ...Array.from({ length: 2701 - 2490 }, (_, index) => 2490 + index),
    2800,
    2900,
    3000,
    3500,
    3900,
  ];
  const bare = savedWithoutAnyTop(generatedKitchen(LINEAR_ROOM));

  /** What stands over a body at a ceiling, from the bands alone: a column's 400 mm from a 2600 mm ceiling; the fridge's
   *  750 mm from 2600 and the opening that is left from 2501 up to 2599. */
  function expectedHeightMm(
    body: DesignPlacement,
    ceilingMm: number,
  ): number | undefined {
    if (body.body.buildId !== FRIDGE_BUILD_ID) {
      return ceilingMm >= MODULE_GRID_TOP_MM ? 400 : undefined;
    }
    if (ceilingMm >= MODULE_GRID_TOP_MM) return FRIDGE_TOP_HEIGHT_MM;
    return ceilingMm >= LOWEST_CEILING_WITH_A_FRIDGE_TOP_MM
      ? ceilingMm - FRIDGE_FLOOR_MM
      : undefined;
  }

  it("is offered at all of them, with exactly the cabinet the bands allow over each body and nothing beside it", () => {
    for (const ceilingMm of ceilingsMm) {
      const adapted = adaptedOrThrow(bare, {
        ...LINEAR_ROOM,
        heightMm: ceilingMm,
      });
      const label = `${String(ceilingMm)} mm`;

      expect(bodiesOwedATopIn(adapted.design), label).toHaveLength(3);
      for (const { body, topMm } of bodiesOwedATopIn(adapted.design)) {
        expect(
          standingOver(adapted.design, body, topMm).map(
            ({ body: over, y0Mm }) => [over.buildId, over.heightMm, y0Mm],
          ),
          `${label} over ${body.body.buildId}`,
        ).toEqual(
          expectedHeightMm(body, ceilingMm) === undefined
            ? []
            : [["wall-cabinet", expectedHeightMm(body, ceilingMm), topMm]],
        );
      }
      expect(overlappingPairsIn(adapted.design), label).toEqual([]);
    }
  });

  // The owner's ruling, ADR 0193 decision 6, 2026-12-06: the ceiling removes the fridge's own cabinet, which stays
  // declared, and the fridge is hung the cabinet of the opening that is left, as it is for a preset saved without one.
  it("hangs a fridge the opening's cabinet where a ceiling from 2501 to 2599 took the author's own away, and still declares the removal", () => {
    const authored = generatedKitchen(LINEAR_ROOM);
    for (let ceilingMm = 2501; ceilingMm <= 2599; ceilingMm += 1) {
      const room = { ...LINEAR_ROOM, heightMm: ceilingMm };
      const label = String(ceilingMm);
      const live = adaptedOrThrow(authored, room);
      const off = withoutThePresetTops(() => adaptedOrThrow(authored, room));
      const fridge = required(
        bodiesOwedATopIn(live.design).find(
          ({ body }) => body.body.buildId === FRIDGE_BUILD_ID,
        ),
        `${label}: the fridge`,
      );

      expectOnlyTheTopsDiffer(live, off, label);
      expect(
        live.changes.removed.some(
          ({ buildId, cause }) =>
            buildId === "wall-cabinet" && cause === "ceiling",
        ),
        label,
      ).toBe(true);
      expect(
        standingOver(live.design, fridge.body, fridge.topMm).map(
          ({ body }) => body.heightMm,
        ),
        label,
      ).toEqual([ceilingMm - FRIDGE_FLOOR_MM]);
    }
  });

  it("hangs the same cabinet over the fridge whether or not the preset was saved with its own", () => {
    const withItsOwn = generatedKitchen(LINEAR_ROOM);
    const without = savedWithoutAnyTop(withItsOwn);
    const heightOver = (preset: Design, ceilingMm: number): unknown => {
      const adapted = adaptedOrThrow(preset, {
        ...LINEAR_ROOM,
        heightMm: ceilingMm,
      });
      const fridge = required(
        bodiesOwedATopIn(adapted.design).find(
          ({ body }) => body.body.buildId === FRIDGE_BUILD_ID,
        ),
        "the fridge",
      );
      return standingOver(adapted.design, fridge.body, fridge.topMm).map(
        ({ body }) => body.heightMm,
      );
    };

    for (let ceilingMm = 2501; ceilingMm <= 2599; ceilingMm += 1) {
      expect(heightOver(withItsOwn, ceilingMm), String(ceilingMm)).toEqual(
        heightOver(without, ceilingMm),
      );
    }
  });
});

describe("a preset adapted in rooms of every shape and both corner directions", () => {
  const rooms: readonly DesignRoom[] = [
    LINEAR_ROOM,
    {
      shape: "L",
      widthMm: 4400,
      depthMm: 3200,
      heightMm: 2600,
      cornerDirection: "left",
    },
    {
      shape: "L",
      widthMm: 4400,
      depthMm: 3200,
      heightMm: 2600,
      cornerDirection: "right",
    },
    { shape: "U", widthMm: 3400, depthMm: 3300, wallCMm: 3299, heightMm: 2900 },
    { shape: "U", widthMm: 3400, depthMm: 3300, wallCMm: 3300, heightMm: 2900 },
  ];

  it.each(rooms)(
    "gives the same answer, and leaves a frozen preset as it was, in %j",
    (room) => {
      for (const depthMm of [600, 700]) {
        const preset = deepFrozen(
          savedWithoutAnyTop(generatedKitchen(room, depthMm)),
        );
        const before = JSON.stringify(preset);

        const first = adaptTo(preset, room);
        const second = adaptTo(preset, room);

        expect(second).toStrictEqual(first);
        expect(first.ok).toBe(true);
        expect(JSON.stringify(preset)).toBe(before);
      }
    },
  );

  it.each(rooms)(
    "is hung the same cabinets as generation hangs, at both cabinet depths, in %j",
    (room) => {
      for (const depthMm of [600, 700]) {
        const kitchen = generatedKitchen(room, depthMm);
        const adapted = adaptedOrThrow(savedWithoutAnyTop(kitchen), room);

        expect(topsOf(adapted.design)).toEqual(topsOf(kitchen));
        expect(
          expectEveryOwedBodyToppedAndTheBackWallBare(
            adapted,
            `${JSON.stringify(room)} at ${String(depthMm)}`,
          ),
        ).toBeGreaterThan(0);
        expect(
          placementsDifferingBetween(
            adapted.design,
            withoutThePresetTops(() =>
              adaptedOrThrow(savedWithoutAnyTop(kitchen), room),
            ).design,
          ).onlyInOther,
        ).toEqual([]);
      }
    },
  );
});
