// Ordinary moves are accepted on any generated room (ADR 0191 d1, d3), not only on a fixed sample: random L, linear and U
// rooms at both cabinet depths. Each is judged by `move-oracle.ts`'s reading of the document, each accepted move must be
// sound, and its saved document must reload equal.
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { DesignRoom } from "../../src/design.js";
import { classifyMove, REFUSAL_OF_CLASS } from "../support/move-oracle.js";
import {
  expectAcceptedMoveSound,
  moveOf,
  Tally,
} from "../support/move-properties.js";
import {
  advancedBy,
  generatedWorld,
  type MoveWorld,
} from "../support/move-world.js";
import { expectReloadEqualsHeld } from "../support/move-room-worlds.js";

const roomArb: fc.Arbitrary<DesignRoom> = fc.oneof(
  fc.record({
    shape: fc.constant("L" as const),
    widthMm: fc.integer({ min: 24, max: 60 }).map((n) => n * 100),
    depthMm: fc.integer({ min: 22, max: 42 }).map((n) => n * 100),
    heightMm: fc.constant(2600),
    cornerDirection: fc.constantFrom("left" as const, "right" as const),
  }),
  fc.record({
    shape: fc.constant("linear" as const),
    widthMm: fc.integer({ min: 24, max: 60 }).map((n) => n * 100),
    depthMm: fc.constant(3400),
    heightMm: fc.constant(2600),
  }),
  fc.record({
    shape: fc.constant("U" as const),
    widthMm: fc.integer({ min: 32, max: 60 }).map((n) => n * 100),
    depthMm: fc.integer({ min: 26, max: 40 }).map((n) => n * 100),
    wallCMm: fc.integer({ min: 26, max: 50 }).map((n) => n * 100),
    heightMm: fc.constant(2600),
  }),
);

function worldOrUndefined(
  room: DesignRoom,
  depthMm: number,
): MoveWorld | undefined {
  try {
    return generatedWorld(room, depthMm);
  } catch {
    return undefined;
  }
}

describe("ordinary moves over random generated rooms", () => {
  it("accepts every ordinary move, refuses the rest for the oracle's reason, and every accepted move is sound and reloads equal", () => {
    const tally = new Tally();
    let rooms = 0;
    fc.assert(
      fc.property(roomArb, fc.constantFrom(600, 700), (room, depthMm) => {
        const world = worldOrUndefined(room, depthMm);
        if (!world) return;
        rooms += 1;
        for (const record of world.records) {
          for (const towards of ["lower", "higher"] as const) {
            const name = `${JSON.stringify(room)}@${String(depthMm)} ${record.id} ${towards}`;
            const result = moveOf(world, record.id, towards);
            const verdict = classifyMove(world, record, towards);
            const expected = REFUSAL_OF_CLASS[verdict.kind];
            if (result.ok) {
              expect(expected, name).toBeUndefined();
              expectAcceptedMoveSound(world, record, towards, result, tally);
              expectReloadEqualsHeld(advancedBy(world, result), name);
              continue;
            }
            expect(result.design, name).toBe(world.design);
            expect(result.reason.code, name).toBe(expected);
          }
        }
      }),
      { seed: 20_261_208, numRuns: 40 },
    );
    expect(rooms).toBeGreaterThan(25);
  });
});
