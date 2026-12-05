// Switches for ADR 0167's two generator passes, the free-end fill and (Amendment C) the run-end absorb, so a test can
// ask for the kitchen made without either or both. Install the `vi.mock`s of the pass you switch, as
// `generate-kitchen.run-end-absorb.property.test.ts` does for both, then wrap one synchronous generation in
// `beforeAdr0167`, `withoutTheRunEndAbsorb` or `withoutTheFreeEndFill`. Off is not the generator before ADR 0167 for
// a U: its wall-A fill left the composer for the pass (D7).
import { onTestFinished } from "vitest";

import type * as FreeEndFill from "../../src/generation/free-end-fill.js";
import type * as RunEndAbsorb from "../../src/generation/run-end-absorb.js";

type Pass = "fill" | "absorb";

const BOTH_PASSES: readonly Pass[] = ["fill", "absorb"];
const isMockInstalled: Record<Pass, boolean> = { fill: false, absorb: false };
const isPassOff: Record<Pass, boolean> = { fill: false, absorb: false };

/** The pass's module under the mock: the real pass while the switch is on, the identity while it is off. */
export function withTheFreeEndFillSwitchable(
  real: typeof FreeEndFill,
): typeof FreeEndFill {
  isMockInstalled.fill = true;
  return {
    ...real,
    withTheFreeEndsFilled: (plan, rule) =>
      isPassOff.fill ? plan : real.withTheFreeEndsFilled(plan, rule),
  };
}

/** The absorb's module under the mock: the real absorb while the switch is on, the plan untouched and nothing
 *  logged while it is off. */
export function withTheRunEndAbsorbSwitchable(
  real: typeof RunEndAbsorb,
): typeof RunEndAbsorb {
  isMockInstalled.absorb = true;
  return {
    ...real,
    withTheRunEndsAbsorbed: (plan, rule) =>
      isPassOff.absorb
        ? { plan, absorbs: [] }
        : real.withTheRunEndsAbsorbed(plan, rule),
  };
}

/** `generate`'s answer from the generator as it stood before ADR 0167, and the switch left as it was found.
 *  **Synchronous `generate` only**: the switch is restored when `generate` returns, so a promise would be
 *  awaited with the pass back on and the answer would silently be the live one; it is refused. Throws where
 *  the mock is not installed, for the same reason. */
export function beforeAdr0167<T>(generate: () => T): T {
  return generatedWithOff(BOTH_PASSES, generate);
}

/** `generate`'s answer with the run-end absorb alone switched off: the generator as it stood before Amendment C,
 *  the fill still on. Same rules as `beforeAdr0167`. */
export function withoutTheRunEndAbsorb<T>(generate: () => T): T {
  return generatedWithOff(["absorb"], generate);
}

/** `generate`'s answer with the free-end fill alone switched off, the run-end absorb still on. Same rules as
 *  `beforeAdr0167`. */
export function withoutTheFreeEndFill<T>(generate: () => T): T {
  return generatedWithOff(["fill"], generate);
}

/** For one test that compares with a recording of an earlier generator: the pass is off for that test and back
 *  to what it was when the test ends, so the file's other tests run on the shipped generator. */
export function theGeneratorBeforeAdr0167(): void {
  refuseWhereAMockIsNotInstalled(BOTH_PASSES);
  const wasOff = { ...isPassOff };
  for (const pass of BOTH_PASSES) isPassOff[pass] = true;
  onTestFinished(() => {
    Object.assign(isPassOff, wasOff);
  });
}

function generatedWithOff<T>(passes: readonly Pass[], generate: () => T): T {
  refuseWhereAMockIsNotInstalled(passes);
  const wasOff = { ...isPassOff };
  for (const pass of passes) isPassOff[pass] = true;
  try {
    const answer = generate();
    refuseAnAnswerStillInFlight(answer);
    return answer;
  } finally {
    Object.assign(isPassOff, wasOff);
  }
}

function refuseAnAnswerStillInFlight(answer: unknown): void {
  if (typeof (answer as { then?: unknown } | null)?.then !== "function") return;
  throw new Error(
    "an earlier generator takes a synchronous generate: a promise would settle after the pass is switched back on",
  );
}

function refuseWhereAMockIsNotInstalled(passes: readonly Pass[]): void {
  const missing = passes.filter((pass) => !isMockInstalled[pass]);
  if (missing.length === 0) return;
  throw new Error(
    `an earlier generator needs the mock of the ${missing.join(" and the ")} pass (free-end-fill.js, run-end-absorb.js): without it the plan would be the live one`,
  );
}
