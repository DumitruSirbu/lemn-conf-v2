// One world per refusal a move can produce, each built so that code is the only one it can answer. A corner side
// that has no column past the corner refuses `MOVE_TOWARD_CORNER`; one whose partner is another width refuses
// `MOVE_ACROSS_CORNER_WIDTH_DIFFERS` (ADR 0195). Shared by the
// totality sweep, which needs every code reached through the real command.
import { moveColumn } from "../../src/commands/move-column.js";
import type { MoveColumnResult } from "../../src/commands/move-column.js";
import type { MoveSide } from "../../src/commands/rejection.js";
import type { Design } from "../../src/design.js";
import type { Column } from "../../src/void-engine.js";
import { fixtureWorld, hoodBesideBareBases } from "./move-fixtures.js";
import {
  generatedWorld,
  MOVE_OCCURRED_AT,
  type MoveWorld,
} from "./move-world.js";

export interface MoveRefusalWitness {
  readonly design: Design;
  readonly run: () => MoveColumnResult;
}

function witness(
  world: MoveWorld,
  placementId: string,
  towards: MoveSide,
  columns: ReadonlyMap<string, Column> = world.recordedColumns,
): MoveRefusalWitness {
  return {
    design: world.design,
    run: () =>
      moveColumn({
        design: world.design,
        catalog: world.catalog,
        columns,
        target: { kind: "placement", id: placementId },
        towards,
        occurredAt: MOVE_OCCURRED_AT,
      }),
  };
}

export function moveRefusalWitnesses() {
  const run = fixtureWorld([
    { id: "S", alongMm: 300, widthMm: 600 },
    { id: "X", alongMm: 900, widthMm: 600 },
    { id: "Y", alongMm: 1400, widthMm: 400 },
  ]);
  const underUppers = fixtureWorld([
    { id: "N", alongMm: 500, widthMm: 600 },
    { id: "A800", alongMm: 1200, widthMm: 800, levels: { wall: undefined } },
    { id: "U1", alongMm: 1000, widthMm: 400, levels: { base: undefined } },
    { id: "U2", alongMm: 1400, widthMm: 400, levels: { base: undefined } },
    { id: "M", alongMm: 1900, widthMm: 600 },
  ]);
  const kitchen = generatedWorld({
    shape: "L",
    widthMm: 3400,
    depthMm: 3000,
    heightMm: 2600,
  });
  const nothingPastTheCorner = generatedWorld({
    shape: "L",
    widthMm: 3000,
    depthMm: 1000,
    heightMm: 2600,
  });
  const narrowerPastTheCorner = generatedWorld({
    shape: "L",
    widthMm: 3000,
    depthMm: 1300,
    heightMm: 2600,
  });
  const keyTaken = new Map(run.recordedColumns);
  const sourceColumn = [...keyTaken.values()][0];
  if (sourceColumn) {
    keyTaken.set("A|1.30", { ...sourceColumn, key: "A|1.30", x: 3.4 });
  }
  return {
    MOVE_NO_NEIGHBOUR: witness(run, "S-base", "lower"),
    MOVE_TOWARD_CORNER: witness(
      nothingPastTheCorner,
      firstBeyondTheCorner(nothingPastTheCorner),
      "lower",
    ),
    MOVE_ACROSS_CORNER_WIDTH_DIFFERS: witness(
      narrowerPastTheCorner,
      firstBeyondTheCorner(narrowerPastTheCorner),
      "lower",
    ),
    MOVE_CORNER_IS_STRUCTURAL: witness(kitchen, cornerBody(kitchen), "higher"),
    MOVE_COLUMNS_NOT_ALIGNED: witness(underUppers, "A800-base", "higher"),
    MOVE_HOOD_OVERLAPS: witness(hoodBesideBareBases(), "H-base", "lower"),
    MOVE_KEY_COLLISION: witness(run, "X-base", "higher", keyTaken),
  } as const;
}

function cornerBody(world: MoveWorld): string {
  const corner = world.records.find((record) => record.corner);
  if (!corner) throw new Error("no corner body");
  return corner.id;
}

/** The base on wall A nearest the corner that is not itself the corner. */
function firstBeyondTheCorner(world: MoveWorld): string {
  const bases = world.records
    .filter(
      (record) =>
        record.wall === "A" && record.band === "base" && !record.corner,
    )
    .sort((left, right) => left.frame.x - right.frame.x);
  const first = bases[0];
  if (!first) throw new Error("no base on wall A");
  return first.id;
}
