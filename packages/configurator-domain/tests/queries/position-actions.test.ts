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
import {
  isACornerSide,
  judgeMoveTowardCorner,
} from "../support/corner-jump-oracle.js";
import {
  columnFrom,
  craftedWorld,
  CRAFTED_L_ROOM,
} from "../support/corner-jump-worlds.js";
import { movedAcrossACorner, moveOf } from "../support/move-properties.js";
import {
  applyEditorStep,
  chosen,
  editorStepArb,
  SAMPLE_KITCHENS,
} from "../support/move-sequences.js";
import { generatedWorld, type MoveWorld } from "../support/move-world.js";

const FAR_LEG_ID = "FAR-LEG";

/** The generated L's wall-A corner leg, copied to stand 2100 mm along the wall: an L's one corner is always the
 *  left one, so this piece still belongs to it though it is at the far end. */
function farCornerLeg() {
  const base = generatedWorld(CRAFTED_L_ROOM, 600);
  const leg = base.design.placements.find(
    (placement) =>
      placement.wall === "A" &&
      base.records.find(({ id }) => id === placement.id)?.corner,
  );
  if (!leg) throw new Error("no corner piece on wall A");
  return { ...leg, id: FAR_LEG_ID, alongMm: 2100 + leg.body.widthMm / 2 };
}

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
  if (!result.ok) {
    return {
      status: "refused",
      reason: result.reason,
      towardCorner: facesACornerByTheDocument(world, placementId, towards),
    };
  }
  return {
    status: "available",
    acrossCorner: movedAcrossACorner(world.design, result),
  };
}

/** Read from the stored document by the oracle, never by the command's own helpers: a corner beside the column, or
 *  the command's own refusal for a corner piece abutting. */
function facesACornerByTheDocument(
  world: MoveWorld,
  placementId: string,
  towards: MoveSide,
): boolean {
  const record = world.records.find(({ id }) => id === placementId);
  if (!record) throw new Error(`no record ${placementId}`);
  const result = moveOf(world, placementId, towards);
  return (
    isACornerSide(judgeMoveTowardCorner(world, record, towards)) ||
    (!result.ok && result.reason.code === "MOVE_TOWARD_CORNER")
  );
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

  it("says a refusal faces no corner when nothing there is a corner: no neighbour, or the column is itself structural", () => {
    const codesWithoutACorner = [
      "MOVE_NO_NEIGHBOUR",
      "MOVE_CORNER_IS_STRUCTURAL",
    ];
    const seen = new Set<string>();
    for (const { world } of SAMPLE_KITCHENS) {
      for (const record of world.records) {
        for (const towards of SIDES) {
          const verdict = actionsOf(world, record.id)?.move[towards];
          if (verdict?.status !== "refused") continue;
          if (!codesWithoutACorner.includes(verdict.reason.code)) continue;
          seen.add(verdict.reason.code);
          expect(verdict.towardCorner, `${record.id} ${towards}`).toBe(false);
        }
      }
    }
    expect([...seen].sort()).toEqual([...codesWithoutACorner].sort());
  });

  // Fails if: the flag drops the column abutting on the side that holds a corner piece, which the swap refuses as
  // `MOVE_TOWARD_CORNER` though no corner stands beside the selected column on that side (an L's one corner is
  // always the left one, so a corner piece at the far end of wall A is never "beside" a column moving higher).
  it("says a side faces a corner when the column abutting it is a corner piece, though no corner is beside it", () => {
    const world = craftedWorld({
      room: CRAFTED_L_ROOM,
      columns: [columnFrom("S", "A", 1500, 600)],
      extra: [farCornerLeg()],
    });
    const selected = world.records.find(({ id }) => id === "S-base");
    if (!selected) throw new Error("no selected record");

    const higher = actionsOf(world, "S-base")?.move.higher;

    expect(
      isACornerSide(judgeMoveTowardCorner(world, selected, "higher")),
    ).toBe(false);
    expect(higher).toMatchObject({
      status: "refused",
      reason: { code: "MOVE_TOWARD_CORNER" },
      towardCorner: true,
    });
  });

  // Fails if: the flag is answered for a selected column that holds a corner piece, which never moves and is
  // refused as structural before any corner is looked for, so it faces no corner whichever way it is pressed.
  it("says a corner piece's own refusal faces no corner, though a corner stands beside it", () => {
    const world = craftedWorld({
      room: CRAFTED_L_ROOM,
      columns: [],
      extra: [farCornerLeg()],
    });

    const lower = actionsOf(world, FAR_LEG_ID)?.move.lower;

    expect(lower).toMatchObject({
      status: "refused",
      reason: { code: "MOVE_CORNER_IS_STRUCTURAL" },
      towardCorner: false,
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
        towardCorner: false,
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
