// `withTheRunEndsAbsorbed` at the leaf, on hand-built plans where every figure is chosen rather than found
// (ADR 0167 Amendment C).
import { describe, expect, it } from "vitest";

import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  KITCHEN_L_DESIGN,
  type BodyCatalog,
  type BodyDefinition,
  type DesignRoom,
  type KitchenCompositionPlan,
  type PlannedGenerationBase,
} from "../../src/index.js";
import {
  withTheRunEndsAbsorbed,
  wideningVerdict,
  type ColumnReading,
  type RunEndAbsorbRule,
  type RunEndsAbsorbed,
} from "../../src/generation/run-end-absorb.js";
import { plannedBaseAt } from "../../src/generation/run-layout.js";
import { lastEndMm } from "../support/run-end-absorb-kitchens.js";
import { FILL_FLOOR_MM } from "../support/u-plan-fixtures.js";

const CATALOG: BodyCatalog = buildKitchenLBodyCatalog(
  cabinetDepthMmOf(KITCHEN_L_DESIGN),
);
const L_ROOM: DesignRoom = {
  shape: "L",
  widthMm: 4000,
  depthMm: 3000,
  heightMm: 2600,
};
const RUN_START_MM = 900;
const SHORT_OF_THE_FLOOR_MM = 100;
const WALL_CABINET = "wall-cabinet";

/** A wall cabinet over every base, as the upper rules owe one over a plain base. */
const carriesAWallCabinet = (): readonly string[] => [WALL_CABINET];

const DOOR = "base-cabinet";
const SINK = "base-sink";
const DISHWASHER = "base-dishwasher";
const FRIDGE = "fridge-free";
const TOWER = "tall-oven-tower";
const HOB = "base-hob-2drawer";

interface Body {
  readonly id: string;
  readonly buildId: string;
  readonly widthMm: number;
}

function body(id: string, buildId: string, widthMm: number): Body {
  return { id, buildId, widthMm };
}

/** Wall A with `bodies` side by side from the corner and `remainderMm` bare beyond them. */
function wallA(bodies: readonly Body[], remainderMm: number) {
  let cursorMm = RUN_START_MM;
  const bases: PlannedGenerationBase[] = bodies.map((spec) => {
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
    room: L_ROOM,
    bases,
    floorWidthsMm: { A: bases.map((b) => b.widthMm), B: [] },
    dropped: [],
    minimumMet: true,
    remainderMm: { A: remainderMm, B: 0 },
  };
  const rule: RunEndAbsorbRule = {
    floorMm: FILL_FLOOR_MM,
    runs: { A: { startMm: RUN_START_MM, endMm: cursorMm + remainderMm } },
    countedIds: new Set(),
    catalog: CATALOG,
    carriedAbove: carriesAWallCabinet,
  };
  return { plan, rule };
}

function absorb(
  bodies: readonly Body[],
  remainderMm: number,
  override: Partial<RunEndAbsorbRule> = {},
): RunEndsAbsorbed<KitchenCompositionPlan> & {
  readonly before: KitchenCompositionPlan;
  readonly rule: RunEndAbsorbRule;
} {
  const { plan, rule } = wallA(bodies, remainderMm);
  const ruleUsed = { ...rule, ...override };
  return {
    ...withTheRunEndsAbsorbed(plan, ruleUsed),
    before: plan,
    rule: ruleUsed,
  };
}

function widthsOf(plan: KitchenCompositionPlan): Record<string, number> {
  return Object.fromEntries(plan.bases.map((b) => [b.id, b.widthMm]));
}

function startsOf(plan: KitchenCompositionPlan): Record<string, number> {
  return Object.fromEntries(plan.bases.map((b) => [b.id, b.startMm]));
}

function startOf(plan: KitchenCompositionPlan, id: string): number {
  const planned = plan.bases.find((b) => b.id === id);
  if (planned === undefined) throw new Error(`no planned body ${id}`);
  return planned.startMm;
}

function catalogWith(
  buildId: string,
  change: Partial<BodyDefinition>,
): BodyCatalog {
  const definition = CATALOG.get(buildId);
  if (definition === undefined)
    throw new Error(`no ${buildId} in the catalogue`);
  return new Map([...CATALOG, [buildId, { ...definition, ...change }]]);
}

describe("the run-end absorb takes the nearest body that can widen, counted from the free end", () => {
  it("widens the free end's own body by exactly the remainder and leaves every other body where it stood", () => {
    const { plan, before, absorbs } = absorb(
      [
        body("first", DOOR, 600),
        body("sink", SINK, 600),
        body("last", DOOR, 600),
      ],
      SHORT_OF_THE_FLOOR_MM,
    );

    expect(widthsOf(plan)).toStrictEqual({ first: 600, sink: 600, last: 700 });
    expect(startsOf(plan)).toStrictEqual(startsOf(before));
    expect(absorbs).toStrictEqual([
      {
        wall: "A",
        remainderMm: SHORT_OF_THE_FLOOR_MM,
        status: "absorbed",
        absorbedBy: "last",
        movedOutward: [],
      },
    ]);
  });

  it("takes the remainder in whole millimetres, not in 50 mm steps", () => {
    const { plan } = absorb(
      [body("first", DOOR, 600), body("last", DOOR, 600)],
      137,
    );

    expect(widthsOf(plan)["last"]).toBe(737);
  });

  it("leaves the run's last body ending exactly at the run's end, with nothing bare", () => {
    const { plan, rule } = absorb(
      [body("first", DOOR, 600), body("last", DOOR, 600)],
      163,
    );

    expect(lastEndMm(plan.bases)).toBe(rule.runs.A?.endMm);
    expect(plan.remainderMm.A).toBe(0);
    expect(plan.floorWidthsMm.A).toStrictEqual([600, 763]);
  });

  it("widens only the nearest candidate when two bodies could take it", () => {
    const { plan } = absorb(
      [body("inner", DOOR, 600), body("outer", SINK, 600)],
      SHORT_OF_THE_FLOOR_MM,
    );

    expect(widthsOf(plan)).toStrictEqual({ inner: 600, outer: 700 });
  });

  it("moves every body that cannot widen and stands between the absorbing one and the free end outward by the remainder", () => {
    const { plan, before, absorbs } = absorb(
      [
        body("sink", SINK, 600),
        body("dishwasher", DISHWASHER, 600),
        body("tower", TOWER, 600),
        body("fridge", FRIDGE, 700),
      ],
      SHORT_OF_THE_FLOOR_MM,
    );

    expect(widthsOf(plan)).toStrictEqual({
      sink: 700,
      dishwasher: 600,
      tower: 600,
      fridge: 700,
    });
    expect(startsOf(plan)).toStrictEqual({
      sink: startOf(before, "sink"),
      dishwasher: startOf(before, "dishwasher") + SHORT_OF_THE_FLOOR_MM,
      tower: startOf(before, "tower") + SHORT_OF_THE_FLOOR_MM,
      fridge: startOf(before, "fridge") + SHORT_OF_THE_FLOOR_MM,
    });
    expect(absorbs).toMatchObject([
      {
        status: "absorbed",
        absorbedBy: "sink",
        movedOutward: ["dishwasher", "tower", "fridge"],
      },
    ]);
  });

  it("keeps every outward body's span a whole span: the start moves and the width does not", () => {
    const { plan } = absorb(
      [body("door", DOOR, 600), body("fridge", FRIDGE, 700)],
      SHORT_OF_THE_FLOOR_MM,
    );

    const fridge = plan.bases.find((b) => b.id === "fridge");
    expect(fridge?.widthMm).toBe(700);
    expect(fridge?.endMm).toBe((fridge?.startMm ?? 0) + 700);
  });

  it("passes over a body with no room left under the ceiling and widens the next one in", () => {
    const { plan, absorbs } = absorb(
      [body("inner", DOOR, 600), body("outer", DOOR, 750)],
      SHORT_OF_THE_FLOOR_MM,
    );

    expect(widthsOf(plan)).toStrictEqual({ inner: 700, outer: 750 });
    expect(absorbs).toMatchObject([
      { status: "absorbed", absorbedBy: "inner", movedOutward: ["outer"] },
    ]);
  });

  it("widens a body to exactly the ceiling, 800 mm, and not past it", () => {
    const { plan } = absorb([body("only", DOOR, 700)], SHORT_OF_THE_FLOOR_MM);

    expect(widthsOf(plan)["only"]).toBe(800);
  });
});

describe("a body counted from the corner never moves and ends the search", () => {
  it("leaves the end bare where the only candidate stands inboard of a counted body", () => {
    const { plan, before, absorbs } = absorb(
      [body("door", DOOR, 600), body("counted-fridge", FRIDGE, 700)],
      SHORT_OF_THE_FLOOR_MM,
      { countedIds: new Set(["counted-fridge"]) },
    );

    expect(plan).toBe(before);
    expect(absorbs).toStrictEqual([
      {
        wall: "A",
        remainderMm: SHORT_OF_THE_FLOOR_MM,
        status: "bare",
        cause: "BLOCKED_BY_A_COUNTED_BODY",
      },
    ]);
  });

  it("still widens a body that stands outboard of the counted one, and moves nothing counted", () => {
    const { plan, before } = absorb(
      [
        body("door", DOOR, 600),
        body("counted-fridge", FRIDGE, 700),
        body("pantry-side-door", DOOR, 600),
      ],
      SHORT_OF_THE_FLOOR_MM,
      { countedIds: new Set(["counted-fridge"]) },
    );

    expect(widthsOf(plan)["pantry-side-door"]).toBe(700);
    expect(startsOf(plan)["counted-fridge"]).toBe(
      startsOf(before)["counted-fridge"],
    );
    expect(startsOf(plan)["door"]).toBe(startsOf(before)["door"]);
  });
});

describe("an end no body can take stays bare and is counted by cause", () => {
  it.each([
    {
      name: "nothing on the run can widen",
      bodies: [
        body("dishwasher", DISHWASHER, 600),
        body("fridge", FRIDGE, 700),
      ],
      cause: "NO_EXTENDABLE_BODY",
    },
    {
      name: "every body that can widen is at its ceiling",
      bodies: [body("door", DOOR, 800), body("sink", SINK, 750)],
      cause: "EVERY_CANDIDATE_AT_ITS_CEILING",
    },
    {
      name: "no body stands on the wall",
      bodies: [],
      cause: "NO_BODY_ON_THE_WALL",
    },
  ])("$name", ({ bodies, cause }) => {
    const { plan, before, absorbs } = absorb(bodies, SHORT_OF_THE_FLOOR_MM);

    expect(plan).toBe(before);
    expect(absorbs).toStrictEqual([
      {
        wall: "A",
        remainderMm: SHORT_OF_THE_FLOOR_MM,
        status: "bare",
        cause,
      },
    ]);
  });
});

describe("the absorb acts only on a remainder under the floor", () => {
  const bodies = [body("first", DOOR, 600), body("last", DOOR, 600)];

  it.each([
    ["no remainder", 0],
    ["a remainder at the floor, which the fill takes", FILL_FLOOR_MM],
    ["a remainder above the floor", 450],
  ])("returns the plan untouched for %s", (_name, remainderMm) => {
    const { plan, before, absorbs } = absorb(bodies, remainderMm);

    expect(plan).toBe(before);
    expect(absorbs).toStrictEqual([]);
  });

  it("acts on a remainder one millimetre under the floor", () => {
    const { plan } = absorb(bodies, FILL_FLOOR_MM - 1);

    expect(plan.remainderMm.A).toBe(0);
  });

  it("returns a plan that met no minimum untouched, though it states its whole capacity as a remainder", () => {
    const { plan, rule } = wallA(bodies, SHORT_OF_THE_FLOOR_MM);
    const refused = { ...plan, minimumMet: false };

    expect(withTheRunEndsAbsorbed(refused, rule)).toStrictEqual({
      plan: refused,
      absorbs: [],
    });
  });

  it("refuses a plan whose remainder is not its run's end rather than widening into the wrong span", () => {
    const { plan, rule } = wallA(bodies, SHORT_OF_THE_FLOOR_MM);
    const misplaced = {
      ...rule,
      runs: { A: { startMm: RUN_START_MM, endMm: 5000 } },
    };

    expect(() => withTheRunEndsAbsorbed(plan, misplaced)).toThrow(
      /not its run's end/,
    );
  });
});

describe("what can widen is read from the catalogue, by ADR 0035 decision 3's discriminator", () => {
  const asPlanned = (buildId: string, widthMm: number, role = "storage") =>
    plannedBaseAt({
      id: "candidate",
      role: role as PlannedGenerationBase["role"],
      buildId,
      widthMm,
      wall: "A",
      startMm: RUN_START_MM,
    });
  const reading: ColumnReading = {
    catalog: CATALOG,
    carriedAbove: carriesAWallCabinet,
  };

  it.each([
    [DOOR, 600, "EXTENDABLE"],
    [SINK, 600, "EXTENDABLE"],
    ["base-3drawer", 600, "EXTENDABLE"],
    ["tall-pantry", 600, "EXTENDABLE"],
    [DISHWASHER, 600, "FIXED_WIDTH"],
    ["base-bottle-cargo", 300, "FIXED_WIDTH"],
    [HOB, 600, "FIXED_WIDTH"],
    [TOWER, 600, "FIXED_WIDTH"],
    [FRIDGE, 700, "FIXED_WIDTH"],
    [DOOR, 750, "AT_ITS_CEILING"],
  ])("%s at %i mm, widened by 100 mm, is %s", (buildId, widthMm, verdict) => {
    expect(wideningVerdict(asPlanned(buildId, widthMm), 100, reading)).toBe(
      verdict,
    );
  });

  it("follows a row that the catalogue declares fixed, with no list of kinds beside it", () => {
    const fixedDoor = catalogWith(DOOR, { fixedWidth: true });

    expect(
      wideningVerdict(asPlanned(DOOR, 600), 100, {
        ...reading,
        catalog: fixedDoor,
      }),
    ).toBe("FIXED_WIDTH");
  });

  it("follows a row that the catalogue declares as one width, whatever its flag says", () => {
    const oneWidth = catalogWith(DOOR, {
      widthRangesMm: [{ minMm: 600, maxMm: 600 }],
    });

    expect(
      wideningVerdict(asPlanned(DOOR, 600), 100, {
        ...reading,
        catalog: oneWidth,
      }),
    ).toBe("FIXED_WIDTH");
  });

  it("asks every body the column will carry: a wall cabinet that cannot reach the width holds the column back", () => {
    const narrowWallCabinet = catalogWith("wall-cabinet", {
      widthRangesMm: [{ minMm: 200, maxMm: 700 }],
    });

    expect(
      wideningVerdict(asPlanned(DOOR, 650), 100, {
        ...reading,
        catalog: narrowWallCabinet,
      }),
    ).toBe("AT_ITS_CEILING");
  });

  it("asks for no wall cabinet where the column carries none above its base", () => {
    const narrowWallCabinet = catalogWith(WALL_CABINET, {
      widthRangesMm: [{ minMm: 200, maxMm: 700 }],
    });

    expect(
      wideningVerdict(asPlanned(DOOR, 650), 100, {
        catalog: narrowWallCabinet,
        carriedAbove: () => [],
      }),
    ).toBe("EXTENDABLE");
  });

  it("refuses a column whose carried body the catalogue does not hold, rather than widening it unchecked", () => {
    expect(() =>
      wideningVerdict(asPlanned(DOOR, 600), 100, {
        catalog: CATALOG,
        carriedAbove: () => ["not-in-the-catalogue"],
      }),
    ).toThrow(/not-in-the-catalogue/);
  });
});
