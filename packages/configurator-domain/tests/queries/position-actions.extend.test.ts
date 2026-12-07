// ADR 0191 decisions 5 and 6, ADR 0192 decision 6 and backlog 322: what *Extinde* offers, to which width, from which side, and what it must
// leave alone. The query answers by running `setWidth` with a funding side, so each witness is first shown to have a
// gap beside it (an empty column `setWidth`'s own scan finds): a "no offer" beside nothing proves nothing.
import { describe, expect, it } from "vitest";

import type { CommandResult } from "../../src/commands/command-result.js";
import {
  KITCHEN_L_BODY_CATALOG,
  KITCHEN_L_DESIGN,
} from "../../src/fixtures/kitchen-l-design.js";
import type { Design } from "../../src/design.js";
import { priceDesign } from "../../src/pricing/price-design.js";
import { SAMPLE_PRICE_BOOK } from "../../src/pricing/sample-price-book.js";
import { derivePlacementRecords } from "../../src/void-engine.js";
import { NOTHING_DISABLED } from "../support/availability.js";
import { CATALOG, DEEPENING_ROWS } from "../price-dashboard/m2-support.js";
import { clearBodies } from "../support/commands.js";
import {
  extendWorldOf,
  gapBeside,
  growTo,
  MOVE_SIDES,
  offersFor,
  runBesideAGap,
  type ExtendWorld,
} from "../support/extend-offers.js";
import { createWorld } from "../support/kitchen-world.js";
import {
  clearing,
  fixtureWorld,
  hoodPlacement,
  type FixtureColumn,
} from "../support/move-fixtures.js";
import { generatedWorld } from "../support/move-world.js";

function shippedKitchenWithout(placementIds: readonly string[]): ExtendWorld {
  const world = clearBodies(
    createWorld(KITCHEN_L_DESIGN, KITCHEN_L_BODY_CATALOG),
    placementIds,
  );
  return {
    design: world.design,
    catalog: world.catalog,
    columns: world.columns,
  };
}

function accepted(result: CommandResult) {
  if (!result.ok) throw new Error(`refused: ${result.reason.code}`);
  return result;
}

describe("a positive witness, ADR 0122's family: a wall-row-only strip over the corner base", () => {
  // `A|0.30` (`p8`, `p15`) is the wall-row-only column over the corner base `p25`; `p10` and `p16` stand beside it.
  const world = shippedKitchenWithout(["p8", "p15"]);

  it("offers p10 and p16 a growth into it, to 800 mm, and nothing on the side with no gap", () => {
    expect(gapBeside(world, "p10", "lower")?.key).toBe("A|0.30");
    expect(gapBeside(world, "p10", "higher")).toBeUndefined();

    for (const id of ["p10", "p16"]) {
      expect(offersFor(world, id)).toEqual({
        lower: { fundFrom: "left", fromMm: 300, toMm: 800, gapMm: 600 },
      });
    }
  });

  it("is accepted by the command from the left, and from no other side", () => {
    expect(growTo(world, "p10", 800, "left").ok).toBe(true);
    expect(growTo(world, "p10", 800, "right").ok).toBe(false);
  });
});

describe("bodies that never extend, each beside a gap that is really there", () => {
  const sinkRunCleared = ["p0", "p11", "p17"];
  const pantryCleared = ["p6", "p23"];

  function expectNoOfferBesideAGap(
    world: ExtendWorld,
    placementId: string,
    side: "lower" | "higher",
  ): void {
    expect(gapBeside(world, placementId, side)).toBeDefined();
    expect(offersFor(world, placementId)[side]).toBeUndefined();
  }

  it("the dishwasher, where setWidth would accept 450 to 600", () => {
    const world = runBesideAGapOf({
      id: "X",
      buildId: "base-dishwasher",
      widthMm: 450,
    });

    expect(growTo(world, "X-base", 600, "right").ok).toBe(true);
    expectNoOfferBesideAGap(world, "X-base", "higher");
  });

  it("the shipped dishwasher p1, beside the cleared sink run", () => {
    expectNoOfferBesideAGap(
      shippedKitchenWithout(sinkRunCleared),
      "p1",
      "lower",
    );
  });

  it("the bottle cargo, where setWidth would accept 200 to 300", () => {
    const world = runBesideAGapOf({
      id: "X",
      buildId: "base-bottle-cargo",
      widthMm: 200,
      wallBuildId: "wall-cabinet",
    });

    expect(growTo(world, "X-base", 300, "right").ok).toBe(true);
    expectNoOfferBesideAGap(world, "X-base", "higher");
  });

  it("the oven tower p5, beside the cleared pantry", () => {
    expectNoOfferBesideAGap(
      shippedKitchenWithout(pantryCleared),
      "p5",
      "higher",
    );
  });

  it("a fridge housing, beside a gap", () => {
    const world = tallBesideAGap("tall-fridge-housing");

    expectNoOfferBesideAGap(world, "T", "higher");
  });

  it("the freestanding fridge p7, beside the cleared pantry", () => {
    expectNoOfferBesideAGap(
      shippedKitchenWithout(pantryCleared),
      "p7",
      "lower",
    );
  });

  it("a corner piece, p25, beside the cleared sink run", () => {
    expectNoOfferBesideAGap(
      shippedKitchenWithout(sinkRunCleared),
      "p25",
      "higher",
    );
  });

  it("the pantry stands the contrast: the same tall hand-built shape extends where the catalogue says it may", () => {
    expect(offersFor(tallBesideAGap("tall-pantry"), "T").higher).toEqual({
      fundFrom: "right",
      fromMm: 600,
      toMm: 800,
      gapMm: 200,
    });
  });
});

describe("a gap that is not empty at every level is not offered", () => {
  it("makes no offer into a base-only void under standing uppers: the column is occupied, so no scan finds it", () => {
    const world = extendWorldOf(
      clearing(
        fixtureWorld([
          { id: "X", alongMm: 600, widthMm: 600 },
          { id: "Y", alongMm: 1100, widthMm: 400 },
        ]),
        ["Y-base"],
      ),
    );

    expect(gapBeside(world, "X-base", "higher")).toBeUndefined();
    expect(offersFor(world, "X-base")).toEqual({});
  });

  it("offers the same column once its uppers are cleared too (the contrast that makes the witness able to fail)", () => {
    const world = extendWorldOf(
      clearing(
        fixtureWorld([
          { id: "X", alongMm: 600, widthMm: 600 },
          { id: "Y", alongMm: 1100, widthMm: 400 },
        ]),
        ["Y-base", "Y-wall"],
      ),
    );

    expect(offersFor(world, "X-base").higher).toEqual({
      fundFrom: "right",
      fromMm: 600,
      toMm: 800,
      gapMm: 400,
    });
  });

  it("makes no offer from a body whose band meets a standing base into a wall-row-only strip over that base (ADR 0192's U witness)", () => {
    const world = extendWorldOf(
      generatedWorld(
        {
          shape: "U",
          widthMm: 2700,
          depthMm: 1600,
          wallCMm: 5700,
          heightMm: 2600,
        },
        600,
      ),
    );
    const records = derivePlacementRecords(world.design, world.catalog);
    const sink = records.find(({ id }) => id === "n1");
    expect(sink?.widthMm).toBe(600);
    // A gap really abuts it (the strip), so "no offer" is the command's refusal and not the lack of a gap.
    const gapSides = MOVE_SIDES.filter((side) => gapBeside(world, "n1", side));
    expect(gapSides).toEqual(["lower"]);
    // The command refuses n1's 650 as NO_EMPTY_SPACE on both sides, so the query has nothing to offer.
    expect(growTo(world, "n1", 650).ok).toBe(false);

    expect(offersFor(world, "n1")).toEqual({});
  });

  it("is not decided by a band test of its own: a strip that records the wall row only is offered where nothing collides", () => {
    // `R` is wall-row-only with no base under it, so band coverage would withhold it while the command accepts it.
    const world = extendWorldOf(
      clearing(
        fixtureWorld([
          { id: "X", alongMm: 600, widthMm: 600 },
          { id: "R", alongMm: 1100, widthMm: 400, levels: { base: undefined } },
        ]),
        ["R-wall"],
      ),
    );

    expect(growTo(world, "X-base", 800, "right").ok).toBe(true);
    expect(offersFor(world, "X-base").higher).toEqual({
      fundFrom: "right",
      fromMm: 600,
      toMm: 800,
      gapMm: 400,
    });
  });
});

describe("the target is the widest width the command accepts, on the 50 mm ladder", () => {
  // Pinned against the real gate (`refuseIllegalWidth` over `resolveBuildableSizes`): the buildable sizes are the 50 mm
  // ladder, so a gap is spent in whole steps and the rest stays a gap (ADR 0043).
  const rows: readonly {
    readonly widthMm: number;
    readonly gapMm: number;
    readonly toMm: number | undefined;
    readonly remainderMm?: number;
  }[] = [
    { widthMm: 600, gapMm: 200, toMm: 800, remainderMm: 0 },
    { widthMm: 600, gapMm: 300, toMm: 800, remainderMm: 100 },
    { widthMm: 600, gapMm: 130, toMm: 700, remainderMm: 30 },
    { widthMm: 600, gapMm: 50, toMm: 650, remainderMm: 0 },
    { widthMm: 600, gapMm: 30, toMm: undefined },
    // From an absorbed off-grid width (ADR 0167 D3's absorbed widths): 730 is not a ladder point, and 750 and 800 are.
    { widthMm: 730, gapMm: 100, toMm: 800, remainderMm: 30 },
    { widthMm: 730, gapMm: 40, toMm: 750, remainderMm: 20 },
    { widthMm: 730, gapMm: 10, toMm: undefined },
    { widthMm: 750, gapMm: 100, toMm: 800, remainderMm: 50 },
    // At the ceiling nothing is left to offer, however large the gap.
    { widthMm: 800, gapMm: 300, toMm: undefined },
  ];

  it.each(rows)(
    "$widthMm mm beside a $gapMm mm gap offers $toMm",
    ({ widthMm, gapMm, toMm, remainderMm }) => {
      const world = runBesideAGap(widthMm, gapMm);

      const offer = offersFor(world, "X-base").higher;

      expect(offer?.toMm).toBe(toMm);
      if (toMm === undefined || remainderMm === undefined) return;
      expect(offer).toEqual({
        fundFrom: "right",
        fromMm: widthMm,
        toMm,
        gapMm,
      });
      const result = accepted(growTo(world, "X-base", toMm, offer?.fundFrom));
      expect(result.effect).toMatchObject({
        type: "body_resized",
        widthMm: toMm,
        emptyColumnWidthMm: remainderMm,
      });
    },
  );

  it("offers nothing where there is no gap at all (gap 0)", () => {
    const world = extendWorldOf(
      fixtureWorld([
        { id: "X", alongMm: 600, widthMm: 600 },
        { id: "Y", alongMm: 1200, widthMm: 600 },
      ]),
    );

    expect(offersFor(world, "X-base")).toEqual({});
  });

  it("never offers a width off the ladder: every offer over a spread of gaps is a multiple of 50 mm", () => {
    for (let gapMm = 10; gapMm <= 400; gapMm += 10) {
      const toMm = offersFor(runBesideAGap(600, gapMm), "X-base").higher?.toMm;
      if (toMm !== undefined) expect(toMm % 50, `gap ${String(gapMm)}`).toBe(0);
    }
  });
});

describe("one code path, and each offer spends its own gap (ADR 0191 decision 6)", () => {
  // Left gap 200 (600 to 800), X 600 (800 to 1400), right gap 300 (1400 to 1700).
  const build = (): ExtendWorld =>
    extendWorldOf(
      clearing(
        fixtureWorld([
          { id: "L", alongMm: 700, widthMm: 200 },
          { id: "X", alongMm: 1100, widthMm: 600 },
          { id: "R", alongMm: 1550, widthMm: 300 },
        ]),
        ["L-base", "L-wall", "R-base", "R-wall"],
      ),
    );

  it("offers one per gap, each reading its own gap's width", () => {
    expect(offersFor(build(), "X-base")).toEqual({
      lower: { fundFrom: "left", fromMm: 600, toMm: 800, gapMm: 200 },
      higher: { fundFrom: "right", fromMm: 600, toMm: 800, gapMm: 300 },
    });
  });

  it("spends the lower gap for the lower offer and leaves the higher one as it was", () => {
    const world = build();
    const lowerKey = gapBeside(world, "X-base", "lower")?.key;
    const higherKey = gapBeside(world, "X-base", "higher")?.key;

    const offer = offersFor(world, "X-base").lower;

    const result = accepted(growTo(world, "X-base", 800, offer?.fundFrom));

    expect(result.effect).toMatchObject({
      emptyColumnKey: lowerKey,
      emptyColumnWidthMm: 0,
    });
    expect(columnWidthM(result, higherKey)).toBe(0.3);
  });

  it("spends the higher gap for the higher offer, leaving 100 mm of it, and the lower one as it was", () => {
    const world = build();
    const lowerKey = gapBeside(world, "X-base", "lower")?.key;

    const offer = offersFor(world, "X-base").higher;

    const result = accepted(growTo(world, "X-base", 800, offer?.fundFrom));

    expect(result.effect).toMatchObject({ emptyColumnWidthMm: 100 });
    expect(columnWidthM(result, lowerKey)).toBe(0.2);
  });

  it("with no funding side, keeps today's order: the right gap is spent first", () => {
    const world = build();
    const higherKey = gapBeside(world, "X-base", "higher")?.key;

    const result = accepted(growTo(world, "X-base", 800));

    expect(result.effect).toMatchObject({ emptyColumnKey: higherKey });
    expect(result).toEqual(growTo(world, "X-base", 800, "right"));
  });

  it("a funding side with no gap is refused, never funded from the other side", () => {
    const world = runBesideAGap(600, 200);

    const refused = growTo(world, "X-base", 800, "left");

    expect(refused.ok).toBe(false);
    if (refused.ok) return;
    expect(refused.reason).toMatchObject({
      code: "NO_EMPTY_SPACE",
      params: { sides: [{ side: "left", reason: "absent" }] },
    });
    expect(growTo(world, "X-base", 800).ok).toBe(true);
  });
});

function columnWidthM(
  result: CommandResult,
  key: string | undefined,
): number | undefined {
  if (
    !result.ok ||
    result.effect.type !== "body_resized" ||
    key === undefined
  ) {
    throw new Error("a resize was expected");
  }
  return result.effect.columns.get(key)?.w;
}

describe("the whole column takes the target width, and a hood keeps its own and re-centres (ADR 0035 decision 6)", () => {
  it("widens the base and the wall member alike", () => {
    const world = runBesideAGap(600, 200);

    const result = accepted(growTo(world, "X-base", 800, "right"));

    const widths = result.design.placements
      .filter(({ id }) => id.startsWith("X-"))
      .map(({ id, body }) => [id, body.widthMm]);
    expect(widths).toEqual([
      ["X-base", 800],
      ["X-wall", 800],
    ]);
  });

  it("leaves a hood at its width and re-centres it over the grown run", () => {
    const world = extendWorldOf(
      clearing(
        fixtureWorld(
          [
            {
              id: "X",
              alongMm: 600,
              widthMm: 600,
              levels: { wall: undefined },
            },
            { id: "G", alongMm: 1100, widthMm: 400 },
          ],
          [hoodPlacement("X-hood", 600, 600)],
        ),
        ["G-base", "G-wall"],
      ),
    );
    expect(offersFor(world, "X-base").higher).toEqual({
      fundFrom: "right",
      fromMm: 600,
      toMm: 800,
      gapMm: 400,
    });

    const result = accepted(growTo(world, "X-base", 800, "right"));

    const hood = result.design.placements.find(({ id }) => id === "X-hood");
    const base = result.design.placements.find(({ id }) => id === "X-base");
    expect(base).toMatchObject({ alongMm: 700, body: { widthMm: 800 } });
    expect(hood).toMatchObject({ alongMm: 700, body: { widthMm: 600 } });
  });
});

describe("what extends (ADR 0191 Q9), built by hand because the census never found them beside a gap", () => {
  it("a sink base at 600 is offered Extinde and extends", () => {
    const world = runBesideAGapOf({
      id: "X",
      buildId: "base-sink",
      widthMm: 600,
    });

    expect(offersFor(world, "X-base").higher).toEqual({
      fundFrom: "right",
      fromMm: 600,
      toMm: 800,
      gapMm: 200,
    });
    expect(
      accepted(growTo(world, "X-base", 800, "right")).effect,
    ).toMatchObject({
      widthMm: 800,
    });
  });

  it("a pantry column at 600 is offered Extinde and extends", () => {
    const world = tallBesideAGap("tall-pantry");

    expect(offersFor(world, "T").higher).toEqual({
      fundFrom: "right",
      fromMm: 600,
      toMm: 800,
      gapMm: 200,
    });
    expect(accepted(growTo(world, "T", 800, "right")).effect).toMatchObject({
      widthMm: 800,
    });
  });
});

describe("backlog 322: the target is computed from the column's extent, not the selected member's width", () => {
  // `C1`'s base is 300 under a 500 wall cabinet: the column's extent is 500, and the gap beside it is 400.
  const mixedColumn = (): ExtendWorld =>
    extendWorldOf(
      clearing(
        fixtureWorld([
          {
            id: "C",
            alongMm: 550,
            widthMm: 500,
            overrides: { base: { widthMm: 300 } },
          },
          { id: "G", alongMm: 1000, widthMm: 400 },
        ]),
        ["G-base", "G-wall"],
      ),
    );

  it("reads fromMm off the extent, so the offer's growth is judged as a growth of the whole column", () => {
    const world = mixedColumn();

    const offer = offersFor(world, "C-base").higher;

    expect(offer).toEqual({
      fundFrom: "right",
      fromMm: 500,
      toMm: 800,
      gapMm: 400,
    });
    const result = accepted(growTo(world, "C-base", 800, "right"));
    expect(
      result.design.placements.map(({ body }) => body.widthMm).sort(),
    ).toEqual([800, 800]);
  });
});

function runBesideAGapOf(column: {
  readonly id: string;
  readonly buildId: string;
  readonly widthMm: number;
  /** The wall-row member above the base; a base stands under a wall member as the shipped ones do. */
  readonly wallBuildId?: string;
}): ExtendWorld {
  const columns: FixtureColumn[] = [
    {
      id: column.id,
      alongMm: 300 + column.widthMm / 2,
      widthMm: column.widthMm,
      levels: {
        base: column.buildId,
        ...(column.wallBuildId ? { wall: column.wallBuildId } : {}),
      },
    },
    { id: "G", alongMm: 300 + column.widthMm + 100, widthMm: 200 },
  ];
  return extendWorldOf(clearing(fixtureWorld(columns), ["G-base", "G-wall"]));
}

/** A full-height body of `buildId` 600 mm wide, with a 200 mm gap on its +along side. */
function tallBesideAGap(buildId: string): ExtendWorld {
  const tall = {
    id: "T",
    wall: "A" as const,
    alongMm: 600,
    y0Mm: 0,
    body: { buildId, widthMm: 600, heightMm: 2200 },
  };
  const columns: FixtureColumn[] = [{ id: "G", alongMm: 1000, widthMm: 200 }];
  return extendWorldOf(
    clearing(fixtureWorld(columns, [tall]), ["G-base", "G-wall"]),
  );
}

describe("the price after Extinde is the price setWidth to that width gives (ADR 0175)", () => {
  function totalMinor(design: Design): number {
    const result = priceDesign({
      design,
      catalog: CATALOG,
      book: SAMPLE_PRICE_BOOK,
      pricingVersion: SAMPLE_PRICE_BOOK.version,
      selections: {
        materialTierId: SAMPLE_PRICE_BOOK.material.defaultTierId,
        hardwareTierId: SAMPLE_PRICE_BOOK.hardware.defaultTierId,
      },
      deepeningRows: DEEPENING_ROWS,
      availability: NOTHING_DISABLED,
    });
    if (!result.ok) throw new Error(result.failure.code);
    return result.priced.totalMinor;
  }

  it("is the same total whether the width came from the offer or from the plain command, and a fresh run at that width", () => {
    const world = runBesideAGap(600, 200);
    const offer = offersFor(world, "X-base").higher;
    if (!offer) throw new Error("the run was offered nothing");

    const extended = accepted(growTo(world, "X-base", offer.toMm, "right"));
    const plain = accepted(growTo(world, "X-base", offer.toMm));
    const freshAtThatWidth = runBesideAGap(offer.toMm, 200);

    expect(totalMinor(extended.design)).toBe(totalMinor(plain.design));
    expect(totalMinor(extended.design)).toBeGreaterThan(
      totalMinor(world.design),
    );
    expect(totalMinor(extended.design)).toBe(
      totalMinor(freshAtThatWidth.design),
    );
  });
});
