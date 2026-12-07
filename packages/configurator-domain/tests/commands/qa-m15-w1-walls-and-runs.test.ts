// The move's direction and neighbour lookup on every wall (ADR 0191 d1 to d4): "lower" and "higher" follow each wall's own
// along-axis on A, B and C, checked with literal coordinates; a wall with one column; refusal precedence; a run walked end
// to end; gaps of every width (ADR 0166); a member-less wall-row strip; and a column holding only a hood.
import { describe, expect, it } from "vitest";

import { validateDesignForCatalog } from "../../src/validate-design.js";
import {
  clearing,
  hoodPlacement,
  type FixtureColumn,
} from "../support/move-fixtures.js";
import {
  advancedBy,
  settledWorld,
  type MoveWorld,
} from "../support/move-world.js";
import {
  alongMmOf,
  L_ROOM,
  moveInWorld,
  expectReloadEqualsHeld,
  openingsOverBodies,
  U_ROOM,
  worldOf,
} from "../support/move-room-worlds.js";
import { SAMPLE_KITCHENS } from "../support/move-sequences.js";

function acceptedWorld(
  world: MoveWorld,
  id: string,
  towards: "lower" | "higher",
): MoveWorld {
  const result = moveInWorld(world, id, towards);
  if (!result.ok) throw new Error(`${id} ${towards}: ${result.reason.code}`);
  return advancedBy(world, result);
}

/** Wall A carries a column on the same coordinates as every column of the wall under test, so a lookup that
 *  mixed walls would find a neighbour, or a key collision, that is not there. */
const WALL_A_SHADOW: readonly FixtureColumn[] = [
  { id: "a1", wall: "A", alongMm: 300, widthMm: 600 },
  { id: "a2", wall: "A", alongMm: 800, widthMm: 400 },
  { id: "a3", wall: "A", alongMm: 1250, widthMm: 500 },
];

function threeColumnsOn(wall: "B" | "C"): readonly FixtureColumn[] {
  return [
    { id: "x", wall, alongMm: 300, widthMm: 600 },
    { id: "y", wall, alongMm: 800, widthMm: 400 },
    { id: "z", wall, alongMm: 1250, widthMm: 500 },
  ];
}

describe.each([
  { wall: "B", room: L_ROOM },
  { wall: "C", room: U_ROOM },
] as const)(
  "wall $wall: lower and higher follow the wall's own direction, with the numbers written out",
  ({ wall, room }) => {
    const world = worldOf(room, [...WALL_A_SHADOW, ...threeColumnsOn(wall)]);

    it("starts from a document the validator accepts", () => {
      expect(validateDesignForCatalog(world.design, world.catalog)).toEqual([]);
    });

    it("moves x higher: x by +400 (y's width), y by -600 (x's width), z untouched, wall A untouched", () => {
      const after = acceptedWorld(world, "x-base", "higher");
      for (const row of ["base", "wall"] as const) {
        expect(alongMmOf(after.design, `x-${row}`)).toBe(700);
        expect(alongMmOf(after.design, `y-${row}`)).toBe(200);
        expect(alongMmOf(after.design, `z-${row}`)).toBe(1250);
      }
      for (const column of WALL_A_SHADOW) {
        expect(alongMmOf(after.design, `${column.id}-base`)).toBe(
          column.alongMm,
        );
      }
    });

    it("moves the columns the way the scene axis runs: the higher move raises the frame's own coordinate", () => {
      const after = acceptedWorld(world, "x-wall", "higher");
      const frameAlong = (id: string, from: MoveWorld) => {
        const frame = from.records.find((record) => record.id === id)?.frame;
        if (!frame) throw new Error(id);
        return frame.z;
      };
      expect(frameAlong("x-base", after)).toBeGreaterThan(
        frameAlong("x-base", world),
      );
      expect(frameAlong("y-base", after)).toBeLessThan(
        frameAlong("y-base", world),
      );
      expect(frameAlong("x-base", after)).toBeCloseTo(0.7, 9);
      expect(frameAlong("y-base", after)).toBeCloseTo(0.2, 9);
    });

    it("moves z lower: y by +500 (z's width), z by -400 (y's width), x untouched", () => {
      const after = acceptedWorld(world, "z-base", "lower");
      expect(alongMmOf(after.design, "y-base")).toBe(1300);
      expect(alongMmOf(after.design, "z-base")).toBe(850);
      expect(alongMmOf(after.design, "x-base")).toBe(300);
    });

    it("refuses x lower and z higher: the wall's own ends, even though wall A has columns on those coordinates", () => {
      for (const [id, towards] of [
        ["x-base", "lower"],
        ["z-wall", "higher"],
      ] as const) {
        const result = moveInWorld(world, id, towards);
        expect(result.ok).toBe(false);
        if (result.ok) continue;
        expect(result.reason.code).toBe("MOVE_NO_NEIGHBOUR");
        expect(result.design).toBe(world.design);
      }
    });

    it("keeps every price-relevant field of every body and leaves the wall's union where it stood", () => {
      const after = acceptedWorld(world, "y-base", "higher");
      const body = (design: MoveWorld["design"]) =>
        design.placements.map(({ id, body: built, y0Mm }) => ({
          id,
          built,
          y0Mm,
        }));
      expect(body(after.design)).toEqual(body(world.design));
      expect(alongMmOf(after.design, "y-base")).toBe(800 + 500);
      expect(alongMmOf(after.design, "z-base")).toBe(1250 - 400);
    });
  },
);

describe("a wall with one column", () => {
  it("refuses both sides with MOVE_NO_NEIGHBOUR, though the other walls hold columns on the same coordinates", () => {
    const world = worldOf(U_ROOM, [
      ...WALL_A_SHADOW,
      { id: "only", wall: "C", alongMm: 900, widthMm: 600 },
      { id: "b1", wall: "B", alongMm: 300, widthMm: 600 },
      { id: "b2", wall: "B", alongMm: 900, widthMm: 600 },
    ]);
    for (const towards of ["lower", "higher"] as const) {
      const result = moveInWorld(world, "only-base", towards);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.reason.code).toBe("MOVE_NO_NEIGHBOUR");
        expect(result.design).toBe(world.design);
      }
    }
  });
});

describe("refusal precedence", () => {
  const generated = SAMPLE_KITCHENS.find(
    ({ label }) =>
      label.includes('"shape":"L","widthMm":3400,"depthMm":3000') &&
      label.endsWith("at 600"),
  );

  it("says a corner column is structural on both sides, whatever stands beyond it (never NO_NEIGHBOUR)", () => {
    if (!generated) throw new Error("sample kitchen moved");
    const { world } = generated;
    const corners = world.records.filter((record) => record.corner);
    expect(corners.length).toBeGreaterThan(0);
    for (const corner of corners) {
      for (const towards of ["lower", "higher"] as const) {
        const result = moveInWorld(world, corner.id, towards);
        expect(result.ok, `${corner.id} ${towards}`).toBe(false);
        if (!result.ok) {
          expect(result.reason.code, `${corner.id} ${towards}`).toBe(
            "MOVE_CORNER_IS_STRUCTURAL",
          );
        }
      }
    }
  });

  it("refuses a void target before the timestamp, and the timestamp before an unknown id", () => {
    const world = worldOf(L_ROOM, [
      { id: "p", wall: "A", alongMm: 300, widthMm: 600 },
      { id: "q", wall: "A", alongMm: 900, widthMm: 600 },
    ]);
    const code = (overrides: Parameters<typeof moveInWorld>[3], id: string) => {
      const result = moveInWorld(world, id, "higher", overrides);
      return result.ok ? "accepted" : result.reason.code;
    };
    expect(
      code(
        { target: { kind: "void", id: "nope" }, occurredAt: "garbage" },
        "p-base",
      ),
    ).toBe("VOID_SELECTED");
    expect(code({ occurredAt: "garbage" }, "ghost")).toBe(
      "INVALID_OCCURRED_AT",
    );
    expect(code({}, "ghost")).toBe("TARGET_NOT_FOUND");
  });
});

describe("a run walked end to end", () => {
  const run = (): MoveWorld =>
    worldOf(L_ROOM, [
      { id: "c1", wall: "A", alongMm: 300, widthMm: 600 },
      { id: "c2", wall: "A", alongMm: 825, widthMm: 450 },
      { id: "c3", wall: "A", alongMm: 1350, widthMm: 600 },
      { id: "c4", wall: "A", alongMm: 1850, widthMm: 400 },
      { id: "c5", wall: "A", alongMm: 2350, widthMm: 600 },
    ]);

  const order = (world: MoveWorld): string[] =>
    ["c1", "c2", "c3", "c4", "c5"].sort(
      (left, right) =>
        alongMmOf(world.design, `${left}-base`) -
        alongMmOf(world.design, `${right}-base`),
    );

  it("carries the first column to the wall end one swap at a time, then back to exactly where it began", () => {
    const start = run();
    let world = start;
    const orders: string[][] = [order(world)];
    for (let step = 0; step < 4; step += 1) {
      world = acceptedWorld(world, "c1-base", "higher");
      orders.push(order(world));
    }
    expect(orders.map((names) => names.join(""))).toEqual([
      "c1c2c3c4c5",
      "c2c1c3c4c5",
      "c2c3c1c4c5",
      "c2c3c4c1c5",
      "c2c3c4c5c1",
    ]);
    const atTheEnd = moveInWorld(world, "c1-base", "higher");
    expect(atTheEnd.ok).toBe(false);
    if (!atTheEnd.ok) expect(atTheEnd.reason.code).toBe("MOVE_NO_NEIGHBOUR");
    // The whole run is still the same stretch of wall.
    const spans = world.records
      .filter((record) => record.band === "base")
      .map(({ frame }) => [frame.x - frame.w / 2, frame.x + frame.w / 2]);
    expect(Math.min(...spans.map(([left]) => left ?? 0))).toBeCloseTo(0, 9);
    expect(Math.max(...spans.map(([, right]) => right ?? 0))).toBeCloseTo(
      2.65,
      9,
    );

    for (let step = 0; step < 4; step += 1) {
      world = acceptedWorld(world, "c1-base", "lower");
    }
    expect(world.design.placements).toEqual(start.design.placements);
    expect(world.recordedColumns).toEqual(start.recordedColumns);
    const atTheStart = moveInWorld(world, "c1-base", "lower");
    expect(atTheStart.ok).toBe(false);
  });

  it("is a rotation at every step: no column ever stands where another does", () => {
    let world = run();
    for (const towards of [
      "higher",
      "higher",
      "lower",
      "lower",
      "lower",
      "lower",
    ] as const) {
      world = acceptedWorld(world, "c3-base", towards);
      const extents = ["c1", "c2", "c3", "c4", "c5"]
        .map((name) => {
          const base = world.design.placements.find(
            ({ id }) => id === `${name}-base`,
          );
          if (!base) throw new Error(name);
          return [
            base.alongMm - base.body.widthMm / 2,
            base.alongMm + base.body.widthMm / 2,
          ] as const;
        })
        .sort(([left], [other]) => left - other);
      extents.forEach(([left], index) => {
        const previous = extents[index - 1];
        if (previous) expect(left).toBe(previous[1]);
      });
      expect(extents[0]?.[0]).toBe(0);
      expect(extents[4]?.[1]).toBe(2650);
    }
  });
});

describe("a gap of any width is a neighbour (ADR 0166)", () => {
  /** [X 600 wall+base][G of the given width][Y 600]; G cleared through the real command. */
  function runWithGap(gapMm: number): { world: MoveWorld; gapWidth: number } {
    const columns: FixtureColumn[] = [
      { id: "x", wall: "A", alongMm: 300, widthMm: 600 },
      { id: "g", wall: "A", alongMm: 600 + gapMm / 2, widthMm: gapMm },
      { id: "y", wall: "A", alongMm: 600 + gapMm + 300, widthMm: 600 },
    ];
    const built = worldOf(
      L_ROOM.shape === "L" ? { ...L_ROOM, widthMm: 4400 } : L_ROOM,
      columns,
    );
    return {
      world: clearing(built, ["g-base", "g-wall"]),
      gapWidth: gapMm,
    };
  }

  it.each([50, 150, 198, 200, 250, 800, 850, 1200])(
    "swaps with a %i mm gap, in both directions, keeping the gap's width and selectability",
    (gapMm) => {
      const { world } = runWithGap(gapMm);
      const gapVoidsBefore = world.voids.filter((opening) =>
        opening.id.startsWith("A|"),
      );
      expect(gapVoidsBefore.length).toBeGreaterThan(0);

      const higher = moveInWorld(world, "x-base", "higher");
      expect(higher.ok, `x higher beside ${String(gapMm)}`).toBe(true);
      if (!higher.ok) return;
      expect(alongMmOf(higher.design, "x-base")).toBe(300 + gapMm);
      expect(alongMmOf(higher.design, "y-base")).toBe(600 + gapMm + 300);
      const after = advancedBy(world, higher);
      const coveredBefore = totalVoidWidthMm(world);
      expect(totalVoidWidthMm(after)).toBeCloseTo(coveredBefore, 6);
      expect(
        after.design.emptyColumns?.reduce(
          (sum, entry) => sum + entry.widthMm,
          0,
        ),
      ).toBe(
        world.design.emptyColumns?.reduce(
          (sum, entry) => sum + entry.widthMm,
          0,
        ),
      );

      const lower = moveInWorld(world, "y-base", "lower");
      expect(lower.ok, `y lower beside ${String(gapMm)}`).toBe(true);
      if (!lower.ok) return;
      expect(alongMmOf(lower.design, "y-base")).toBe(900);
      expect(alongMmOf(lower.design, "x-base")).toBe(300);
    },
  );

  it("merges two gaps a column is carried between, and that move back is not an inverse (ADR 0191 consequences)", () => {
    const built = worldOf({ ...L_ROOM, widthMm: 4400 }, [
      { id: "g1", wall: "A", alongMm: 200, widthMm: 400 },
      { id: "x", wall: "A", alongMm: 700, widthMm: 600 },
      { id: "g2", wall: "A", alongMm: 1250, widthMm: 500 },
      { id: "y", wall: "A", alongMm: 1800, widthMm: 600 },
    ]);
    const world = clearing(built, ["g1-base", "g1-wall", "g2-base", "g2-wall"]);
    const merged = acceptedWorld(world, "x-base", "higher");
    expect(merged.recordedColumns.size).toBe(world.recordedColumns.size - 1);
    expect(alongMmOf(merged.design, "x-base")).toBe(400 + 500 + 300);
    const back = acceptedWorld(merged, "x-base", "lower");
    expect(alongMmOf(back.design, "x-base")).toBe(300);
    expect(alongMmOf(back.design, "x-base")).not.toBe(700);
    expect(back.design.placements).not.toEqual(world.design.placements);
  });
});

/** The summed width of every base-band opening on wall A. */
function totalVoidWidthMm(world: MoveWorld): number {
  return world.voids
    .filter((opening) => opening.wall === "A" && opening.y0 === 0)
    .reduce((sum, opening) => sum + opening.w * 1000, 0);
}

describe("a member-less wall-row strip  is a neighbour that must not open a hole over a body", () => {
  /** X (base and wall) | S (wall units only, cleared: a strip whose regions are the wall row) | Z | W (base only). */
  const stripWorld = (): MoveWorld => {
    const built = worldOf({ ...L_ROOM, widthMm: 4400 }, [
      { id: "x", wall: "A", alongMm: 300, widthMm: 600 },
      {
        id: "s",
        wall: "A",
        alongMm: 900,
        widthMm: 600,
        levels: { base: undefined },
      },
      { id: "z", wall: "A", alongMm: 1500, widthMm: 600 },
      {
        id: "w",
        wall: "A",
        alongMm: 2100,
        widthMm: 600,
        levels: { wall: undefined },
      },
    ]);
    return clearing(built, ["s-wall"]);
  };

  it("starts with the strip recorded as a gap and no opening over any body", () => {
    const world = stripWorld();
    expect(openingsOverBodies(world)).toEqual([]);
    expect(world.voids.some((opening) => opening.y0 >= 1.5)).toBe(true);
  });

  it.each([
    ["x-base", "higher"],
    ["z-base", "lower"],
    ["z-wall", "higher"],
    ["w-base", "lower"],
  ] as const)(
    "moving %s %s is accepted and leaves no opening over any body",
    (id, towards) => {
      const world = stripWorld();
      const result = moveInWorld(world, id, towards);
      expect(
        result.ok ? "accepted" : result.reason.code,
        `${id} ${towards}`,
      ).toBe("accepted");
      if (!result.ok) return;
      const after = advancedBy(world, result);
      expect(openingsOverBodies(after), `${id} ${towards}`).toEqual([]);
    },
  );

  it("every body of the wall that stands in any state the moves reach has no opening over it", () => {
    let world = stripWorld();
    for (const [id, towards] of [
      ["x-base", "higher"],
      ["x-base", "higher"],
      ["w-base", "lower"],
      ["z-base", "lower"],
      ["x-base", "lower"],
    ] as const) {
      const result = moveInWorld(world, id, towards);
      expect(
        result.ok ? "accepted" : result.reason.code,
        `${id} ${towards}`,
      ).toBe("accepted");
      if (!result.ok) return;
      world = advancedBy(world, result);
      expect(openingsOverBodies(world), `${id} ${towards}`).toEqual([]);
    }
  });
});

describe("a column that holds only a hood is a neighbour and a selection like any other", () => {
  /** Settled: the document as a save leaves it, since an unsettled one reloads differently after any command. */
  const hoodOnlyWorld = (): MoveWorld =>
    settledWorld(
      worldOf(
        { ...L_ROOM, widthMm: 4400 },
        [
          { id: "x", wall: "A", alongMm: 300, widthMm: 600 },
          { id: "y", wall: "A", alongMm: 1500, widthMm: 600 },
        ],
        [hoodPlacement("h-hood", 900, 600)],
      ).design,
    );

  it.each([
    ["h-hood", "higher"],
    ["h-hood", "lower"],
    ["x-base", "higher"],
    ["y-wall", "lower"],
  ] as const)(
    "moves %s %s as a whole column, and the saved document reloads to what the store holds",
    (id, towards) => {
      const world = hoodOnlyWorld();
      expect(validateDesignForCatalog(world.design, world.catalog)).toEqual([]);
      const result = moveInWorld(world, id, towards);
      expect(result.ok, `${id} ${towards} is an ordinary move`).toBe(true);
      if (!result.ok) return;
      const after = advancedBy(world, result);
      expect(openingsOverBodies(after)).toEqual([]);
      expectReloadEqualsHeld(after, `${id} ${towards}`);
      expect(validateDesignForCatalog(after.design, after.catalog)).toEqual([]);
    },
  );

  it("carries the hood by the neighbour's width and the neighbour by the hood's", () => {
    const result = moveInWorld(hoodOnlyWorld(), "h-hood", "higher");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(alongMmOf(result.design, "h-hood")).toBe(1500);
    expect(alongMmOf(result.design, "y-base")).toBe(900);
    expect(alongMmOf(result.design, "x-base")).toBe(300);
  });
});
