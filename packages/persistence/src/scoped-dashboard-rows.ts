import { reducedCauseOf } from "./migration-errors.js";
import type { ReducedCause } from "./migration-errors.js";
import { DashboardStoreError } from "./m10-ports.js";
import type {
  DashboardStoreFailure,
  DashboardStoreOperation,
} from "./m10-ports.js";
import type { Row } from "./neon-row-guards.js";
import { ScopedExecutorError } from "./scoped-executor.js";
import type { ScopedExecutor, StatementBuilder } from "./scoped-executor.js";

// What the price-dashboard stores share once they run on a scoped executor (M18 W6a, plan section 5.3): sending one
// statement, and reading what the executor raises. The executor's error has no top-level `code`: its SQLSTATE is in
// `cause.code`, its constraint in `.constraint` and its kind in `.failure`, so `neon-dashboard-store-support.ts`'s
// readings of a driver error cannot see them. Nothing here is a statement.

/**
 * A read, repeated on a transient failure (ADR 0145). A read whose `signal` has aborted rejects with the signal's
 * reason, not with a store error. The signal reaches the executor only when there is one, so a call with none sends
 * no mode.
 */
export async function readScoped<Statement>(
  operation: DashboardStoreOperation,
  executor: ScopedExecutor<Statement>,
  build: StatementBuilder<Statement>,
  signal?: AbortSignal,
): Promise<readonly Row[]> {
  try {
    return await executor.queryOne(
      build,
      signal === undefined ? undefined : { signal },
    );
  } catch (failure) {
    signal?.throwIfAborted();
    throw scopedFailureOf(operation, failure);
  }
}

/**
 * A write, sent once and never repeated: a repeat after a lost acknowledgement could write twice. A failure is the
 * store error with a built cause, unless `refusalOf` reads it as a refusal the caller answers, which is returned in
 * place of rows. `refusalOf` answers `undefined` for every failure that is not one of its refusals, and that failure
 * is the store error too, so a missing grant (42501) is `unavailable` whichever store sent the write.
 */
export async function writeScoped<Statement, Refusal = never>(
  operation: DashboardStoreOperation,
  executor: ScopedExecutor<Statement>,
  build: StatementBuilder<Statement>,
  refusalOf?: (failure: unknown) => Refusal | undefined,
): Promise<readonly Row[] | Refusal> {
  try {
    return await executor.queryOne(build, { repeat: "never" });
  } catch (failure) {
    const refusal = refusalOf?.(failure);
    if (refusal === undefined) throw scopedFailureOf(operation, failure);
    return refusal;
  }
}

/**
 * The store error for what the executor raised: `unavailable` and `unexpected-answer` as the executor named them,
 * every other failure `database`. The cause is the executor's reduced cause with the constraint name added when it
 * has one, so no driver text survives (ADR 0146). A store error passes through; anything else is a failure the
 * executor did not make, reduced the same way.
 */
export function scopedFailureOf(
  operation: DashboardStoreOperation,
  failure: unknown,
): DashboardStoreError {
  if (failure instanceof DashboardStoreError) return failure;
  const cause = causeOf(failure);
  return new DashboardStoreError(
    operation,
    kindOf(failure),
    cause === undefined ? undefined : { cause },
  );
}

function kindOf(failure: unknown): DashboardStoreFailure {
  if (!(failure instanceof ScopedExecutorError)) return "database";
  return failure.failure;
}

function causeOf(
  failure: unknown,
): (ReducedCause & { readonly constraint?: string }) | undefined {
  if (!(failure instanceof ScopedExecutorError)) {
    return reducedCauseOf(failure).cause as ReducedCause;
  }
  const reduced = failure.cause as ReducedCause | undefined;
  if (reduced === undefined || failure.constraint === undefined) return reduced;
  return { ...reduced, constraint: failure.constraint };
}
