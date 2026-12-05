// How a hood and the tall columns behave under a move (ADR 0191 d1 to d3, ADR 0035 d6, ADR 0183). A hood travels with its
// column; a move refuses with `MOVE_HOOD_OVERLAPS` when it would create a hood overlap, put a hood over an empty column,
// or carry it past a wall end, and never refuses because of an overlap that already stood. Tall columns swap whole.
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { validateDesignForCatalog } from "../../src/validate-design.js";
import {
  clearing,
  fixtureWorld,
  hoodPlacement,
  memberIdsOf,
  type FixtureColumn,
} from "../support/move-fixtures.js";
import {
  advancedBy,
  settledWorld,
  type MoveWorld,
} from "../support/move-world.js";
import {
  alongMmOf,
  designOf,
  expectReloadEqualsHeld,
  L_ROOM,
  moveInWorld,
  openingsOverBodies,
  worldOf,
} from "../support/move-room-worlds.js";
import { loadedWorld } from "../support/move-world.js";

function codeOf(world: MoveWorld, id: string, towards: "lower" | "higher") {
  const result = moveInWorld(world, id, towards);
  return result.ok ? "accepted" : result.reason.code;
}

/** L | H (600 base, 800 hood: 100 mm over each neighbour) | N (600 base and a wall cabinet) | R, all bare but N. */
function hoodTouchingACabinet(hoodWidthMm = 800): MoveWorld {
  const columns: FixtureColumn[] = [
    { id: "L", alongMm: 300, widthMm: 600, levels: { wall: undefined } },
    { id: "H", alongMm: 900, widthMm: 600, levels: { wall: undefined } },
    { id: "N", alongMm: 1500, widthMm: 600 },
    { id: "R", alongMm: 2100, widthMm: 600, levels: { wall: undefined } },
  ];
  return fixtureWorld(columns, [hoodPlacement("H-hood", 900, hoodWidthMm)]);
}

/** The pairs of frames on one wall that overlap along it and in height by more than float noise. */
function overlappingFramePairs(world: MoveWorld): ReadonlySet<string> {
  const pairs = new Set<string>();
  for (const [index, left] of world.records.entries()) {
    for (const right of world.records.slice(index + 1)) {
      if (left.wall !== right.wall) continue;
      const alongOf = (box: { x: number; z: number }) =>
        left.wall === "A" ? box.x : box.z;
      const along =
        Math.min(
          alongOf(left.frame) + left.frame.w / 2,
          alongOf(right.frame) + right.frame.w / 2,
        ) -
        Math.max(
          alongOf(left.frame) - left.frame.w / 2,
          alongOf(right.frame) - right.frame.w / 2,
        );
      const height =
        Math.min(left.frame.y0 + left.frame.h, right.frame.y0 + right.frame.h) -
        Math.max(left.frame.y0, right.frame.y0);
      if (along > 1e-6 && height > 1e-6) {
        pairs.add([left.id, right.id].sort().join("|"));
      }
    }
  }
  return pairs;
}

describe("hood overlap: an overlap that already stood is neither created nor cured by a move that is accepted", () => {
  const HOOD_OVER_CABINET = "H-hood|N-wall";

  it("starts from a document the validator accepts, with the hood overlapping N's wall cabinet by 100 mm", () => {
    const world = hoodTouchingACabinet();
    expect(validateDesignForCatalog(world.design, world.catalog)).toEqual([]);
    expect([...overlappingFramePairs(world)]).toEqual([HOOD_OVER_CABINET]);
  });

  it.each([
    ["H-base", "higher"],
    ["N-wall", "lower"],
  ] as const)(
    "accepts moving %s %s, and the same hood and cabinet overlap afterwards, no other",
    (id, towards) => {
      const world = hoodTouchingACabinet();
      const result = moveInWorld(world, id, towards);
      expect(result.ok, `${id} ${towards}`).toBe(true);
      if (!result.ok) return;
      const after = advancedBy(world, result);
      expect([...overlappingFramePairs(after)]).toEqual([HOOD_OVER_CABINET]);
      // The overlap itself is what the validator names once the frozen map is saved, so the start is held to the
      // same issues; the move adds none.
      const settled = settledWorld(world.design);
      expect(
        validateDesignForCatalog(after.design, after.catalog).map(
          (issue) => issue.code,
        ),
      ).toEqual(
        validateDesignForCatalog(settled.design, settled.catalog).map(
          (issue) => issue.code,
        ),
      );
    },
  );

  /** Z (wall cabinet) | L bare | H (600 base, 800 hood: 100 mm over each neighbour) | N (base and wall cabinet) |
   *  R bare. N's cabinet already stands under the hood's overhang. Swapping Z and L would bring Z's cabinet under
   *  the other overhang, and carrying H lower would bring the hood over Z's cabinet: neither pair stands before. */
  function hoodWithACabinetOnEachSide(): MoveWorld {
    const columns: FixtureColumn[] = [
      { id: "Z", alongMm: 300, widthMm: 600 },
      { id: "L", alongMm: 900, widthMm: 600, levels: { wall: undefined } },
      { id: "H", alongMm: 1500, widthMm: 600, levels: { wall: undefined } },
      { id: "N", alongMm: 2100, widthMm: 600 },
      { id: "R", alongMm: 2700, widthMm: 600, levels: { wall: undefined } },
    ];
    return fixtureWorld(columns, [hoodPlacement("H-hood", 1500, 800)]);
  }

  it("no accepted move, from any column of this wall, creates an overlap that did not stand before", () => {
    const world = hoodWithACabinetOnEachSide();
    expect(validateDesignForCatalog(world.design, world.catalog)).toEqual([]);
    const before = overlappingFramePairs(world);
    expect([...before]).toEqual([HOOD_OVER_CABINET]);
    const outcomes = new Map<string, number>();
    for (const record of world.records) {
      for (const towards of ["lower", "higher"] as const) {
        const result = moveInWorld(world, record.id, towards);
        const outcome = result.ok ? "accepted" : result.reason.code;
        outcomes.set(outcome, (outcomes.get(outcome) ?? 0) + 1);
        if (!result.ok) continue;
        for (const pair of overlappingFramePairs(advancedBy(world, result))) {
          expect(
            before.has(pair),
            `${record.id} ${towards} created ${pair}`,
          ).toBe(true);
        }
      }
    }
    // The sweep decides something: seven moves go through, and the six that would put a hood over a cabinet it did
    // not overlap (or a cabinet under a hood's other overhang) are refused for it.
    expect(Object.fromEntries(outcomes)).toEqual({
      accepted: 7,
      MOVE_HOOD_OVERLAPS: 6,
      MOVE_NO_NEIGHBOUR: 3,
    });
  });
});

describe("property: no accepted move creates an overlap, a hood included, over random runs with hoods", () => {
  const columnArb = fc.record({
    hasWallRow: fc.boolean(),
    widthMm: fc.constantFrom(300, 400, 450, 500, 600, 800),
    isGap: fc.integer({ min: 0, max: 4 }).map((n) => n === 0),
  });

  it("holds for every placement and both sides", () => {
    fc.assert(
      fc.property(
        fc.array(columnArb, { minLength: 3, maxLength: 6 }),
        fc.nat(5),
        fc.constantFrom(600, 700, 800, 900, 1000),
        (specs, hoodAt, hoodWidthMm) => {
          let cursorMm = 0;
          const columns: FixtureColumn[] = specs.map((spec, index) => {
            const column: FixtureColumn = {
              id: `c${String(index)}`,
              alongMm: cursorMm + spec.widthMm / 2,
              widthMm: spec.widthMm,
              ...(spec.hasWallRow ? {} : { levels: { wall: undefined } }),
            };
            cursorMm += spec.widthMm;
            return column;
          });
          const hooded = columns[hoodAt % columns.length];
          if (!hooded || cursorMm > 3600) return;
          const built = fixtureWorld(columns, [
            hoodPlacement("c-hood", hooded.alongMm, hoodWidthMm),
          ]);
          const gaps = specs.flatMap((spec, index) => {
            const column = columns[index];
            return column && spec.isGap && column !== hooded
              ? memberIdsOf(column)
              : [];
          });
          const world = clearing(built, gaps);
          const before = overlappingFramePairs(world);
          for (const record of world.records) {
            for (const towards of ["lower", "higher"] as const) {
              const result = moveInWorld(world, record.id, towards);
              if (!result.ok) {
                expect(result.design).toBe(world.design);
                continue;
              }
              const after = advancedBy(world, result);
              for (const pair of overlappingFramePairs(after)) {
                expect(
                  before.has(pair),
                  `${record.id} ${towards} created ${pair}`,
                ).toBe(true);
              }
            }
          }
        },
      ),
      { seed: 20_261_209, numRuns: 300 },
    );
  });
});

describe("a hood overhanging an occupied column with no wall-row member is accepted", () => {
  it("carries an 800 mm hood beside bare-base columns, overhanging them, and the document stays valid", () => {
    const columns: FixtureColumn[] = [
      { id: "L", alongMm: 300, widthMm: 600, levels: { wall: undefined } },
      { id: "H", alongMm: 900, widthMm: 600, levels: { wall: undefined } },
      { id: "N", alongMm: 1500, widthMm: 600, levels: { wall: undefined } },
      { id: "R", alongMm: 2100, widthMm: 600, levels: { wall: undefined } },
    ];
    const world = fixtureWorld(columns, [hoodPlacement("H-hood", 900, 800)]);
    expect(validateDesignForCatalog(world.design, world.catalog)).toEqual([]);
    const result = moveInWorld(world, "H-base", "higher");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const after = advancedBy(world, result);
    expect(alongMmOf(after.design, "H-hood")).toBe(1500);
    expect(overlappingFramePairs(after).size).toBe(0);
    expect(validateDesignForCatalog(after.design, after.catalog)).toEqual([]);
  });
});

/** L bare | H (600 base, hood of the given width) | N bare | C (base and a wall cabinet). The hood overlaps no frame
 *  to begin with; carried higher it stands at C's edge. */
function hoodThenABareBaseThenACabinet(hoodWidthMm: number): MoveWorld {
  const columns: FixtureColumn[] = [
    { id: "L", alongMm: 300, widthMm: 600, levels: { wall: undefined } },
    { id: "H", alongMm: 900, widthMm: 600, levels: { wall: undefined } },
    { id: "N", alongMm: 1500, widthMm: 600, levels: { wall: undefined } },
    { id: "C", alongMm: 2100, widthMm: 600 },
  ];
  return fixtureWorld(columns, [hoodPlacement("H-hood", 900, hoodWidthMm)]);
}

describe("hood overhang boundary: a hood exactly as wide as its column overlaps nothing, one millimetre more does", () => {
  it("starts with a hood that overlaps no frame, in a document the validator accepts", () => {
    for (const width of [600, 602, 800]) {
      const world = hoodThenABareBaseThenACabinet(width);
      expect(validateDesignForCatalog(world.design, world.catalog)).toEqual([]);
    }
  });

  it("accepts carrying a 600 mm hood to stand beside a wall cabinet", () => {
    expect(codeOf(hoodThenABareBaseThenACabinet(600), "H-base", "higher")).toBe(
      "accepted",
    );
  });

  it.each([602, 700, 800])(
    "refuses carrying a %i mm hood to stand over a wall cabinet by its overhang",
    (hoodWidthMm) => {
      expect(
        codeOf(hoodThenABareBaseThenACabinet(hoodWidthMm), "H-base", "higher"),
      ).toBe("MOVE_HOOD_OVERLAPS");
    },
  );
});

describe("a hood that does not move can still be left over a cabinet by the swap beside it", () => {
  /** [Y bare 600][X cabinet 600][H 600 + 800 hood]: the hood's 100 mm overhang stands over X's cabinet. Swapping
   *  Y and X is not the hood's move, and it takes the cabinet out from under the hood. The mirror is below. */
  it("refuses the swap that brings a cabinet under a stationary hood's overhang", () => {
    const columns: FixtureColumn[] = [
      { id: "X", alongMm: 300, widthMm: 600 },
      { id: "Y", alongMm: 900, widthMm: 600, levels: { wall: undefined } },
      { id: "H", alongMm: 1500, widthMm: 600, levels: { wall: undefined } },
    ];
    const world = fixtureWorld(columns, [hoodPlacement("H-hood", 1500, 800)]);
    expect(validateDesignForCatalog(world.design, world.catalog)).toEqual([]);
    expect(codeOf(world, "X-base", "higher")).toBe("MOVE_HOOD_OVERLAPS");
    expect(codeOf(world, "Y-base", "lower")).toBe("MOVE_HOOD_OVERLAPS");
  });
});

describe("a hood carried beside an empty column of any width, overhanging it by any amount ", () => {
  /** W bare | H (600 base, hood) | X bare | G gap of the given width: carried higher, the hood stands at G's edge. */
  function hoodBesideAGap(hoodWidthMm: number, gapMm: number): MoveWorld {
    const columns: FixtureColumn[] = [
      { id: "W", alongMm: 300, widthMm: 600, levels: { wall: undefined } },
      { id: "H", alongMm: 900, widthMm: 600, levels: { wall: undefined } },
      { id: "X", alongMm: 1500, widthMm: 600, levels: { wall: undefined } },
      { id: "G", alongMm: 1800 + gapMm / 2, widthMm: gapMm },
    ];
    const built = fixtureWorld(columns, [
      hoodPlacement("H-hood", 900, hoodWidthMm),
    ]);
    const [, , , gap] = columns;
    if (!gap) throw new Error("fixture");
    return clearing(built, memberIdsOf(gap));
  }

  it.each([
    [602, 600],
    [602, 100],
    [700, 800],
    [800, 50],
  ])(
    "refuses a %i mm hood carried beside a %i mm gap",
    (hoodWidthMm, gapMm) => {
      const world = hoodBesideAGap(hoodWidthMm, gapMm);
      expect(codeOf(world, "H-base", "higher")).toBe("MOVE_HOOD_OVERLAPS");
    },
  );

  it("accepts a 600 mm hood carried beside the same gap, since it overhangs nothing", () => {
    expect(codeOf(hoodBesideAGap(600, 600), "H-base", "higher")).toBe(
      "accepted",
    );
  });
});

describe("a hood carried to the edge of the wall: the saved document must still be one the validator accepts ", () => {
  /** L [0,600] bare | H [600,1200] with an 800 hood | R bare: a start the validator accepts. */
  const atTheWallStart = () => {
    const columns: FixtureColumn[] = [
      { id: "L", alongMm: 300, widthMm: 600, levels: { wall: undefined } },
      { id: "H", alongMm: 900, widthMm: 600, levels: { wall: undefined } },
      { id: "R", alongMm: 1500, widthMm: 600, levels: { wall: undefined } },
    ];
    return fixtureWorld(columns, [hoodPlacement("H-hood", 900, 800)]);
  };

  /** ... [E 2400..3000] | H [3000..3600]: the far end of the 3600 wall. */
  const atTheWallEnd = () => {
    const columns: FixtureColumn[] = [
      { id: "H", alongMm: 2700, widthMm: 600, levels: { wall: undefined } },
      { id: "E", alongMm: 3300, widthMm: 600, levels: { wall: undefined } },
    ];
    return fixtureWorld(columns, [hoodPlacement("H-hood", 2700, 800)]);
  };

  it.each([
    ["the wall start", atTheWallStart, "H-base", "lower"],
    ["the wall end", atTheWallEnd, "H-base", "higher"],
  ] as const)(
    "a move that carries a hood to %s is refused, or leaves a valid document",
    (_name, build, id, towards) => {
      const world = build();
      expect(validateDesignForCatalog(world.design, world.catalog)).toEqual([]);
      const result = moveInWorld(world, id, towards);
      if (!result.ok) return;
      expect(
        validateDesignForCatalog(result.design, world.catalog),
        `${id} ${towards} was accepted, yet the document it wrote is refused at save`,
      ).toEqual([]);
    },
  );
});

describe("tall columns swap whole, as one column, with their frozen facts and without a rebuild", () => {
  const TALL_BUILDS = [
    "tall-pantry",
    "tall-oven-tower",
    "tall-fridge-housing",
  ] as const;

  function tallBesideABase(buildId: string): MoveWorld {
    return loadedWorld(
      designOf(L_ROOM, [
        {
          id: "T",
          wall: "A",
          alongMm: 300,
          y0Mm: 0,
          body: { buildId, widthMm: 600, heightMm: 2200 },
        },
        {
          id: "B-base",
          wall: "A",
          alongMm: 750,
          y0Mm: 0,
          body: { buildId: "base-drawer2-600", widthMm: 300, heightMm: 820 },
        },
        {
          id: "B-wall",
          wall: "A",
          alongMm: 750,
          y0Mm: 1500,
          body: { buildId: "open-shelf-600", widthMm: 300, heightMm: 700 },
        },
      ]),
    );
  }

  it.each(TALL_BUILDS)(
    "swaps %s with a 300 mm base column, both ways, moving every member by the other's width",
    (buildId) => {
      const world = tallBesideABase(buildId);
      expect(validateDesignForCatalog(world.design, world.catalog)).toEqual([]);
      const higher = moveInWorld(world, "T", "higher");
      expect(higher.ok).toBe(true);
      if (!higher.ok) return;
      expect(alongMmOf(higher.design, "T")).toBe(600);
      expect(alongMmOf(higher.design, "B-base")).toBe(150);
      expect(alongMmOf(higher.design, "B-wall")).toBe(150);
      const after = advancedBy(world, higher);
      expect(after.design.placements.map(({ body }) => body)).toEqual(
        world.design.placements.map(({ body }) => body),
      );
      const lower = moveInWorld(world, "B-wall", "lower");
      expect(lower.ok).toBe(true);
      expect(lower.ok && alongMmOf(lower.design, "T")).toBe(600);
    },
  );

  it("swaps a freestanding fridge with the wall cabinet over it, carrying both, with the cabinet's own height", () => {
    const world = loadedWorld(
      designOf(L_ROOM, [
        {
          id: "F",
          wall: "A",
          alongMm: 350,
          y0Mm: 0,
          body: { buildId: "fridge-free", widthMm: 700, heightMm: 1850 },
        },
        {
          id: "F-over",
          wall: "A",
          alongMm: 350,
          y0Mm: 1850,
          body: { buildId: "wall-cabinet", widthMm: 700, heightMm: 750 },
        },
        {
          id: "B-base",
          wall: "A",
          alongMm: 1000,
          y0Mm: 0,
          body: { buildId: "base-drawer2-600", widthMm: 600, heightMm: 820 },
        },
        {
          id: "B-wall",
          wall: "A",
          alongMm: 1000,
          y0Mm: 1500,
          body: { buildId: "open-shelf-600", widthMm: 600, heightMm: 700 },
        },
      ]),
    );
    expect(validateDesignForCatalog(world.design, world.catalog)).toEqual([]);
    const result = moveInWorld(world, "F", "higher");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(alongMmOf(result.design, "F")).toBe(950);
    expect(alongMmOf(result.design, "F-over")).toBe(950);
    expect(alongMmOf(result.design, "B-base")).toBe(300);
    const after = advancedBy(world, result);
    const frame = (id: string) => {
      const found = after.records.find((record) => record.id === id)?.frame;
      if (!found) throw new Error(id);
      return found;
    };
    expect(frame("F").y0).toBe(0);
    expect(frame("F-over").y0).toBeCloseTo(1.85, 9);
    expect(frame("F").x).toBeCloseTo(frame("F-over").x, 9);
    expect(openingsOverBodies(after)).toEqual([]);
  });

  it("swaps a body into a cleared column's place, and the saved document reloads to what the store holds", () => {
    const built = worldOf(L_ROOM, [
      { id: "G", wall: "A", alongMm: 300, widthMm: 600 },
      { id: "K", wall: "A", alongMm: 900, widthMm: 600 },
    ]);
    const world = settledWorld(clearing(built, ["G-base", "G-wall"]).design);
    const result = moveInWorld(world, "K-base", "lower");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const after = advancedBy(world, result);
    expect(alongMmOf(after.design, "K-base")).toBe(300);
    expect(openingsOverBodies(after)).toEqual([]);
    expectReloadEqualsHeld(after, "K lower");
  });
});
