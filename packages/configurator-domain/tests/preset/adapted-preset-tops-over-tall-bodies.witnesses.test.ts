// The presets the generator never saves, built from a generated kitchen by the editor's own commands, and the ruled
// branches only they reach (ADR 0193 decisions 5 and 6): a large U's wall A holding a tall body, a fridge housing
// where a pantry stood, a column the customer deleted while its cabinet stayed, and a preset saved under a ceiling
// too low to have recorded any space above the columns.
import { describe, expect, it, vi } from "vitest";

import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  type Design,
  type DesignRoom,
  type DesignWall,
} from "../../src/index.js";
import { toMillimetres } from "../../src/millimetres.js";
import { withTheTopsHung } from "../../src/preset/over-tall-tops.js";
import {
  loadPresetWorld,
  type PresetWorld,
} from "../../src/preset/preset-world.js";
import {
  ADAPTED_AT,
  adaptedOrThrow,
  adaptTo,
  designWithout,
  generatedKitchen,
} from "../support/adapted-preset-kitchens.js";
import { isOverABodyOwedOne } from "../support/over-owed-body.js";
import { createFakeProbeFactory } from "../support/fake-probe.js";
import { expectEveryOwedBodyToppedAndTheBackWallBare } from "../support/preset-tops-oracles.js";
import {
  bodiesOwedATopIn,
  cabinetsExactlyOver,
  expectOnlyTheTopsDiffer,
  placementsDifferingBetween,
  required,
  savedWithoutAnyTop,
  standingOver,
} from "../support/preset-tops.js";
import { withoutThePresetTops } from "../support/preset-tops-switch.js";
import {
  COLUMN_TOP_MM,
  pantryOf,
  withABodyInTheFloorOpening,
  withTheColumnOfReplacedBy,
} from "../support/preset-tops-witnesses.js";

vi.mock("../../src/preset/over-tall-tops.js", async (importOriginal) => {
  const { withTheTopsStepSwitchable } = await import(
    "../support/preset-tops-switch.js"
  );
  return withTheTopsStepSwitchable(await importOriginal());
});

const PANTRY = "tall-pantry";
const HOUSING = "tall-fridge-housing";
const FRIDGE = "fridge-free";

const LINEAR_ROOM: DesignRoom = {
  shape: "linear",
  widthMm: 4600,
  depthMm: 3400,
  heightMm: 2600,
};

/** `design` with a `buildId` standing where its first floor body of `replaceable` stood on `wall`. */
function withTheFirstBodyReplacedBy(
  design: Design,
  spec: {
    readonly wall: DesignWall;
    readonly replaceable: readonly string[];
    readonly buildId: string;
  },
): Design {
  const target = design.placements.find(
    (placement) =>
      placement.wall === spec.wall &&
      placement.y0Mm === 0 &&
      spec.replaceable.includes(placement.body.buildId),
  );
  if (target === undefined) throw new Error("no body to replace");
  return withTheColumnOfReplacedBy(design, target, spec.buildId);
}

describe("a large U's back wall keeps its exception for a preset too", () => {
  /** A large U (10 000 mm entered) and the room one millimetre under it, each with a pantry where wall A's last base
   *  cabinet stood, saved with nothing over any tall body and adapted to the room it was saved in. */
  const adaptedWithAPantryOnWallA = (wallCMm: number) => {
    const room: DesignRoom = {
      shape: "U",
      widthMm: 3400,
      depthMm: 3300,
      wallCMm,
      heightMm: 2600,
    };
    const preset = withTheFirstBodyReplacedBy(
      savedWithoutAnyTop(generatedKitchen(room)),
      { wall: "A", replaceable: ["base-cabinet"], buildId: PANTRY },
    );
    const live = adaptedOrThrow(preset, room);
    const off = withoutThePresetTops(() => adaptedOrThrow(preset, room));
    const pantry = live.design.placements.find(
      ({ wall, body }) => wall === "A" && body.buildId === PANTRY,
    );
    if (pantry === undefined) throw new Error("the pantry did not survive");
    return { live, off, pantry };
  };

  it("gets nothing over the pantry on wall A at 10 000 mm, where the room is a large U", () => {
    const { live, off, pantry } = adaptedWithAPantryOnWallA(3300);

    const { onlyInDesign: hung } = placementsDifferingBetween(
      live.design,
      off.design,
    );

    expect(standingOver(live.design, pantry, COLUMN_TOP_MM)).toEqual([]);
    expectOnlyTheTopsDiffer(live, off, "10 000 mm");
    expect(hung.length).toBeGreaterThan(0);
    expect(hung.filter(({ wall }) => wall === "A")).toEqual([]);
  });

  it("gets one over it at 9 999 mm, where the room is a small U", () => {
    const { live, off, pantry } = adaptedWithAPantryOnWallA(3299);

    expect(
      cabinetsExactlyOver(live.design, pantry, COLUMN_TOP_MM).map(
        ({ body }) => [body.buildId, body.heightMm],
      ),
    ).toEqual([["wall-cabinet", 400]]);
    expect(standingOver(live.design, pantry, COLUMN_TOP_MM)).toHaveLength(1);
    expectOnlyTheTopsDiffer(live, off, "9 999 mm");
  });
});

describe("a preset holding a fridge housing where a pantry stood", () => {
  const withAHousing = withTheFirstBodyReplacedBy(
    savedWithoutAnyTop(generatedKitchen(LINEAR_ROOM)),
    { wall: "A", replaceable: [PANTRY], buildId: HOUSING },
  );

  it("is given a cabinet over the housing, as over every other column", () => {
    const adapted = adaptedOrThrow(withAHousing, LINEAR_ROOM);
    const housing = required(
      adapted.design.placements.find(({ body }) => body.buildId === HOUSING),
      "the housing",
    );

    expect(
      cabinetsExactlyOver(adapted.design, housing, COLUMN_TOP_MM).map(
        ({ body }) => [body.buildId, body.heightMm],
      ),
    ).toEqual([["wall-cabinet", 400]]);
  });
});

describe.each([PANTRY, "tall-oven-tower", FRIDGE])(
  "a preset whose customer deleted the %s and kept the cabinet over it",
  (buildId) => {
    const generated = generatedKitchen(LINEAR_ROOM);
    const { body: deleted, topMm } = required(
      bodiesOwedATopIn(generated).find(
        ({ body }) => body.body.buildId === buildId,
      ),
      `a ${buildId} in the kitchen`,
    );
    const hanging = designWithout(
      generated,
      (placement) => placement.id === deleted.id,
    );
    const standingOverTheOpening = (design: Design) =>
      standingOver(design, deleted, topMm).filter(
        (placement) => placement.alongMm === deleted.alongMm,
      );

    it("holds one cabinet over an opening with nothing under it", () => {
      expect(hanging.placements.some(({ id }) => id === deleted.id)).toBe(
        false,
      );
      expect(standingOverTheOpening(hanging)).toHaveLength(1);
    });

    it("is adapted without a failure, in its own room and across its window, with the one cabinet kept and none added", () => {
      for (const widthMm of [4000, 4300, 4600, 4900, 5200]) {
        const room = { ...LINEAR_ROOM, widthMm };
        const live = adaptTo(hanging, room);
        const off = withoutThePresetTops(() => adaptTo(hanging, room));

        expect(live.ok || live.reason.code, String(widthMm)).not.toBe(
          "ADAPTATION_FAILED",
        );
        expect(live, String(widthMm)).toStrictEqual(off);
      }
      const sameRoom = adaptedOrThrow(hanging, LINEAR_ROOM);
      expect(standingOverTheOpening(sameRoom.design)).toHaveLength(1);
    });

    it("is given no second cabinet when the body is stood back under the one that stayed", () => {
      const rebuilt = withABodyInTheFloorOpening(hanging, deleted, buildId);

      const live = adaptedOrThrow(rebuilt, LINEAR_ROOM);
      const off = withoutThePresetTops(() =>
        adaptedOrThrow(rebuilt, LINEAR_ROOM),
      );

      expect(live.design).toStrictEqual(off.design);
      expect(standingOverTheOpening(live.design)).toHaveLength(1);
    });
  },
);

describe("an opening that is not exactly as wide as the body under it", () => {
  const generated = generatedKitchen(LINEAR_ROOM);
  const pantry = pantryOf(generated);
  /** Every other tall body keeps its cabinet, so this pantry's is the only one the step has to hang and the openings
   *  it reads are the ones handed in (a hung cabinet re-derives them). */
  const preset = designWithout(
    generated,
    (placement) =>
      isOverABodyOwedOne(generated, placement) &&
      placement.alongMm === pantry.alongMm,
  );
  const world = loadPresetWorld({
    design: preset,
    catalog: buildKitchenLBodyCatalog(cabinetDepthMmOf(preset)),
  });
  const pantryColumn = world.records.find(({ id }) => id === pantry.id)?.col;

  const hungIn = (handedIn: PresetWorld) =>
    createFakeProbeFactory()(cabinetDepthMmOf(preset)).use((probe) =>
      withTheTopsHung(handedIn, {
        probe,
        occurredAt: ADAPTED_AT,
      }),
    );

  it("is given the cabinet when the opening is the body's width, which is what the case below takes away", () => {
    expect(
      standingOver(hungIn(world).design, pantry, COLUMN_TOP_MM),
    ).toHaveLength(1);
  });

  it("gets no cabinet where the editor cut the opening wider than the body", () => {
    const widenedOverThePantry: PresetWorld = {
      ...world,
      voids: world.voids.map((opening) =>
        opening.col === pantryColumn &&
        toMillimetres(opening.y0) === COLUMN_TOP_MM
          ? { ...opening, w: opening.w + 0.2 }
          : opening,
      ),
    };

    expect(
      standingOver(hungIn(widenedOverThePantry).design, pantry, COLUMN_TOP_MM),
    ).toEqual([]);
  });
});

// Recorded space never rises above the ceiling a preset was saved under (ADR 0109 Amendment B), so a preset saved
// under a low ceiling has no space above its columns in a taller room, and no wall row there either. The owner ruled
// that its tall bodies get their tops all the same (ADR 0193 decision 6, 2026-12-06): the step reads the room's ceiling,
// and nothing else of the preset grows.
describe("a preset saved under a ceiling that left no space above its columns", () => {
  const savedUnder = { ...LINEAR_ROOM, heightMm: 2450 };
  const preset = savedWithoutAnyTop(generatedKitchen(savedUnder));
  const taller = { ...LINEAR_ROOM, heightMm: 2900 };

  it("is offered in a taller room with a cabinet over every tall body, and nothing else of it changed", () => {
    const live = adaptedOrThrow(preset, taller);
    const off = withoutThePresetTops(() => adaptedOrThrow(preset, taller));

    expectOnlyTheTopsDiffer(live, off, "2450 into 2900");
    expect(
      expectEveryOwedBodyToppedAndTheBackWallBare(live, "2450 into 2900"),
    ).toBe(3);
    expect(off.design.placements.length).toBeLessThan(
      live.design.placements.length,
    );
  });

  it("is left alone where the room is too low for a cabinet over the columns it did not reach", () => {
    const low = { ...LINEAR_ROOM, heightMm: 2500 };

    const live = adaptTo(preset, low);
    const off = withoutThePresetTops(() => adaptTo(preset, low));

    expect(live.ok).toBe(true);
    expect(live).toStrictEqual(off);
  });
});
