// Hand-built layouts the sweeps do not reach, beyond what `set-width.growth-never-collides.test.ts` pins: both sides
// colliding, a colliding side beside a side that fails for another reason, exact abutment, a pair deepened versus a
// pair added, the predicate on crafted records, walls B and C, a hood, determinism, the width chips on cleared states,
// and the one width that is not a growth by the command's definition but collides. Every layout is a row of columns
// on one wall (`move-fixtures.ts`), a strip being a wall-row-only column cleared through the real delete command, so
// the frozen map is the one the app would hold. Where an answer is compared with the command before the guard, the
// guard is switched off through `growth-guard-switch.ts`.
import { describe, expect, it, vi } from "vitest";

import type { CommandResult } from "../../src/commands/command-result.js";
import { createsAFrameOverlap } from "../../src/commands/validate-width-result.js";
import { widthOptionsFor } from "../../src/queries/width-options.js";
import { widthStepsFor } from "../../src/queries/width-steps.js";
import { type Column, type PlacementRecord } from "../../src/void-engine.js";
import { createFakeProbe } from "../support/fake-probe.js";
import { overlappingFramePairs } from "../support/frame-overlap-pairs.js";
import { withGuardDisabled } from "../support/growth-guard-switch.js";
import {
  pairsAddedByAccepted,
  regionsCover,
  required,
  runSetWidth,
  sidesOf,
} from "../support/growth-guard-sweep.js";
import {
  clearing,
  fixtureWorld,
  hoodPlacement,
  type FixtureColumn,
} from "../support/move-fixtures.js";
import { generatedWorld, type MoveWorld } from "../support/move-world.js";

vi.mock("../../src/commands/validate-width-result.js", async (importOriginal) =>
  (await import("../support/growth-guard-switch.js")).switchableGuard(
    await importOriginal(),
  ),
);

/** The width `base-drawer2-600` and `open-shelf-600` ('fit' rows) take, a column of them taking any width asked. */
const X: FixtureColumn = { id: "X", alongMm: 900, widthMm: 600 };

function expectedRefusal(
  result: CommandResult,
  code: string,
  sides: readonly { side: string; reason: string }[],
): void {
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.reason.code).toBe(code);
  expect(result.reason.params).toMatchObject({ sides });
}

describe("ADR 0192 alternative A: a witness that band coverage would refuse and nothing collides", () => {
  /** `R` is a wall-row-only strip with no base anywhere under it; `X` is a base and wall column. The strip's frozen
   *  `regions` hold the wall row only, so they do not cover X's base band. Built by hand: none was found on the states
   *  the editor reaches so this is a document a saved file could hold, not one a session reaches. */
  const build = () =>
    clearing(
      fixtureWorld([
        X,
        { id: "R", alongMm: 1300, widthMm: 200, levels: { base: undefined } },
      ]),
      ["R-wall"],
    );

  it("is accepted, adds no pair, and the funding strip's regions fail to cover the growing column's", () => {
    const world = build();

    const result = runSetWidth(world, "X-base", 650);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(
      result.effect.type === "body_resized" && result.effect.emptyColumnKey,
    ).toBe("A|1.30");
    expect(pairsAddedByAccepted(world, result)).toEqual([]);
    const strip = required(world.recordedColumns.get("A|1.30"), "strip A|1.30");
    const growing = required(
      world.recordedColumns.get("A|0.90"),
      "column A|0.90",
    );
    expect(regionsCover(strip.regions, growing.regions)).toBe(false);
  });
});

describe("a growth whose both sides collide", () => {
  /** Strips `S` (400 to 600) and `R` (1200 to 1400) stand over the bases `D` and `B`, either side of X. */
  const build = () =>
    clearing(
      fixtureWorld([
        { id: "D", alongMm: 300, widthMm: 600, levels: { wall: undefined } },
        { id: "S", alongMm: 500, widthMm: 200, levels: { base: undefined } },
        X,
        { id: "R", alongMm: 1300, widthMm: 200, levels: { base: undefined } },
        { id: "B", alongMm: 1500, widthMm: 600, levels: { wall: undefined } },
      ]),
      ["S-wall", "R-wall"],
    );

  it("is NO_EMPTY_SPACE with both sides absent, in the scan's order, and returns the very design it was handed", () => {
    const world = build();

    const result = runSetWidth(world, "X-base", 650);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.design).toBe(world.design);
    expect(result.reason).toEqual({
      code: "NO_EMPTY_SPACE",
      params: {
        label: { kind: "entry", buildId: "base-panbank" },
        requestedMm: 650,
        deltaMm: 50,
        sides: [
          { side: "right", reason: "absent" },
          { side: "left", reason: "absent" },
        ],
      },
    });
  });

  it("answers the same refusal every time it is asked", () => {
    const world = build();

    expect(runSetWidth(world, "X-base", 650)).toEqual(
      runSetWidth(world, "X-base", 650),
    );
  });

  it("was accepted before the guard, on the right, with a pair added (the case is a real one)", () => {
    const world = build();

    const result = withGuardDisabled(() => runSetWidth(world, "X-base", 650));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(pairsAddedByAccepted(world, result)).toEqual(["B-base & X-base"]);
  });
});

describe("a colliding side next to a side that fails for another reason keeps both reasons", () => {
  const NARROW_GAP_MM = 40;

  it("collides on the right, and the left gap is too narrow: NO_EMPTY_SPACE [absent, too_narrow]", () => {
    const world = clearing(
      fixtureWorld([
        { id: "G", alongMm: 580, widthMm: NARROW_GAP_MM },
        X,
        { id: "R", alongMm: 1300, widthMm: 200, levels: { base: undefined } },
        { id: "B", alongMm: 1500, widthMm: 600, levels: { wall: undefined } },
      ]),
      ["G-base", "G-wall", "R-wall"],
    );

    expectedRefusal(runSetWidth(world, "X-base", 650), "NO_EMPTY_SPACE", [
      { side: "right", reason: "absent" },
      { side: "left", reason: "too_narrow" },
    ]);
  });

  it("collides on the left, and the right gap is too narrow: NO_EMPTY_SPACE [too_narrow, absent]", () => {
    const world = clearing(
      fixtureWorld([
        { id: "D", alongMm: 300, widthMm: 600, levels: { wall: undefined } },
        { id: "S", alongMm: 500, widthMm: 200, levels: { base: undefined } },
        X,
        { id: "G", alongMm: 1220, widthMm: NARROW_GAP_MM },
      ]),
      ["S-wall", "G-base", "G-wall"],
    );

    expectedRefusal(runSetWidth(world, "X-base", 650), "NO_EMPTY_SPACE", [
      { side: "right", reason: "too_narrow" },
      { side: "left", reason: "absent" },
    ]);
  });
});

describe("the collision is a property of the side, so a narrower candidate on the same edge cannot cure it (ADR 0192 d4)", () => {
  /** The strip `R` (1200 to 1400) stands over the base `B`. A second, narrower empty column (1200 to 1300) is written
   *  into the frozen map beside it: reconciliation does not keep two overlapping gaps on one edge, so the second is put into the map directly. Both at once would leave the narrower one standing under the grown run, a refusal of its own (`opens_a_gap`) that says nothing about the guard. */
  const build = () =>
    clearing(
      fixtureWorld([
        X,
        { id: "R", alongMm: 1300, widthMm: 200, levels: { base: undefined } },
        { id: "B", alongMm: 1500, widthMm: 600, levels: { wall: undefined } },
      ]),
      ["R-wall"],
    );

  function columnsWith(
    world: MoveWorld,
    keep: readonly string[],
  ): Map<string, Column> {
    const strip = required(world.recordedColumns.get("A|1.30"), "strip A|1.30");
    const narrower: Column = { ...strip, key: "A|1.25", x: 1.25, w: 0.1 };
    const all = new Map(world.recordedColumns).set(narrower.key, narrower);
    return new Map(
      [...all].filter(
        ([key]) => !["A|1.30", "A|1.25"].includes(key) || keep.includes(key),
      ),
    );
  }

  it("refuses with only the wider candidate and with only the narrower, identically", () => {
    const world = build();

    const answers = [["A|1.30"], ["A|1.25"]].map((keep) =>
      runSetWidth(world, "X-base", 650, columnsWith(world, keep)),
    );

    expect(
      answers.map((answer) => (answer.ok ? "ok" : answer.reason.code)),
    ).toEqual(["NO_EMPTY_SPACE", "NO_EMPTY_SPACE"]);
    const sides = answers.map(sidesOf);
    expect(sides[0]).toEqual(sides[1]);
  });

  it("accepted the same growth before the guard from either candidate, with the same pair added", () => {
    const world = build();

    const pairs = [["A|1.30"], ["A|1.25"]].map((keep) => {
      const result = withGuardDisabled(() =>
        runSetWidth(world, "X-base", 650, columnsWith(world, keep)),
      );
      return result.ok ? pairsAddedByAccepted(world, result) : "refused";
    });

    expect(pairs).toEqual([["B-base & X-base"], ["B-base & X-base"]]);
  });
});

describe("the mirror arrangement: the strip on the left, the gap on the right", () => {
  const build = () =>
    clearing(
      fixtureWorld([
        { id: "D", alongMm: 300, widthMm: 600, levels: { wall: undefined } },
        { id: "S", alongMm: 500, widthMm: 200, levels: { base: undefined } },
        X,
        { id: "G", alongMm: 1500, widthMm: 600 },
      ]),
      ["S-wall", "G-base", "G-wall"],
    );

  it("is accepted on the right and is deep-equal to the same command with the guard off", () => {
    const world = build();

    const now = runSetWidth(world, "X-base", 650);
    const before = withGuardDisabled(() => runSetWidth(world, "X-base", 650));

    expect(now.ok && before.ok).toBe(true);
    expect(now).toEqual(before);
    if (now.ok) expect(now.effect).toMatchObject({ emptyColumnKey: "A|1.50" });
  });
});

describe("overlap is a positive gap: abutting is accepted, one more step is refused", () => {
  /** X grows right into the strip `R` (1200 to 1600) over the base `B` (1300 to 1900): at 700 mm X ends where B starts. */
  const build = () =>
    clearing(
      fixtureWorld([
        X,
        { id: "R", alongMm: 1400, widthMm: 400, levels: { base: undefined } },
        { id: "B", alongMm: 1600, widthMm: 600, levels: { wall: undefined } },
      ]),
      ["R-wall"],
    );

  it("650 clears B by 50, 700 touches it exactly, 750 and 800 are inside it", () => {
    const world = build();

    const verdicts = [650, 700, 750, 800].map(
      (widthMm) => runSetWidth(world, "X-base", widthMm).ok,
    );

    expect(verdicts).toEqual([true, true, false, false]);
  });

  it("the accepted widths add no pair (the touching one included), and match the command before the guard", () => {
    const world = build();

    for (const widthMm of [650, 700]) {
      const result = runSetWidth(world, "X-base", widthMm);
      const before = withGuardDisabled(() =>
        runSetWidth(world, "X-base", widthMm),
      );

      expect(result.ok && before.ok).toBe(true);
      if (!result.ok || !before.ok) return;
      expect(pairsAddedByAccepted(world, result)).toEqual([]);
      expect(result.design).toEqual(before.design);
    }
  });
});

describe("a pair that already overlapped is deepened freely, a different pair is not added", () => {
  /** `B` stands 50 mm into X already. `C` (base only, 1300 to 1500) stands in the strip `R` (wall row, 1200 to 1500)
   *  too, on top of `B`, so growing X past 1300 puts X into C, a pair it was not in. */
  const build = () =>
    clearing(
      fixtureWorld([
        X,
        { id: "R", alongMm: 1350, widthMm: 300, levels: { base: undefined } },
        { id: "B", alongMm: 1450, widthMm: 600, levels: { wall: undefined } },
        { id: "C", alongMm: 1400, widthMm: 200, levels: { wall: undefined } },
      ]),
      ["R-wall"],
    );

  it("starts with B inside X and C inside B, and C clear of X", () => {
    expect([...overlappingFramePairs(build().records)].sort()).toEqual([
      "B-base & C-base",
      "B-base & X-base",
    ]);
  });

  it("650 deepens B's pair and adds none: accepted. 700 reaches C: refused", () => {
    const world = build();

    expect(
      [650, 700].map((widthMm) => runSetWidth(world, "X-base", widthMm).ok),
    ).toEqual([true, false]);
    const deepened = runSetWidth(world, "X-base", 650);
    if (!deepened.ok) return;
    expect(pairsAddedByAccepted(world, deepened)).toEqual([]);
  });
});

describe("the predicate itself, `createsAFrameOverlap`, on crafted records", () => {
  const records = fixtureWorld([
    { id: "A", alongMm: 300, widthMm: 600, levels: { wall: undefined } },
    { id: "B", alongMm: 900, widthMm: 600, levels: { wall: undefined } },
    { id: "C", alongMm: 1500, widthMm: 600, levels: { wall: undefined } },
  ]).records;

  /** Moves one record's frame along the wall, in metres. */
  function shifted(
    source: readonly PlacementRecord[],
    id: string,
    byM: number,
  ): PlacementRecord[] {
    return source.map((record) =>
      record.id === id
        ? { ...record, frame: { ...record.frame, x: record.frame.x + byM } }
        : record,
    );
  }

  const base = (id: string) =>
    required(
      records.find((record) => record.id === id),
      id,
    );

  it("says nothing about a run that only touches (A and B share the edge at 600 mm)", () => {
    expect(createsAFrameOverlap(records, records)).toBe(false);
  });

  it("refuses a pair that was not overlapping, by a positive gap", () => {
    expect(
      createsAFrameOverlap(records, shifted(records, "B-base", -0.05)),
    ).toBe(true);
  });

  it("ignores float noise below a micron and sees two", () => {
    expect(
      createsAFrameOverlap(records, shifted(records, "B-base", -5e-7)),
    ).toBe(false);
    expect(
      createsAFrameOverlap(records, shifted(records, "B-base", -2e-6)),
    ).toBe(true);
  });

  it("does not refuse a pair that overlapped before, however much deeper", () => {
    const overlapping = shifted(records, "B-base", -0.05);

    expect(
      createsAFrameOverlap(overlapping, shifted(records, "B-base", -0.2)),
    ).toBe(false);
  });

  it("compares pairs and not counts: one pair removed and a different one added is refused", () => {
    const before = shifted(records, "B-base", -0.1);
    const after = shifted(shifted(records, "B-base", 0.05), "C", -0.1);
    expect(overlappingFramePairs(before).size).toBe(1);
    expect(overlappingFramePairs(after).size).toBe(1);

    expect(createsAFrameOverlap(before, after)).toBe(true);
  });

  it("counts a placement the start does not hold as a pair that did not overlap", () => {
    const withoutC = records.filter((record) => record.id !== "C-base");

    expect(
      createsAFrameOverlap(withoutC, shifted(records, "C-base", -0.2)),
    ).toBe(true);
  });

  it("does not pair frames that share no height (a base and a wall cabinet over the same stretch)", () => {
    const overhead = {
      ...base("A-base"),
      id: "A-wall",
      frame: { ...base("A-base").frame, y0: 1.5, h: 0.7 },
    };

    expect(createsAFrameOverlap([...records], [...records, overhead])).toBe(
      false,
    );
  });

  it("pairs frames that share a height by a positive stretch, and not frames that stop where the other starts", () => {
    const above = (y0: number) => ({
      ...base("A-base"),
      id: "A-above",
      frame: { ...base("A-base").frame, y0, h: 0.7 },
    });
    const baseTop = base("A-base").frame.y0 + base("A-base").frame.h;

    expect(createsAFrameOverlap(records, [...records, above(baseTop)])).toBe(
      false,
    );
    expect(
      createsAFrameOverlap(records, [...records, above(baseTop - 0.05)]),
    ).toBe(true);
  });

  it("never pairs frames of different walls, even where their along-wall spans coincide", () => {
    const onWallB = {
      ...base("B-base"),
      id: "B-on-wall-b",
      wall: "B" as const,
    };

    expect(createsAFrameOverlap(records, [...records, onWallB])).toBe(false);
  });
});

describe("walls B and C run along z, and a body of another wall is never a collision", () => {
  const onWallB = (alongMm: number, id: string): FixtureColumn => ({
    id,
    wall: "B",
    alongMm,
    widthMm: 600,
  });

  it("refuses a colliding growth on wall B as on wall A", () => {
    const world = clearing(
      fixtureWorld([
        { ...X, wall: "B" },
        {
          id: "R",
          wall: "B",
          alongMm: 1300,
          widthMm: 200,
          levels: { base: undefined },
        },
        {
          id: "B",
          wall: "B",
          alongMm: 1500,
          widthMm: 600,
          levels: { wall: undefined },
        },
      ]),
      ["R-wall"],
    );

    const before = withGuardDisabled(() => runSetWidth(world, "X-base", 650));
    expect(before.ok).toBe(true);
    if (before.ok)
      expect(pairsAddedByAccepted(world, before)).toEqual(["B-base & X-base"]);
    expectedRefusal(runSetWidth(world, "X-base", 650), "NO_EMPTY_SPACE", [
      { side: "right", reason: "absent" },
      { side: "left", reason: "absent" },
    ]);
  });

  it("accepts a clean growth on wall B (an along axis taken as x would see every body of the wall at one place)", () => {
    const world = clearing(
      fixtureWorld([
        { ...X, wall: "B" },
        { id: "G", wall: "B", alongMm: 1500, widthMm: 600 },
      ]),
      ["G-base", "G-wall"],
    );

    const result = runSetWidth(world, "X-base", 650);

    expect(result.ok).toBe(true);
  });

  it("accepts a growth on wall A that reaches the along-wall stretch a wall B body occupies", () => {
    // X ends at 1200 and grows to 1400, where a wall B base stands at 1250 to 1550 along its own wall.
    const world = clearing(
      fixtureWorld([
        X,
        { id: "G", alongMm: 1500, widthMm: 600 },
        onWallB(1400, "Q"),
      ]),
      ["G-base", "G-wall"],
    );
    expect(world.records.find((record) => record.id === "Q-base")?.wall).toBe(
      "B",
    );

    const result = runSetWidth(world, "X-base", 800);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(pairsAddedByAccepted(world, result)).toEqual([]);
  });
});

describe("a hood over the grown run", () => {
  /** `W0` and the cleared `V1` (800 to 1400) on the left; the hood column `H` (1400 to 2050, its hood as wide as the
   *  run); `G`, a cleared base-only column (2050 to 2450); and `Wall`, a wall-row-only cabinet (2060 to 2660), which
   *  the hood meets once the run grows 50 mm to the right and the hood re-centres over it. */
  const build = (withTheLeftGap: boolean) => {
    const columns: FixtureColumn[] = [
      { id: "W0", alongMm: 400, widthMm: 800 },
      { id: "V1", alongMm: 1100, widthMm: 600 },
      { id: "H", alongMm: 1725, widthMm: 650, levels: { wall: undefined } },
      { id: "G", alongMm: 2250, widthMm: 400, levels: { wall: undefined } },
      { id: "Wall", alongMm: 2360, widthMm: 600, levels: { base: undefined } },
    ];
    const world = fixtureWorld(columns, [hoodPlacement("H-hood", 1725, 650)]);
    return clearing(
      world,
      withTheLeftGap ? ["V1-base", "V1-wall", "G-base"] : ["G-base"],
    );
  };

  it("is refused on the right, where the re-centred hood would meet the wall cabinet, and the pair is the hood's", () => {
    const world = build(false);

    const before = withGuardDisabled(() => runSetWidth(world, "H-base", 700));

    expect(before.ok).toBe(true);
    if (!before.ok) return;
    expect(pairsAddedByAccepted(world, before)).toEqual(["H-hood & Wall-wall"]);
    expectedRefusal(runSetWidth(world, "H-base", 700), "NO_EMPTY_SPACE", [
      { side: "right", reason: "absent" },
      { side: "left", reason: "absent" },
    ]);
  });

  it("is funded from the left when the left has a gap, the hood following the run", () => {
    const world = build(true);

    const result = runSetWidth(world, "H-base", 700);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.effect).toMatchObject({ emptyColumnKey: "A|1.10" });
    expect(pairsAddedByAccepted(world, result)).toEqual([]);
    expect(
      result.design.placements.find(({ id }) => id === "H-hood"),
    ).toMatchObject({
      alongMm: 1700,
      body: { widthMm: 650 },
    });
  });
});

describe("a redirect is the command asked of the world without the refused side", () => {
  /** The strip `R` over `B` on the right (refused), a cleared full column `L` on the left (funds). */
  const build = () =>
    clearing(
      fixtureWorld([
        { id: "L", alongMm: 300, widthMm: 600 },
        X,
        { id: "R", alongMm: 1300, widthMm: 200, levels: { base: undefined } },
        { id: "B", alongMm: 1500, widthMm: 600, levels: { wall: undefined } },
      ]),
      ["L-base", "L-wall", "R-wall"],
    );

  const withoutTheStrip = (world: MoveWorld) =>
    new Map([...world.recordedColumns].filter(([key]) => key !== "A|1.30"));

  it("gives the design the left-only world gives, and leaves the strip in the map untouched", () => {
    const world = build();

    const redirected = runSetWidth(world, "X-base", 650);
    const leftOnly = runSetWidth(world, "X-base", 650, withoutTheStrip(world));

    expect(redirected.ok && leftOnly.ok).toBe(true);
    if (!redirected.ok || !leftOnly.ok) return;
    expect(redirected.design).toEqual(leftOnly.design);
    expect(redirected.effect).toMatchObject({ emptyColumnKey: "A|0.30" });
    expect(
      redirected.effect.type === "body_resized" &&
        redirected.effect.columns.get("A|1.30"),
    ).toEqual(world.recordedColumns.get("A|1.30"));
  });

  it("is deterministic: the same input twice, the placements in any order, the columns in any order", () => {
    const world = build();
    const again = runSetWidth(world, "X-base", 650);
    const shuffled = runShuffled(world, 650);

    expect(runSetWidth(world, "X-base", 650)).toEqual(again);
    expect(shuffled.ok && again.ok).toBe(true);
    if (!shuffled.ok || !again.ok) return;
    expect(shuffled.effect).toMatchObject({
      emptyColumnKey: "A|0.30",
      widthMm: 650,
    });
    expect(sortedById(shuffled.design.placements)).toEqual(
      sortedById(again.design.placements),
    );
  });

  it("asking the accepted width again is WIDTH_UNCHANGED, and asking the start again gives the same answer", () => {
    const world = build();
    const accepted = runSetWidth(world, "X-base", 650);
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;

    const afterwards = runSetWidth(
      { ...world, design: accepted.design },
      "X-base",
      650,
      accepted.effect.type === "body_resized"
        ? accepted.effect.columns
        : world.recordedColumns,
    );

    expect(afterwards.ok).toBe(false);
    if (afterwards.ok) return;
    expect(afterwards.reason.code).toBe("WIDTH_UNCHANGED");
    expect(runSetWidth(world, "X-base", 650)).toEqual(accepted);
  });

  function runShuffled(world: MoveWorld, widthMm: number): CommandResult {
    const design = {
      ...world.design,
      placements: [...world.design.placements].reverse(),
    };
    const columns = new Map([...world.recordedColumns].reverse());
    return runSetWidth({ ...world, design }, "X-base", widthMm, columns);
  }

  function sortedById<T extends { readonly id: string }>(
    items: readonly T[],
  ): T[] {
    return [...items].sort((left, right) => left.id.localeCompare(right.id));
  }
});

describe("the width chips and the stepper offer exactly what the command accepts, and nothing that collides", () => {
  const witness = generatedWorld(
    { shape: "U", widthMm: 2700, depthMm: 1600, wallCMm: 5700, heightMm: 2600 },
    600,
  );

  function optionsOf(world: MoveWorld, placementId: string) {
    return widthOptionsFor({
      design: world.design,
      catalog: world.catalog,
      columns: world.recordedColumns,
      target: { kind: "placement", id: placementId },
      probe: createFakeProbe({ catalog: world.catalog }),
    });
  }

  it("on the sink-over-corner witness the sink's 650 chip is refused with the scan's own NO_EMPTY_SPACE, and no chip is offered that collides", () => {
    const options = optionsOf(witness, "n1");

    const chip = options.find((option) => option.widthMm === 650);
    expect(chip?.verdict).toMatchObject({
      status: "refused",
      reason: {
        code: "NO_EMPTY_SPACE",
        params: { deltaMm: 50, requestedMm: 650 },
      },
    });
    for (const option of options.filter(
      ({ verdict }) => verdict.status === "available",
    )) {
      const result = runSetWidth(witness, "n1", option.widthMm);
      expect(result.ok, `n1 to ${String(option.widthMm)}`).toBe(true);
      if (result.ok) expect(pairsAddedByAccepted(witness, result)).toEqual([]);
    }
  });

  it("the stepper's wider button on the witness is refused as NO_EMPTY_SPACE", () => {
    const steps = widthStepsFor({
      design: witness.design,
      catalog: witness.catalog,
      columns: witness.recordedColumns,
      target: { kind: "placement", id: "n1" },
      probe: createFakeProbe({ catalog: witness.catalog }),
    });

    expect(steps?.wider.verdict).toMatchObject({
      status: "refused",
      reason: { code: "NO_EMPTY_SPACE" },
    });
    // The narrower step is below the sink column's 560 mm floor, a refusal that has nothing to do with the guard.
    expect(steps?.narrower.verdict).toMatchObject({
      status: "refused",
      reason: { code: "WIDTH_NOT_SUPPORTED" },
    });
  });

  it("offers a chip if and only if the command accepts it, and an offered growth adds no pair, on every body of the witness", () => {
    for (const placement of witness.design.placements) {
      for (const option of optionsOf(witness, placement.id)) {
        if (
          option.verdict.status !== "available" &&
          option.verdict.status !== "refused"
        )
          continue;
        const result = runSetWidth(witness, placement.id, option.widthMm);
        expect(result.ok, `${placement.id} to ${String(option.widthMm)}`).toBe(
          option.verdict.status === "available",
        );
        if (result.ok && option.widthMm > placement.body.widthMm) {
          expect(pairsAddedByAccepted(witness, result)).toEqual([]);
        }
      }
    }
  });
});

describe("the chips on cleared states of the rooms with a strip over a corner base: what is offered is accepted and adds no pair, and the guard's refusals are chips", () => {
  const ROOMS = [
    { shape: "U", widthMm: 2700, depthMm: 1600, wallCMm: 5700, heightMm: 2600 },
    { shape: "U", widthMm: 3600, depthMm: 1600, wallCMm: 4800, heightMm: 2600 },
    { shape: "U", widthMm: 5100, depthMm: 2200, wallCMm: 3000, heightMm: 2600 },
  ] as const;

  function clearedStates(): MoveWorld[] {
    return ROOMS.flatMap((room) => {
      const world = generatedWorld(room, 600);
      return [...new Set(world.records.map((record) => record.col))].map(
        (col) =>
          clearing(
            world,
            world.records
              .filter((record) => record.col === col && record.canDelete)
              .map((record) => record.id),
          ),
      );
    });
  }

  /** The chips are the command's own answers, so "offered iff accepted" is one source; the independent half is the pair
   *  oracle on every chip that is offered, and the guard-off command on every chip that is not. */
  it("every available growth chip adds no pair, and every chip the guard alone refused reads NO_EMPTY_SPACE", () => {
    let availableGrowthChips = 0;
    let refusedByTheGuardAlone = 0;

    for (const world of clearedStates()) {
      for (const placement of world.design.placements) {
        const options = widthOptionsFor({
          design: world.design,
          catalog: world.catalog,
          columns: world.recordedColumns,
          target: { kind: "placement", id: placement.id },
          probe: createFakeProbe({ catalog: world.catalog }),
        });
        for (const option of options) {
          if (option.widthMm <= placement.body.widthMm) continue;
          if (option.verdict.status === "available") {
            availableGrowthChips += 1;
            const result = runSetWidth(world, placement.id, option.widthMm);
            expect(result.ok).toBe(true);
            if (result.ok) {
              expect(pairsAddedByAccepted(world, result)).toEqual([]);
            }
          } else if (option.verdict.status === "refused") {
            const before = withGuardDisabled(() =>
              runSetWidth(world, placement.id, option.widthMm),
            );
            if (!before.ok) continue;
            refusedByTheGuardAlone += 1;
            expect(option.verdict.reason.code).toBe("NO_EMPTY_SPACE");
          }
        }
      }
    }

    expect(availableGrowthChips).toBeGreaterThan(0);
    expect(refusedByTheGuardAlone).toBeGreaterThan(0);
  });
});

describe("a resize whose width is not above the extent is not a growth (the definition's edge, ADR 0192 d3)", () => {
  /** `C1` (a 300 base, 350 to 650) shares its key with `C2` (a 500 wall cabinet, 250 to 750): one mixed column of extent
   *  250 to 750. Its neighbour `C0` stands in the base row up to 300. The stepper's +50 on `C1` asks for 350, below the
   *  extent (500): by definition a shrink, so the guard is not asked. It squares the column up, holding the left edge
   *  at 250, and `C1` is widened leftwards into `C0`. */
  const build = () =>
    fixtureWorld([
      { id: "C0", alongMm: 150, widthMm: 300, levels: { wall: undefined } },
      { id: "C1", alongMm: 500, widthMm: 300, levels: { wall: undefined } },
      { id: "C2", alongMm: 500, widthMm: 500, levels: { base: undefined } },
    ]);

  it("the world is one mixed column and a clean start", () => {
    const world = build();

    expect(world.records.find((record) => record.id === "C1-base")?.col).toBe(
      world.records.find((record) => record.id === "C2-wall")?.col,
    );
    expect(overlappingFramePairs(world.records).size).toBe(0);
  });

  it("the squaring-up is accepted (so the known defect below fails on its pair and for no other reason)", () => {
    const result = runSetWidth(build(), "C1-base", 350);

    expect(result.ok).toBe(true);
  });

  // Known defect, backlog 322 (docs/backlog/open.md), which owns flipping this to `it`: a request below the column's
  // extent is a shrink, so the guard is not asked, yet it squares a narrow member up into a neighbour. `it.fails`
  // turns red the day that is judged for collisions.
  it.fails(
    "the stepper's +50 on the narrow base adds no pair (known defect: it adds C0-base & C1-base)",
    () => {
      const world = build();

      const result = runSetWidth(world, "C1-base", 350);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(pairsAddedByAccepted(world, result)).toEqual([]);
    },
  );
});
