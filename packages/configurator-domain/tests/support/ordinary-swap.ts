// What an ordinary swap leaves behind, worked out from the stored document: it is accepted, no body changes wall, and
// the pressed column moves along its own wall by exactly the width of the column it swaps with. A jump over a corner
// breaks the middle claim, so a test that says "this side is not a corner side" asserts it by this.
import { expect } from "vitest";

import type { MoveSide } from "../../src/commands/rejection.js";
import { spanOfPlacement, wallsOf } from "./move-fixtures.js";
import { classifyMove, widthOf } from "./move-oracle.js";
import { moveOf } from "./move-properties.js";
import type { MoveWorld } from "./move-world.js";

export function expectAnOrdinarySwap(
  world: MoveWorld,
  placementId: string,
  towards: MoveSide,
): void {
  const record = world.records.find(({ id }) => id === placementId);
  if (!record) throw new Error(`no record ${placementId}`);
  const { neighbour } = classifyMove(world, record, towards);
  if (!neighbour) throw new Error(`${placementId} ${towards} abuts nothing`);
  const result = moveOf(world, placementId, towards);
  if (!result.ok) {
    throw new Error(
      `${placementId} ${towards} was refused: ${result.reason.code}`,
    );
  }

  expect(wallsOf(result.design), `${placementId} ${towards}`).toEqual(
    wallsOf(world.design),
  );
  const stepMm =
    spanOfPlacement(result.design, placementId).leftMm -
    spanOfPlacement(world.design, placementId).leftMm;
  expect(stepMm, `${placementId} ${towards}`).toBe(
    (towards === "higher" ? 1 : -1) * widthOf(neighbour),
  );
}
