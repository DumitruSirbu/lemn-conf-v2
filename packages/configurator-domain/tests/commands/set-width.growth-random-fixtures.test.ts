// Random hand-built rows of columns on wall A, answered with the guard off and on (`growth-guard-switch.js`). Beyond
// `set-width.guard-toggle.test.ts`, which sweeps generated rooms and editor sessions, this reaches shapes no generated
// room holds: strips over bases at any offset, gaps too narrow to fund, hoods of any width, narrow members sharing a
// key with a wide one, and several clears in any order.
import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";

import { isHood } from "../../src/commands/resolve-column-members.js";
import {
  clearing,
  fixtureWorld,
  hoodPlacement,
  memberIdsOf,
  type FixtureColumn,
  type Level,
} from "../support/move-fixtures.js";
import type { MoveWorld } from "../support/move-world.js";
import {
  answerBoth,
  answersAgree,
  bump,
  classify,
  FORBIDDEN_PARTITIONS,
  pairsAddedByAccepted,
  sidesOf,
  type Tally,
} from "../support/growth-guard-sweep.js";

vi.mock("../../src/commands/validate-width-result.js", async (importOriginal) =>
  (await import("../support/growth-guard-switch.js")).switchableGuard(
    await importOriginal(),
  ),
);

const SEED = 20_261_209;
const RUNS = 5_000;
const GROWTH_STEPS_MM = [50, 100, 200, 300] as const;
const LEVEL_SETS: readonly (readonly Level[])[] = [
  ["base"],
  ["wall"],
  ["base", "wall"],
  ["base", "wall", "top"],
  ["wall", "top"],
];
/** 40 mm is narrower than any growth step, so a gap of it is `too_narrow`. */
const COLUMN_WIDTHS_MM = [40, 100, 200, 300, 400, 600, 800];

const columnArb = fc.record({
  widthMm: fc.constantFrom(...COLUMN_WIDTHS_MM),
  levelSet: fc.integer({ min: 0, max: LEVEL_SETS.length - 1 }),
  sitsOverThePrevious: fc.boolean(),
  isCleared: fc.boolean(),
  hoodExtraMm: fc.option(fc.constantFrom(0, 100, 200), { nil: undefined }),
});

interface Row {
  readonly world: MoveWorld;
  readonly description: string;
}

function toRow(
  columns: readonly (typeof columnArb extends fc.Arbitrary<infer T>
    ? T
    : never)[],
): Row | undefined {
  let cursorMm = 0;
  const specs: FixtureColumn[] = [];
  const clear: string[] = [];
  const hoods = [];
  for (const [index, column] of columns.entries()) {
    const startMm =
      column.sitsOverThePrevious && index > 0
        ? Math.max(0, cursorMm - Math.floor(column.widthMm / 2) - 100)
        : cursorMm;
    const present = LEVEL_SETS[column.levelSet] ?? [];
    const levels = Object.fromEntries(
      (["base", "wall", "top"] as const)
        .filter((level) => !present.includes(level))
        .map((level) => [level, undefined]),
    );
    const spec: FixtureColumn = {
      id: `C${String(index)}`,
      alongMm: startMm + column.widthMm / 2,
      widthMm: column.widthMm,
      levels,
    };
    specs.push(spec);
    cursorMm = Math.max(cursorMm, startMm + column.widthMm);
    if (column.isCleared) clear.push(...memberIdsOf(spec));
    else if (column.hoodExtraMm !== undefined && column.widthMm >= 300) {
      hoods.push(
        hoodPlacement(
          `H${String(index)}`,
          spec.alongMm,
          column.widthMm + column.hoodExtraMm,
        ),
      );
    }
  }
  try {
    const world = clearing(fixtureWorld(specs, hoods), clear);
    return {
      world,
      description: JSON.stringify({
        specs,
        clear,
        hoods: hoods.map((hood) => hood.id),
      }),
    };
  } catch {
    return undefined;
  }
}

/** The column's extent (the union of its non-hood members), the thing `setWidth` compares a growth against. */
function extentMmOf(world: MoveWorld, placementId: string): number {
  const record = world.records.find((item) => item.id === placementId);
  const members = world.records.filter(
    (item) => item.col === record?.col && !isHood(item),
  );
  const left = Math.min(
    ...members.map((member) => member.frame.x - member.frame.w / 2),
  );
  const right = Math.max(
    ...members.map((member) => member.frame.x + member.frame.w / 2),
  );
  return Math.round((right - left) * 1000);
}

describe("random rows of columns, every body asked to grow, the guard off and on", () => {
  it("leaves every forbidden partition empty for a growth above the extent, and reaches refusals, redirects and mixed reasons", () => {
    const tally: Tally = {};
    const offenders: string[] = [];

    fc.assert(
      fc.property(
        fc.array(columnArb, { minLength: 3, maxLength: 7 }),
        (columns) => {
          const row = toRow(columns);
          if (!row) return;
          for (const placement of row.world.design.placements) {
            for (const stepMm of GROWTH_STEPS_MM) {
              const widthMm = placement.body.widthMm + stepMm;
              const answers = answerBoth(row.world, placement.id, widthMm);
              const partition = classify(answers);
              bump(tally, partition);
              if (!answers.on.ok && partition === "colliding, now refused") {
                const reasons = sidesOf(answers.on).map((side) => side.reason);
                if (reasons.includes("too_narrow")) {
                  bump(tally, "refused beside a gap too narrow to fund");
                }
              }
              // A width at or below the column's extent is a shrink by the command's definition (backlog 322).
              const isGrowthByExtent =
                widthMm > extentMmOf(row.world, placement.id);
              if (
                FORBIDDEN_PARTITIONS.includes(partition) &&
                isGrowthByExtent
              ) {
                offenders.push(
                  `${partition}: ${placement.id} to ${String(widthMm)} in ${row.description}`,
                );
              }
            }
          }
        },
      ),
      { seed: SEED, numRuns: RUNS },
    );

    expect(offenders.slice(0, 3)).toEqual([]);
    expect(tally["colliding, now refused"] ?? 0).toBeGreaterThan(20);
    expect(tally["colliding, now redirected"] ?? 0).toBeGreaterThan(0);
    expect(
      tally["refused beside a gap too narrow to fund"] ?? 0,
    ).toBeGreaterThan(0);
  });
});

/** Whether the shrunk column holds members of different widths, which the command squares up to one. */
function isMixedWidthColumn(world: MoveWorld, placementId: string): boolean {
  const target = world.records.find((record) => record.id === placementId);
  const widths = new Set(
    world.records
      .filter((record) => record.col === target?.col && !isHood(record))
      .map((record) => record.widthMm),
  );
  return widths.size > 1;
}

describe("random rows of columns, every body asked to shrink: the guard changes nothing", () => {
  it("answers every shrink identically with the guard off and on (ADR 0192 d3), and any pair a shrink adds comes from squaring up a mixed-width column (backlog 322)", () => {
    const tally: Tally = {};
    const different: string[] = [];
    const unexplained: string[] = [];

    fc.assert(
      fc.property(
        fc.array(columnArb, { minLength: 3, maxLength: 7 }),
        (columns) => {
          const row = toRow(columns);
          if (!row) return;
          for (const placement of row.world.design.placements) {
            for (const stepMm of [-50, -100, -200]) {
              const widthMm = placement.body.widthMm + stepMm;
              // A selected hood resizes its column as a full member (its extent includes it): a separate path whose
              // growths the sweep above already covers, and which `extentMmOf` does not model.
              if (
                placement.id.startsWith("H") ||
                widthMm > extentMmOf(row.world, placement.id)
              )
                continue;
              const answers = answerBoth(row.world, placement.id, widthMm);
              const where = `${placement.id} to ${String(widthMm)} in ${row.description}`;
              if (!answersAgree(answers)) different.push(where);
              if (!answers.on.ok) continue;
              bump(tally, "accepted shrinks");
              const addsAPair =
                pairsAddedByAccepted(row.world, answers.on).length > 0;
              if (addsAPair && !isMixedWidthColumn(row.world, placement.id)) {
                unexplained.push(where);
              }
            }
          }
        },
      ),
      { seed: SEED + 1, numRuns: RUNS },
    );

    expect(different.slice(0, 3)).toEqual([]);
    expect(unexplained.slice(0, 3)).toEqual([]);
    expect(tally["accepted shrinks"] ?? 0).toBeGreaterThan(100);
  });
});
