// ADR 0191: a selected cabinet moves by swapping its whole column with the abutting one. These are the
// witnesses M15 §9 names (AC-M1 to AC-M15), each on a hand-built run whose geometry is stated in the test; the
// properties over generated rooms and command sequences are in `move-column.property.test.ts`.
import { describe, expect, it } from "vitest";

import type {
  ColumnsMovedEffect,
  CommandSuccess,
} from "../../src/commands/command-result.js";
import {
  moveColumn,
  type MoveColumnResult,
} from "../../src/commands/move-column.js";
import type { MoveSide, RejectionCode } from "../../src/commands/rejection.js";
import type { Design, DesignPlacement } from "../../src/design.js";
import { mergeAdjacentEmptyColumns } from "../../src/merge-empty-columns.js";
import { priceDesign } from "../../src/pricing/price-design.js";
import type { PriceLine } from "../../src/pricing/price-lines.js";
import { SAMPLE_PRICE_BOOK } from "../../src/pricing/sample-price-book.js";
import { findOverflowingPlacementIds } from "../../src/queries/overflowing-placements.js";
import { positionActionsFor } from "../../src/queries/position-actions.js";
import { runEndPanelSeatM } from "../../src/run-end-panel.js";
import { validateDesignForCatalog } from "../../src/validate-design.js";
import {
  recomputeVoids,
  type Column,
  type PlacementRecord,
} from "../../src/void-engine.js";
import { NOTHING_DISABLED } from "../support/availability.js";
import { extentOf } from "../support/column-extents.js";
import { MEASURED_DEEPENING_ROWS } from "../support/deepening-rows.js";
import {
  clearing,
  fixtureWorld,
  hoodBesideBareBases,
  hoodPlacement,
  memberIdsOf,
  type FixtureColumn,
} from "../support/move-fixtures.js";
import {
  advancedBy,
  generatedWorld,
  loadedWorld,
  MOVE_OCCURRED_AT,
  settledWorld,
  type MoveWorld,
} from "../support/move-world.js";

function moveOf(
  world: MoveWorld,
  placementId: string,
  towards: MoveSide,
): MoveColumnResult {
  return moveColumn({
    design: world.design,
    catalog: world.catalog,
    columns: world.recordedColumns,
    target: { kind: "placement", id: placementId },
    towards,
    occurredAt: MOVE_OCCURRED_AT,
  });
}

/** The accepted move and the world after it, reconciled as the store reconciles it. */
function accepted(
  world: MoveWorld,
  placementId: string,
  towards: MoveSide,
): {
  readonly success: CommandSuccess<ColumnsMovedEffect>;
  readonly next: MoveWorld;
} {
  const result = moveOf(world, placementId, towards);
  if (!result.ok) {
    throw new Error(
      `${placementId} ${towards} was refused: ${result.reason.code}`,
    );
  }
  return { success: result, next: advancedBy(world, result) };
}

/** A refusal asserted by code, with the design the very object it was given. */
function refusal(world: MoveWorld, placementId: string, towards: MoveSide) {
  const result = moveOf(world, placementId, towards);
  if (result.ok) {
    throw new Error(
      `${placementId} ${towards} was accepted, expected a refusal`,
    );
  }
  expect(result.design).toBe(world.design);
  return result.reason;
}

function codeOf(
  world: MoveWorld,
  placementId: string,
  towards: MoveSide,
): RejectionCode {
  return refusal(world, placementId, towards).code;
}

function placementOf(design: Design, id: string): DesignPlacement {
  const placement = design.placements.find((candidate) => candidate.id === id);
  if (!placement) throw new Error(`no placement ${id}`);
  return placement;
}

function alongOf(design: Design, id: string): number {
  return placementOf(design, id).alongMm;
}

function recordOf(world: MoveWorld, id: string): PlacementRecord {
  const record = world.records.find((candidate) => candidate.id === id);
  if (!record) throw new Error(`no record ${id}`);
  return record;
}

function columnOf(world: MoveWorld, key: string): Column {
  const column = world.recordedColumns.get(key);
  if (!column) throw new Error(`no column ${key}`);
  return column;
}

function sortedKeys(world: MoveWorld): string[] {
  return [...world.columns.keys()].sort();
}

/** Every placement but the ones named, which a move must leave deep-equal. */
function placementsExcept(
  design: Design,
  ids: readonly string[],
): DesignPlacement[] {
  return design.placements.filter((placement) => !ids.includes(placement.id));
}

const equalColumns = {
  left: { id: "P", alongMm: 900, widthMm: 600 } satisfies FixtureColumn,
  /** Base only, so its frozen facts differ from the left one's and a key exchange is visible. */
  right: {
    id: "Q",
    alongMm: 1500,
    widthMm: 600,
    levels: { wall: undefined },
  } satisfies FixtureColumn,
  beyond: { id: "R", alongMm: 2100, widthMm: 600 } satisfies FixtureColumn,
};

function equalWidthRun(): MoveWorld {
  return fixtureWorld([
    equalColumns.left,
    equalColumns.right,
    equalColumns.beyond,
  ]);
}

describe("AC-M14: an ordinary swap of two occupied columns is accepted", () => {
  it("swaps 600 with 600 and the two frozen columns exchange keys", () => {
    const world = equalWidthRun();
    const keyOfP = recordOf(world, "P-base").col;
    const keyOfQ = recordOf(world, "Q-base").col;
    expect(keyOfP).not.toBe(keyOfQ);

    const { next } = accepted(world, "P-base", "higher");

    expect(sortedKeys(next)).toEqual(sortedKeys(world));
    expect(recordOf(next, "P-base").col).toBe(keyOfQ);
    expect(recordOf(next, "P-wall").col).toBe(keyOfQ);
    expect(recordOf(next, "Q-base").col).toBe(keyOfP);
    expect(alongOf(next.design, "P-base")).toBe(1500);
    expect(alongOf(next.design, "Q-base")).toBe(900);
  });

  it("swaps a 450 dishwasher column with a 600 base column: keys change, the union holds, facts travel", () => {
    const world = fixtureWorld([
      { id: "E", alongMm: 475, widthMm: 600 },
      {
        id: "D",
        alongMm: 1000,
        widthMm: 450,
        levels: { base: "base-dishwasher" },
      },
      { id: "B", alongMm: 1525, widthMm: 600, levels: { wall: undefined } },
      { id: "F", alongMm: 2125, widthMm: 600 },
    ]);
    const dishwasherKey = recordOf(world, "D-base").col;
    const baseKey = recordOf(world, "B-base").col;
    const dishwasherFacts = extentOf(columnOf(world, dishwasherKey));
    const baseFacts = extentOf(columnOf(world, baseKey));
    expect(dishwasherFacts.regions).not.toEqual(baseFacts.regions);

    const { next } = accepted(world, "D-base", "higher");

    expect(alongOf(next.design, "D-base")).toBe(1000 + 600);
    expect(alongOf(next.design, "D-wall")).toBe(1000 + 600);
    expect(alongOf(next.design, "B-base")).toBe(1525 - 450);
    const newDishwasherKey = recordOf(next, "D-base").col;
    const newBaseKey = recordOf(next, "B-base").col;
    expect(newDishwasherKey).not.toBe(dishwasherKey);
    expect(extentOf(columnOf(next, newDishwasherKey))).toMatchObject({
      regions: dishwasherFacts.regions,
      top: dishwasherFacts.top,
      d: dishwasherFacts.d,
      ry: dishwasherFacts.ry,
      w: dishwasherFacts.w,
    });
    expect(extentOf(columnOf(next, newBaseKey))).toMatchObject({
      regions: baseFacts.regions,
      top: baseFacts.top,
      d: baseFacts.d,
      ry: baseFacts.ry,
      w: baseFacts.w,
    });
  });

  it("swaps in the other direction too, from the column that stands higher", () => {
    const world = equalWidthRun();

    const { next } = accepted(world, "Q-base", "lower");

    expect(alongOf(next.design, "Q-base")).toBe(900);
    expect(alongOf(next.design, "P-base")).toBe(1500);
    expect(alongOf(next.design, "P-wall")).toBe(1500);
  });
});

describe("AC-M1: only the two columns change, and only along the wall", () => {
  it("leaves every other placement deep-equal and changes only alongMm on the two columns", () => {
    const world = equalWidthRun();
    const movedIds = [
      ...memberIdsOf(equalColumns.left),
      ...memberIdsOf(equalColumns.right),
    ];

    const { next, success } = accepted(world, "P-base", "higher");

    expect(next.design.placements).toHaveLength(world.design.placements.length);
    expect(placementsExcept(next.design, movedIds)).toEqual(
      placementsExcept(world.design, movedIds),
    );
    for (const id of movedIds) {
      const before = placementOf(world.design, id);
      const after = placementOf(next.design, id);
      expect(after.alongMm).not.toBe(before.alongMm);
      expect({ ...after, alongMm: 0 }).toEqual({ ...before, alongMm: 0 });
    }
    expect(success.effect).toMatchObject({
      type: "columns_moved",
      placementId: "P-base",
      towards: "higher",
    });
    expect([...success.effect.movedPlacementIds].sort()).toEqual(
      [...movedIds].sort(),
    );
  });

  it("keeps the placement order, ids, finishes and handles of a coloured body", () => {
    const world = equalWidthRun();
    const painted: Design = {
      ...world.design,
      placements: world.design.placements.map((placement) =>
        placement.id === "P-base"
          ? {
              ...placement,
              body: { ...placement.body, handle: "push" as const },
            }
          : placement,
      ),
    };

    const { next } = accepted(loadedWorld(painted), "P-base", "higher");

    expect(next.design.placements.map(({ id }) => id)).toEqual(
      painted.placements.map(({ id }) => id),
    );
    expect(placementOf(next.design, "P-base").body.handle).toBe("push");
  });
});

describe("AC-M2: the move is a translation by the other column's stored extent", () => {
  it("moves the lower column by +W(higher) and the higher by -W(lower), from the members' millimetres", () => {
    const world = fixtureWorld([
      { id: "L", alongMm: 700, widthMm: 400 },
      { id: "H", alongMm: 1200, widthMm: 600 },
      { id: "T", alongMm: 1800, widthMm: 600 },
    ]);

    const { next } = accepted(world, "L-base", "higher");

    expect(alongOf(next.design, "L-base")).toBe(700 + 600);
    expect(alongOf(next.design, "L-wall")).toBe(700 + 600);
    expect(alongOf(next.design, "H-base")).toBe(1200 - 400);
    expect(alongOf(next.design, "H-wall")).toBe(1200 - 400);
    expect(alongOf(next.design, "T-base")).toBe(1800);
  });

  it("keeps the relative offset of members that are not flush, and reads W as their union", () => {
    // Base 700-1300 and wall 704-1304 stand in one 10 mm key bucket, so they are one column of union 604 mm.
    const world = fixtureWorld([
      { id: "W", alongMm: 400, widthMm: 600 },
      {
        id: "X",
        alongMm: 1000,
        widthMm: 600,
        overrides: { wall: { alongMm: 1004 } },
      },
      { id: "Y", alongMm: 1604, widthMm: 600 },
    ]);
    expect(recordOf(world, "X-base").col).toBe(recordOf(world, "X-wall").col);

    const { next } = accepted(world, "X-base", "higher");

    expect(alongOf(next.design, "X-base")).toBe(1600);
    expect(alongOf(next.design, "X-wall")).toBe(1604);
    expect(alongOf(next.design, "Y-base")).toBe(1604 - 604);
    expect(alongOf(next.design, "Y-wall")).toBe(1604 - 604);
  });

  it("reads W from the members' millimetres and never from Column.w, which goes stale after a delete", () => {
    const world = clearing(
      fixtureWorld([
        { id: "O", alongMm: 300, widthMm: 600 },
        {
          id: "X",
          alongMm: 1000,
          widthMm: 700,
          overrides: { wall: { widthMm: 600 } },
        },
        { id: "Y", alongMm: 1650, widthMm: 600 },
      ]),
      ["X-wall"],
    );
    const staleKey = recordOf(world, "X-base").col;
    expect(columnOf(world, staleKey).w).toBe(0.6);

    const { next } = accepted(world, "X-base", "higher");

    expect(alongOf(next.design, "Y-base")).toBe(1650 - 700);
    expect(alongOf(next.design, "X-base")).toBe(1000 + 600);
  });

  it("carries a hood with its column, at the column's centre and in the hood's own width", () => {
    const world = fixtureWorld(
      [
        { id: "A", alongMm: 300, widthMm: 600 },
        { id: "X", alongMm: 900, widthMm: 600, levels: { wall: undefined } },
        { id: "Y", alongMm: 1500, widthMm: 600 },
      ],
      [hoodPlacement("X-hood", 900, 600)],
    );
    expect(recordOf(world, "X-hood").col).toBe(recordOf(world, "X-base").col);

    const { next } = accepted(world, "X-hood", "higher");

    expect(alongOf(next.design, "X-hood")).toBe(1500);
    expect(alongOf(next.design, "X-base")).toBe(1500);
    expect(placementOf(next.design, "X-hood").body.widthMm).toBe(600);
  });

  it("moves the whole column whichever row of it is selected", () => {
    const world = equalWidthRun();

    const fromBase = accepted(world, "P-base", "higher").next.design;
    const fromWall = accepted(world, "P-wall", "higher").next.design;

    expect(fromWall.placements).toEqual(fromBase.placements);
  });
});

describe("AC-M3: the union of the two extents is conserved", () => {
  it("spans the same stretch of wall before and after, with the facts of each frozen column kept", () => {
    const world = fixtureWorld([
      { id: "W", alongMm: 400, widthMm: 600 },
      { id: "X", alongMm: 1000, widthMm: 400 },
      { id: "Y", alongMm: 1500, widthMm: 600, levels: { wall: undefined } },
      { id: "Z", alongMm: 2100, widthMm: 600 },
    ]);
    const spanOf = (target: MoveWorld, ids: readonly string[]) => {
      const edges = ids.flatMap((id) => {
        const placement = placementOf(target.design, id);
        return [
          placement.alongMm - placement.body.widthMm / 2,
          placement.alongMm + placement.body.widthMm / 2,
        ];
      });
      return [Math.min(...edges), Math.max(...edges)];
    };
    const ids = ["X-base", "X-wall", "Y-base"];
    const factsBefore = new Map(
      ["X-base", "Y-base"].map((id) => [
        id,
        extentOf(columnOf(world, recordOf(world, id).col)),
      ]),
    );
    const frozenFacts = ({
      regions,
      top,
      d,
      ry,
    }: ReturnType<typeof extentOf>) => ({
      regions,
      top,
      d,
      ry,
    });

    const { next } = accepted(world, "X-base", "higher");

    expect(spanOf(next, ids)).toEqual(spanOf(world, ids));
    for (const [id, facts] of factsBefore) {
      const factsAfter = extentOf(columnOf(next, recordOf(next, id).col));
      expect(frozenFacts(factsAfter), id).toEqual(frozenFacts(facts));
    }
    expect(factsBefore.get("X-base")?.regions).not.toEqual(
      factsBefore.get("Y-base")?.regions,
    );
  });
});

function priceOf(world: MoveWorld) {
  return priceDesign({
    deepeningRows: MEASURED_DEEPENING_ROWS,
    availability: NOTHING_DISABLED,
    design: world.design,
    catalog: world.catalog,
    book: SAMPLE_PRICE_BOOK,
    pricingVersion: SAMPLE_PRICE_BOOK.version,
  });
}

/** Cabinet lines by placement, because display order follows position and a move changes it; every other line
 *  in book order, and the total. */
function priceShape(world: MoveWorld) {
  const result = priceOf(world);
  if (!result.ok) throw new Error(`unpriceable: ${result.failure.code}`);
  const cabinet = (line: PriceLine) => line.kind === "cabinet";
  return {
    totalMinor: result.priced.totalMinor,
    cabinetLines: Object.fromEntries(
      result.priced.lines
        .filter(cabinet)
        .map((line) => [(line as { placementId: string }).placementId, line]),
    ),
    otherLines: result.priced.lines.filter((line) => !cabinet(line)),
  };
}

describe("AC-M4: every price line is unchanged by a move", () => {
  it("prices every line identically, by placement, and the total", () => {
    const world = fixtureWorld([
      { id: "W", alongMm: 400, widthMm: 600 },
      {
        id: "X",
        alongMm: 1000,
        widthMm: 450,
        levels: { base: "base-dishwasher" },
      },
      { id: "Y", alongMm: 1525, widthMm: 600 },
      { id: "Z", alongMm: 2125, widthMm: 600 },
    ]);
    const before = priceShape(world);
    expect(Object.keys(before.cabinetLines).length).toBeGreaterThan(4);

    const { next } = accepted(world, "X-base", "higher");

    expect(priceShape(next)).toEqual(before);
  });
});

describe("AC-M5: a corner never moves, and a corner side is judged as a jump over it (ADR 0195)", () => {
  const world = generatedWorld({
    shape: "L",
    widthMm: 3400,
    depthMm: 3000,
    heightMm: 2600,
  });

  it("refuses both directions of every structural body", () => {
    const corner = world.records.filter((record) => record.corner);
    expect(corner.length).toBeGreaterThan(3);
    for (const record of corner) {
      for (const towards of ["lower", "higher"] as const) {
        expect(codeOf(world, record.id, towards), record.id).toBe(
          "MOVE_CORNER_IS_STRUCTURAL",
        );
      }
    }
  });

  it("moves every row of the column beside the corner onto the other wall, from both walls: the partner is the same width", () => {
    for (const wall of ["A", "B"] as const) {
      const otherWall = wall === "A" ? "B" : "A";
      const nextToCorner = world.records.filter(
        (record) =>
          record.wall === wall &&
          !record.corner &&
          nearestToCorner(world, record),
      );
      expect(nextToCorner.length, wall).toBeGreaterThan(1);
      for (const record of nextToCorner) {
        const { success } = accepted(world, record.id, "lower");

        expect(placementOf(success.design, record.id).wall, record.id).toBe(
          otherWall,
        );
      }
    }
  });

  it("counts a member-less column over the corner leg as the corner's own, not a third column (ADR 0195 decision 2)", () => {
    const withRowOverCorner = new Map(world.recordedColumns);
    const first = firstColumnAfterCorner(world, "A");
    withRowOverCorner.set("A|0.40", {
      ...columnOf(world, "A|0.45"),
      key: "A|0.40",
      x: 0.4,
      w: 0.8,
      regions: [[1.5, 2.6]],
    });
    const result = moveColumn({
      design: world.design,
      catalog: world.catalog,
      columns: withRowOverCorner,
      target: { kind: "placement", id: first },
      towards: "lower",
      occurredAt: MOVE_OCCURRED_AT,
    });

    if (!result.ok)
      throw new Error(`${first} was refused: ${result.reason.code}`);
    expect(placementOf(result.design, first).wall).toBe("B");

    // A member-less column at 400..1000 reaches past the leg's edge (900), so the partner of the first column on wall
    // B is found past the whole assembly: the column at 1500, not the one at 900 that the gap stands over. A gap
    // counted as a third column would leave the 900 column the partner and refuse the pair as not aligned.
    const reachingPastTheLeg = new Map(world.recordedColumns);
    reachingPastTheLeg.set("A|0.70", {
      ...columnOf(world, "A|0.45"),
      key: "A|0.70",
      x: 0.7,
      w: 0.6,
      regions: [[1.5, 2.6]],
    });
    const firstOnWallB = firstColumnAfterCorner(world, "B");
    const fromWallB = moveColumn({
      design: world.design,
      catalog: world.catalog,
      columns: reachingPastTheLeg,
      target: { kind: "placement", id: firstOnWallB },
      towards: "lower",
      occurredAt: MOVE_OCCURRED_AT,
    });

    if (!fromWallB.ok)
      throw new Error(`${firstOnWallB} was refused: ${fromWallB.reason.code}`);
    expect(placementOf(fromWallB.design, firstOnWallB)).toMatchObject({
      wall: "A",
      alongMm: 1800,
    });
  });
});

/** The first non-corner base column from the corner on `wall`, as the placement id of its base body. */
function firstColumnAfterCorner(world: MoveWorld, wall: "A" | "B"): string {
  const first = world.records
    .filter(
      (record) =>
        record.wall === wall && record.band === "base" && !record.corner,
    )
    .sort((left, right) => along(left) - along(right))[0];
  if (!first) throw new Error(`no body on wall ${wall}`);
  return first.id;
}

function along(record: PlacementRecord): number {
  return record.wall === "A" ? record.frame.x : record.frame.z;
}

/** Whether the corner column stands directly beside this body's column on its lower side. */
function nearestToCorner(world: MoveWorld, record: PlacementRecord): boolean {
  const first = world.records.find(
    (candidate) =>
      candidate.id === firstColumnAfterCorner(world, record.wall as "A" | "B"),
  );
  return first !== undefined && first.col === record.col;
}

describe("AC-M6: nothing to swap with is a refusal (a corner side jumps over the corner instead, ADR 0195)", () => {
  it("refuses at the wall's start and at its far end", () => {
    const world = fixtureWorld([
      { id: "S", alongMm: 300, widthMm: 600 },
      { id: "T", alongMm: 900, widthMm: 600 },
      { id: "U", alongMm: 1500, widthMm: 600 },
    ]);

    expect(codeOf(world, "S-base", "lower")).toBe("MOVE_NO_NEIGHBOUR");
    expect(codeOf(world, "U-base", "higher")).toBe("MOVE_NO_NEIGHBOUR");
  });

  it("refuses where nothing abuts, with floor between", () => {
    const world = fixtureWorld([
      { id: "S", alongMm: 300, widthMm: 600 },
      { id: "T", alongMm: 1100, widthMm: 600 },
    ]);

    expect(codeOf(world, "S-base", "higher")).toBe("MOVE_NO_NEIGHBOUR");
    expect(codeOf(world, "T-base", "lower")).toBe("MOVE_NO_NEIGHBOUR");
  });

  it("refuses where the only column meeting that edge stands on another wall", () => {
    const onWallB: DesignPlacement = {
      id: "B-base",
      wall: "B",
      alongMm: 300,
      y0Mm: 0,
      body: { buildId: "base-drawer2-600", widthMm: 600, heightMm: 820 },
    };
    const world = fixtureWorld(
      [{ id: "S", alongMm: 900, widthMm: 600 }],
      [onWallB],
    );

    expect(codeOf(world, "S-base", "lower")).toBe("MOVE_NO_NEIGHBOUR");
    expect(codeOf(world, "B-base", "higher")).toBe("MOVE_NO_NEIGHBOUR");
  });

  it("refuses the far end of a generated wall B, where the run stops", () => {
    const world = generatedWorld({
      shape: "L",
      widthMm: 3400,
      depthMm: 3000,
      heightMm: 2600,
    });
    const last = world.records
      .filter((record) => record.wall === "B" && record.band !== "base")
      .sort((left, right) => along(right) - along(left))[0];
    if (!last) throw new Error("no wall B body");

    expect(codeOf(world, last.id, "higher")).toBe("MOVE_NO_NEIGHBOUR");
  });
});

describe("AC-M7: a third column across the pair refuses the move and changes nothing", () => {
  it("refuses backlog 4's 800 mm base under two 400 mm uppers, from every one of the three columns", () => {
    const world = fixtureWorld([
      { id: "N", alongMm: 500, widthMm: 600 },
      { id: "A800", alongMm: 1200, widthMm: 800, levels: { wall: undefined } },
      { id: "U1", alongMm: 1000, widthMm: 400, levels: { base: undefined } },
      { id: "U2", alongMm: 1400, widthMm: 400, levels: { base: undefined } },
      { id: "M", alongMm: 1900, widthMm: 600 },
    ]);

    expect(codeOf(world, "A800-base", "higher")).toBe(
      "MOVE_COLUMNS_NOT_ALIGNED",
    );
    expect(codeOf(world, "A800-base", "lower")).toBe(
      "MOVE_COLUMNS_NOT_ALIGNED",
    );
    expect(codeOf(world, "U1-wall", "higher")).toBe("MOVE_COLUMNS_NOT_ALIGNED");
    expect(codeOf(world, "U2-wall", "higher")).toBe("MOVE_COLUMNS_NOT_ALIGNED");
  });

  it("refuses where a wall-row strip stands over the pair, as on a U's upper row or over a corner leg", () => {
    const world = generatedWorld({
      shape: "U",
      widthMm: 4200,
      depthMm: 3000,
      wallCMm: 3000,
      heightMm: 2600,
    });
    const target = world.records.find(
      (record) =>
        record.wall === "A" &&
        record.col === "A|1.80" &&
        record.band === "base",
    );
    if (!target) throw new Error("no wall A body at 1.80");
    const withStrip = new Map(world.recordedColumns);
    withStrip.set("A|1.50", {
      ...columnOf(world, "A|1.20"),
      key: "A|1.50",
      x: 1.5,
      w: 1.2,
      regions: [[1.5, 2.6]],
    });

    const result = moveColumn({
      design: world.design,
      catalog: world.catalog,
      columns: withStrip,
      target: { kind: "placement", id: target.id },
      towards: "lower",
      occurredAt: MOVE_OCCURRED_AT,
    });

    expect(result.ok).toBe(false);
    expect(result.ok ? undefined : result.reason.code).toBe(
      "MOVE_COLUMNS_NOT_ALIGNED",
    );
    expect(result.design).toBe(world.design);
  });

  it("refuses where a frozen footprint wider than its members would land an opening over a neighbour's body", () => {
    // X keeps a recorded wall-row opening, so its footprint widened to 1.2 m would carry that opening over Z.
    const world = clearing(
      fixtureWorld([
        { id: "O", alongMm: 300, widthMm: 600 },
        { id: "X", alongMm: 1200, widthMm: 600 },
        { id: "Y", alongMm: 1800, widthMm: 600 },
        { id: "Z", alongMm: 2400, widthMm: 600 },
      ]),
      ["X-wall"],
    );
    const keyX = recordOf(world, "X-base").col;
    const wideFootprint = new Map(world.recordedColumns);
    wideFootprint.set(keyX, { ...columnOf(world, keyX), w: 1.2 });

    const result = moveColumn({
      design: world.design,
      catalog: world.catalog,
      columns: wideFootprint,
      target: { kind: "placement", id: "X-base" },
      towards: "higher",
      occurredAt: MOVE_OCCURRED_AT,
    });

    expect(result.ok).toBe(false);
    expect(result.ok ? undefined : result.reason.code).toBe(
      "MOVE_COLUMNS_NOT_ALIGNED",
    );
    expect(result.design).toBe(world.design);
  });
});

describe("AC-M8: no opening ends up over a body", () => {
  it("derives no void over any frame after a swap that moves a gap", () => {
    const world = clearing(
      fixtureWorld([
        { id: "O", alongMm: 300, widthMm: 600 },
        { id: "X", alongMm: 900, widthMm: 600 },
        { id: "G", alongMm: 1500, widthMm: 600 },
        { id: "Z", alongMm: 2100, widthMm: 600 },
      ]),
      memberIdsOf({ id: "G", alongMm: 1500, widthMm: 600 }),
    );

    const { next } = accepted(world, "X-base", "higher");

    const voids = recomputeVoids(next.records, next.columns);
    expect(voids.length).toBeGreaterThan(0);
    for (const opening of voids) {
      for (const record of next.records) {
        const alongOverlap =
          Math.min(
            opening.x + opening.w / 2,
            record.frame.x + record.frame.w / 2,
          ) -
          Math.max(
            opening.x - opening.w / 2,
            record.frame.x - record.frame.w / 2,
          );
        const heightOverlap =
          Math.min(opening.y0 + opening.h, record.frame.y0 + record.frame.h) -
          Math.max(opening.y0, record.frame.y0);
        expect(
          alongOverlap > 1e-6 && heightOverlap > 1e-6,
          `${opening.col} over ${record.id}`,
        ).toBe(false);
      }
    }
  });
});

/** O | X | G1 | Y | G2 | Z with both gaps emptied through the real delete. */
function gapsAroundAColumn(): MoveWorld {
  const columns: FixtureColumn[] = [
    { id: "O", alongMm: 300, widthMm: 600 },
    { id: "G1", alongMm: 1000, widthMm: 800 },
    { id: "Y", alongMm: 1700, widthMm: 600 },
    { id: "G2", alongMm: 2500, widthMm: 1000 },
  ];
  return clearing(
    fixtureWorld(columns),
    columns.filter(({ id }) => id.startsWith("G")).flatMap(memberIdsOf),
  );
}

describe("AC-M9: the map is re-merged after a move", () => {
  it("is maximal and idempotent under the merge after an accepted move", () => {
    const world = gapsAroundAColumn();

    const { success } = accepted(world, "Y-base", "higher");

    const map = success.effect.columns;
    const records = loadedWorld({
      ...world.design,
      placements: success.design.placements,
    }).records;
    expect(mergeAdjacentEmptyColumns(map, records)).toBe(map);
  });

  it("joins two gaps a move brings together, and moving back is then not an inverse", () => {
    const world = gapsAroundAColumn();
    const gaps = (target: MoveWorld) =>
      [...target.columns.values()].filter(
        (column) => !target.records.some((record) => record.col === column.key),
      );
    expect(gaps(world)).toHaveLength(2);

    const { next } = accepted(world, "Y-base", "higher");
    const { next: back } = accepted(next, "Y-base", "lower");

    expect(gaps(next)).toHaveLength(1);
    expect(alongOf(back.design, "Y-base")).not.toBe(1700);
    expect(alongOf(back.design, "Y-base")).toBe(2700 - 1800);
  });

  it("restores the design and the map exactly, bar updatedAt, where no merge fired", () => {
    const world = settledWorld(equalWidthRun().design);

    const { next } = accepted(world, "P-base", "higher");
    const { next: back } = accepted(next, "P-base", "lower");

    expect(back.design).toEqual({
      ...world.design,
      updatedAt: MOVE_OCCURRED_AT,
    });
    expect(back.columns).toEqual(world.columns);
  });
});

describe("AC-M10: a gap is a neighbour, of any width", () => {
  it("swaps with a gap merged over 800 mm and keeps its width, frozen facts and selectable void", () => {
    const gapsMerged = clearing(
      fixtureWorld([
        { id: "O", alongMm: 300, widthMm: 600 },
        { id: "X", alongMm: 900, widthMm: 600 },
        { id: "G1", alongMm: 1600, widthMm: 800 },
        { id: "G2", alongMm: 2400, widthMm: 800 },
        { id: "Z", alongMm: 3100, widthMm: 600 },
      ]),
      [
        ...memberIdsOf({ id: "G1", alongMm: 0, widthMm: 0 }),
        ...memberIdsOf({ id: "G2", alongMm: 0, widthMm: 0 }),
      ],
    );
    const gapKey = [...gapsMerged.columns.values()].find(
      (column) =>
        !gapsMerged.records.some((record) => record.col === column.key) &&
        column.w > 1,
    )?.key;
    if (!gapKey) throw new Error("the two gaps did not merge");
    const gapBefore = columnOf(gapsMerged, gapKey);
    expect(gapBefore.w).toBeCloseTo(1.6, 9);

    const { next } = accepted(gapsMerged, "X-base", "higher");

    const widest = [...next.columns.values()].filter(
      (column) => !next.records.some((record) => record.col === column.key),
    );
    expect(widest).toHaveLength(1);
    expect(widest[0]).toMatchObject({
      w: gapBefore.w,
      top: gapBefore.top,
      d: gapBefore.d,
      ry: gapBefore.ry,
      regions: gapBefore.regions,
    });
    expect(alongOf(next.design, "X-base")).toBe(900 + 1600);
    const openings = recomputeVoids(next.records, next.columns).filter(
      (opening) => opening.col === widest[0]?.key,
    );
    expect(openings.length).toBeGreaterThan(0);
    for (const opening of openings) expect(opening.w).toBeCloseTo(1.6, 9);
  });
});

describe("AC-M11: whole millimetres, never rounded", () => {
  it("refuses a pair whose union is a half millimetre wide, naming the field and value", () => {
    // Base 700-1300 and wall 703.5-1304.5 are one column of 604.5 mm, so its neighbour would land on x.5.
    const world = fixtureWorld([
      { id: "W", alongMm: 400, widthMm: 600 },
      {
        id: "X",
        alongMm: 1000,
        widthMm: 600,
        overrides: { wall: { alongMm: 1004, widthMm: 601 } },
      },
      { id: "Y", alongMm: 1605, widthMm: 601 },
    ]);
    expect(recordOf(world, "X-base").col).toBe(recordOf(world, "X-wall").col);

    const reason = refusal(world, "X-base", "higher");

    expect(reason).toEqual({
      code: "NON_INTEGER_MILLIMETRES",
      params: { field: "alongMm", valueMm: 1000.5 },
    });
  });

  it("refuses a gap whose frozen centre is off the grid, naming the centre", () => {
    const world = clearing(
      fixtureWorld([
        { id: "O", alongMm: 300, widthMm: 600 },
        { id: "X", alongMm: 900, widthMm: 600 },
        { id: "G", alongMm: 1500, widthMm: 600 },
      ]),
      memberIdsOf({ id: "G", alongMm: 0, widthMm: 0 }),
    );
    const gapKey = [...world.columns.values()].find(
      (column) => !world.records.some((record) => record.col === column.key),
    )?.key;
    if (!gapKey) throw new Error("no gap");
    const oddGap = new Map(world.recordedColumns);
    oddGap.set(gapKey, { ...columnOf(world, gapKey), x: 1.5005, w: 0.601 });

    const result = moveColumn({
      design: world.design,
      catalog: world.catalog,
      columns: oddGap,
      target: { kind: "placement", id: "X-base" },
      towards: "higher",
      occurredAt: MOVE_OCCURRED_AT,
    });

    expect(result.ok).toBe(false);
    expect(result.ok ? undefined : result.reason.code).toBe(
      "NON_INTEGER_MILLIMETRES",
    );
    expect(result.design).toBe(world.design);
  });
});

describe("AC-M12: what is derived from the bodies follows them", () => {
  /** O | G | X, the run's last column, so moving X lower brings the run's end inward. */
  function runWithAGapBeforeItsEnd(): MoveWorld {
    return clearing(
      fixtureWorld([
        { id: "O", alongMm: 300, widthMm: 600 },
        { id: "G", alongMm: 1000, widthMm: 800 },
        { id: "X", alongMm: 1900, widthMm: 1000, levels: { wall: undefined } },
      ]),
      memberIdsOf({ id: "G", alongMm: 0, widthMm: 0 }),
    );
  }

  it("seats the run-end panel at the new end of the run", () => {
    const world = runWithAGapBeforeItsEnd();
    const seatBefore = runEndPanelSeatM(world.records, world.design.room);
    expect(seatBefore).toBeCloseTo(2.4 + 0.019 - 0.009, 9);

    const { next } = accepted(world, "X-base", "lower");

    const seatAfter = runEndPanelSeatM(next.records, next.design.room);
    expect(seatAfter).toBeCloseTo(2.4 - 0.8 + 0.01, 9);
    expect(seatAfter).not.toBe(seatBefore);
  });

  it.each([
    { buildId: "tall-oven-tower", isDeep: false },
    { buildId: "fridge-free", isDeep: true },
  ])(
    "re-answers the full-height flags of the map the command publishes, for a $buildId, and the overflow marks",
    ({ buildId, isDeep }) => {
      const tallAtTheEnd: DesignPlacement = {
        id: "TALL",
        wall: "A",
        alongMm: 3400,
        y0Mm: 0,
        body: { buildId, widthMm: 700, heightMm: 1850 },
      };
      const world = clearing(
        fixtureWorld(
          [
            { id: "O", alongMm: 300, widthMm: 600 },
            { id: "G", alongMm: 2700, widthMm: 700 },
          ],
          [tallAtTheEnd],
        ),
        memberIdsOf({ id: "G", alongMm: 0, widthMm: 0 }),
      );
      expect(findOverflowingPlacementIds(world.design)).toEqual(["TALL"]);

      const { next, success } = accepted(world, "TALL", "lower");

      expect(findOverflowingPlacementIds(next.design)).toEqual([]);
      const published = success.effect.columns;
      const flagged =
        (flag: "hasFullHeightUnder" | "hasDeepWallBodyUnder") =>
        (columns: ReadonlyMap<string, Column>) =>
          [...columns.values()]
            .filter((column) => column[flag])
            .map((column) => column.key)
            .sort();
      const tallRecord = recordOf(next, "TALL");
      for (const column of published.values()) {
        const standsUnderIt =
          Math.min(
            tallRecord.frame.x + tallRecord.frame.w / 2,
            column.x + column.w / 2,
          ) -
            Math.max(
              tallRecord.frame.x - tallRecord.frame.w / 2,
              column.x - column.w / 2,
            ) >
          1e-9;
        expect(column.hasFullHeightUnder, column.key).toBe(standsUnderIt);
        expect(column.hasDeepWallBodyUnder, column.key).toBe(
          standsUnderIt && isDeep,
        );
      }
      expect(flagged("hasFullHeightUnder")(published)).not.toEqual(
        flagged("hasFullHeightUnder")(world.recordedColumns),
      );
      expect(flagged("hasFullHeightUnder")(published)).toHaveLength(1);
      expect(flagged("hasDeepWallBodyUnder")(published)).toHaveLength(
        isDeep ? 1 : 0,
      );
    },
  );
});

describe("AC-M12: the full-height flag follows where a frozen footprint now stands", () => {
  it("is true on a column whose wide footprint is carried over a tall body, and false before", () => {
    const tallBeyond: DesignPlacement = {
      id: "TALL",
      wall: "A",
      alongMm: 2100,
      y0Mm: 0,
      body: { buildId: "tall-oven-tower", widthMm: 600, heightMm: 1850 },
    };
    const world = fixtureWorld(
      [
        { id: "O", alongMm: 300, widthMm: 600 },
        { id: "X", alongMm: 900, widthMm: 600, levels: { wall: undefined } },
        { id: "Y", alongMm: 1500, widthMm: 600 },
      ],
      [tallBeyond],
    );
    const keyX = recordOf(world, "X-base").col;
    const wideFootprint = new Map(world.recordedColumns);
    wideFootprint.set(keyX, { ...columnOf(world, keyX), w: 1.2 });
    expect(wideFootprint.get(keyX)?.hasFullHeightUnder).toBe(false);

    const result = moveColumn({
      design: world.design,
      catalog: world.catalog,
      columns: wideFootprint,
      target: { kind: "placement", id: "X-base" },
      towards: "higher",
      occurredAt: MOVE_OCCURRED_AT,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const keyAfter = result.effect.columns.get(
      recordOf(advancedBy(world, result), "X-base").col,
    );
    expect(keyAfter?.hasFullHeightUnder).toBe(true);
  });
});

describe("AC-M15: a hood may not be carried over a neighbour's frame", () => {
  it("shares its column with the bodies beneath, and stands over no frame to begin with", () => {
    const world = hoodBesideBareBases();

    expect(recordOf(world, "H-hood").col).toBe(recordOf(world, "H-base").col);
    expect(
      world.records.filter(
        (record) =>
          record.id !== "H-hood" &&
          frameOverlap(record, recordOf(world, "H-hood")),
      ),
    ).toEqual([]);
  });

  it("refuses to carry a 800 mm hood over 600 mm bodies beside a wall cabinet, and changes nothing", () => {
    const world = hoodBesideBareBases();

    expect(refusal(world, "H-base", "lower")).toMatchObject({
      code: "MOVE_HOOD_OVERLAPS",
    });
    expect(refusal(world, "H-hood", "lower")).toMatchObject({
      code: "MOVE_HOOD_OVERLAPS",
    });
  });

  it("does not say the refused side faces a corner: a hood overlap is not a corner's refusal", () => {
    const world = hoodBesideBareBases();

    const verdict = positionActionsFor({
      design: world.design,
      catalog: world.catalog,
      columns: world.recordedColumns,
      target: { kind: "placement", id: "H-base" },
    })?.move.lower;

    expect(verdict).toMatchObject({
      status: "refused",
      reason: { code: "MOVE_HOOD_OVERLAPS" },
      towardCorner: false,
    });
  });
});

describe("a column whose bodies sit a few millimetres apart", () => {
  /** W | X (base at 1000, wall cabinet at 1004: one 10 mm key) | Y, abutting X's right edge at 1304. */
  function offsetMemberRun(neighbourWidthMm: number): MoveWorld {
    return fixtureWorld([
      { id: "W", alongMm: 400, widthMm: 600 },
      {
        id: "X",
        alongMm: 1000,
        widthMm: 600,
        overrides: { wall: { alongMm: 1004 } },
      },
      {
        id: "Y",
        alongMm: 1304 + neighbourWidthMm / 2,
        widthMm: neighbourWidthMm,
      },
    ]);
  }

  it.each([600, 606])(
    "keeps a 4 mm-offset column (base at 1000, wall at 1004) under one key after a %i mm shift, and accepts it",
    (neighbourWidthMm) => {
      const world = offsetMemberRun(neighbourWidthMm);
      expect(recordOf(world, "X-base").col).toBe(recordOf(world, "X-wall").col);

      const { next } = accepted(world, "X-base", "higher");

      expect(recordOf(next, "X-base").col).toBe(recordOf(next, "X-wall").col);
      expect(next.recordedColumns.has(recordOf(next, "X-base").col)).toBe(true);
      expect(validateDesignForCatalog(next.design, next.catalog)).toEqual([]);
    },
  );

  it.each([602, 604])(
    "refuses as not aligned a %i mm shift of the same offset column, whose members' derived keys would then differ",
    (neighbourWidthMm) => {
      const world = offsetMemberRun(neighbourWidthMm);

      expect(refusal(world, "X-base", "higher")).toMatchObject({
        code: "MOVE_COLUMNS_NOT_ALIGNED",
      });
      expect(codeOf(world, "X-wall", "higher")).toBe(
        "MOVE_COLUMNS_NOT_ALIGNED",
      );
    },
  );
});

describe("a run on wall B", () => {
  it("swaps two columns standing on the wall the fixture names, and no body leaves it", () => {
    const world = fixtureWorld([
      { id: "P", wall: "B", alongMm: 300, widthMm: 600 },
      { id: "Q", wall: "B", alongMm: 900, widthMm: 600 },
    ]);

    const { next } = accepted(world, "P-base", "higher");

    expect(next.design.placements.every(({ wall }) => wall === "B")).toBe(true);
    expect(alongOf(next.design, "P-base")).toBe(900);
    expect(alongOf(next.design, "Q-base")).toBe(300);
  });
});

describe("AC-M15: a hood may not be carried past either end of its wall", () => {
  const bareColumns = (centres: readonly number[]): FixtureColumn[] =>
    centres.map((alongMm, index) => ({
      id: `C${String(index)}`,
      alongMm,
      widthMm: 600,
      levels: { wall: undefined },
    }));

  it("refuses to carry an 800 mm hood to the wall's start, where it would hang 100 mm before it", () => {
    const world = fixtureWorld(bareColumns([300, 900, 1500]), [
      hoodPlacement("hood", 900, 800),
    ]);
    expect(validateDesignForCatalog(world.design, world.catalog)).toEqual([]);

    expect(refusal(world, "C1-base", "lower")).toMatchObject({
      code: "MOVE_HOOD_OVERLAPS",
    });
  });

  it("refuses to carry the hood to the wall's far end, where it would hang 100 mm past it", () => {
    const world = fixtureWorld(
      bareColumns([300, 900, 1500, 2100, 2700, 3300]),
      [hoodPlacement("hood", 2700, 800)],
    );
    expect(validateDesignForCatalog(world.design, world.catalog)).toEqual([]);

    expect(refusal(world, "C4-base", "higher")).toMatchObject({
      code: "MOVE_HOOD_OVERLAPS",
    });
  });

  it("accepts the same hood one column in from the wall's start, and the result is valid", () => {
    const world = fixtureWorld(bareColumns([300, 900, 1500, 2100]), [
      hoodPlacement("hood", 1500, 800),
    ]);

    const { next } = accepted(world, "C2-base", "lower");

    expect(alongOf(next.design, "hood")).toBe(900);
    expect(validateDesignForCatalog(next.design, next.catalog)).toEqual([]);
  });
});

function frameOverlap(left: PlacementRecord, right: PlacementRecord): boolean {
  return left.wall === right.wall && boxOverlap(left.frame, right.frame);
}

/** Two boxes on wall A overlap along it and in height by more than float noise. */
function boxOverlap(left: AlongBox, right: AlongBox): boolean {
  const along =
    Math.min(left.x + left.w / 2, right.x + right.w / 2) -
    Math.max(left.x - left.w / 2, right.x - right.w / 2);
  const height =
    Math.min(left.y0 + left.h, right.y0 + right.h) -
    Math.max(left.y0, right.y0);
  return along > 1e-6 && height > 1e-6;
}

interface AlongBox {
  readonly x: number;
  readonly w: number;
  readonly y0: number;
  readonly h: number;
}

describe("MOVE_KEY_COLLISION: a new key may not land on a column the move does not touch", () => {
  it("refuses with the move's own side and the key it would have overwritten", () => {
    const world = fixtureWorld([
      { id: "O", alongMm: 300, widthMm: 600 },
      { id: "X", alongMm: 900, widthMm: 600 },
      { id: "Y", alongMm: 1400, widthMm: 400 },
    ]);
    const crafted = new Map(world.recordedColumns);
    // X lands centred on 1300 mm, a key a column far along the wall already holds.
    crafted.set("A|1.30", {
      ...columnOf(world, recordOf(world, "O-base").col),
      key: "A|1.30",
      x: 3.4,
    });

    const result = moveColumn({
      design: world.design,
      catalog: world.catalog,
      columns: crafted,
      target: { kind: "placement", id: "X-base" },
      towards: "higher",
      occurredAt: MOVE_OCCURRED_AT,
    });

    expect(result.ok).toBe(false);
    expect(result.ok ? undefined : result.reason).toMatchObject({
      code: "MOVE_KEY_COLLISION",
    });
    expect(result.design).toBe(world.design);
  });
});

describe("a body filed under a key the map would not hold afterwards", () => {
  it("is refused as a column mismatch where a frozen centre has drifted from its members", () => {
    const world = equalWidthRun();
    const keyP = recordOf(world, "P-base").col;
    const drifted = new Map(world.recordedColumns);
    // Members stand at 900 mm; the frozen entry says 920 mm, so it would be re-keyed 20 mm from them.
    drifted.set(keyP, { ...columnOf(world, keyP), x: 0.92 });

    const result = moveColumn({
      design: world.design,
      catalog: world.catalog,
      columns: drifted,
      target: { kind: "placement", id: "P-base" },
      towards: "higher",
      occurredAt: MOVE_OCCURRED_AT,
    });

    expect(result.ok ? undefined : result.reason.code).toBe("COLUMN_MISMATCH");
    expect(result.design).toBe(world.design);
  });
});

describe("the command's own preconditions", () => {
  it("refuses a void, a missing target and an invalid timestamp, leaving the design untouched", () => {
    const world = equalWidthRun();
    const base = {
      design: world.design,
      catalog: world.catalog,
      columns: world.recordedColumns,
      towards: "higher" as const,
      occurredAt: MOVE_OCCURRED_AT,
    };

    const onVoid = moveColumn({ ...base, target: { kind: "void", id: "v" } });
    const missing = moveColumn({
      ...base,
      target: { kind: "placement", id: "nope" },
    });
    const badTime = moveColumn({
      ...base,
      target: { kind: "placement", id: "P-base" },
      occurredAt: "yesterday",
    });

    expect(onVoid.ok ? undefined : onVoid.reason.code).toBe("VOID_SELECTED");
    expect(missing.ok ? undefined : missing.reason.code).toBe(
      "TARGET_NOT_FOUND",
    );
    expect(badTime.ok ? undefined : badTime.reason.code).toBe(
      "INVALID_OCCURRED_AT",
    );
    for (const result of [onVoid, missing, badTime]) {
      expect(result.design).toBe(world.design);
    }
  });

  it("does not mutate the design it was given", () => {
    const world = equalWidthRun();
    const frozen = structuredClone(world.design);

    accepted(world, "P-base", "higher");

    expect(world.design).toEqual(frozen);
  });
});
