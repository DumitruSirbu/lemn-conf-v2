import { reducedCauseOptionsOf } from "./executor-failure-cause.js";
import { describeErrorType, reducedCauseOf } from "./migration-errors.js";
import type { ReducedCause } from "./migration-errors.js";
import { OrganizationDirectoryError } from "./organization-directory.js";

/**
 * Whether `failure` is a `T`, asked so that it cannot throw: `instanceof` asks a Proxy for its prototype, which a trap may
 * refuse and a revoked Proxy always does, and an error handler that throws is no handler.
 */
function isAnInstanceOf(
  failure: unknown,
  type: abstract new (...parameters: never[]) => unknown,
): boolean {
  try {
    return failure instanceof type;
  } catch {
    return false;
  }
}

/** Whether `failure` is one the store already made: it is passed on as it is, with the operation it names. */
export function isProvisioningStoreError(
  failure: unknown,
): failure is ProvisioningStoreError {
  return isAnInstanceOf(failure, ProvisioningStoreError);
}

/**
 * The reduced cause of a failure, with the SQLSTATE kept wherever the failure was already wrapped once: the executor's
 * error is unwrapped to the cause it built, and a directory error, which holds the driver's code on its own cause, keeps
 * that code beside its own type name, so a missing grant on the application's connection still reads as 42501. Only a
 * type name and a code, each checked by `reducedCauseOf`; nothing a driver echoed. It never throws, a trapping or revoked
 * Proxy included.
 */
export function reducedCauseKeepingCodeOf(failure: unknown): ReducedCause {
  const kept = reducedCauseUnwrapped(failure);
  if (
    kept.code !== undefined ||
    !isAnInstanceOf(failure, OrganizationDirectoryError)
  ) {
    return kept;
  }
  const code = codeOfTheCauseOf(failure);
  return code === undefined ? kept : { ...kept, code };
}

function reducedCauseUnwrapped(failure: unknown): ReducedCause {
  try {
    const cause = reducedCauseOptionsOf(failure).cause;
    if (cause !== undefined) return cause;
  } catch {
    // A failure that cannot be asked its type is named by `describeErrorType`, which can.
  }
  return { name: describeErrorType(failure) };
}

function codeOfTheCauseOf(failure: unknown): string | undefined {
  try {
    return (reducedCauseOf((failure as Error).cause).cause as ReducedCause)
      .code;
  } catch {
    return undefined;
  }
}

/**
 * A provisioning store call that failed, naming what it was doing and never a value of the link, the address or the
 * password. `failure`, when given, is the error that was caught: only its type name and its code are kept, as a
 * `ReducedCause`, because a driver echoes its input and the input of a check violation on `accounts` holds the bound
 * password hash, the terms version and the e-mail. A reply of the wrong shape has no cause to keep.
 */
export class ProvisioningStoreError extends Error {
  readonly operation: string;

  constructor(operation: string, failure?: unknown) {
    super(
      `The provisioning store could not ${operation}.`,
      failure === undefined
        ? undefined
        : { cause: reducedCauseKeepingCodeOf(failure) },
    );
    this.name = "ProvisioningStoreError";
    this.operation = operation;
  }
}
