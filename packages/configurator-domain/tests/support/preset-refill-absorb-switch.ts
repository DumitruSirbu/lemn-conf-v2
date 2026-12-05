// The preset refill's absorb switch, for tests. Install `vi.mock` of `preset/refill-tile-absorb.js` in the test file
// (it is hoisted per file), then wrap one synchronous adaptation in `withoutThePresetRefillAbsorb`: while off, the
// refill plans a bare remainder tile, and nothing else about it changes.
import type * as RefillTileAbsorb from "../../src/preset/refill-tile-absorb.js";

const state = { isMockInstalled: false, isOff: false };

/** The absorb's module under the mock: the real question while the switch is on, "no" while it is off. */
export function withTheRefillTileAbsorbSwitchable(
  real: typeof RefillTileAbsorb,
): typeof RefillTileAbsorb {
  state.isMockInstalled = true;
  return {
    ...real,
    canTheRefillTileTake: (tile, remainderMm, reading) =>
      !state.isOff && real.canTheRefillTileTake(tile, remainderMm, reading),
  };
}

/** `adapt`'s answer with the absorb switched off, and the switch left as it was found. Synchronous `adapt` only:
 *  a promise would settle after the switch is back on. Throws where the mock is not installed. */
export function withoutThePresetRefillAbsorb<T>(adapt: () => T): T {
  if (!state.isMockInstalled) {
    throw new Error(
      "the preset absorb switch needs vi.mock of preset/refill-tile-absorb.js: without it the answer would be the live one",
    );
  }
  const wasOff = state.isOff;
  state.isOff = true;
  try {
    const answer = adapt();
    if (typeof (answer as { then?: unknown } | null)?.then === "function") {
      throw new Error("a synchronous adaptation only");
    }
    return answer;
  } finally {
    state.isOff = wasOff;
  }
}
