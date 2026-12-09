// ADR 0191 and M15 AC-M13: the position row's move verdict is the command's own answer. A side is offered if and
// only if `moveColumn` accepts it, and a refused side carries the refusal whole.
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { moveColumn } from "../../src/commands/move-column.js";
import type { MoveSide } from "../../src/commands/rejection.js";
import {
  positionActionsFor,
  type MoveVerdict,
} from "../../src/queries/position-actions.js";
import { DISCARDED_OCCURRED_AT } from "../../src/queries/width-options.js";
import {
  hoodBesideBareBases,
  hoodBetweenBareBases,
} from "../support/move-fixtures.js";
import { movedAcrossACorner, moveOf } from "../support/move-properties.js";
import {
  applyEditorStep,
  chosen,
  editorStepArb,
  SAMPLE_KITCHENS,
} from "../support/move-sequences.js";
import { type MoveWorld } from "../support/move-world.js";

const SIDES: readonly MoveSide[] = ["lower", "higher"];

function actionsOf(world: MoveWorld, placementId: string) {
  return positionActionsFor({
    design: world.design,
    catalog: world.catalog,
    columns: world.recordedColumns,
    target: { kind: "placement", id: placementId },
  });
}

/** What the command says of one side, read as a verdict. */
function commandsVerdict(
  world: MoveWorld,
  placementId: string,
  towards: MoveSide,
): MoveVerdict {
  const result = moveColumn({
    design: world.design,
    catalog: world.catalog,
    columns: world.recordedColumns,
    target: { kind: "placement", id: placementId },
    towards,
    occurredAt: DISCARDED_OCCURRED_AT,
  });
  if (!result.ok) return { status: "refused", reason: result.reason };
  return {
    status: "available",
    acrossCorner: movedAcrossACorner(world.design, result),
  };
}

function expectEveryVerdictIsTheCommands(world: MoveWorld): number {
  let sides = 0;
  for (const record of world.records) {
    const actions = actionsOf(world, record.id);
    for (const towards of SIDES) {
      expect(actions?.move[towards], `${record.id} ${towards}`).toEqual(
        commandsVerdict(world, record.id, towards),
      );
      sides += 1;
    }
  }
  return sides;
}

describe("AC-M13: offered if and only if the command accepts", () => {
  it("answers each side of every placement of the sample rooms with the command's own result", () => {
    let sides = 0;
    let offered = 0;
    let refused = 0;
    for (const { world } of SAMPLE_KITCHENS) {
      sides += expectEveryVerdictIsTheCommands(world);
      for (const record of world.records) {
        for (const towards of SIDES) {
          const verdict = actionsOf(world, record.id)?.move[towards];
          if (verdict?.status === "available") offered += 1;
          else refused += 1;
        }
      }
    }

    expect(sides).toBeGreaterThan(1_000);
    expect(offered).toBeGreaterThan(500);
    expect(refused).toBeGreaterThan(500);
  });

  it("answers the same in any state an editor session reaches", () => {
    let sides = 0;
    fc.assert(
      fc.property(
        fc.constantFrom(...SAMPLE_KITCHENS),
        fc.array(editorStepArb, { maxLength: 14 }),
        (kitchen, steps) => {
          let world = kitchen.world;
          for (const step of steps) world = applyEditorStep(world, step);
          sides += expectEveryVerdictIsTheCommands(world);
        },
      ),
      { seed: 20_261_204, numRuns: 80 },
    );

    expect(sides).toBeGreaterThan(2_000);
  });

  it("carries a hood's refusal where no rule read off the neighbours alone would see it", () => {
    const world = hoodBesideBareBases();

    const actions = actionsOf(world, "H-base");

    const lower = actions?.move.lower;
    expect(lower?.status).toBe("refused");
    expect(lower?.status === "refused" ? lower.reason.code : undefined).toBe(
      "MOVE_HOOD_OVERLAPS",
    );
    const higher = actions?.move.higher;
    expect(higher?.status === "refused" ? higher.reason.code : undefined).toBe(
      "MOVE_HOOD_OVERLAPS",
    );
    expect(actionsOf(hoodBetweenBareBases(), "H-base")?.move.higher).toEqual({
      status: "available",
      acrossCorner: false,
    });
  });

  it("is decided by running the command: the same refusal as the command's, on a corner too", () => {
    const { world } = SAMPLE_KITCHENS[1] ?? { world: undefined };
    if (!world) throw new Error("no sample kitchen");
    const corner = world.records.find((record) => record.corner);
    if (!corner) throw new Error("no corner body");

    const actions = actionsOf(world, corner.id);

    for (const towards of SIDES) {
      const result = moveOf(world, corner.id, towards);
      expect(result.ok).toBe(false);
      expect(actions?.move[towards]).toEqual({
        status: "refused",
        reason: result.ok ? undefined : result.reason,
      });
    }
  });
});

describe("what the row has nothing to say about", () => {
  const world = chosen(SAMPLE_KITCHENS, 0)?.world;

  it("answers nothing for a void or a target that no longer resolves", () => {
    if (!world) throw new Error("no sample kitchen");
    const opening = world.voids[0];

    expect(
      positionActionsFor({
        design: world.design,
        catalog: world.catalog,
        columns: world.recordedColumns,
        target: { kind: "void", id: opening?.id ?? "v" },
      }),
    ).toBeUndefined();
    expect(actionsOf(world, "no-such-placement")).toBeUndefined();
  });

  it("without a probe, publishes the move half only: *Extinde* needs the probe a resize is judged with", () => {
    if (!world) throw new Error("no sample kitchen");
    const first = world.records[0];
    if (!first) throw new Error("no record");

    expect(Object.keys(actionsOf(world, first.id) ?? {})).toEqual(["move"]);
  });
});
