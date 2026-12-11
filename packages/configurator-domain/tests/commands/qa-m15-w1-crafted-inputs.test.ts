// What the move refuses rather than throws or rounds (ADR 0191 d2 and d3; whole millimetres, never rounded): a document with
// fractional or odd coordinates, and an empty, stale or foreign column map. Also what `positionActionsFor` must not do
// (write to its input) and must do (answer each side exactly as `moveColumn` does, refusals included).
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { positionActionsFor } from "../../src/queries/position-actions.js";
import type { Column } from "../../src/void-engine.js";
import {
  isACornerSide,
  judgeMoveTowardCorner,
} from "../support/corner-jump-oracle.js";
import type { FixtureColumn } from "../support/move-fixtures.js";
import { movedAcrossACorner, moveOf } from "../support/move-properties.js";
import { SAMPLE_KITCHENS } from "../support/move-sequences.js";
import { advancedBy, type MoveWorld } from "../support/move-world.js";
import { L_ROOM, moveInWorld, worldOf } from "../support/move-room-worlds.js";

const THREE_COLUMNS: readonly FixtureColumn[] = [
  { id: "p", wall: "A", alongMm: 300, widthMm: 600 },
  { id: "q", wall: "A", alongMm: 900, widthMm: 600 },
  { id: "r", wall: "A", alongMm: 1500, widthMm: 600 },
];

function withPlacement(
  world: MoveWorld,
  id: string,
  change: { alongMm?: number; widthMm?: number },
): MoveWorld["design"] {
  return {
    ...world.design,
    placements: world.design.placements.map((placement) =>
      placement.id === id
        ? {
            ...placement,
            alongMm: change.alongMm ?? placement.alongMm,
            body: {
              ...placement.body,
              widthMm: change.widthMm ?? placement.body.widthMm,
            },
          }
        : placement,
    ),
  };
}

describe("whole millimetres: crafted documents are refused, never thrown and never rounded", () => {
  const world = worldOf(L_ROOM, THREE_COLUMNS);

  it.each([
    [
      "a fractional centre on the selected column",
      "p-base",
      { alongMm: 300.5 },
    ],
    ["a fractional centre on the neighbour", "q-base", { alongMm: 900.5 }],
    ["an odd width on the neighbour", "q-base", { widthMm: 601 }],
    [
      "a quarter-millimetre centre on the far column",
      "r-base",
      { alongMm: 1500.25 },
    ],
  ])(
    "%s: no throw, and either a refusal that leaves the design alone or whole millimetres",
    (_name, id, change) => {
      const design = withPlacement(world, id, change);
      const crafted = { ...world, design };
      for (const target of ["p-base", "q-base", "r-base"]) {
        for (const towards of ["lower", "higher"] as const) {
          expect(() => moveInWorld(crafted, target, towards)).not.toThrow();
          const result = moveInWorld(crafted, target, towards);
          if (!result.ok) {
            expect(result.design, `${target} ${towards}`).toBe(design);
            continue;
          }
          for (const placement of result.design.placements) {
            const was = design.placements.find(
              ({ id: known }) => known === placement.id,
            );
            expect(
              Number.isInteger(placement.alongMm),
              `${target} ${towards}: ${placement.id}`,
            ).toBe(Number.isInteger(was?.alongMm));
          }
        }
      }
    },
  );

  it("names the fractional coordinate, and writes nothing, where the pair's own member stands off the grid", () => {
    const design = withPlacement(world, "r-base", { alongMm: 1500.25 });
    const crafted = { ...world, design };
    for (const [id, towards] of [
      ["q-base", "higher"],
      ["r-base", "lower"],
    ] as const) {
      const result = moveInWorld(crafted, id, towards);
      expect(result.ok, `${id} ${towards}`).toBe(false);
      if (result.ok) continue;
      expect(result.reason).toEqual({
        code: "NON_INTEGER_MILLIMETRES",
        params: { field: "alongMm", valueMm: 1500.25 },
      });
      expect(result.design).toBe(design);
    }
  });

  it("moves the pair and leaves a third column's off-grid centre exactly as it was, unrounded", () => {
    const design = withPlacement(world, "r-base", { alongMm: 1500.25 });
    const result = moveInWorld({ ...world, design }, "p-base", "higher");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const placement = result.design.placements.find(
      ({ id }) => id === "r-base",
    );
    expect(placement?.alongMm).toBe(1500.25);
  });
});

describe("stale and malformed column maps are refused, never thrown", () => {
  const world = worldOf(L_ROOM, THREE_COLUMNS);
  const settled = (() => {
    const result = moveInWorld(world, "p-base", "higher");
    if (!result.ok) throw new Error("fixture");
    return advancedBy(world, result);
  })();

  const crafted: readonly (readonly [string, ReadonlyMap<string, Column>])[] = [
    ["an empty map", new Map()],
    [
      "the map from before an accepted move, over the design after it",
      world.recordedColumns,
    ],
    ["the published face, over the recorded design", world.columns],
    ["a map that lost one key", new Map([...world.recordedColumns].slice(1))],
    [
      "a map holding only another wall's column",
      new Map(
        [...world.recordedColumns].map(([key, column]) => [
          key,
          { ...column, wall: "B" as const },
        ]),
      ),
    ],
    [
      "a map whose every key is bent by a metre",
      new Map(
        [...world.recordedColumns].map(([key, column]) => [
          `${key}!`,
          { ...column, key: `${key}!`, x: column.x + 1 },
        ]),
      ),
    ],
  ];

  it.each(crafted)("%s", (_name, columns) => {
    for (const [design, label] of [
      [world.design, "fresh"],
      [settled.design, "settled"],
    ] as const) {
      for (const id of ["p-base", "q-base", "r-base", "r-wall"]) {
        for (const towards of ["lower", "higher"] as const) {
          const run = () =>
            moveInWorld(world, id, towards, { design, columns });
          expect(run, `${label} ${id} ${towards}`).not.toThrow();
          const result = run();
          if (!result.ok) expect(result.design).toBe(design);
        }
      }
    }
  });

  it("refuses the pre-move map over the post-move design rather than writing a body under a key it does not hold", () => {
    const result = moveInWorld(world, "p-base", "higher", {
      design: settled.design,
      columns: world.recordedColumns,
    });
    if (result.ok) {
      const keys = new Set(result.effect.columns.keys());
      const after = advancedBy(settled, result);
      for (const record of after.records) {
        expect(keys.has(record.col), `${record.id} under ${record.col}`).toBe(
          true,
        );
      }
    }
  });
});

describe("fuzz: any perturbed generated kitchen is refused or moved in whole millimetres, and never throws", () => {
  const kitchens = SAMPLE_KITCHENS.filter((_k, index) => index % 4 === 1);

  it("holds over random fractional shifts, odd widths and dropped columns", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: kitchens.length - 1 }),
        fc.array(
          fc.record({
            pick: fc.nat(500),
            alongDelta: fc.constantFrom(0, 0.5, 0.25, 1, -1, 25, -50),
            widthDelta: fc.constantFrom(0, 1, -1, 50),
          }),
          { minLength: 1, maxLength: 4 },
        ),
        fc.nat(20),
        (kitchenIndex, edits, dropColumns) => {
          const base = kitchens[kitchenIndex]?.world;
          if (!base) return;
          const design = {
            ...base.design,
            placements: base.design.placements.map((placement, index) => {
              const edit = edits.find(
                ({ pick }) => pick % base.design.placements.length === index,
              );
              return edit
                ? {
                    ...placement,
                    alongMm: placement.alongMm + edit.alongDelta,
                    body: {
                      ...placement.body,
                      widthMm: placement.body.widthMm + edit.widthDelta,
                    },
                  }
                : placement;
            }),
          };
          const columns = new Map(
            [...base.recordedColumns].filter(
              (_e, index) => index % 21 !== dropColumns,
            ),
          );
          for (const placement of design.placements.slice(0, 18)) {
            for (const towards of ["lower", "higher"] as const) {
              const run = () =>
                moveInWorld(base, placement.id, towards, { design, columns });
              expect(run).not.toThrow();
              const result = run();
              if (!result.ok) {
                expect(result.design).toBe(design);
                continue;
              }
              for (const moved of result.design.placements) {
                const was = design.placements.find(({ id }) => id === moved.id);
                if (was && Number.isInteger(was.alongMm)) {
                  expect(Number.isInteger(moved.alongMm), moved.id).toBe(true);
                }
              }
            }
          }
        },
      ),
      { seed: 20_261_206, numRuns: 120 },
    );
  });
});

describe("positionActionsFor reads and never writes", () => {
  const { world } =
    SAMPLE_KITCHENS[8] ??
    (() => {
      throw new Error("sample");
    })();

  /** A map that throws on any write, so a mutation cannot hide in an equal-looking snapshot. */
  class ReadOnlyMap<K, V> extends Map<K, V> {
    constructor(entries: Iterable<readonly [K, V]>) {
      super();
      for (const [key, value] of entries) super.set(key, value);
    }
    override set(): this {
      throw new Error("a query wrote to the column map");
    }
    override delete(): boolean {
      throw new Error("a query deleted from the column map");
    }
    override clear(): void {
      throw new Error("a query cleared the column map");
    }
  }

  function deepFreeze<T>(value: T): T {
    if (
      typeof value === "object" &&
      value !== null &&
      !Object.isFrozen(value)
    ) {
      Object.freeze(value);
      for (const inner of Object.values(value)) deepFreeze(inner);
    }
    return value;
  }

  it("answers over a frozen design and a write-refusing map, and leaves both as they were", () => {
    const design = deepFreeze(structuredClone(world.design));
    const columns = new ReadOnlyMap(world.recordedColumns);
    const before = JSON.stringify([design, [...columns.entries()]]);
    for (const record of world.records) {
      expect(() =>
        positionActionsFor({
          design,
          catalog: world.catalog,
          columns,
          target: { kind: "placement", id: record.id },
        }),
      ).not.toThrow();
    }
    expect(JSON.stringify([design, [...columns.entries()]])).toBe(before);
  });

  it("is deterministic: the same input twice gives deep-equal answers", () => {
    for (const record of world.records) {
      const input = {
        design: world.design,
        catalog: world.catalog,
        columns: world.recordedColumns,
        target: { kind: "placement" as const, id: record.id },
      };
      expect(positionActionsFor(input)).toEqual(positionActionsFor(input));
    }
  });

  it("agrees with the command side by side on every body, a refusal carrying the command's own reason", () => {
    for (const { label, world: kitchen } of SAMPLE_KITCHENS) {
      for (const record of kitchen.records) {
        const actions = positionActionsFor({
          design: kitchen.design,
          catalog: kitchen.catalog,
          columns: kitchen.recordedColumns,
          target: { kind: "placement", id: record.id },
        });
        for (const towards of ["lower", "higher"] as const) {
          const result = moveOf(kitchen, record.id, towards);
          expect(
            actions?.move[towards],
            `${label}: ${record.id} ${towards}`,
          ).toEqual(
            result.ok
              ? {
                  status: "available",
                  acrossCorner: movedAcrossACorner(kitchen.design, result),
                }
              : {
                  status: "refused",
                  reason: result.reason,
                  towardCorner:
                    isACornerSide(
                      judgeMoveTowardCorner(kitchen, record, towards),
                    ) || result.reason.code === "MOVE_TOWARD_CORNER",
                },
          );
        }
      }
    }
  });

  it("offers nothing, and does not throw, for a stale or empty map", () => {
    for (const columns of [new Map<string, Column>(), world.columns]) {
      for (const record of world.records.slice(0, 20)) {
        expect(() =>
          positionActionsFor({
            design: world.design,
            catalog: world.catalog,
            columns,
            target: { kind: "placement", id: record.id },
          }),
        ).not.toThrow();
        const actions = positionActionsFor({
          design: world.design,
          catalog: world.catalog,
          columns: new Map(),
          target: { kind: "placement", id: record.id },
        });
        for (const side of ["lower", "higher"] as const) {
          expect(actions?.move[side].status, `${record.id} ${side}`).toBe(
            "refused",
          );
        }
      }
    }
  });
});
