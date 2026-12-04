// What every measurement shares: the fake probe, and the one timestamp the generated designs and commands carry.
import { setImmediate as yieldToEventLoop } from "node:timers/promises";
import { createFakeProbeFactory } from "../../tests/support/fake-probe.ts";

export const probeAt = createFakeProbeFactory();
export const OCCURRED_AT = "2026-12-04T12:00:00.000Z";

/** A sweep is synchronous computation for minutes. Without a yield, vitest's worker cannot answer its parent's
 *  heartbeat and the run ends with an "onTaskUpdate" timeout (an unhandled error, so a non-zero exit). */
const ROOMS_BETWEEN_YIELDS = 200;

/**
 * Lets the event loop run once every `ROOMS_BETWEEN_YIELDS` rooms.
 * @param {number} roomsDone
 * @returns {Promise<void>}
 */
export async function yieldEvery(roomsDone) {
  if (roomsDone % ROOMS_BETWEEN_YIELDS === 0) await yieldToEventLoop();
}
