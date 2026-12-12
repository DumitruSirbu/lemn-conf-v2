import { isNeonDbError } from "./open-database.js";
import { retryOnTransientFailure } from "./retry-on-transient-failure.js";
import type { Attempt } from "./retry-on-transient-failure.js";

/**
 * Which failures a send may be repeated after. A repeat can follow a statement that already committed, so a store whose
 * write is not idempotent picks a narrower policy than ADR 0145's default (ADR 0149 for the rate-limit upsert, ADR 0162
 * for the CSP ring).
 *
 * - `any-transient`: the proxy's cold-start refusal and an empty reply, as `retryOnTransientFailure` repeats them.
 * - `cold-start-only`: the cold-start refusal alone. An empty reply follows a reply that began well, so the statement
 *   most likely landed and a repeat would count it twice.
 * - `never`: one attempt.
 */
export type RepeatPolicy = "any-transient" | "cold-start-only" | "never";

export const DEFAULT_REPEAT_POLICY: RepeatPolicy = "any-transient";

/** Runs `send` and repeats it as `policy` allows; a failure that is not repeated leaves exactly as `send` raised it. */
export function sendRepeatedUnder<Result>(
  policy: RepeatPolicy,
  send: (attempt: Attempt) => Promise<Result>,
): Promise<Result> {
  switch (policy) {
    case "never":
      return send({ isRetry: false });
    case "cold-start-only":
      return sendRepeatingAColdStartOnly(send);
    case "any-transient":
      return retryOnTransientFailure(send);
  }
}

// The cold-start refusal is a `NeonDbError`; the empty reply escapes the driver as a bare `SyntaxError`.
function sendRepeatingAColdStartOnly<Result>(
  send: (attempt: Attempt) => Promise<Result>,
): Promise<Result> {
  return retryOnTransientFailure(send, undefined, isNeonDbError);
}
