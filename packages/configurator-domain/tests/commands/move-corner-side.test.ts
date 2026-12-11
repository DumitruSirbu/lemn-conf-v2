// ADR 0196 decisions 1 to 6 and 12: a move toward a corner is judged as a jump. Which side is a corner side, which
// column is the partner, and which refusal answers first. A side that passes every refusal is accepted and stands the
// column on the other wall; what the written jump leaves behind is pinned in `move-across-corner.*.test.ts`.
//
// Rooms are the generated ones the decision names (L 3600 x 2400, the two odd-width U rooms) and the same rooms with
// one column resized or added in the document, so each witness reads as the geometry it states.
import { describe, expect, it } from "vitest";

import type { RejectionDetail } from "../../src/commands/rejection.js";
import { cornerEndOf } from "../../src/commands/corner-assembly.js";
import type { Design, DesignPlacement, DesignWall } from "../../src/design.js";
import { KITCHEN_L_DESIGN } from "../../src/fixtures/kitchen-l-design.js";
import {
  withFrozenMap,
  type Column,
  type PlacementRecord,
} from "../../src/void-engine.js";
import { SLIVER_OVER_THE_BASE_RETURN_AT_700 } from "../support/corner-jump-worlds.js";
import { clearing } from "../support/move-fixtures.js";
import { classifyMove } from "../support/move-oracle.js";
import { moveOf } from "../support/move-properties.js";
import { expectAnOrdinarySwap } from "../support/ordinary-swap.js";
import { moveInWorld } from "../support/move-room-worlds.js";
import {
  generatedWorld,
  loadedWorld,
  type MoveWorld,
} from "../support/move-world.js";

const L_ROOM = {
  shape: "L",
  widthMm: 3600,
  depthMm: 2400,
  heightMm: 2600,
} as const;

const RIGHT_HAND_L_ROOM = { ...L_ROOM, cornerDirection: "right" } as const;

/** Wall A 3651, wall B 2653, wall C 2777: the right X-leg stands 1 mm off the sink on wall A. */
const ODD_U_ROOM = {
  shape: "U",
  widthMm: 3651,
  depthMm: 2653,
  wallCMm: 2777,
  heightMm: 2600,
} as const;

/** Wall A 2827: a member-less wall-row gap stands over the right X-leg. */
const STRADDLED_U_ROOM = {
  shape: "U",
  widthMm: 2827,
  depthMm: 3540,
  wallCMm: 3653,
  heightMm: 2600,
} as const;

const NO_PARTNER_ROOM = {
  shape: "L",
  widthMm: 3000,
  depthMm: 1000,
  heightMm: 2600,
} as const;

function refusalOf(
  world: MoveWorld,
  placementId: string,
  towards: "lower" | "higher",
): RejectionDetail {
  const result = moveOf(world, placementId, towards);
  if (result.ok) throw new Error(`${placementId} ${towards} was accepted`);
  expect(result.design, `${placementId} ${towards}`).toBe(world.design);
  return result.reason;
}

/** The wall `placementId` stands on after the move, which must be accepted. */
function wallAfterTheMove(
  world: MoveWorld,
  placementId: string,
  towards: "lower" | "higher",
): DesignWall | undefined {
  const result = moveOf(world, placementId, towards);
  if (!result.ok) {
    throw new Error(
      `${placementId} ${towards} was refused: ${result.reason.code}`,
    );
  }
  return result.design.placements.find(({ id }) => id === placementId)?.wall;
}

function recordOf(world: MoveWorld, placementId: string): PlacementRecord {
  const record = world.records.find(({ id }) => id === placementId);
  if (!record) throw new Error(`no record ${placementId}`);
  return record;
}

/** The column's members, each re-centred so the column keeps its lower edge and takes `widthMm`. */
function resizedColumn(
  world: MoveWorld,
  key: string,
  widthMm: number,
): MoveWorld {
  const members = world.records.filter(({ col }) => col === key);
  const [first] = members;
  if (!first) throw new Error(`no column ${key}`);
  const placements = world.design.placements.map((placement) => {
    if (!members.some(({ id }) => id === placement.id)) return placement;
    const lowerEdgeMm = placement.alongMm - placement.body.widthMm / 2;
    return {
      ...placement,
      alongMm: lowerEdgeMm + widthMm / 2,
      body: { ...placement.body, widthMm },
    };
  });
  return withPlacements(world, placements, { dropsStoredExtents: true });
}

/** A document hand-edited here no longer matches the frozen extents the generator stored for the columns it
 *  changed, so those are dropped and derived from the members again. */
function withPlacements(
  world: MoveWorld,
  placements: readonly DesignPlacement[],
  options: { readonly dropsStoredExtents?: boolean } = {},
): MoveWorld {
  const { columnExtents: stored, ...rest } = world.design;
  const design: Design = {
    ...rest,
    placements: [...placements],
    ...(options.dropsStoredExtents || stored === undefined
      ? {}
      : { columnExtents: stored }),
  };
  return loadedWorld(design, world.catalog);
}

/** The member-less columns the document stores, replaced by `edit`'s answer. */
function withEmptyColumns(
  world: MoveWorld,
  edit: (gaps: NonNullable<Design["emptyColumns"]>) => Design["emptyColumns"],
): MoveWorld {
  const design = withFrozenMap(world.design, {
    emptyColumns: edit(world.design.emptyColumns ?? []),
    columnExtents: world.design.columnExtents ?? [],
  });
  return loadedWorld(design, world.catalog);
}

function withoutMembers(world: MoveWorld, ids: readonly string[]): MoveWorld {
  return withPlacements(
    world,
    world.design.placements.filter(({ id }) => !ids.includes(id)),
    { dropsStoredExtents: true },
  );
}

function aCabinet(
  id: string,
  placement: Pick<DesignPlacement, "wall" | "alongMm" | "y0Mm"> & {
    readonly widthMm: number;
    readonly buildId: string;
    readonly heightMm: number;
  },
): DesignPlacement {
  const { widthMm, buildId, heightMm, ...position } = placement;
  return { id, ...position, body: { buildId, widthMm, heightMm } };
}

function withAdded(
  world: MoveWorld,
  added: readonly DesignPlacement[],
): MoveWorld {
  return withPlacements(world, [...world.design.placements, ...added]);
}

describe("the end of a wall a corner stands at (ADR 0196 decision 4)", () => {
  it.each([
    ["A", "left", "lower"],
    ["A", "right", "higher"],
    ["B", "left", "lower"],
    ["C", "right", "lower"],
  ] as const)("wall %s, %s corner: the %s end", (wall, corner, end) => {
    expect(cornerEndOf(wall, corner)).toBe(end);
  });
});

describe("which sides are corner sides (ADR 0196 decisions 2 and 3)", () => {
  it("treats the sink beside an L's corner as a corner side from both walls, in either hand", () => {
    for (const room of [L_ROOM, RIGHT_HAND_L_ROOM]) {
      const world = generatedWorld(room, 600);
      expect(recordOf(world, "n1").wall).toBe("A");
      expect(recordOf(world, "n6").wall).toBe("B");

      for (const id of ["n1", "n6"]) {
        const kind = classifyMove(world, recordOf(world, id), "lower").kind;
        expect(kind, `${id} in ${JSON.stringify(room)}`).toBe("jump");
        const otherWall = recordOf(world, id).wall === "A" ? "B" : "A";
        expect(wallAfterTheMove(world, id, "lower"), id).toBe(otherWall);
      }
    }
  });

  it("does not treat the side facing away from the corner as one", () => {
    const world = generatedWorld(L_ROOM, 600);

    expectAnOrdinarySwap(world, "n1", "higher");
  });

  it("treats the sink across 1 mm of unrecorded space from a U's right X-leg as beside it", () => {
    const world = generatedWorld(ODD_U_ROOM, 600);
    const sink = recordOf(world, "n1");

    expect(sink.wall).toBe("A");
    expect(sink.frame.x * 1000 + sink.frame.w * 500).toBeCloseTo(2750, 6);

    const refusal = refusalOf(world, "n1", "higher");

    expect(refusal.code).toBe("MOVE_ACROSS_CORNER_WIDTH_DIFFERS");
    expect(refusal.params).toMatchObject({
      widthMm: 650,
      partnerWidthMm: 600,
      isPartnerEmpty: false,
    });
  });

  it("treats a base beside a U's member-less wall-row gap over the right X-leg as beside the corner", () => {
    for (const depthMm of [600, 700]) {
      const world = generatedWorld(STRADDLED_U_ROOM, depthMm);

      const refusal = refusalOf(world, "n9", "higher");

      expect(refusal.code, `at ${String(depthMm)}`).toBe(
        "MOVE_ACROSS_CORNER_WIDTH_DIFFERS",
      );
    }
  });

  it("does not take an occupied column over the corner into the assembly: it is a third column", () => {
    const world = withAdded(generatedWorld(L_ROOM, 600), [
      aCabinet("over-the-leg", {
        wall: "A",
        alongMm: 1000,
        y0Mm: 1500,
        widthMm: 400,
        buildId: "open-shelf-600",
        heightMm: 700,
      }),
    ]);

    const refusal = refusalOf(world, "n1", "lower");

    expect(refusal.code).toBe("MOVE_COLUMNS_NOT_ALIGNED");
  });

  it("is not a corner side when a column stands between the selected one and the corner", () => {
    const world = clearing(generatedWorld(L_ROOM, 600), ["n1", "n7", "n14"]);
    const next = world.records.find(
      (record) =>
        record.wall === "A" && !record.corner && record.band === "base",
    );
    if (!next) throw new Error("no base after the cleared column");

    expectAnOrdinarySwap(world, next.id, "lower");
  });
});

describe("the partner stands past the corner on its other wall (ADR 0196 decision 4)", () => {
  it("refuses MOVE_TOWARD_CORNER when no column stands past the corner", () => {
    const world = generatedWorld(NO_PARTNER_ROOM, 600);

    const refusal = refusalOf(world, "n0", "lower");

    expect(refusal.code).toBe("MOVE_TOWARD_CORNER");
    expect(classifyMove(world, recordOf(world, "n0"), "lower").kind).toBe(
      "toward-corner",
    );
  });

  it("takes an empty space of the same width as a partner: no width refusal", () => {
    const world = clearing(generatedWorld(L_ROOM, 600), ["n6", "n11", "n18"]);

    expect(wallAfterTheMove(world, "n1", "lower")).toBe("B");
    expect(classifyMove(world, recordOf(world, "n1"), "lower").kind).toBe(
      "jump",
    );
  });
});

describe("the partner at depth 700 (ADR 0196 decision 4)", () => {
  it("is the column that starts at 1000 on wall B, past the base return's far edge and not the wall row's 970", () => {
    const base = generatedWorld(L_ROOM, 700);
    const dishwasher = recordOf(base, "n6");
    const lowerEdgeMm = (dishwasher.frame.z - dishwasher.frame.w / 2) * 1000;
    expect(lowerEdgeMm).toBeCloseTo(1000, 6);

    const world = resizedColumn(base, dishwasher.col, 650);

    expect(refusalOf(world, "n1", "lower").params).toMatchObject({
      widthMm: 600,
      partnerWidthMm: 650,
      isPartnerEmpty: false,
    });

    // An occupied column at 980..1000 stands over the base return and past the wall row's 970: it is the partner if
    // the assembly's far edge is read from the wall row, and the width sentence would then name its 20.
    const withAColumnOverTheBaseReturn = withAdded(world, [
      SLIVER_OVER_THE_BASE_RETURN_AT_700,
    ]);
    expect(
      refusalOf(withAColumnOverTheBaseReturn, "n1", "lower").params,
    ).toMatchObject({
      widthMm: 600,
      partnerWidthMm: 650,
      isPartnerEmpty: false,
    });
  });
});

describe("the same width, to the millimetre (ADR 0196 decision 5)", () => {
  const PARTNER_COLUMN = "B|1.20";

  it.each([-50, -2, -1, 1, 2, 50])(
    "refuses a partner %i mm from the selected column's width, and changes nothing",
    (differenceMm) => {
      const base = generatedWorld(L_ROOM, 600);
      const world = resizedColumn(base, PARTNER_COLUMN, 600 + differenceMm);

      const refusal = refusalOf(world, "n1", "lower");

      expect(refusal).toEqual({
        code: "MOVE_ACROSS_CORNER_WIDTH_DIFFERS",
        params: {
          label: expect.anything() as unknown,
          widthMm: 600,
          partnerWidthMm: 600 + differenceMm,
          isPartnerEmpty: false,
        },
      });
    },
  );

  it("refuses a merged space of 1400, wall B's 900 to 2300 once its first two columns are cleared, against a 600 column, and says the partner is empty", () => {
    const world = clearing(generatedWorld(L_ROOM, 600), [
      ...["n6", "n11", "n18"],
      ...nextColumnOnWallB(generatedWorld(L_ROOM, 600)),
    ]);

    const refusal = refusalOf(world, "n1", "lower");

    expect(refusal.code).toBe("MOVE_ACROSS_CORNER_WIDTH_DIFFERS");
    expect(refusal.params).toMatchObject({
      widthMm: 600,
      partnerWidthMm: 1400,
      isPartnerEmpty: true,
    });
  });

  it("measures a column by its non-hood members: a wider hood is no width difference, and meets the receiving wall's corner piece instead", () => {
    const base = generatedWorld(L_ROOM, 600);
    const hob = base.records.find(
      (record) =>
        record.wall === "B" && record.band === "base" && !record.corner,
    );
    if (!hob) throw new Error("no base on wall B");
    const world = withAdded(base, [
      aCabinet("wide-hood", {
        wall: "B",
        alongMm: 1200,
        y0Mm: 1500,
        widthMm: 900,
        buildId: "hood",
        heightMm: 700,
      }),
    ]);

    expect(refusalOf(world, "n1", "lower").code).toBe("MOVE_HOOD_OVERLAPS");
  });
});

describe("alignment on both walls (ADR 0196 decision 6)", () => {
  /** Wall B's first column is a base 800 wide under two 400 uppers, and the sink column is 800 as well. */
  function aPartnerUnderTwoNarrowerUppers(): MoveWorld {
    const base = resizedColumn(
      resizedColumn(generatedWorld(L_ROOM, 600), "B|1.20", 800),
      "A|1.20",
      800,
    );
    const upperIds = base.records
      .filter((record) => record.col === "B|1.30" && record.band !== "base")
      .map(({ id }) => id);
    return withAdded(withoutMembers(base, upperIds), [
      aCabinet("upper-low", {
        wall: "B",
        alongMm: 1100,
        y0Mm: 1500,
        widthMm: 400,
        buildId: "open-shelf-600",
        heightMm: 700,
      }),
      aCabinet("upper-high", {
        wall: "B",
        alongMm: 1500,
        y0Mm: 1500,
        widthMm: 400,
        buildId: "open-shelf-600",
        heightMm: 700,
      }),
    ]);
  }

  it("refuses a partner that stands over two narrower columns, on the partner's wall", () => {
    const world = aPartnerUnderTwoNarrowerUppers();

    expect(refusalOf(world, "n1", "lower").code).toBe(
      "MOVE_COLUMNS_NOT_ALIGNED",
    );
  });

  it("refuses an occupied column overlapping the partner's span, over the corner leg", () => {
    const world = withAdded(generatedWorld(L_ROOM, 600), [
      aCabinet("over-the-corner-leg", {
        wall: "B",
        alongMm: 1000,
        y0Mm: 1500,
        widthMm: 400,
        buildId: "open-shelf-600",
        heightMm: 700,
      }),
    ]);

    expect(refusalOf(world, "n1", "lower").code).toBe(
      "MOVE_COLUMNS_NOT_ALIGNED",
    );
  });

  it("refuses an occupied column overlapping the selected column's span, on its own wall", () => {
    const world = withAdded(generatedWorld(L_ROOM, 600), [
      aCabinet("over-the-sink", {
        wall: "A",
        alongMm: 1000,
        y0Mm: 1500,
        widthMm: 400,
        buildId: "open-shelf-600",
        heightMm: 700,
      }),
    ]);

    expect(refusalOf(world, "n1", "lower").code).toBe(
      "MOVE_COLUMNS_NOT_ALIGNED",
    );
  });

  it("refuses the same column over the sink as the partner's, when the move starts on wall B", () => {
    const world = withAdded(generatedWorld(L_ROOM, 600), [
      aCabinet("over-the-sink", {
        wall: "A",
        alongMm: 1000,
        y0Mm: 1500,
        widthMm: 400,
        buildId: "open-shelf-600",
        heightMm: 700,
      }),
    ]);

    expect(refusalOf(world, "n6", "lower").code).toBe(
      "MOVE_COLUMNS_NOT_ALIGNED",
    );
  });

  it("does not refuse the member-less wall-row gaps over a U's corner: they are the assembly", () => {
    const world = generatedWorld(STRADDLED_U_ROOM, 600);

    expect(wallAfterTheMove(world, "n1", "lower")).toBe("B");
    expect(classifyMove(world, recordOf(world, "n1"), "lower").kind).toBe(
      "jump",
    );

    // As the assembly, a gap reaching past the leg's edge moves the far edge the partner is found from: the gap
    // at 800..1100 stands over the sink at 900, which is then never a partner, so the column past the whole of the
    // assembly is the 426 mm one. A gap that was a third column would leave the sink the partner and refuse the
    // pair as not aligned.
    const widened = withEmptyColumns(world, (gaps) =>
      gaps.map((gap) =>
        gap.wall === "A" && gap.alongMm === 850
          ? { ...gap, alongMm: 950, widthMm: 300 }
          : gap,
      ),
    );
    expect(refusalOf(widened, "n6", "lower").params).toMatchObject({
      widthMm: 600,
      partnerWidthMm: 426,
      isPartnerEmpty: false,
    });
    expect(classifyMove(widened, recordOf(widened, "n6"), "lower").kind).toBe(
      "width-differs",
    );
  });
});

describe("the refusal that answers first (ADR 0196 decision 12)", () => {
  it("names the width, not the alignment, where both refuse", () => {
    const world = withAdded(
      resizedColumn(generatedWorld(L_ROOM, 600), "B|1.20", 650),
      [
        aCabinet("over-the-sink", {
          wall: "A",
          alongMm: 1000,
          y0Mm: 1500,
          widthMm: 400,
          buildId: "open-shelf-600",
          heightMm: 700,
        }),
      ],
    );

    expect(refusalOf(world, "n1", "lower").code).toBe(
      "MOVE_ACROSS_CORNER_WIDTH_DIFFERS",
    );
  });

  it("names the missing partner, not the alignment, where both refuse", () => {
    const world = withAdded(generatedWorld(NO_PARTNER_ROOM, 600), [
      aCabinet("over-the-sink", {
        wall: "A",
        alongMm: 1000,
        y0Mm: 1500,
        widthMm: 400,
        buildId: "open-shelf-600",
        heightMm: 700,
      }),
    ]);

    expect(refusalOf(world, "n0", "lower").code).toBe("MOVE_TOWARD_CORNER");
  });

  it("names the structural column before any partner is looked for", () => {
    const world = generatedWorld(NO_PARTNER_ROOM, 600);
    const corner = world.records.find((record) => record.corner);
    if (!corner) throw new Error("no corner body");

    for (const towards of ["lower", "higher"] as const) {
      expect(refusalOf(world, corner.id, towards).code).toBe(
        "MOVE_CORNER_IS_STRUCTURAL",
      );
    }
  });
});

describe("a column standing over the corner never jumps (ADR 0196 decision 6a)", () => {
  /** The seeded L with the wall-row strip beside `p10` and `p16` emptied, as the store empties it. */
  function seededLWithTheStripCleared(): MoveWorld {
    return clearing(loadedWorld(KITCHEN_L_DESIGN), ["p8", "p15"]);
  }

  it.each(["p10", "p16"])(
    "refuses %s, a wall-only column at 600..900 over the X-leg, both ways, and not for its width",
    (id) => {
      const world = seededLWithTheStripCleared();

      for (const towards of ["lower", "higher"] as const) {
        expect(refusalOf(world, id, towards).code, `${id} ${towards}`).toBe(
          "MOVE_COLUMNS_NOT_ALIGNED",
        );
      }
    },
  );
});

describe("a gap partner is read to the whole millimetre or refused (ADR 0196 decision 5)", () => {
  /** The sink's partner on wall B with its base, wall and top deleted, and its frozen extent then edited. */
  function worldWithEditedGap(edit: (gap: Column) => Column): {
    world: MoveWorld;
    columns: ReadonlyMap<string, Column>;
  } {
    const world = clearing(generatedWorld(L_ROOM, 600), ["n6", "n11", "n18"]);
    const columns = new Map(world.recordedColumns);
    const gap = columns.get("B|1.20");
    if (!gap) throw new Error("the cleared column left no gap");
    columns.set("B|1.20", edit(gap));
    return { world, columns };
  }

  function refusalWith(columns: ReadonlyMap<string, Column>, world: MoveWorld) {
    const result = moveInWorld(world, "n1", "lower", { columns });
    if (result.ok) throw new Error("the jump was accepted");
    expect(result.design).toBe(world.design);
    return result.reason;
  }

  it("refuses a gap whose width is off the grid as NON_INTEGER_MILLIMETRES, not as a width difference", () => {
    // 3 micrometres wider, its lower edge kept: more than the 1 micrometre a figure may sit off a whole millimetre.
    const { world, columns } = worldWithEditedGap((gap) => ({
      ...gap,
      w: 0.600003,
      z: gap.z + 0.0000015,
    }));

    const refusal = refusalWith(columns, world);

    expect(refusal.code).toBe("NON_INTEGER_MILLIMETRES");
    expect(refusal.params).toMatchObject({ field: "widthMm" });
    expect((refusal.params as { valueMm: number }).valueMm).toBeCloseTo(
      600.003,
      6,
    );
  });

  it("refuses a gap of whole width whose centre is off the grid as NON_INTEGER_MILLIMETRES", () => {
    const { world, columns } = worldWithEditedGap((gap) => ({
      ...gap,
      z: gap.z + 0.0004,
    }));

    const refusal = refusalWith(columns, world);

    expect(refusal.code).toBe("NON_INTEGER_MILLIMETRES");
    expect(refusal.params).toMatchObject({ field: "centreMm" });
    expect((refusal.params as { valueMm: number }).valueMm).toBeCloseTo(
      1200.4,
      6,
    );
  });
});

describe("a cabinet over a U's right X-leg is skipped when the nearest column is ranked (ADR 0196 decision 3)", () => {
  /** Wall A of 2827 (odd) or 2828 (even), with a wall cabinet in the 800 mm member-less column over the X-leg. */
  function uWithACabinetOverTheLeg(wallAMm: number): MoveWorld {
    const world = generatedWorld(
      { ...STRADDLED_U_ROOM, widthMm: wallAMm },
      600,
    );
    const gap = world.design.emptyColumns?.find(
      (entry) =>
        entry.wall === "A" &&
        entry.widthMm === 800 &&
        entry.alongMm > wallAMm / 2,
    );
    if (!gap) throw new Error("no member-less column over the right X-leg");
    return withAdded(world, [
      aCabinet("over-the-x-leg", {
        wall: "A",
        alongMm: gap.alongMm,
        y0Mm: 1500,
        widthMm: 800,
        buildId: "wall-cabinet",
        heightMm: 700,
      }),
    ]);
  }

  it.each([
    [2827, 426],
    [2828, 428],
  ])(
    "wall A of %i: the sink base and its partner on C name each other, at either parity",
    (wallAMm, baseWidthMm) => {
      const world = uWithACabinetOverTheLeg(wallAMm);

      expect(refusalOf(world, "n9", "higher")).toMatchObject({
        code: "MOVE_ACROSS_CORNER_WIDTH_DIFFERS",
        params: { widthMm: baseWidthMm, partnerWidthMm: 600 },
      });
      expect(refusalOf(world, "n4", "lower")).toMatchObject({
        code: "MOVE_ACROSS_CORNER_WIDTH_DIFFERS",
        params: { widthMm: 600, partnerWidthMm: baseWidthMm },
      });
    },
  );
});

describe("a side that is not a corner side is judged as before", () => {
  it("keeps today's refusal for a column crafted past a corner's far end, which a corner never faces", () => {
    const base = generatedWorld(ODD_U_ROOM, 600);
    const world = withAdded(base, [
      aCabinet("past-the-x-leg", {
        wall: "A",
        alongMm: 3651 + 325,
        y0Mm: 0,
        widthMm: 650,
        buildId: "base-drawer2-600",
        heightMm: 820,
      }),
    ]);

    const refusal = refusalOf(world, "past-the-x-leg", "lower");

    expect(refusal.code).toBe("MOVE_TOWARD_CORNER");
  });

  it("still refuses with no neighbour at a wall end that is no corner", () => {
    const world = generatedWorld(L_ROOM, 600);
    const lastOnA = world.records
      .filter((record) => record.wall === "A" && !record.corner)
      .sort((left, right) => right.frame.x - left.frame.x)[0];
    if (!lastOnA) throw new Error("no body on wall A");

    expect(refusalOf(world, lastOnA.id, "higher").code).toBe(
      "MOVE_NO_NEIGHBOUR",
    );
  });
});

function nextColumnOnWallB(world: MoveWorld): readonly string[] {
  const onWallB = world.records.filter(
    (record) => record.wall === ("B" satisfies DesignWall) && !record.corner,
  );
  const keys = [...new Set(onWallB.map(({ col }) => col))].sort();
  const second = keys[1];
  return onWallB.filter(({ col }) => col === second).map(({ id }) => id);
}
