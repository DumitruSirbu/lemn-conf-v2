// What every measurement shares: the fake probe the domain's own tests run against, and the event-loop yield.
import { setImmediate as yieldToEventLoop } from "node:timers/promises";
import { createFakeProbeFactory } from "../../tests/support/fake-probe.ts";

export const probeFactory = createFakeProbeFactory();

/** A sweep is synchronous computation for minutes. Without a yield, vitest's worker cannot answer its parent's
 *  heartbeat and the run ends with an "onTaskUpdate" timeout (an unhandled error, so a non-zero exit). */
const ROOMS_BETWEEN_YIELDS = 25;

/**
 * Lets the event loop run once every `ROOMS_BETWEEN_YIELDS` rooms.
 * @param {number} roomsDone
 * @returns {Promise<void>}
 */
export async function yieldEvery(roomsDone) {
  if (roomsDone % ROOMS_BETWEEN_YIELDS === 0) await yieldToEventLoop();
}
