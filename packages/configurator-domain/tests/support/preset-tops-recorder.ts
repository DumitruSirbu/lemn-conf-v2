// What the tops step is handed, kept for the test to read: the world as the refill left it. Install `vi.mock` of
// `preset/over-tall-tops.js` in the test file with `withTheTopsStepRecorded`, which keeps the switch of
// `preset-tops-switch.ts` working under it.
import type * as OverTallTops from "../../src/preset/over-tall-tops.js";
import type { Design } from "../../src/index.js";
import { withTheTopsStepSwitchable } from "./preset-tops-switch.js";

export interface RecordedTopsCall {
  /** The design the step was handed: the preset in the room, after the room's subtraction and the refill. */
  readonly beforeTheTops: Design;
  /** The design the step returned. */
  readonly afterTheTops: Design;
}

const recorded: RecordedTopsCall[] = [];

export function withTheTopsStepRecorded(
  real: typeof OverTallTops,
): typeof OverTallTops {
  const switchable = withTheTopsStepSwitchable(real);
  return {
    ...switchable,
    withTheTopsHung: (world, input) => {
      const hung = switchable.withTheTopsHung(world, input);
      recorded.push({ beforeTheTops: world.design, afterTheTops: hung.design });
      return hung;
    },
  };
}

/** What the step was handed while `adapt` ran: one call per adaptation that reached the step. */
export function recordedWhile<T>(adapt: () => T): {
  readonly answer: T;
  readonly calls: readonly RecordedTopsCall[];
} {
  const before = recorded.length;
  const answer = adapt();
  const calls = recorded.splice(before);
  return { answer, calls };
}
