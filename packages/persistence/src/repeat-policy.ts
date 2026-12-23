import { isNeonDbError } from "./open-database.js";
import { retryOnTransientFailure } from "./retry-on-transient-failure.js";
import type { Attempt } from "./retry-on-transient-failure.js";

/**
 * Which failures a send may be repeated after. A repeat can follow a statement that already committed, so a store whose
 * write is not idempotent picks a narrower policy than ADR 0145's default (ADR 0149 for the rate-limit upsert, ADR 0162
 * for the CSP ring).
 *
 * - `any-transient`: every failure `retryOnTransientFailure` repeats: the proxy's cold-start refusal, a connection that
 *   never opened, and an empty reply.
 * - `cold-start-only`: the first two alone, where no statement ran. An empty reply follows a reply that began well, so the statement
 *   most likely landed and a repeat would count it twice.
 * - `never`: one attempt.
 */
export type RepeatPolicy = "any-transient" | "cold-start-only" | "never";

export const DEFAULT_REPEAT_POLICY: RepeatPolicy = "any-transient";

/** Runs `send` and repeats it as `policy` allows; a failure that is not repeated leaves exactly as `send` raised it. */
export function sendRepeatedUnder<Result>(
  { policy, signal }: RepeatRules,
  send: (attempt: Attempt) => Promise<Result>,
): Promise<Result> {
  switch (policy) {
    case "never":
      return send({ isRetry: false });
    case "cold-start-only":
      return retryOnTransientFailure(send, signal, isNeonDbError);
    case "any-transient":
      return retryOnTransientFailure(send, signal);
  }
}

/** The policy, and the signal that ends a wait between sends so an aborted call is never sent again. */
export interface RepeatRules {
  readonly policy: RepeatPolicy;
  readonly signal: AbortSignal | undefined;
}
