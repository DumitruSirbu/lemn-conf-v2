// The tops an adapted preset is given over its tall bodies (ADR 0193 decision 6), switchable for tests. Install
// `vi.mock` of `preset/over-tall-tops.js` in the test file (it is hoisted per file), then wrap one synchronous
// adaptation in `withoutThePresetTops`: while off, the step adds nothing and the rest of the adaptation is untouched,
// so the live answer must equal the off answer plus the tops alone. `withThePresetTopsFailing` makes the step throw
// or hand back a world that cannot be held, for the rule that the tops are never a reason to withhold a preset.
import type * as OverTallTops from "../../src/preset/over-tall-tops.js";

type StepMode = "live" | "off" | "throwing" | "unholdable";

const state: { isMockInstalled: boolean; mode: StepMode } = {
  isMockInstalled: false,
  mode: "live",
};

/** The step's module under the mock: the real step while the switch is on, the world untouched while it is off. */
export function withTheTopsStepSwitchable(
  real: typeof OverTallTops,
): typeof OverTallTops {
  state.isMockInstalled = true;
  return {
    ...real,
    withTheTopsHung: (world, tools) => {
      switch (state.mode) {
        case "off":
          return world;
        case "throwing":
          throw new Error("the tops step was made to fail");
        case "unholdable":
          return withNothingPlaced(world);
        case "live":
          return real.withTheTopsHung(world, tools);
      }
    },
  };
}

/** `adapt`'s answer with the step switched off, and the switch left as it was found. Synchronous `adapt` only: a
 *  promise would settle after the switch is back on. Throws where the mock is not installed. */
export function withoutThePresetTops<T>(adapt: () => T): T {
  return answeredWhile("off", adapt);
}

/** `adapt`'s answer with the step failing: by throwing, or by returning a design that cannot be held (no kitchen at
 *  all). Same rules as `withoutThePresetTops`. */
export function withThePresetTopsFailing<T>(
  how: "throwing" | "unholdable",
  adapt: () => T,
): T {
  return answeredWhile(how, adapt);
}

function answeredWhile<T>(mode: StepMode, adapt: () => T): T {
  if (!state.isMockInstalled) {
    throw new Error(
      "the preset tops switch needs vi.mock of preset/over-tall-tops.js: without it the answer would be the live one",
    );
  }
  const wasMode = state.mode;
  state.mode = mode;
  try {
    const answer = adapt();
    if (typeof (answer as { then?: unknown } | null)?.then === "function") {
      throw new Error("a synchronous adaptation only");
    }
    return answer;
  } finally {
    state.mode = wasMode;
  }
}

/** The world with nothing placed: a design that is not a kitchen at any depth (no sink, no hob). */
function withNothingPlaced(
  world: Parameters<typeof OverTallTops.withTheTopsHung>[0],
): ReturnType<typeof OverTallTops.withTheTopsHung> {
  return { ...world, design: { ...world.design, placements: [] } };
}
