import { reducedCauseOf } from "./migration-errors.js";
import type { ReducedCause } from "./migration-errors.js";
import { ScopedExecutorError } from "./scoped-executor.js";

/** A constraint's name as Postgres spells one of ours; anything else is dropped, never kept as free text. */
const CONSTRAINT_NAME_SHAPE = /^[a-z][a-z0-9_]{0,62}$/;

/** SQLSTATE class 23's unique violation, the one code a store's "taken" matcher answers for. */
const UNIQUE_VIOLATION = "23505";

/** The cause a store keeps on its error: the failure's type name, its SQLSTATE and the constraint it violated. */
export type FailureCause = ReducedCause & { readonly constraint?: string };

/** All a store reads of a failed statement: the built cause, and the SQLSTATE and constraint name inside it. */
export interface FailureFacts {
  readonly cause: FailureCause;
  readonly code: string | undefined;
  readonly constraint: string | undefined;
}

/**
 * What a failed call tells a store. A store that sends through a `ScopedExecutor` receives a `ScopedExecutorError`,
 * whose SQLSTATE is in `cause.code` and whose constraint is in `.constraint`; a driver's own error carries both on
 * itself. This reads either, so a store keeps one mapping from SQLSTATE to its failure kinds whichever it was thrown.
 * Nothing but the type name, the SQLSTATE and the constraint name is read: the driver's message may echo its input.
 */
export function failureFactsOf(failure: unknown): FailureFacts {
  return failure instanceof ScopedExecutorError
    ? factsOfExecutorFailure(failure)
    : factsOfDriverFailure(failure);
}

/**
 * Whether a failed call is a unique violation of the one constraint a store names: SQLSTATE `23505` and that
 * constraint's name, read as `failureFactsOf` reads them. The caller passes its own single name, so a matcher that
 * answers for more than one key stays visible at the call site; a violation of any other key is no match.
 */
export function isUniqueViolationOf(
  failure: unknown,
  constraintName: string,
): boolean {
  const { code, constraint } = failureFactsOf(failure);
  return code === UNIQUE_VIOLATION && constraint === constraintName;
}

function factsOfExecutorFailure(failure: ScopedExecutorError): FailureFacts {
  const builtCause = failure.cause as ReducedCause | undefined;
  const reduced = builtCause ?? { name: failure.name };
  return factsFrom(reduced, failure.constraint);
}

function factsOfDriverFailure(failure: unknown): FailureFacts {
  const reduced = reducedCauseOf(failure).cause as ReducedCause;
  return factsFrom(reduced, constraintNameOf(failure));
}

function factsFrom(
  reduced: ReducedCause,
  constraint: string | undefined,
): FailureFacts {
  const cause = constraint === undefined ? reduced : { ...reduced, constraint };
  return { cause, code: reduced.code, constraint };
}

function constraintNameOf(failure: unknown): string | undefined {
  try {
    const name = (failure as { constraint?: unknown }).constraint;
    return typeof name === "string" && CONSTRAINT_NAME_SHAPE.test(name)
      ? name
      : undefined;
  } catch {
    return undefined;
  }
}
