// A switch over the frame-overlap guard of a width growth (`createsAFrameOverlap`, ADR 0192), so one process can
// answer the same growth with and without it. A test file installs it with one line, because `vi.mock` must sit in
// the file it applies to:
//
//   vi.mock("../../src/commands/validate-width-result.js", async (importOriginal) =>
//     (await import("../support/growth-guard-switch.js")).switchableGuard(await importOriginal()));
//
// Guard-off is a valid baseline for the command before the guard existed only because the guard is a single call,
// gated on a growth, as the last check of an attempt: with it answering `false` every attempt reaches `ok` exactly
// where it did without the call.
import type * as ValidateWidthResult from "../../src/commands/validate-width-result.js";

const guardState = { isOn: true };

/** Runs `run` with the guard answering "no collision" and restores it afterwards, even when `run` throws. */
export function withGuardDisabled<T>(run: () => T): T {
  guardState.isOn = false;
  try {
    return run();
  } finally {
    guardState.isOn = true;
  }
}

export function isGuardOn(): boolean {
  return guardState.isOn;
}

export function switchableGuard(
  real: typeof ValidateWidthResult,
): typeof ValidateWidthResult {
  return {
    ...real,
    createsAFrameOverlap: (before, after) =>
      guardState.isOn && real.createsAFrameOverlap(before, after),
  };
}
