import { isNeonDbError } from "./open-database.js";

/**
 * Neon's proxy answers a query it could not route to a suspended compute with an HTTP 500 whose payload carries this
 * marker. `@neondatabase/serverless@1.1.0` decodes fields onto `NeonDbError` for HTTP 400 only, so the marker is
 * readable from the message alone.
 */
const RETRYABLE_PAYLOAD_MARKER = /"neon:retryable"\s*:\s*true/;

/**
 * What `Response.json()` raises inside the driver when a 2xx or 400 reply has an empty body. The driver lets it escape
 * as a bare `SyntaxError`, not a `NeonDbError`. A reply cut mid-body (undici `TypeError: terminated`) is not matched.
 */
const EMPTY_REPLY_MESSAGE = "Unexpected end of JSON input";

/** Waits before the second and third attempts, sized to outlast a cold start (about 1 s). No jitter at this traffic. */
const BACKOFF_MS = [500, 1_500] as const;

/** What a retried callback is told, so a write can widen its own predicate on a repeat and never on a first attempt. */
export interface Attempt {
  readonly isRetry: boolean;
}

/** The system call Node names on a failure to open a connection, as opposed to `read` or `write` on an open one. */
const CONNECT_SYSTEM_CALL = "connect";

/**
 * True for the three failures worth repeating: the proxy's cold-start refusal, an empty reply, and a connection that
 * never opened. The first two can follow a statement that already ran, so a caller must be safe to repeat; the third
 * sent nothing. Not transient: a Postgres rejection (HTTP 400, decoded fields), a `"neon:retryable":false` payload, a
 * connection lost after it opened, a non-JSON gateway body, and undici's own 10 s connect timeout, which is safe to
 * repeat but would hold a page for half a minute.
 */
export function isTransientFailure(error: unknown): boolean {
  return (
    isComputeRestartFailure(error) ||
    isEmptyReply(error) ||
    isConnectionNeverOpened(error)
  );
}

function isComputeRestartFailure(error: unknown): boolean {
  return isNeonDbError(error) && RETRYABLE_PAYLOAD_MARKER.test(error.message);
}

/** The driver keeps `fetch`'s own error on `sourceError`, and `fetch` keeps the socket's on `cause`. */
function isConnectionNeverOpened(error: unknown): boolean {
  if (!isNeonDbError(error) || !isErrorOfAnyRealm(error.sourceError))
    return false;
  const socketFailure = error.sourceError.cause;
  return (
    isConnectFailure(socketFailure) || isEveryAddressUnreachable(socketFailure)
  );
}

/** Node tries each address of a host in turn and gathers the failures. The gathering error's own `code` is only the
 *  first one's, so each is asked. */
function isEveryAddressUnreachable(socketFailure: unknown): boolean {
  if (!isErrorOfAnyRealm(socketFailure) || !("errors" in socketFailure))
    return false;
  const { errors } = socketFailure;
  return (
    Array.isArray(errors) && errors.length > 0 && errors.every(isConnectFailure)
  );
}

function isConnectFailure(failure: unknown): boolean {
  return (
    isErrorOfAnyRealm(failure) &&
    "syscall" in failure &&
    failure.syscall === CONNECT_SYSTEM_CALL
  );
}

// Structural, not `instanceof`: an error built in another realm fails every `instanceof` check against this one.
function isEmptyReply(error: unknown): boolean {
  return (
    isErrorOfAnyRealm(error) &&
    error.name === "SyntaxError" &&
    error.message === EMPTY_REPLY_MESSAGE
  );
}

function isErrorOfAnyRealm(error: unknown): error is Error {
  return Object.prototype.toString.call(error) === "[object Error]";
}

/** Waits, or ends early when the signal aborts: the caller looks at the signal after, and does not resume. */
function sleep(milliseconds: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resume) => {
    const onAbort = (): void => {
      clearTimeout(timer);
      resume();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resume();
    }, milliseconds);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Runs a query, repeating it while `isTransientFailure` holds. A repeat may follow a statement that already
 * committed, so every caller must end in the same rows as a first-time success: a read, an idempotent write, or a
 * write whose key was fixed before this call (see ADR 0145). Any other failure propagates at once, and the
 * final attempt is unguarded so a lasting failure reaches the caller as the driver's own error.
 *
 * An aborted `signal` ends the repeating: no statement is reissued once it has aborted, and the call rejects with the
 * signal's reason, so a caller that gave up is never answered with rows.
 *
 * `isRepeatable` narrows which transient failures are repeated: a failure it refuses leaves as raised, at once. It
 * defaults to repeating every transient failure.
 */
export async function retryOnTransientFailure<T>(
  runQuery: (attempt: Attempt) => Promise<T>,
  signal?: AbortSignal,
  isRepeatable: (error: unknown) => boolean = isTransientFailure,
): Promise<T> {
  let isRetry = false;
  for (const backoff of BACKOFF_MS) {
    try {
      return await runQuery({ isRetry });
    } catch (error) {
      if (!isTransientFailure(error) || !isRepeatable(error)) throw error;
      signal?.throwIfAborted();
      await sleep(backoff, signal);
      signal?.throwIfAborted();
      isRetry = true;
    }
  }
  return runQuery({ isRetry });
}
