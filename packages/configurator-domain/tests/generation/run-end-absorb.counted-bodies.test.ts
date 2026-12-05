// ADR 0167 Amendment C: a body counted from the corner (the U's fridge and its far wall's oven tower, ADR 0110 *N3
// revised* 3 and 10) never moves and ends the search. The discriminating case is a counted body that is itself
// extendable by the catalogue: the rule must stop at it because it is counted, and not because it happens to be
// fixed in width. Named on a hand-built plan with the catalogue edited to make the counted body resizable, then on
// the generator, where the plan's own counted bodies are checked against the kitchen made without the absorb.
import { fc } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";

import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  KITCHEN_L_DESIGN,
  type BodyCatalog,
  type DesignRoom,
  type KitchenCompositionPlan,
  type PlannedGenerationBase,
} from "../../src/index.js";
import { withTheRunEndsAbsorbed } from "../../src/generation/run-end-absorb.js";
import { plannedBaseAt } from "../../src/generation/run-layout.js";
import { countedBodyIdsOf } from "../../src/generation/free-end-fill.js";
import { withoutTheRunEndAbsorb } from "../support/before-adr-0167-free-end-fill.js";
import { uRoomsAtDepth } from "../support/approved-room-arbitraries.js";
import { generateAt } from "../support/run-end-absorb-kitchens.js";
import { FILL_FLOOR_MM } from "../support/u-plan-fixtures.js";

vi.mock("../../src/generation/run-end-absorb.js", async (importOriginal) => {
  const { withTheRunEndAbsorbSwitchable } = await import(
    "../support/before-adr-0167-free-end-fill.js"
  );
  return withTheRunEndAbsorbSwitchable(await importOriginal());
});

const CATALOG: BodyCatalog = buildKitchenLBodyCatalog(
  cabinetDepthMmOf(KITCHEN_L_DESIGN),
);
const ROOM: DesignRoom = {
  shape: "L",
  widthMm: 4000,
  depthMm: 3000,
  heightMm: 2600,
};
const RUN_START_MM = 900;
const REMAINDER_MM = 100;

interface Body {
  readonly id: string;
  readonly buildId: string;
  readonly widthMm: number;
}

const door = (id: string, widthMm = 600): Body => ({
  id,
  buildId: "base-cabinet",
  widthMm,
});
const counted = (id: string): Body => ({
  id,
  buildId: "fridge-free",
  widthMm: 700,
});
const dishwasher = (id: string): Body => ({
  id,
  buildId: "base-dishwasher",
  widthMm: 600,
});

/** The catalogue with the fridge made as resizable as a door base, so that its width alone would not stop the search. */
function catalogWithAResizableFridge(): BodyCatalog {
  const fridge = CATALOG.get("fridge-free");
  if (fridge === undefined) throw new Error("no fridge in the catalogue");
  return new Map([
    ...CATALOG,
    [
      "fridge-free",
      {
        ...fridge,
        fixedWidth: false,
        widthRangesMm: [{ minMm: 600, maxMm: 800 }],
      },
    ],
  ]);
}

function absorbOnWallA(
  bodies: readonly Body[],
  countedIds: readonly string[],
  catalog: BodyCatalog,
) {
  let cursorMm = RUN_START_MM;
  const bases = bodies.map((spec) => {
    const planned = plannedBaseAt({
      id: spec.id,
      role: "storage",
      buildId: spec.buildId,
      widthMm: spec.widthMm,
      wall: "A",
      startMm: cursorMm,
    }) as PlannedGenerationBase;
    cursorMm = planned.endMm;
    return planned;
  });
  const plan: KitchenCompositionPlan = {
    room: ROOM,
    bases,
    floorWidthsMm: { A: bases.map((base) => base.widthMm), B: [] },
    dropped: [],
    minimumMet: true,
    remainderMm: { A: REMAINDER_MM, B: 0 },
  };
  const { plan: after, absorbs } = withTheRunEndsAbsorbed(plan, {
    floorMm: FILL_FLOOR_MM,
    runs: { A: { startMm: RUN_START_MM, endMm: cursorMm + REMAINDER_MM } },
    countedIds: new Set(countedIds),
    catalog,
    carriedAbove: () => ["wall-cabinet"],
  });
  return { before: plan, after, absorbs };
}

function spanOf(plan: KitchenCompositionPlan, id: string) {
  const base = plan.bases.find((candidate) => candidate.id === id);
  return [base?.startMm, base?.endMm];
}

describe("a counted body ends the search whether or not it could itself widen", () => {
  it("leaves the end bare when the nearest body to the free end is a counted one that the catalogue lets widen", () => {
    const { before, after, absorbs } = absorbOnWallA(
      [door("inner"), counted("fridge")],
      ["fridge"],
      catalogWithAResizableFridge(),
    );

    expect(after).toBe(before);
    expect(absorbs).toStrictEqual([
      {
        wall: "A",
        remainderMm: REMAINDER_MM,
        status: "bare",
        cause: "BLOCKED_BY_A_COUNTED_BODY",
      },
    ]);
  });

  it("widens the same fridge when it is not counted, which is what makes the case above discriminate", () => {
    const { after } = absorbOnWallA(
      [door("inner"), counted("fridge")],
      [],
      catalogWithAResizableFridge(),
    );

    expect(after.bases.find((base) => base.id === "fridge")?.widthMm).toBe(800);
  });

  it("skips a fixed body outboard of the counted one and still stops at the counted one", () => {
    const { before, after, absorbs } = absorbOnWallA(
      [door("inner"), counted("fridge"), dishwasher("niche")],
      ["fridge"],
      CATALOG,
    );

    expect(after).toBe(before);
    expect(absorbs).toMatchObject([
      { status: "bare", cause: "BLOCKED_BY_A_COUNTED_BODY" },
    ]);
  });

  it("widens a body outboard of the counted one, and moves neither the counted body nor anything inboard of it", () => {
    const { before, after } = absorbOnWallA(
      [door("inner"), counted("fridge"), door("outer")],
      ["fridge"],
      catalogWithAResizableFridge(),
    );

    expect(after.bases.find((base) => base.id === "outer")?.widthMm).toBe(700);
    expect(spanOf(after, "inner")).toStrictEqual(spanOf(before, "inner"));
    expect(spanOf(after, "fridge")).toStrictEqual(spanOf(before, "fridge"));
  });
});

describe("through the generator, a counted body is where the composer put it", () => {
  it("over seeded U rooms, every counted body's span equals the absorb-off kitchen's", () => {
    let countedBodiesSeen = 0;

    fc.assert(
      fc.property(uRoomsAtDepth, (at) => {
        const live = generateAt(at);
        const baseline = withoutTheRunEndAbsorb(() => generateAt(at));
        if (!live.ok || !baseline.ok) return;

        for (const id of countedBodyIdsOf(baseline.log.plan)) {
          const before = baseline.log.plan.bases.find((base) => base.id === id);
          const after = live.log.plan.bases.find((base) => base.id === id);
          expect(
            [after?.startMm, after?.endMm],
            `${JSON.stringify(at)} ${id}`,
          ).toStrictEqual([before?.startMm, before?.endMm]);
          countedBodiesSeen += 1;
        }
      }),
      { seed: 20_261_213, numRuns: 400 },
    );

    expect(countedBodiesSeen).toBeGreaterThan(100);
  });
});
