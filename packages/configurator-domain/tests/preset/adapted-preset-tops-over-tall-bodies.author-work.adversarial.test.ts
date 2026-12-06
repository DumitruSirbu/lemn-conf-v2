// What the author of a preset left over and beside a tall body, and what the editor made of the space around it
// (ADR 0193 decision 6): a cabinet over only part of the span, one that only touches it, a column deleted under its
// cabinet, a neighbour column emptied, an opening the editor cut a little off, and a large U's back wall at 9 999 and
// 10 000 mm. Every case is built from a generated kitchen by the editor's own commands.
import { fc } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";

import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  evaluatePresetOffers,
  presetRoomOf,
  type Design,
  type DesignPlacement,
  type DesignRoom,
  type PresetOffer,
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
import { createFakeProbeFactory } from "../support/fake-probe.js";
import {
  expectEveryOwedBodyToppedAndTheBackWallBare,
  hasUniqueIds,
  overlappingPairsIn,
} from "../support/preset-tops-oracles.js";
import { withoutThePresetTops } from "../support/preset-tops-switch.js";
import {
  COLUMN_TOP_MM,
  pantryOf,
  theTopOver,
  withPlacementReplaced,
  withThePantryTopNarrowed,
  withTheColumnCleared,
  withTheColumnOfReplacedBy,
} from "../support/preset-tops-witnesses.js";
import {
  bodiesOwedATopIn,
  cabinetsExactlyOver,
  expectOnlyTheTopsDiffer,
  placementsDifferingBetween,
  required,
  savedWithoutAnyTop,
  standingOver,
  type AdaptedOk,
} from "../support/preset-tops.js";

vi.mock("../../src/preset/over-tall-tops.js", async (importOriginal) => {
  const { withTheTopsStepSwitchable } = await import(
    "../support/preset-tops-switch.js"
  );
  return withTheTopsStepSwitchable(await importOriginal());
});

const PANTRY = "tall-pantry";
const FRIDGE = "fridge-free";
const TALL_BUILD_IDS = [PANTRY, "tall-oven-tower", FRIDGE] as const;

const LINEAR_ROOM: DesignRoom = {
  shape: "linear",
  widthMm: 4600,
  depthMm: 3400,
  heightMm: 2600,
};

describe("a cabinet the author put over only part of a column's span", () => {
  const generated = generatedKitchen(LINEAR_ROOM);
  const rooms = [4000, 4300, 4600, 4900].map((widthMm) => ({
    ...LINEAR_ROOM,
    widthMm,
  }));

  it.each([200, 300, 450, 550])(
    "is the only cabinet over the pantry when it is %i mm wide about the column's centre, and nothing is added beside it",
    (widthMm) => {
      const preset = withThePantryTopNarrowed(generated, {
        widthMm,
        sitsAt: "centre",
      });

      for (const room of rooms) {
        const live = adaptTo(preset, room);
        const off = withoutThePresetTops(() => adaptTo(preset, room));

        expect(live.ok, String(room.widthMm)).toBe(true);
        expect(live, String(room.widthMm)).toStrictEqual(off);
      }
      const own = adaptedOrThrow(preset, LINEAR_ROOM);
      expect(
        standingOver(own.design, pantryOf(own.design), COLUMN_TOP_MM).map(
          ({ body }) => body.widthMm,
        ),
      ).toEqual([widthMm]);
    },
  );

  it.each(
    [200, 300, 450].flatMap((widthMm) =>
      (["left", "right"] as const).map((sitsAt) => ({ widthMm, sitsAt })),
    ),
  )(
    "is not a document the editor can hold when the cabinet is $widthMm mm wide flush $sitsAt, so it is refused the same way with or without the step",
    (narrow) => {
      const preset = withThePantryTopNarrowed(generated, narrow);

      const live = adaptTo(preset, LINEAR_ROOM);
      const off = withoutThePresetTops(() => adaptTo(preset, LINEAR_ROOM));

      expect(live).toMatchObject({
        ok: false,
        reason: { code: "PRESET_HAS_FINDINGS" },
      });
      expect(live).toStrictEqual(off);
    },
  );
});

describe("a cabinet beside a tall body that touches its span or reaches into it", () => {
  const generated = generatedKitchen(LINEAR_ROOM);
  const pantry = pantryOf(generated);
  const tower = required(
    generated.placements.find(({ body }) => body.buildId === "tall-oven-tower"),
    "an oven tower",
  );
  const withoutThePantrysOwnTop = designWithout(
    generated,
    ({ id }) => id === theTopOver(generated, pantry).id,
  );

  it("does not stop the pantry being given its own, though the tower's cabinet stands against it", () => {
    expect(
      Math.abs(tower.alongMm - pantry.alongMm),
      "the tower stands against the pantry",
    ).toBe((tower.body.widthMm + pantry.body.widthMm) / 2);

    const live = adaptedOrThrow(withoutThePantrysOwnTop, LINEAR_ROOM);
    const off = withoutThePresetTops(() =>
      adaptedOrThrow(withoutThePantrysOwnTop, LINEAR_ROOM),
    );

    const { onlyInDesign, onlyInOther } = placementsDifferingBetween(
      live.design,
      off.design,
    );
    expect(onlyInOther).toEqual([]);
    expect(onlyInDesign).toHaveLength(1);
    expect(onlyInDesign[0]).toMatchObject({
      wall: pantry.wall,
      alongMm: pantry.alongMm,
      y0Mm: COLUMN_TOP_MM,
    });
    expect(onlyInDesign[0]?.body.widthMm).toBe(pantry.body.widthMm);
    expect(live.changes).toStrictEqual(off.changes);
  });

  it("is given nothing over the pantry when the tower's cabinet is wider and reaches 50 mm into its span", () => {
    const reaching = withPlacementReplaced(
      withoutThePantrysOwnTop,
      ({ id }) => id === theTopOver(withoutThePantrysOwnTop, tower).id,
      (placement) => ({
        ...placement,
        alongMm: placement.alongMm + 25,
        body: { ...placement.body, widthMm: placement.body.widthMm + 50 },
      }),
    );

    const live = adaptTo(reaching, LINEAR_ROOM);
    const off = withoutThePresetTops(() => adaptTo(reaching, LINEAR_ROOM));

    expect(live).toStrictEqual(off);
  });
});

describe.each(TALL_BUILD_IDS)(
  "a preset whose customer deleted the %s and kept its cabinet, in rooms across its window",
  (buildId) => {
    const generated = generatedKitchen(LINEAR_ROOM);
    const deleted = required(
      bodiesOwedATopIn(generated).find(
        ({ body }) => body.body.buildId === buildId,
      ),
      `a ${buildId}`,
    );
    const hanging = designWithout(
      generated,
      ({ id }) => id === deleted.body.id,
    );

    it("is offered with the one hanging cabinet kept and no second one, no overlap and no repeated id", () => {
      fc.assert(
        fc.property(
          fc.integer({ min: 4000, max: 5200 }),
          fc.constantFrom(2500, 2599, 2600, 2900),
          (widthMm, heightMm) => {
            const room = { ...LINEAR_ROOM, widthMm, heightMm };
            const live = adaptTo(hanging, room);
            const off = withoutThePresetTops(() => adaptTo(hanging, room));
            const label = `${String(widthMm)} x ${String(heightMm)}`;

            // The tall bodies that remain are still owed a top: a ceiling below 2600 takes the fridge's own away and
            // it is hung another (the owner's ruling, ADR 0193 decision 6, 2026-12-06). Nothing is hung over the
            // deleted body's opening, whose cabinet is the author's.
            expectOnlyTheTopsDiffer(live, off, label);
            if (live.ok) {
              expect(overlappingPairsIn(live.design), label).toEqual([]);
              expect(hasUniqueIds(live.design), label).toBe(true);
            }
          },
        ),
        { seed: 20_261_209, numRuns: 60 },
      );
    });
  },
);

describe("a column beside a tall body that the author emptied", () => {
  const rooms: readonly DesignRoom[] = [
    LINEAR_ROOM,
    {
      shape: "L",
      widthMm: 4400,
      depthMm: 3200,
      heightMm: 2600,
      cornerDirection: "left",
    },
    { shape: "U", widthMm: 5200, depthMm: 2200, wallCMm: 2200, heightMm: 2600 },
  ];

  const isAColumnThePresetCanLose = ({ body }: DesignPlacement) =>
    !["base-sink", "base-hob-2drawer"].includes(body.buildId) &&
    !body.buildId.includes("corner");

  it.each(rooms)(
    "leaves each tall body its own opening, and its cabinet, in %j",
    (room) => {
      const bare = savedWithoutAnyTop(generatedKitchen(room));
      let cases = 0;

      for (const { body } of bodiesOwedATopIn(bare)) {
        const neighbours = bare.placements.filter(
          (other) =>
            other.wall === body.wall &&
            other.y0Mm === 0 &&
            other.id !== body.id &&
            Math.abs(other.alongMm - body.alongMm) ===
              (other.body.widthMm + body.body.widthMm) / 2,
        );
        for (const neighbour of neighbours.filter(isAColumnThePresetCanLose)) {
          const emptied = withTheColumnCleared(bare, neighbour);
          const adapted = adaptedOrThrow(emptied, room);
          const kept = adapted.design.placements.find(
            ({ id }) => id === body.id,
          );

          expect(
            expectEveryOwedBodyToppedAndTheBackWallBare(
              adapted,
              `${body.body.buildId} beside ${neighbour.body.buildId}`,
            ),
          ).toBeGreaterThan(0);
          expect(kept, body.id).toBeDefined();
          cases += 1;
        }
      }
      expect(cases).toBeGreaterThan(0);
    },
  );
});

describe("a large U's back wall, with a pantry where one of wall A's base cabinets stood", () => {
  const SPLITS = [
    { widthMm: 3400, depthMm: 3300, wallCMm: 3300 },
    { widthMm: 4000, depthMm: 3000, wallCMm: 3000 },
    { widthMm: 3800, depthMm: 3100, wallCMm: 3100 },
  ] as const;
  const uRoom = (
    split: (typeof SPLITS)[number],
    lessMm: number,
  ): DesignRoom => ({
    shape: "U",
    ...split,
    wallCMm: split.wallCMm - lessMm,
    heightMm: 2600,
  });
  const withOnWallA = (room: DesignRoom, buildId: string) => {
    const kitchen = savedWithoutAnyTop(generatedKitchen(room));
    const target = required(
      kitchen.placements.find(
        ({ wall, y0Mm, body }) =>
          wall === "A" &&
          y0Mm === 0 &&
          body.buildId.startsWith("base-") &&
          !isSinkHobOrCorner(body.buildId),
      ),
      "a base cabinet on wall A",
    );
    return withTheColumnOfReplacedBy(kitchen, target, buildId);
  };
  const isSinkHobOrCorner = (buildId: string) =>
    /sink|hob|corner|dishwasher/.test(buildId);
  const tallOnWallA = (adapted: AdaptedOk, buildId: string) =>
    required(
      adapted.design.placements.find(
        ({ wall, body }) => wall === "A" && body.buildId === buildId,
      ),
      `a ${buildId} on wall A`,
    );

  it.each(
    SPLITS.flatMap((split) => [PANTRY].map((buildId) => ({ split, buildId }))),
  )(
    "gets nothing over the $buildId on wall A at $split.widthMm x $split.depthMm x $split.wallCMm, and a cabinet at one millimetre less",
    ({ split, buildId }) => {
      const large = uRoom(split, 0);
      const small = uRoom(split, 1);
      const onLarge = adaptedOrThrow(withOnWallA(large, buildId), large);
      const onSmall = adaptedOrThrow(withOnWallA(small, buildId), small);
      const largeOne = tallOnWallA(onLarge, buildId);
      const smallOne = tallOnWallA(onSmall, buildId);

      expect(
        standingOver(onLarge.design, largeOne, largeOne.y0Mm + COLUMN_TOP_MM),
      ).toEqual([]);
      expect(
        cabinetsExactlyOver(
          onSmall.design,
          smallOne,
          smallOne.y0Mm + COLUMN_TOP_MM,
        ),
      ).toHaveLength(1);
      expectEveryOwedBodyToppedAndTheBackWallBare(onLarge, "10 000");
      expectEveryOwedBodyToppedAndTheBackWallBare(onSmall, "9 999");
    },
  );

  it("is not offered across the line at all, in either direction, and nothing throws", () => {
    const [split] = SPLITS;
    const large = uRoom(required(split, "a split"), 0);
    const small = uRoom(required(split, "a split"), 1);

    for (const [saved, target] of [
      [large, small],
      [small, large],
    ] as const) {
      const preset = withOnWallA(saved, PANTRY);
      const adapted = adaptTo(preset, target);

      expect(adapted).toMatchObject({
        ok: false,
        reason: { code: "CORNER_SIZED_DIFFERENTLY" },
      });
    }
  });
});

describe("an opening the editor cut a little off the body's span", () => {
  const generated = generatedKitchen(LINEAR_ROOM);
  const pantry = pantryOf(generated);
  const preset = designWithout(
    generated,
    (placement) =>
      placement.alongMm === pantry.alongMm && placement.y0Mm === COLUMN_TOP_MM,
  );
  const catalog = buildKitchenLBodyCatalog(cabinetDepthMmOf(preset));
  const world = loadPresetWorld({ design: preset, catalog });
  const column = required(
    world.records.find(({ id }) => id === pantry.id),
    "the pantry's record",
  ).col;
  const isTheOpeningOverThePantry = (opening: PresetWorld["voids"][number]) =>
    opening.col === column && toMillimetres(opening.y0) === COLUMN_TOP_MM;
  const theOpening = required(
    world.voids.find(isTheOpeningOverThePantry),
    "the opening over the pantry",
  );
  const hungIn = (handedIn: PresetWorld): PresetWorld =>
    createFakeProbeFactory()(cabinetDepthMmOf(preset)).use((probe) =>
      withTheTopsHung(handedIn, { probe, occurredAt: ADAPTED_AT }),
    );
  const withTheOpeningChanged = (
    change: Partial<typeof theOpening>,
  ): PresetWorld => ({
    ...world,
    voids: world.voids.map((opening) =>
      isTheOpeningOverThePantry(opening) ? { ...opening, ...change } : opening,
    ),
  });
  const coversOfThePantryIn = (handedIn: PresetWorld) =>
    standingOver(handedIn.design, pantry, COLUMN_TOP_MM);

  it("is given the cabinet when the opening is exactly the body's width and starts on its top", () => {
    expect(coversOfThePantryIn(hungIn(world))).toHaveLength(1);
  });

  it.each([
    ["2 mm wider", { w: theOpening.w + 0.002 }],
    ["2 mm narrower", { w: theOpening.w - 0.002 }],
    ["a whole body wider", { w: theOpening.w * 2 }],
    ["starting 1 mm above the top", { y0: theOpening.y0 + 0.001 }],
    ["starting 1 mm below the top", { y0: theOpening.y0 - 0.001 }],
  ])("is given no cabinet when the opening is %s", (_name, change) => {
    const handed = withTheOpeningChanged(change);

    expect(hungIn(handed)).toBe(handed);
  });

  it("is given no cabinet when two openings fit it, and none is chosen for the author", () => {
    const twice: PresetWorld = {
      ...world,
      voids: [...world.voids, { ...theOpening, id: `${theOpening.id}-twin` }],
    };

    expect(hungIn(twice)).toBe(twice);
  });

  it("is given nothing, and the world is the one handed in, where the opening is too short for a cabinet", () => {
    const handed = withTheOpeningChanged({ h: 0.1 });

    expect(hungIn(handed)).toBe(handed);
  });

  it("is given nothing when a cabinet stands over it as handed in, whatever the opening is", () => {
    const covered = loadPresetWorld({ design: generated, catalog });
    const withAnOpeningToo: PresetWorld = {
      ...covered,
      voids: [...covered.voids, theOpening],
    };

    expect(hungIn(withAnOpeningToo)).toBe(withAnOpeningToo);
  });
});

// A preset's recorded space never rises above the ceiling it was saved under (ADR 0109 Amendment B), so a column saved
// under 2600 mm has no opening a 400 mm cabinet fits in. The owner ruled that its tall bodies get their tops in a room
// of 2600 mm or more all the same (ADR 0193 decision 6, 2026-12-06): the step judges the opening against the room's
// ceiling, and nothing else of the preset grows.
describe("a preset saved under a ceiling that left no room for a cabinet over a column", () => {
  const savedUnderMm = [2200, 2300, 2400, 2450, 2500, 2501, 2550, 2599];

  it.each([2600, 2900])(
    "is offered at %i mm as it was saved, plus the cabinet the room's ceiling allows over every tall body",
    (targetMm) => {
      for (const savedMm of savedUnderMm) {
        const saved = savedWithoutAnyTop(
          generatedKitchen({ ...LINEAR_ROOM, heightMm: savedMm }),
        );
        const room = { ...LINEAR_ROOM, heightMm: targetMm };

        const live = adaptedOrThrow(saved, room);
        const off = withoutThePresetTops(() => adaptedOrThrow(saved, room));

        expectOnlyTheTopsDiffer(
          live,
          off,
          `${String(savedMm)} into ${String(targetMm)}`,
        );
        for (const { body, topMm } of bodiesOwedATopIn(live.design)) {
          const over = standingOver(live.design, body, topMm);
          expect(
            over.map(({ body: cabinet }) => cabinet.heightMm),
            `${body.body.buildId} saved at ${String(savedMm)}`,
          ).toEqual([body.body.buildId === FRIDGE ? 750 : 400]);
        }
      }
    },
  );
});

describe("Step 1's list for presets the author left unusually", () => {
  const unusual = (): readonly {
    readonly id: string;
    readonly shape: DesignRoom["shape"];
    readonly walls: ReturnType<typeof presetRoomOf>["walls"];
    readonly heightMm: number;
    readonly design: Design;
  }[] => {
    const generated = generatedKitchen(LINEAR_ROOM);
    const pantry = pantryOf(generated);
    const designs = [
      generated,
      savedWithoutAnyTop(generated),
      designWithout(generated, ({ id }) => id === pantry.id),
      withThePantryTopNarrowed(generated, { widthMm: 300, sitsAt: "left" }),
      withTheColumnOfReplacedBy(
        savedWithoutAnyTop(generated),
        pantry,
        "tall-fridge-housing",
      ),
      savedWithoutAnyTop(generatedKitchen(LINEAR_ROOM, 700)),
    ];
    return designs.map((design, index) => ({
      id: `preset-${String(index)}`,
      ...presetRoomOf(design),
      design,
    }));
  };
  const offersFor = (
    room: DesignRoom,
    presets: ReturnType<typeof unusual>,
  ): readonly PresetOffer<(typeof presets)[number]>[] =>
    evaluatePresetOffers({
      room,
      presets,
      occurredAt: ADAPTED_AT,
      probeAt: createFakeProbeFactory(),
    });

  it("offers the same presets in the same order with the same changes whether or not the tops are hung", () => {
    const presets = unusual();
    let offers = 0;

    for (const heightMm of [2400, 2500, 2599, 2600, 2900]) {
      for (const widthMm of [4000, 4300, 4600, 4900, 5200]) {
        const room = { ...LINEAR_ROOM, widthMm, heightMm };
        const live = offersFor(room, presets);
        const off = withoutThePresetTops(() => offersFor(room, presets));
        const label = JSON.stringify(room);

        expect(
          live.map(({ preset }) => preset.id),
          label,
        ).toEqual(off.map(({ preset }) => preset.id));
        live.forEach((offer, index) => {
          expect(offer.changes, label).toStrictEqual(off[index]?.changes);
          offers += 1;
        });
      }
    }
    expect(offers).toBeGreaterThan(80);
  });
});
