import { reducedCauseOf } from "./migration-errors.js";
import type { ReducedCause } from "./migration-errors.js";
import { ScopedExecutorError } from "./scoped-executor.js";

/** Error options that carry a `cause` only when there is one, so an error never holds an explicit `undefined`. */
export interface ReducedCauseOptions {
  readonly cause?: ReducedCause;
}

/**
 * The `ReducedCause` of a failure as error options (ADR 0146 B3): the cause the executor already built for a
 * `ScopedExecutorError`, which has none when its reply was not the shape asked for; for anything else, the cause
 * `reducedCauseOf` builds from it.
 */
export function reducedCauseOptionsOf(failure: unknown): ReducedCauseOptions {
  const cause =
    failure instanceof ScopedExecutorError
      ? (failure.cause as ReducedCause | undefined)
      : (reducedCauseOf(failure).cause as ReducedCause);
  return cause === undefined ? {} : { cause };
}
