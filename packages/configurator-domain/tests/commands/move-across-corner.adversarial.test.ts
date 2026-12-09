// A move toward a corner, judged against the column past the corner (ADR 0195 decisions 1 to 6 and 12). Every
// verdict is checked two ways: against a literal the witness names, and against `corner-jump-oracle.ts`, which
// reads the stored document and never the command's helpers, so neither side of a comparison supplies the other.
//
// A pair that passes every refusal is accepted; every other corner side is refused with the reason its witness names.
// Each `Fails if` names the mutation of the command that turns the test red (ADR 0152).
import { describe, expect, it } from "vitest";

import { moveColumn } from "../../src/commands/move-column.js";
import {
  judgeMoveTowardCorner,
  refusalCodeOf,
  sideTowardCorner,
  type OracleCorner,
} from "../support/corner-jump-oracle.js";
import {
  columnEndingAt,
  columnFrom,
  craftedWorld,
  CRAFTED_L_ROOM,
  CRAFTED_U_ROOM,
  moveInCrafted,
  ODD_U_ROOM,
  SLIVER_OVER_THE_BASE_RETURN_AT_700,
  structuralPlacementIds,
  STRADDLING_U_ROOM,
  withPlacementsAdded,
  type CabinetDepthMm,
  type StoredGap,
} from "../support/corner-jump-worlds.js";
import {
  clearing,
  hoodPlacement,
  memberIdsOf,
  spanOfPlacement,
} from "../support/move-fixtures.js";
import { expectAnOrdinarySwap } from "../support/ordinary-swap.js";
import {
  generatedWorld,
  loadedWorld,
  type MoveWorld,
} from "../support/move-world.js";
import {
  equalPairBesideACabinetOverTheRightLeg,
  seededLWithAColumnOverTheLeg,
  uWithACabinetOverTheRightLeg,
} from "../support/corner-jump-over-the-corner.js";
import { offGridPartnerWorlds } from "../support/corner-jump-sweep.js";
import type { FixtureColumn } from "../support/move-fixtures.js";
import type { DesignWall } from "../../src/design.js";
import type { MoveSide } from "../../src/commands/rejection.js";
import { withFrozenMap } from "../../src/void-engine.js";

const DEPTHS: readonly CabinetDepthMm[] = [600, 700];
const SIDES: readonly MoveSide[] = ["lower", "higher"];

/** Where the corner assembly ends on each wall of a left corner, by cabinet depth (the table
 *  `scripts/m15-census/reach-table.mjs` measures). */
function farEdgeMm(wall: DesignWall, depthMm: CabinetDepthMm): number {
  return wall !== "A" && depthMm === 700 ? 1000 : 900;
}

function recordOf(world: MoveWorld, id: string) {
  const record = world.records.find((candidate) => candidate.id === id);
  if (!record) throw new Error(`no record ${id}`);
  return record;
}

/** The verdict the oracle names for `id` pressed toward `towards`, and the command's answer to it. */
function askedOf(world: MoveWorld, id: string, towards: MoveSide) {
  return {
    result: moveInCrafted(world, id, towards),
    judgement: judgeMoveTowardCorner(world, recordOf(world, id), towards),
  };
}

function expectRefusedWith(
  world: MoveWorld,
  asked: ReturnType<typeof askedOf>["result"],
  expected: { readonly code: string; readonly params?: object },
): void {
  expect(asked.ok, JSON.stringify(asked)).toBe(false);
  if (asked.ok) return;
  expect(asked.design, "a refusal hands the same design back").toBe(
    world.design,
  );
  expect(asked.reason).toMatchObject(expected);
}

/** A pair that passes every refusal is accepted. */
function expectClearPair(result: ReturnType<typeof askedOf>["result"]): void {
  expect(result.ok, JSON.stringify(result)).toBe(true);
}

/** Where the pressed column stands after the command accepts the move: its wall and its lower edge along it. */
function landingOf(world: MoveWorld, id: string, towards: MoveSide) {
  const result = moveInCrafted(world, id, towards);
  if (!result.ok) {
    throw new Error(`${id} ${towards} was refused: ${result.reason.code}`);
  }
  const wall = result.design.placements.find(
    (placement) => placement.id === id,
  )?.wall;
  return { wall, leftMm: spanOfPlacement(result.design, id).leftMm };
}

/** The world with one more member-less column stored in the document, as clearing the column standing there leaves. */
function withStoredGap(world: MoveWorld, gap: StoredGap): MoveWorld {
  const design = withFrozenMap(world.design, {
    emptyColumns: [...(world.design.emptyColumns ?? []), gap],
    columnExtents: world.design.columnExtents ?? [],
  });
  return loadedWorld(design, world.catalog);
}

describe("the command writes the jump", () => {
  // Fails if: a corner side that passes every refusal is refused again, `MOVE_TOWARD_CORNER`.
  it("accepts the owner's case, so the expectations below are held to a command that jumps", () => {
    const world = generatedWorld(CRAFTED_L_ROOM, 600);

    expectClearPair(moveInCrafted(world, "n1", "lower"));
  });
});

describe("the owner's case: the sink beside the corner and the dishwasher column first past it", () => {
  const rooms = [
    { hand: "left", room: CRAFTED_L_ROOM },
    {
      hand: "right",
      room: { ...CRAFTED_L_ROOM, cornerDirection: "right" as const },
    },
  ];
  for (const { hand, room } of rooms) {
    for (const depthMm of DEPTHS) {
      it(`judges both columns as a pair of equal width at depth ${String(depthMm)}, in a ${hand}-hand L`, () => {
        const world = generatedWorld(room, depthMm);
        const sink = askedOf(world, "n1", "lower");
        const dishwasher = askedOf(world, "n6", "lower");

        expect(sink.judgement.kind).toBe("clear");
        expect(dishwasher.judgement.kind).toBe("clear");
        expectClearPair(sink.result);
        expectClearPair(dishwasher.result);
      });
    }
  }

  // Fails if: the far edge of wall B's assembly is read from its wall-row piece (970 at depth 700) instead of the
  // base return (1000), or the partner is taken from a coordinate carried across the corner. The column over the base
  // return stands at 980..1000, past the wall row's 970: it is the partner if the far edge is read from the wall row.
  it("starts the partner at 1000 at depth 700, not at the 970 where the wall-row corner piece ends", () => {
    const world = generatedWorld(CRAFTED_L_ROOM, 700);
    const overTheBaseReturn = withPlacementsAdded(world, [
      SLIVER_OVER_THE_BASE_RETURN_AT_700,
    ]);
    const { judgement } = askedOf(world, "n1", "lower");

    expect(judgement.kind).toBe("clear");
    if (judgement.kind !== "clear") return;
    expect(judgement.pair.partner.leftMm).toBe(1000);
    expect(judgement.pair.selected.leftMm).toBe(900);
    expect(judgement.pair.deltaMm).toBe(100);

    expect(landingOf(world, "n1", "lower")).toEqual({
      wall: "B",
      leftMm: 1000,
    });
    expect(askedOf(overTheBaseReturn, "n1", "lower").judgement).toMatchObject({
      kind: "clear",
      pair: { partner: { leftMm: 1000 } },
    });
    expect(landingOf(overTheBaseReturn, "n1", "lower")).toEqual({
      wall: "B",
      leftMm: 1000,
    });
  });

  it("does not judge the side away from the corner as a corner side", () => {
    const world = generatedWorld(CRAFTED_L_ROOM, 600);
    const { judgement } = askedOf(world, "n6", "higher");

    expect(judgement.kind).toBe("not-a-corner-side");
    expectAnOrdinarySwap(world, "n6", "higher");
  });
});

describe("a column beside a corner against a partner one millimetre off in width", () => {
  const widthSteps = [-50, -2, -1, 1, 2, 50] as const;

  // Fails if: widths are compared with a tolerance, rounded, compared by `Column.w`, or not compared at all.
  for (const depthMm of DEPTHS) {
    for (const wall of ["A", "B"] as const) {
      it.each(widthSteps)(
        `refuses a partner whose width differs by %i mm, moving from wall ${wall} at depth ${String(depthMm)}`,
        (stepMm) => {
          const partnerWall = wall === "A" ? "B" : "A";
          const world = craftedWorld({
            room: CRAFTED_L_ROOM,
            depthMm,
            columns: [
              columnFrom("S", wall, farEdgeMm(wall, depthMm), 600),
              columnFrom(
                "P",
                partnerWall,
                farEdgeMm(partnerWall, depthMm),
                600 + stepMm,
              ),
            ],
          });
          const { result, judgement } = askedOf(world, "S-base", "lower");

          expect(judgement.kind).toBe("width-differs");
          expectRefusedWith(world, result, {
            code: "MOVE_ACROSS_CORNER_WIDTH_DIFFERS",
            params: {
              widthMm: 600,
              partnerWidthMm: 600 + stepMm,
              isPartnerEmpty: false,
            },
          });
        },
      );
    }
  }

  // Fails if: the two widths are swapped in the params, or the selected one is read from the partner.
  it("names the selected column's width first and the partner's second, from either wall", () => {
    const world = craftedWorld({
      room: CRAFTED_L_ROOM,
      columns: [columnFrom("S", "A", 900, 650), columnFrom("P", "B", 900, 600)],
    });

    expectRefusedWith(world, moveInCrafted(world, "S-base", "lower"), {
      code: "MOVE_ACROSS_CORNER_WIDTH_DIFFERS",
      params: { widthMm: 650, partnerWidthMm: 600 },
    });
    expectRefusedWith(world, moveInCrafted(world, "P-base", "lower"), {
      code: "MOVE_ACROSS_CORNER_WIDTH_DIFFERS",
      params: { widthMm: 600, partnerWidthMm: 650 },
    });
  });

  it("is one verdict on one side of zero: every difference from -250 to 250 mm refuses, and zero does not", () => {
    const refusedAt: number[] = [];
    for (let stepMm = -250; stepMm <= 250; stepMm += 1) {
      const world = craftedWorld({
        room: CRAFTED_L_ROOM,
        columns: [
          columnFrom("S", "A", 900, 600),
          columnFrom("P", "B", 900, 600 + stepMm),
        ],
      });
      const result = moveInCrafted(world, "S-base", "lower");
      if (
        !result.ok &&
        result.reason.code === "MOVE_ACROSS_CORNER_WIDTH_DIFFERS"
      ) {
        refusedAt.push(stepMm);
      }
    }

    const expected = Array.from(
      { length: 501 },
      (_, index) => index - 250,
    ).filter((stepMm) => stepMm !== 0);
    expect(refusedAt).toEqual(expected);
  });

  it("does not refuse for width at equal widths, and the pair is judged clear", () => {
    const world = craftedWorld({
      room: CRAFTED_L_ROOM,
      columns: [columnFrom("S", "A", 900, 600), columnFrom("P", "B", 900, 600)],
    });
    const { result, judgement } = askedOf(world, "S-base", "lower");

    expect(judgement.kind).toBe("clear");
    expectClearPair(result);
  });
});

describe("a partner that is an empty space", () => {
  const selected = columnFrom("S", "A", 900, 600);

  // Fails if: a gap is never a partner (the verdict becomes `MOVE_TOWARD_CORNER`) or `isPartnerEmpty` is a constant.
  it("is judged on its own width, and says it is empty", () => {
    const withGap = (gapWidthMm: number) => {
      const partner = columnFrom("P", "B", 900, gapWidthMm);
      return clearing(
        craftedWorld({ room: CRAFTED_L_ROOM, columns: [selected, partner] }),
        memberIdsOf(partner),
      );
    };
    const narrow = withGap(650);

    expectRefusedWith(narrow, moveInCrafted(narrow, "S-base", "lower"), {
      code: "MOVE_ACROSS_CORNER_WIDTH_DIFFERS",
      params: { widthMm: 600, partnerWidthMm: 650, isPartnerEmpty: true },
    });
    const equal = withGap(600);
    expect(askedOf(equal, "S-base", "lower").judgement.kind).toBe("clear");
    expectClearPair(moveInCrafted(equal, "S-base", "lower"));
  });

  // Fails if: only the first gap is taken as the partner, or a wider gap is read as "fits".
  it("refuses a merged gap of 1200 against a 600 column, with the gap's whole width", () => {
    const first = columnFrom("P1", "B", 900, 600);
    const second = columnFrom("P2", "B", 1500, 600);
    const world = clearing(
      craftedWorld({
        room: CRAFTED_L_ROOM,
        columns: [selected, first, second],
      }),
      [...memberIdsOf(first), ...memberIdsOf(second)],
    );

    expectRefusedWith(world, moveInCrafted(world, "S-base", "lower"), {
      code: "MOVE_ACROSS_CORNER_WIDTH_DIFFERS",
      params: { widthMm: 600, partnerWidthMm: 1200, isPartnerEmpty: true },
    });
  });

  it("refuses the generated room's merged gap, standing where the dishwasher and the fridge were", () => {
    const world = clearing(generatedWorld(CRAFTED_L_ROOM, 600), [
      "n6",
      "n11",
      "n18",
      "n0",
      "n13",
    ]);

    expectRefusedWith(world, moveInCrafted(world, "n1", "lower"), {
      code: "MOVE_ACROSS_CORNER_WIDTH_DIFFERS",
      params: { widthMm: 600, partnerWidthMm: 1400, isPartnerEmpty: true },
    });
  });

  // Fails if: a gap just past the corner is skipped and the column behind it becomes the partner.
  it("takes a narrow gap as the partner when it stands first past the corner, not the column behind it", () => {
    const beyond = columnFrom("Q", "B", 1000, 600);
    const gap = columnFrom("G", "B", 900, 100);
    const world = clearing(
      craftedWorld({ room: CRAFTED_L_ROOM, columns: [selected, gap, beyond] }),
      memberIdsOf(gap),
    );

    expectRefusedWith(world, moveInCrafted(world, "S-base", "lower"), {
      code: "MOVE_ACROSS_CORNER_WIDTH_DIFFERS",
      params: { widthMm: 600, partnerWidthMm: 100, isPartnerEmpty: true },
    });
  });
});

describe("a partner that is not the column first past the corner", () => {
  // Fails if: unrecorded space between the assembly and the partner is read as a column, or blocks the partner.
  it("ignores space no column records between the corner and the partner", () => {
    const world = craftedWorld({
      room: CRAFTED_L_ROOM,
      columns: [columnFrom("S", "A", 900, 600), columnFrom("P", "B", 950, 650)],
    });
    const { result, judgement } = askedOf(world, "S-base", "lower");

    expect(judgement.kind).toBe("width-differs");
    expectRefusedWith(world, result, {
      code: "MOVE_ACROSS_CORNER_WIDTH_DIFFERS",
      params: { partnerWidthMm: 650 },
    });
  });

  // Fails if: the partner is chosen by centre, or a column that starts inside the assembly counts as past it.
  it("does not take a column that starts inside the assembly as past it, at depth 700", () => {
    const world = craftedWorld({
      room: CRAFTED_L_ROOM,
      depthMm: 700,
      columns: [columnFrom("S", "A", 900, 600), columnFrom("P", "B", 985, 650)],
    });

    expect(askedOf(world, "S-base", "lower").judgement.kind).toBe("no-partner");
    expectRefusedWith(world, moveInCrafted(world, "S-base", "lower"), {
      code: "MOVE_TOWARD_CORNER",
    });
  });
});

describe("a column beside a corner whose wall has nothing past the corner", () => {
  // Fails if: the column holding the U's other corner is taken as the partner when nothing else stands between the
  // two corners. At the selection's width the jump would be accepted and carry a corner piece; at another width the
  // refusal would be a width sentence about a column that never moves.
  it.each([
    { wall: "B", widthMm: 600 },
    { wall: "B", widthMm: 900 },
    { wall: "C", widthMm: 600 },
    { wall: "C", widthMm: 900 },
  ] as const)(
    "does not take the other corner's piece on wall A as the partner: a $widthMm column on wall $wall",
    ({ wall, widthMm }) => {
      const world = craftedWorld({
        room: CRAFTED_U_ROOM,
        columns: [columnFrom("S", wall, 900, widthMm)],
      });

      const { result, judgement } = askedOf(world, "S-base", "lower");

      expect(judgement.kind).toBe("no-partner");
      expectRefusedWith(world, result, { code: "MOVE_TOWARD_CORNER" });
    },
  );

  it("refuses `MOVE_TOWARD_CORNER` when the other wall's run ends at the assembly", () => {
    const world = craftedWorld({
      room: CRAFTED_L_ROOM,
      columns: [columnFrom("S", "A", 900, 600)],
    });
    const { result, judgement } = askedOf(world, "S-base", "lower");

    expect(judgement.kind).toBe("no-partner");
    expectRefusedWith(world, result, { code: "MOVE_TOWARD_CORNER" });
  });

  it("refuses the same from the other wall, and at both of a U's corners", () => {
    const lWorld = craftedWorld({
      room: CRAFTED_L_ROOM,
      columns: [columnFrom("S", "B", 900, 600)],
    });
    const uWorld = craftedWorld({
      room: CRAFTED_U_ROOM,
      columns: [
        columnFrom("S", "A", 900, 600),
        columnEndingAt("T", "A", 2700, 600),
      ],
    });

    expectRefusedWith(lWorld, moveInCrafted(lWorld, "S-base", "lower"), {
      code: "MOVE_TOWARD_CORNER",
    });
    expectRefusedWith(uWorld, moveInCrafted(uWorld, "S-base", "lower"), {
      code: "MOVE_TOWARD_CORNER",
    });
    expectRefusedWith(uWorld, moveInCrafted(uWorld, "T-base", "higher"), {
      code: "MOVE_TOWARD_CORNER",
    });
  });
});

describe("a gap or an ordinary column between the selected column and the corner", () => {
  // Fails if: the nearest column is not looked for, so a column two places from the corner is treated as beside it.
  it("is an ordinary swap with the gap, not a jump", () => {
    const world = clearing(generatedWorld(CRAFTED_L_ROOM, 600), [
      "n1",
      "n7",
      "n14",
    ]);
    const { result, judgement } = askedOf(world, "n2", "lower");

    expect(judgement.kind).toBe("not-a-corner-side");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const wallsAfter = result.design.placements.map(
      ({ id, wall }) => `${id}:${wall}`,
    );
    const wallsBefore = world.design.placements.map(
      ({ id, wall }) => `${id}:${wall}`,
    );
    expect(wallsAfter).toEqual(wallsBefore);
    expect(
      result.design.placements.find(({ id }) => id === "n2")?.alongMm,
    ).toBe(1200);
  });

  it("is an ordinary swap with the neighbour when an occupied column stands between", () => {
    const world = generatedWorld(CRAFTED_L_ROOM, 600);
    const { result, judgement } = askedOf(world, "n2", "lower");

    expect(judgement.kind).toBe("not-a-corner-side");
    expect(result.ok).toBe(true);
  });
});

describe("a structural column", () => {
  // Fails if: the structural refusal is asked after the corner side, so a corner piece is offered the jump or
  // refused for a width or a partner.
  it("is refused `MOVE_CORNER_IS_STRUCTURAL` on both sides, whatever stands past the corner", () => {
    const worlds = [
      craftedWorld({
        room: CRAFTED_L_ROOM,
        columns: [
          columnFrom("S", "A", 900, 600),
          columnFrom("P", "B", 900, 650),
        ],
      }),
      craftedWorld({
        room: CRAFTED_U_ROOM,
        depthMm: 700,
        columns: [
          columnFrom("S", "A", 900, 600),
          columnFrom("P", "B", 1000, 600),
        ],
      }),
      generatedWorld(ODD_U_ROOM, 600),
      generatedWorld(STRADDLING_U_ROOM, 600),
    ];
    let seen = 0;
    for (const world of worlds) {
      for (const id of structuralPlacementIds(world)) {
        for (const towards of SIDES) {
          expectRefusedWith(world, moveInCrafted(world, id, towards), {
            code: "MOVE_CORNER_IS_STRUCTURAL",
          });
          seen += 1;
        }
      }
    }
    expect(seen).toBeGreaterThan(40);
  });
});

describe("the order the refusals are asked in", () => {
  const beside = (partnerWidthMm: number) =>
    craftedWorld({
      room: CRAFTED_L_ROOM,
      columns: [
        columnFrom("S", "A", 900, 600, { wall: undefined }),
        columnFrom("T", "A", 1300, 700, { base: undefined }),
        ...(partnerWidthMm > 0
          ? [columnFrom("P", "B", 900, partnerWidthMm)]
          : []),
      ],
    });

  // Fails if: alignment is asked before width.
  it("asks width before alignment on the selected wall", () => {
    const differs = beside(650);
    const equal = beside(600);

    expectRefusedWith(differs, moveInCrafted(differs, "S-base", "lower"), {
      code: "MOVE_ACROSS_CORNER_WIDTH_DIFFERS",
    });
    expect(askedOf(equal, "S-base", "lower").judgement).toMatchObject({
      kind: "not-aligned",
      on: "selected-wall",
    });
    expectRefusedWith(equal, moveInCrafted(equal, "S-base", "lower"), {
      code: "MOVE_COLUMNS_NOT_ALIGNED",
    });
  });

  // Fails if: alignment on the selected wall is asked before the partner is looked for.
  it("asks for the partner before alignment on the selected wall", () => {
    const withoutPartner = beside(0);
    const withPartner = beside(600);

    expectRefusedWith(
      withoutPartner,
      moveInCrafted(withoutPartner, "S-base", "lower"),
      {
        code: "MOVE_TOWARD_CORNER",
      },
    );
    expectRefusedWith(
      withPartner,
      moveInCrafted(withPartner, "S-base", "lower"),
      {
        code: "MOVE_COLUMNS_NOT_ALIGNED",
      },
    );
  });

  // Fails if: alignment on the partner's wall is asked before width.
  it("asks width before alignment on the partner's wall", () => {
    const over = (partnerWidthMm: number) =>
      craftedWorld({
        room: CRAFTED_L_ROOM,
        columns: [
          columnFrom("S", "A", 900, 600),
          columnFrom("P", "B", 900, partnerWidthMm),
          columnFrom("T", "B", 1300, 700, { base: undefined }),
        ],
      });
    const differs = over(650);
    const equal = over(600);

    expectRefusedWith(differs, moveInCrafted(differs, "S-base", "lower"), {
      code: "MOVE_ACROSS_CORNER_WIDTH_DIFFERS",
    });
    expectRefusedWith(equal, moveInCrafted(equal, "S-base", "lower"), {
      code: "MOVE_COLUMNS_NOT_ALIGNED",
    });
  });
});

describe("a third column across either span", () => {
  const wallOnly = { base: undefined } as const;

  // Fails if: only the selected wall is checked for a third column.
  it("refuses a wall cabinet on the partner's wall that stands over the corner leg and into the partner's span", () => {
    const world = craftedWorld({
      room: CRAFTED_L_ROOM,
      columns: [
        columnFrom("S", "A", 900, 600),
        columnFrom("P", "B", 900, 600),
        columnFrom("T", "B", 600, 600, wallOnly),
      ],
    });
    const { result, judgement } = askedOf(world, "S-base", "lower");

    expect(judgement).toMatchObject({
      kind: "not-aligned",
      on: "partner-wall",
    });
    expectRefusedWith(world, result, { code: "MOVE_COLUMNS_NOT_ALIGNED" });
  });

  // Fails if: the selected wall is not checked for a third column, or only those that abut are.
  it("refuses an occupied column that overlaps the selected column's span", () => {
    const world = craftedWorld({
      room: CRAFTED_L_ROOM,
      columns: [
        columnFrom("S", "A", 900, 600, { wall: undefined }),
        columnFrom("T", "A", 1300, 700, wallOnly),
        columnFrom("P", "B", 900, 600),
      ],
    });

    expectRefusedWith(world, moveInCrafted(world, "S-base", "lower"), {
      code: "MOVE_COLUMNS_NOT_ALIGNED",
    });
  });

  // Backlog 4: an 800 base under two 400 uppers stands across any pair that includes it.
  it("refuses a partner that is an 800 base under two 400 uppers", () => {
    const world = craftedWorld({
      room: CRAFTED_L_ROOM,
      columns: [
        columnFrom("S", "A", 900, 800),
        columnFrom("P", "B", 900, 800, { wall: undefined }),
        columnFrom("U1", "B", 900, 400, wallOnly),
        columnFrom("U2", "B", 1300, 400, wallOnly),
      ],
    });
    const { result, judgement } = askedOf(world, "S-base", "lower");

    expect(judgement).toMatchObject({
      kind: "not-aligned",
      on: "partner-wall",
    });
    expectRefusedWith(world, result, { code: "MOVE_COLUMNS_NOT_ALIGNED" });
  });

  // Backlog 4, a 600 selection: the tie between the 800 base and the 400 uppers goes to the widest (ADR 0195 ruling 3),
  // so the partner is the 800 base and the width is asked first. Fails if: the partner is the narrower upper, or the
  // alignment is asked before the width.
  it("reads the width sentence of {600, 800} for a 600 selection, not the alignment", () => {
    const world = craftedWorld({
      room: CRAFTED_L_ROOM,
      columns: [
        columnFrom("S", "A", 900, 600),
        columnFrom("P", "B", 900, 800, { wall: undefined }),
        columnFrom("U1", "B", 900, 400, wallOnly),
        columnFrom("U2", "B", 1300, 400, wallOnly),
      ],
    });
    const { result, judgement } = askedOf(world, "S-base", "lower");

    expect(judgement.kind).toBe("width-differs");
    expectRefusedWith(world, result, {
      code: "MOVE_ACROSS_CORNER_WIDTH_DIFFERS",
      params: { widthMm: 600, partnerWidthMm: 800, isPartnerEmpty: false },
    });
  });

  it("refuses a selected 800 base under two 400 uppers, from the same corner", () => {
    const world = craftedWorld({
      room: CRAFTED_L_ROOM,
      columns: [
        columnFrom("S", "A", 900, 800, { wall: undefined }),
        columnFrom("U1", "A", 900, 400, wallOnly),
        columnFrom("U2", "A", 1300, 400, wallOnly),
        columnFrom("P", "B", 900, 800),
      ],
    });

    expectRefusedWith(world, moveInCrafted(world, "S-base", "lower"), {
      code: "MOVE_COLUMNS_NOT_ALIGNED",
    });
  });
});

describe("the upper-row columns over a corner leg", () => {
  const overTheLeftLeg = (gap: { alongMm: number; wall: string }) =>
    gap.wall === "A" && gap.alongMm < 1000;

  // Fails if: a member-less upper-row column over the leg is counted as a third column, or not as the assembly. The
  // second world is where the two differ: the gap at 500..1100 reaches past the leg's edge (900), and a wall cabinet
  // stands over it at 900..1000. As the assembly the gap puts the cabinet over the corner, so ranking skips it and the
  // base beside the gap is a corner side. As a third column it would leave the cabinet the nearest column, an
  // ordinary swap refused as not aligned.
  it("belong to the corner: a base beside them is a corner side and is not refused as not aligned", () => {
    const world = craftedWorld({
      room: STRADDLING_U_ROOM,
      columns: [columnFrom("S", "A", 900, 600), columnFrom("P", "B", 900, 600)],
      keepGaps: overTheLeftLeg,
    });
    const { result, judgement } = askedOf(world, "S-base", "lower");

    expect(judgement.kind).toBe("clear");
    expectClearPair(result);

    const beyondTheLeg = withStoredGap(
      craftedWorld({
        room: CRAFTED_L_ROOM,
        columns: [
          columnFrom("S", "A", 1100, 600),
          columnFrom("X", "A", 900, 100, { base: undefined }),
          columnFrom("P", "B", 900, 600),
        ],
      }),
      {
        wall: "A",
        alongMm: 800,
        widthMm: 600,
        y0Mm: 1500,
        topMm: 2200,
        depthMm: 330,
        depthFromBuildId: "open-shelf-600",
      },
    );
    expect(askedOf(beyondTheLeg, "S-base", "lower").judgement.kind).toBe(
      "clear",
    );
    expect(landingOf(beyondTheLeg, "S-base", "lower")).toEqual({
      wall: "B",
      leftMm: 900,
    });
  });

  // Fails if: a column that stands over the leg because it straddles the corner's edge is not assembly. The gap stands
  // at 1926..2726, 1 mm before the leg (1927). A base touching it is a corner side judged on its partner's width. One
  // that overlaps it by 1 mm without touching the leg stands over the corner: refused as not aligned before the width
  // is asked, which a gap counted as a third column would leave the width to answer first.
  it("belong to the right corner too, through a gap that straddles the X-leg's edge", () => {
    const worldWithTheSelectedAt = (leftMm: number) =>
      craftedWorld({
        room: STRADDLING_U_ROOM,
        columns: [
          columnFrom("S", "A", leftMm, 600),
          columnFrom("P", "C", 900, 650),
        ],
        keepGaps: (gap) => gap.wall === "A" && gap.alongMm > 2000,
      });
    const world = worldWithTheSelectedAt(1326);
    const { result, judgement } = askedOf(world, "S-base", "higher");

    expect(judgement.kind).toBe("width-differs");
    expectRefusedWith(world, result, {
      code: "MOVE_ACROSS_CORNER_WIDTH_DIFFERS",
      params: { widthMm: 600, partnerWidthMm: 650 },
    });

    const overTheGap = worldWithTheSelectedAt(1327);
    const overTheGapAsked = askedOf(overTheGap, "S-base", "higher");

    expect(overTheGapAsked.judgement).toMatchObject({
      kind: "over-the-corner",
      corner: "right",
    });
    expectRefusedWith(overTheGap, overTheGapAsked.result, {
      code: "MOVE_COLUMNS_NOT_ALIGNED",
    });
  });

  // Fails if: an occupied column over the leg is taken into the assembly (it would then be a corner member).
  it("do not include an 800 wall cabinet a customer put there: the base beside it is still a corner side", () => {
    const cabinet = columnFrom("C", "A", 0, 800, { base: undefined });
    const world = craftedWorld({
      room: STRADDLING_U_ROOM,
      columns: [
        columnFrom("S", "A", 900, 600),
        columnFrom("P", "B", 900, 650),
        cabinet,
      ],
      keepGaps: (gap) => overTheLeftLeg(gap) && gap.alongMm !== 400,
    });

    expectRefusedWith(world, moveInCrafted(world, "S-base", "lower"), {
      code: "MOVE_ACROSS_CORNER_WIDTH_DIFFERS",
    });
  });

  // Fails if: the cabinet is exempt from the third-column check because it stands over the assembly.
  it("do not exempt that cabinet: it refuses when it overlaps the selected column's span", () => {
    const cabinet = columnFrom("C", "A", 300, 800, { base: undefined });
    const world = craftedWorld({
      room: STRADDLING_U_ROOM,
      columns: [
        columnFrom("S", "A", 900, 600),
        columnFrom("P", "B", 900, 600),
        cabinet,
      ],
      keepGaps: (gap) => overTheLeftLeg(gap) && gap.alongMm !== 400,
    });

    expectRefusedWith(world, moveInCrafted(world, "S-base", "lower"), {
      code: "MOVE_COLUMNS_NOT_ALIGNED",
    });
  });

  // The cabinet stands over the leg, so the corner is behind it, not ahead. Fails if a side facing away from the
  // corner is judged a corner side because an assembly member abuts it: it would be carried over a corner it is
  // standing on, and the answer here would be `MOVE_TOWARD_CORNER`.
  it("is not carried across the corner by a cabinet that stands over them, whichever side it presses", () => {
    const cabinet = columnFrom("C", "A", 0, 800, { base: undefined });
    const world = craftedWorld({
      room: STRADDLING_U_ROOM,
      columns: [
        columnFrom("S", "A", 900, 600),
        columnFrom("P", "B", 900, 800),
        cabinet,
      ],
      keepGaps: (gap) => overTheLeftLeg(gap) && gap.alongMm !== 400,
    });

    expectRefusedWith(world, moveInCrafted(world, "C-wall", "higher"), {
      code: "MOVE_COLUMNS_NOT_ALIGNED",
    });
    expectRefusedWith(world, moveInCrafted(world, "C-wall", "lower"), {
      code: "MOVE_NO_NEIGHBOUR",
    });
  });
});

describe("a column standing over the corner leg never jumps", () => {
  const wallOnly = { base: undefined } as const;

  /** A U whose left leg stands 0..900 on wall A, a wall-row column cleared so that it leaves a member-less column
   *  behind, and nothing else the generator wrote over the leg. */
  const withAGapOverTheLeg = (columns: {
    readonly selected: FixtureColumn;
    readonly gap: FixtureColumn;
    readonly others: readonly FixtureColumn[];
  }) =>
    clearing(
      craftedWorld({
        room: STRADDLING_U_ROOM,
        columns: [columns.selected, columns.gap, ...columns.others],
      }),
      memberIdsOf(columns.gap),
    );
  const gapAtTheCorner = columnFrom("G", "A", 0, 600, wallOnly);
  const partner = columnFrom("P", "B", 900, 300, wallOnly);

  // Fails if: step 2a and the selected wall's third-column check are both deleted. The partner is wall-only, so once
  // moved to 600..900 it stands where the selection stood and no check after the write refuses it: the jump would be
  // accepted. With step 2a alone deleted the third-column check still refuses, because the leg overlaps the selection.
  it("is refused as not aligned: a wall-only 300 at 600..900 over the leg, the wall-row gap at 0..600 and an equal partner", () => {
    const world = withAGapOverTheLeg({
      selected: columnFrom("S", "A", 600, 300, wallOnly),
      gap: gapAtTheCorner,
      others: [partner],
    });
    const { result, judgement } = askedOf(world, "S-wall", "lower");

    expect(judgement).toMatchObject({
      kind: "over-the-corner",
      corner: "left",
    });
    expectRefusedWith(world, result, { code: "MOVE_COLUMNS_NOT_ALIGNED" });
  });

  // The control: the same column standing past the leg, beside the same gap and the same partner, is a clear pair, so
  // the refusal above is the overlap and nothing else of the world. Fails if: the world refuses for another reason.
  it("is a clear pair when the same column stands past the leg instead", () => {
    const world = withAGapOverTheLeg({
      selected: columnFrom("S", "A", 900, 300, wallOnly),
      gap: gapAtTheCorner,
      others: [partner],
    });
    const { result, judgement } = askedOf(world, "S-wall", "lower");

    expect(judgement.kind).toBe("clear");
    expectClearPair(result);
  });

  // Fails if: step 2a is asked after the width, so the customer reads a sentence about a width no resize can fix.
  it("is refused as not aligned whatever the partner's width", () => {
    const world = withAGapOverTheLeg({
      selected: columnFrom("S", "A", 600, 300, wallOnly),
      gap: gapAtTheCorner,
      others: [columnFrom("P", "B", 900, 400, wallOnly)],
    });

    expectRefusedWith(world, moveInCrafted(world, "S-wall", "lower"), {
      code: "MOVE_COLUMNS_NOT_ALIGNED",
    });
  });

  // Fails if: step 2a is asked after the partner is looked for.
  it("is refused as not aligned when nothing stands past the corner", () => {
    const world = withAGapOverTheLeg({
      selected: columnFrom("S", "A", 600, 300, wallOnly),
      gap: gapAtTheCorner,
      others: [],
    });

    expectRefusedWith(world, moveInCrafted(world, "S-wall", "lower"), {
      code: "MOVE_COLUMNS_NOT_ALIGNED",
    });
  });

  // A gap that overlaps the selected base column and the leg: the selection is over the corner through the gap, which
  // is assembly because it overlaps the leg. Fails if: step 2a, the third-column checks and the check after the write
  // against an opening left over a body are all deleted. Any one of them still refuses it, and the partner's width
  // equals the selection's, so whether the gap is assembly or a third column does not change the answer here.
  it("is refused as not aligned when a member-less column overlaps both the selected base and the leg", () => {
    const world = withAGapOverTheLeg({
      selected: columnFrom("S", "A", 900, 600, { wall: undefined }),
      gap: columnFrom("G", "A", 400, 600, wallOnly),
      others: [columnFrom("P", "B", 900, 600)],
    });
    const { result, judgement } = askedOf(world, "S-base", "lower");

    expect(judgement).toMatchObject({ kind: "over-the-corner" });
    expectRefusedWith(world, result, { code: "MOVE_COLUMNS_NOT_ALIGNED" });
  });

  // A touch is not an overlap. Fails if: a member-less column that only touches the selection is counted against it.
  it("is not refused when the member-less column only touches the selected base", () => {
    const world = withAGapOverTheLeg({
      selected: columnFrom("S", "A", 900, 600, { wall: undefined }),
      gap: columnFrom("G", "A", 300, 600, wallOnly),
      others: [columnFrom("P", "B", 900, 600)],
    });
    const { result, judgement } = askedOf(world, "S-base", "lower");

    expect(judgement.kind).toBe("clear");
    expectClearPair(result);
  });

  // The generated room's own column beside a gap that only touches it (ADR 0195 AC-J1's witness), unchanged by the
  // alignment rule above: it is judged on its partner. Fails if: touching counts as overlapping.
  it.each([
    { id: "n9", towards: "higher", widthMm: 426, partnerWidthMm: 600 },
    { id: "n4", towards: "lower", widthMm: 600, partnerWidthMm: 426 },
  ] as const)(
    "judges $id of the odd U on its partner, whose gap only touches it",
    ({ id, towards, widthMm, partnerWidthMm }) => {
      const world = generatedWorld(STRADDLING_U_ROOM, 600);

      expectRefusedWith(world, moveInCrafted(world, id, towards), {
        code: "MOVE_ACROSS_CORNER_WIDTH_DIFFERS",
        params: { widthMm, partnerWidthMm, isPartnerEmpty: false },
      });
    },
  );
});

describe("an equal pair either side of a wall cabinet that stands over a U's right leg", () => {
  const withTheCabinet = equalPairBesideACabinetOverTheRightLeg;

  // Fails if: the ranking stops at the cabinet instead of skipping it (ADR 0195 ruling 5). At 1 mm the leg stands one
  // millimetre past S, so the cabinet is the nearest column and S is not a corner side: it is answered as an ordinary
  // swap, which is never `MOVE_TOWARD_CORNER`. At 0 mm the leg ties with the cabinet and the assembly wins.
  it.each([1, 0])(
    "reads both corner sides as a clear pair with %i mm between the base and the leg",
    (separationMm) => {
      const world = withTheCabinet(separationMm);
      const fromS = askedOf(world, "S-base", "higher");
      const fromP = askedOf(world, "P-base", "lower");

      expect(fromS.judgement.kind).toBe("clear");
      expect(fromP.judgement.kind).toBe("clear");
      if (fromS.judgement.kind === "clear") {
        expect(fromS.judgement.pair.partner.ids).toEqual(
          memberIdsOf(columnFrom("P", "C", 900, 600)),
        );
      }
      if (fromP.judgement.kind === "clear") {
        expect(fromP.judgement.pair.partner.ids).toEqual(
          memberIdsOf(columnEndingAt("S", "A", 0, 600)),
        );
      }
      expectClearPair(fromS.result);
      expectClearPair(fromP.result);
    },
  );

  // Fails if: the cabinet, itself the selection, is carried across the corner it stands over.
  it("never carries the cabinet itself, which stands over the leg", () => {
    const world = withTheCabinet(1);

    expectRefusedWith(world, moveInCrafted(world, "C-wall", "higher"), {
      code: "MOVE_COLUMNS_NOT_ALIGNED",
    });
  });
});

describe("every corner of a U, from both walls", () => {
  const corners: readonly {
    readonly corner: OracleCorner;
    readonly wallOfPartner: DesignWall;
  }[] = [
    { corner: "left", wallOfPartner: "B" },
    { corner: "right", wallOfPartner: "C" },
  ];

  for (const depthMm of DEPTHS) {
    for (const { corner, wallOfPartner } of corners) {
      // Fails if: either corner of a U, or either wall of a corner, is not found, or two walls' ends are swapped.
      it(`judges the ${corner} corner as a corner side from wall A and from wall ${wallOfPartner} at depth ${String(depthMm)}`, () => {
        const onA =
          corner === "left"
            ? columnFrom("S", "A", 900, 600)
            : columnEndingAt("S", "A", 2700, 600);
        const onTheOtherWall = columnFrom(
          "P",
          wallOfPartner,
          farEdgeMm(wallOfPartner, depthMm),
          650,
        );
        const world = craftedWorld({
          room: CRAFTED_U_ROOM,
          depthMm,
          columns: [onA, onTheOtherWall],
        });

        const fromA = moveInCrafted(
          world,
          "S-base",
          sideTowardCorner("A", corner),
        );
        const fromTheOther = moveInCrafted(
          world,
          "P-base",
          sideTowardCorner(wallOfPartner, corner),
        );

        expectRefusedWith(world, fromA, {
          code: "MOVE_ACROSS_CORNER_WIDTH_DIFFERS",
          params: { widthMm: 600, partnerWidthMm: 650 },
        });
        expectRefusedWith(world, fromTheOther, {
          code: "MOVE_ACROSS_CORNER_WIDTH_DIFFERS",
          params: { widthMm: 650, partnerWidthMm: 600 },
        });
      });
    }
  }

  // Fails if: the corner side is decided by the wall's letter alone, so wall A's higher side is never a corner.
  it("does not judge the side away from either corner as a corner side", () => {
    const world = craftedWorld({
      room: CRAFTED_U_ROOM,
      columns: [
        columnFrom("S", "A", 900, 600),
        columnFrom("T", "A", 1500, 600),
        columnFrom("P", "B", 900, 650),
        columnFrom("Q", "C", 900, 650),
      ],
    });

    for (const [id, towards] of [
      ["S-base", "higher"],
      ["T-base", "lower"],
      ["P-base", "higher"],
      ["Q-base", "higher"],
    ] as const) {
      const code = askedOf(world, id, towards).result;
      expect(
        !code.ok &&
          ["MOVE_ACROSS_CORNER_WIDTH_DIFFERS", "MOVE_TOWARD_CORNER"].includes(
            code.reason.code,
          ),
        `${id} ${towards}`,
      ).toBe(false);
    }
  });
});

describe("space no column records beside a corner", () => {
  const sinkBesideTheRightLeg = (separationMm: number) =>
    craftedWorld({
      room: ODD_U_ROOM,
      columns: [
        columnEndingAt("S", "A", 2751 - separationMm, 650),
        columnFrom("P", "C", 900, 650),
      ],
    });

  // Fails if: the corner is found only by strict abutment, which refuses `MOVE_NO_NEIGHBOUR` here today.
  for (const separationMm of [1, 150, 300]) {
    it(`is ignored: ${String(separationMm)} mm between the sink and the X-leg still makes a corner side`, () => {
      const world = sinkBesideTheRightLeg(separationMm);
      const { result, judgement } = askedOf(world, "S-base", "higher");

      expect(judgement.kind).toBe("clear");
      expectClearPair(result);
    });
  }

  it("is ignored in the generated 3651 mm U: the sink is judged against the column on wall C", () => {
    const world = generatedWorld(ODD_U_ROOM, 600);
    const { result, judgement } = askedOf(world, "n1", "higher");

    expect(judgement.kind).toBe("width-differs");
    expectRefusedWith(world, result, {
      code: "MOVE_ACROSS_CORNER_WIDTH_DIFFERS",
      params: { widthMm: 650, partnerWidthMm: 600, isPartnerEmpty: false },
    });
  });

  it("is ignored through the straddling gap in the generated 2827 mm U: the base is judged on width, not alignment", () => {
    const world = generatedWorld(STRADDLING_U_ROOM, 600);
    const { result, judgement } = askedOf(world, "n9", "higher");

    expect(judgement.kind).toBe("width-differs");
    expectRefusedWith(world, result, {
      code: "MOVE_ACROSS_CORNER_WIDTH_DIFFERS",
      params: { widthMm: 426, partnerWidthMm: 600, isPartnerEmpty: false },
    });
  });

  it("judges the 2827 mm U's left corner as the clear pair the owner's case is", () => {
    const world = generatedWorld(STRADDLING_U_ROOM, 600);
    const { result, judgement } = askedOf(world, "n1", "lower");

    expect(judgement.kind).toBe("clear");
    expectClearPair(result);
  });
});

describe("a hood over a hob beside the corner", () => {
  const hobWithAHood = (hoodWidthMm: number) =>
    craftedWorld({
      room: CRAFTED_L_ROOM,
      columns: [columnFrom("H", "A", 900, 600), columnFrom("P", "B", 900, 650)],
      extra: [hoodPlacement("H-hood", 1200, hoodWidthMm)],
    });

  // Fails if: the hood's overhang measures the column, or the hood is judged by its own width when selected.
  it.each([600, 800])(
    "is measured by its hob, not by a %d mm hood, whichever of the two is selected",
    (hoodWidthMm) => {
      const world = hobWithAHood(hoodWidthMm);

      for (const id of ["H-base", "H-hood"]) {
        expectRefusedWith(world, moveInCrafted(world, id, "lower"), {
          code: "MOVE_ACROSS_CORNER_WIDTH_DIFFERS",
          params: { widthMm: 600, partnerWidthMm: 650 },
        });
      }
    },
  );

  it("does not make an 800 mm hood the width of its 600 mm hob when the partner is 800 mm wide", () => {
    const world = craftedWorld({
      room: CRAFTED_L_ROOM,
      columns: [columnFrom("H", "A", 900, 600), columnFrom("P", "B", 900, 800)],
      extra: [hoodPlacement("H-hood", 1200, 800)],
    });

    expectRefusedWith(world, moveInCrafted(world, "H-base", "lower"), {
      code: "MOVE_ACROSS_CORNER_WIDTH_DIFFERS",
      params: { widthMm: 600, partnerWidthMm: 800 },
    });
  });

  // Fails if: a column holding only a hood is measured as having no width and so never a partner.
  it("measures a partner that holds only a hood by the hood", () => {
    const world = craftedWorld({
      room: CRAFTED_L_ROOM,
      columns: [columnFrom("S", "A", 900, 600)],
      extra: [hoodPlacement("P-hood", 1225, 650, "B")],
    });

    expectRefusedWith(world, moveInCrafted(world, "S-base", "lower"), {
      code: "MOVE_ACROSS_CORNER_WIDTH_DIFFERS",
      params: { widthMm: 600, partnerWidthMm: 650 },
    });
  });
});

describe("a column whose rows stand a few millimetres apart", () => {
  // Fails if: the width is read from `Column.w` (the narrowest member) instead of the union of the members'
  // stored millimetres.
  it("is measured by the union of its members: 604 mm against a 600 mm partner differs", () => {
    const offsetRows: FixtureColumn = {
      ...columnFrom("S", "A", 900, 600),
      overrides: { wall: { alongMm: 1204 } },
    };
    const against = (partnerWidthMm: number) =>
      craftedWorld({
        room: CRAFTED_L_ROOM,
        columns: [offsetRows, columnFrom("P", "B", 900, partnerWidthMm)],
      });
    const narrower = against(600);
    const equal = against(604);

    expectRefusedWith(narrower, moveInCrafted(narrower, "S-base", "lower"), {
      code: "MOVE_ACROSS_CORNER_WIDTH_DIFFERS",
      params: { widthMm: 604, partnerWidthMm: 600 },
    });
    expectClearPair(moveInCrafted(equal, "S-base", "lower"));
  });
});

describe("a column that holds only its wall row", () => {
  // Fails if: a column with no base is not measured, or is refused as not a column.
  it("is judged on its own extent, as the selected column and as the partner", () => {
    const wallOnly = { base: undefined } as const;
    const equal = craftedWorld({
      room: CRAFTED_L_ROOM,
      columns: [
        columnFrom("S", "A", 900, 600, wallOnly),
        columnFrom("P", "B", 900, 600, wallOnly),
      ],
    });
    const differs = craftedWorld({
      room: CRAFTED_L_ROOM,
      columns: [
        columnFrom("S", "A", 900, 600, wallOnly),
        columnFrom("P", "B", 900, 650, wallOnly),
      ],
    });

    expectClearPair(moveInCrafted(equal, "S-wall", "lower"));
    expectRefusedWith(differs, moveInCrafted(differs, "S-wall", "lower"), {
      code: "MOVE_ACROSS_CORNER_WIDTH_DIFFERS",
      params: { widthMm: 600, partnerWidthMm: 650 },
    });
    expectRefusedWith(differs, moveInCrafted(differs, "P-wall", "lower"), {
      code: "MOVE_ACROSS_CORNER_WIDTH_DIFFERS",
      params: { widthMm: 650, partnerWidthMm: 600 },
    });
  });
});

describe("a left-hand and a right-hand L of the same room", () => {
  // Fails if: the verdict reads the corner direction, which is the screen's, not the domain's (ADR 0129).
  it("give the same verdict for every placement and side, at both depths", () => {
    for (const depthMm of DEPTHS) {
      const left = generatedWorld(CRAFTED_L_ROOM, depthMm);
      const right = generatedWorld(
        { ...CRAFTED_L_ROOM, cornerDirection: "right" },
        depthMm,
      );
      const verdicts = (world: MoveWorld) =>
        world.records.flatMap((record) =>
          SIDES.map((towards) => {
            const result = moveInCrafted(world, record.id, towards);
            return `${record.id} ${towards} ${result.ok ? "accepted" : result.reason.code}`;
          }),
        );

      expect(verdicts(right)).toEqual(verdicts(left));
    }
  });
});

describe("the oracle itself, so a green run is not an oracle that agrees with nothing", () => {
  it("names no code for a clear pair or an ordinary swap, and a code for a corner side with nothing past it", () => {
    const world = generatedWorld(CRAFTED_L_ROOM, 600);
    const judged = ["n1", "n2", "n6"].map((id) =>
      judgeMoveTowardCorner(world, recordOf(world, id), "lower"),
    );

    expect(judged.map((judgement) => judgement.kind)).toEqual([
      "clear",
      "not-a-corner-side",
      "clear",
    ]);
    expect(judged.map(refusalCodeOf)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect(refusalCodeOf({ kind: "no-partner", corner: "left" })).toBe(
      "MOVE_TOWARD_CORNER",
    );
  });
});

describe("the oracle on the cases the ADR's corrections added, so it is not a mirror of the command", () => {
  const judged = (world: MoveWorld, id: string, towards: MoveSide) =>
    judgeMoveTowardCorner(world, recordOf(world, id), towards);

  it("reads a column over the corner as refused as not aligned, toward the corner and not away from it", () => {
    const world = seededLWithAColumnOverTheLeg();

    expect(judged(world, "p10", "lower")).toMatchObject({
      kind: "over-the-corner",
    });
    expect(judged(world, "p16", "lower")).toMatchObject({
      kind: "over-the-corner",
    });
    expect(judged(world, "p10", "higher").kind).toBe("not-a-corner-side");
    expect(refusalCodeOf(judged(world, "p10", "lower"))).toBe(
      "MOVE_COLUMNS_NOT_ALIGNED",
    );
  });

  it.each([
    { wallAMm: 2827, nWidthMm: 426 },
    { wallAMm: 2828, nWidthMm: 428 },
  ])(
    "skips a cabinet over the right leg when ranking, at wall A of $wallAMm: both walls find each other",
    ({ wallAMm, nWidthMm }) => {
      const world = uWithACabinetOverTheRightLeg(wallAMm);
      const fromA = judged(world, "n9", "higher");
      const fromC = judged(world, "n4", "lower");

      expect(fromA).toMatchObject({
        kind: "width-differs",
        widthMm: nWidthMm,
        partnerWidthMm: 600,
      });
      expect(fromC).toMatchObject({
        kind: "width-differs",
        widthMm: 600,
        partnerWidthMm: nWidthMm,
      });
    },
  );

  it("names the code of a partner off the millimetre grid, and the figure that is off it", () => {
    const { width, centre, both } = offGridPartnerWorlds();
    const fromS = (world: MoveWorld) => judged(world, "S-base", "lower");

    expect(fromS(width.world)).toMatchObject({
      kind: "non-integer",
      field: "widthMm",
      valueMm: 600.5,
    });
    expect(fromS(centre.world)).toMatchObject({
      kind: "non-integer",
      field: "centreMm",
      valueMm: 1200.5,
    });
    expect(fromS(both.world)).toMatchObject({
      field: "widthMm",
    });
    expect(refusalCodeOf(fromS(width.world))).toBe("NON_INTEGER_MILLIMETRES");
  });

  it("holds a figure within a thousandth of a millimetre of the grid to be on it", () => {
    const { width } = offGridPartnerWorlds();
    const nearlyWhole = (width.world.design.emptyColumns ?? []).map((gap) =>
      gap.wall === "B" ? { ...gap, alongMm: 1200, widthMm: 600.0004 } : gap,
    );
    const world = loadedWorld(
      { ...width.world.design, emptyColumns: nearlyWhole },
      width.world.catalog,
    );

    expect(judged(world, "S-base", "lower").kind).not.toBe("non-integer");
  });
});

// Kept to show the command is the only thing under test: it is called with the same document twice and answers
// the same, so no verdict above can depend on call order.
describe("a verdict reads nothing but the document", () => {
  it("answers the same for the same document twice, so no clock or randomness decides it", () => {
    const world = generatedWorld(STRADDLING_U_ROOM, 600);
    const ask = () =>
      moveColumn({
        design: world.design,
        catalog: world.catalog,
        columns: world.recordedColumns,
        target: { kind: "placement", id: "n9" },
        towards: "higher",
        occurredAt: "2026-12-08T10:00:00.000Z",
      });

    expect(ask()).toEqual(ask());
  });
});
