/**
 * How long the provisioning store waits (M23 W5 plan D6). Two limits, each with its own `AbortSignal`, because one shared
 * limit could end the settlement after a batch had committed: the attempt (read the row, draw the id, send the batch) is
 * limited by the first, and the settlement (the three reads that say what the row now holds, and `readLink`) starts its
 * own, from zero, when it begins.
 */

/** The attempt: the row's read, the draw of the id and the batch, which a cold start and the two repeats of a read can fill. */
export const ATTEMPT_DEADLINE_MS = 10_000;

/** The settlement, and `readLink`: the snapshot directory's figure, which covers a read's own repeats and a cold start. */
export const SETTLEMENT_DEADLINE_MS = 5_000;

/** `setTimeout` keeps a delay in 31 bits and fires at once for a larger one. */
const LONGEST_DELAY_MS = 2_147_483_647;

/** The attempt to make the organization ran past its deadline. Its name is what an operator's log line keeps of it. */
export class AttemptDeadlineError extends Error {
  constructor() {
    super("The attempt to make the organization ran past its deadline.");
    this.name = "AttemptDeadlineError";
  }
}

/** The settlement, or the read of a link, ran past its deadline: the call has no answer to give. */
export class SettlementDeadlineError extends Error {
  constructor() {
    super("The settlement of the link ran past its deadline.");
    this.name = "SettlementDeadlineError";
  }
}

/** A limit: how long, and what the work is told it ran into. */
export interface Deadline {
  readonly milliseconds: number;
  readonly expiredWith: () => Error;
}

/** Refuses a limit that `setTimeout` would not keep: none, a fraction, a negative one or one past 31 bits. */
export function requireDeadlineMilliseconds(
  optionName: string,
  milliseconds: number,
): number {
  if (
    !Number.isSafeInteger(milliseconds) ||
    milliseconds <= 0 ||
    milliseconds > LONGEST_DELAY_MS
  ) {
    throw new RangeError(
      `${optionName} must be a whole number of milliseconds from 1 to ${String(LONGEST_DELAY_MS)}.`,
    );
  }
  return milliseconds;
}

/**
 * Runs `work` with a signal and answers what it answers, or rejects with `deadline.expiredWith()` once the limit has
 * passed, whether or not `work` ever looks at its signal: the call is raced, the deadline's error is the rejection, and
 * only then is the signal aborted with that same error as its reason.
 *
 * `work` is abandoned, not stopped, when the limit passes: a transport that ignores the abort goes on, and a step of it
 * that comes later must look at the signal before it sends anything. The race holds a handler on `work`, so an
 * abandoned call that rejects later is handled and never reaches the process as an unhandled rejection. The timer is
 * cleared on every way out, so none outlives the call.
 */
export async function runWithinDeadline<Result>(
  deadline: Deadline,
  work: (signal: AbortSignal) => Promise<Result>,
): Promise<Result> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expiry = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      const expired = deadline.expiredWith();
      reject(expired);
      controller.abort(expired);
    }, deadline.milliseconds);
  });
  try {
    return await Promise.race([work(controller.signal), expiry]);
  } finally {
    clearTimeout(timer);
  }
}
