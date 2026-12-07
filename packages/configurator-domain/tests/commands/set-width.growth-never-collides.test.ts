// ADR 0192: a width growth never puts one cabinet into another. Covered: the generated U that first showed it, the
// redirect to the other side, the mirror arrangement, a start that already overlaps, and ADR 0122's growths, which
// stay accepted.
//
// A cleared wall-row-only strip stands over another column's base: columns are keyed per body and may overlap
// (§3.2), so the strip is "empty at every level" by key while a base still stands under it. Spending it moves the
// growing column's base into that base. The guard is the last check of one attempt, judged on the rebuilt records.
import { describe, expect, it } from "vitest";

import type { CommandResult } from "../../src/commands/command-result.js";
import { setWidth } from "../../src/commands/set-width.js";
import {
  KITCHEN_L_BODY_CATALOG,
  KITCHEN_L_DESIGN,
} from "../../src/fixtures/kitchen-l-design.js";
import { derivePlacementRecords } from "../../src/void-engine.js";
import { validateDesignForCatalog } from "../../src/validate-design.js";
import { clearBodies, resizeTo } from "../support/commands.js";
import { createFakeProbe } from "../support/fake-probe.js";
import {
  overlappingFramePairs,
  pairsAddedBy,
} from "../support/frame-overlap-pairs.js";
import { createWorld } from "../support/kitchen-world.js";
import { fixtureWorld, clearing } from "../support/move-fixtures.js";
import {
  generatedWorld,
  MOVE_OCCURRED_AT,
  type MoveWorld,
} from "../support/move-world.js";

function growInWorld(
  world: MoveWorld,
  placementId: string,
  widthMm: number,
): CommandResult {
  return setWidth({
    design: world.design,
    catalog: world.catalog,
    columns: world.recordedColumns,
    target: { kind: "placement", id: placementId },
    widthMm,
    probe: createFakeProbe({ catalog: world.catalog }),
    occurredAt: MOVE_OCCURRED_AT,
  });
}

function pairsAddedByResult(world: MoveWorld, result: CommandResult) {
  if (!result.ok) throw new Error("the growth was refused");
  return pairsAddedBy(
    world.records,
    derivePlacementRecords(result.design, world.catalog),
  );
}

describe("a U wall A's sink growing into a wall-row-only strip over the corner base", () => {
  const witness = () =>
    generatedWorld(
      {
        shape: "U",
        widthMm: 2700,
        depthMm: 1600,
        wallCMm: 5700,
        heightMm: 2600,
      },
      600,
    );

  it("stands on the placements the finding names (a missing id fails here and never skips)", () => {
    const { design } = witness();

    const sink = design.placements.find(({ id }) => id === "n1");
    const cornerBase = design.placements.find(({ id }) => id === "p25");

    expect(sink).toMatchObject({
      wall: "A",
      alongMm: 1200,
      body: { buildId: "base-sink", widthMm: 600 },
    });
    expect(cornerBase).toMatchObject({
      wall: "A",
      alongMm: 450,
      body: { buildId: "base-corner-x-900", widthMm: 900 },
    });
  });

  it("starts as a valid document with no frame overlapping another", () => {
    const world = witness();

    expect(validateDesignForCatalog(world.design, world.catalog)).toEqual([]);
    expect(overlappingFramePairs(world.records).size).toBe(0);
  });

  it("refuses n1 at 650 as NO_EMPTY_SPACE, both sides absent, and leaves the design unchanged", () => {
    const world = witness();

    const result = growInWorld(world, "n1", 650);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.design).toBe(world.design);
    expect(result.reason).toEqual({
      code: "NO_EMPTY_SPACE",
      params: {
        label: { kind: "entry", buildId: "base-sink" },
        requestedMm: 650,
        deltaMm: 50,
        sides: [
          { side: "right", reason: "absent" },
          { side: "left", reason: "absent" },
        ],
      },
    });
  });
});

describe("a refused side sends the scan on, and only a collision the growth makes counts", () => {
  /** Columns on wall A, left to right, every body 600 mm wide unless named. Keys are the 10 mm bucket of the
   *  centre: X `A|0.90`, B `A|1.50`. */
  const GROWING_COLUMN = { id: "X", alongMm: 900, widthMm: 600 } as const;

  /** The strip `R` (wall row only, 1200 to 1400) stands over the base column `B` (1200 to 1800). */
  const STRIP_OVER_A_BASE = [
    { id: "R", alongMm: 1300, widthMm: 200, levels: { base: undefined } },
    { id: "B", alongMm: 1500, widthMm: 600, levels: { wall: undefined } },
  ] as const;

  describe("the redirect", () => {
    const build = () =>
      clearing(
        fixtureWorld([
          { id: "L", alongMm: 300, widthMm: 600 },
          GROWING_COLUMN,
          ...STRIP_OVER_A_BASE,
        ]),
        ["L-base", "L-wall", "R-wall"],
      );

    it("funds the growth from the left when the right strip would collide, adding no pair", () => {
      const world = build();

      const result = growInWorld(world, "X-base", 650);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.effect).toMatchObject({
        type: "body_resized",
        emptyColumnKey: "A|0.30",
        widthMm: 650,
      });
      expect(pairsAddedByResult(world, result)).toEqual([]);
    });

    it("reports the strip as absent when nothing else can fund the growth", () => {
      const world = clearing(
        fixtureWorld([
          { id: "L", alongMm: 300, widthMm: 600 },
          GROWING_COLUMN,
          ...STRIP_OVER_A_BASE,
        ]),
        ["R-wall"],
      );

      const result = growInWorld(world, "X-base", 650);

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.reason).toMatchObject({
        code: "NO_EMPTY_SPACE",
        params: {
          sides: [
            { side: "right", reason: "absent" },
            { side: "left", reason: "absent" },
          ],
        },
      });
    });
  });

  it("the mirror arrangement funds from the right, which is free, and adds no pair", () => {
    // The strip `S` (wall row, 400 to 600) stands over base `D` (0 to 600) on the left; the gap is on the right.
    const world = clearing(
      fixtureWorld([
        { id: "D", alongMm: 300, widthMm: 600, levels: { wall: undefined } },
        { id: "S", alongMm: 500, widthMm: 200, levels: { base: undefined } },
        GROWING_COLUMN,
        { id: "G", alongMm: 1500, widthMm: 600 },
      ]),
      ["S-wall", "G-base", "G-wall"],
    );

    const result = growInWorld(world, "X-base", 650);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.effect).toMatchObject({
      emptyColumnKey: "A|1.50",
      emptyColumnWidthMm: 550,
    });
    expect(
      result.design.placements.find(({ id }) => id === "X-base"),
    ).toMatchObject({ alongMm: 925, body: { widthMm: 650 } });
    expect(pairsAddedByResult(world, result)).toEqual([]);
  });

  it("a start that already overlaps elsewhere on the wall does not refuse a clean growth", () => {
    // `M1` and `M2` stand 300 mm into each other at 2000 to 2900, nowhere near X (0 to 600) or its gap (600 to 1000).
    const world = clearing(
      fixtureWorld([
        { id: "X", alongMm: 300, widthMm: 600 },
        { id: "G", alongMm: 800, widthMm: 400 },
        { id: "M1", alongMm: 2300, widthMm: 600, levels: { wall: undefined } },
        { id: "M2", alongMm: 2600, widthMm: 600, levels: { wall: undefined } },
      ]),
      ["G-base", "G-wall"],
    );
    expect([...overlappingFramePairs(world.records)]).toEqual([
      "M1-base & M2-base",
    ]);

    const result = growInWorld(world, "X-base", 650);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(pairsAddedByResult(world, result)).toEqual([]);
    expect([
      ...overlappingFramePairs(
        derivePlacementRecords(result.design, world.catalog),
      ),
    ]).toEqual(["M1-base & M2-base"]);
  });

  it("a growth that deepens a pair that already overlapped, and adds no other, is accepted", () => {
    // `B` (1100 to 1700) already stands 100 mm into X (600 to 1200). The growth makes it 150 and nothing else.
    const world = clearing(
      fixtureWorld([
        GROWING_COLUMN,
        { id: "R", alongMm: 1350, widthMm: 300, levels: { base: undefined } },
        { id: "B", alongMm: 1400, widthMm: 600, levels: { wall: undefined } },
      ]),
      ["R-wall"],
    );
    expect([...overlappingFramePairs(world.records)]).toEqual([
      "B-base & X-base",
    ]);

    const result = growInWorld(world, "X-base", 650);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.effect).toMatchObject({ emptyColumnKey: "A|1.35" });
    expect(pairsAddedByResult(world, result)).toEqual([]);
    expect([
      ...overlappingFramePairs(
        derivePlacementRecords(result.design, world.catalog),
      ),
    ]).toEqual(["B-base & X-base"]);
  });
});

describe("ADR 0192 alternative A: band coverage would refuse a growth that collides with nothing", () => {
  it("accepts a base column growing into a cleared wall-row-only strip with no base under it", () => {
    // The strip's frozen `regions` hold only the wall row, so the growing column's base band is not covered by
    // them; nothing stands under the strip, so nothing collides. A coverage test would refuse this.
    const world = clearing(
      fixtureWorld([
        { id: "X", alongMm: 900, widthMm: 600 },
        { id: "R", alongMm: 1300, widthMm: 200, levels: { base: undefined } },
      ]),
      ["R-wall"],
    );

    const result = growInWorld(world, "X-base", 650);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.effect).toMatchObject({ emptyColumnKey: "A|1.30" });
    expect(pairsAddedByResult(world, result)).toEqual([]);
  });
});

describe("ADR 0122's growths into a cleared wall-row-only column stay accepted", () => {
  const WIDTHS_MM = [350, 400, 450, 500, 550, 600, 650, 700, 750, 800];
  const CASES = [
    { cleared: "A|0.30", ids: ["p8", "p15"] },
    { cleared: "A|1.30", ids: ["p0", "p11", "p17"] },
  ] as const;

  for (const { cleared, ids } of CASES) {
    for (const placementId of ["p10", "p16"]) {
      it(`${placementId} grows to every width 350 to 800 into ${cleared}, colliding with nothing`, () => {
        const world = clearBodies(
          createWorld(KITCHEN_L_DESIGN, KITCHEN_L_BODY_CATALOG),
          ids,
        );

        const results = WIDTHS_MM.map((widthMm) =>
          resizeTo(world, placementId, widthMm),
        );

        expect(results.map((result) => result.ok)).toEqual(
          WIDTHS_MM.map(() => true),
        );
        for (const result of results) {
          if (!result.ok) continue;
          expect(
            pairsAddedBy(
              world.records,
              derivePlacementRecords(result.design, world.catalog),
            ),
          ).toEqual([]);
        }
      });
    }
  }
});
