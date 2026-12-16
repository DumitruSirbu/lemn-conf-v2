import { randomInt } from "node:crypto";

export const SEED_VARIABLE = "W9_PROPERTY_SEED";
/** fast-check takes any 32-bit integer; a random seed is drawn from the non-negative ones. */
const SEED_BOUND = 2 ** 31 - 1;

export interface ChosenSeed {
  readonly seed: number;
  readonly source: "environment" | "random";
}

/** The seed named by `W9_PROPERTY_SEED` when it is set (a replay), else a fresh random one; never silently a default. */
export function chooseSeed(
  environment: Readonly<Record<string, string | undefined>>,
  drawRandom: (bound: number) => number = (bound) => randomInt(0, bound),
): ChosenSeed {
  const named = environment[SEED_VARIABLE]?.trim();
  if (named === undefined || named === "") {
    return { seed: drawRandom(SEED_BOUND), source: "random" };
  }
  const seed = Number(named);
  if (
    !/^-?\d+$/.test(named) ||
    !Number.isSafeInteger(seed) ||
    Math.abs(seed) > SEED_BOUND
  ) {
    throw new Error(
      `${SEED_VARIABLE} must be a whole number of at most ${String(SEED_BOUND)} in size, not ${JSON.stringify(named)}`,
    );
  }
  return { seed, source: "environment" };
}
