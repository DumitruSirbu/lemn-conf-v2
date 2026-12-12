import { isRole } from "@lemnaria/configurator-domain";

import { reducedCauseOf } from "./migration-errors.js";
import type { Row } from "./neon-row-guards.js";
import { ScopedExecutorError } from "./scoped-executor.js";
import type { NeonStatement, ScopedExecutor } from "./scoped-executor.js";
import {
  SessionStoreError,
  requireSessionTokenHash,
  requireValidNewSession,
  requireValidSessionLookupRequest,
} from "./session-store.js";
import type {
  NewSession,
  SessionCreation,
  SessionLookup,
  SessionLookupRequest,
  SessionStore,
  SessionStoreOperation,
} from "./session-store.js";
import {
  createSessionStatement,
  findLiveStatement,
  revokeAllSessionsOfAccountStatement,
  revokeSessionStatement,
  touchSessionStatement,
} from "./session-statements.js";

/**
 * `SessionStore` on Neon Postgres, over `account_sessions` joined to `accounts` (migrations `0012`, `0013`), for the one
 * organization its executor is bound to (ADR 0197 decision 4): a session is found, touched and revoked only in the
 * organization that wrote it. Each method is **one statement**, so it is atomic; the statements are
 * `session-statements.ts`'s.
 *
 * The statements write only what the application role is granted: INSERT of a session and UPDATE of `last_seen_at` and
 * `revoked_at`. None deletes, and none writes `token_hash`, `account_id`, `created_at` or `absolute_expires_at` after
 * insert. Every time comparison uses the database's clock.
 *
 * Every write is safe to repeat after a lost acknowledgement, so the executor repeats a transient failure: a second
 * `create` finds its own live row, and a second `touch` finds a fresh `last_seen_at`; a second revocation finds nothing
 * unrevoked.
 */
export class NeonSessionStore implements SessionStore {
  private readonly executor: ScopedExecutor<NeonStatement>;

  constructor(executor: ScopedExecutor<NeonStatement>) {
    this.executor = executor;
  }

  /**
   * The answer is a row per outcome: `created` for the insert, or for a repeat after a lost acknowledgement that finds
   * its own live row (that arm wins over `stale`); `stale` when the statement's snapshot shows the account under
   * another hash; no row at all otherwise, which reads `refused`. That last case is not only an account that is gone
   * or a token hash already held: a reset committing **while this statement waits on the row lock** also ends here,
   * because the `for share` re-check drops the row while the `stale` arm reads the earlier snapshot. So `stale` and
   * `refused` both mean no session, and a caller treats every result other than `created` as a failed sign-in.
   */
  async create(session: NewSession): Promise<SessionCreation> {
    requireValidNewSession(session);
    const rows = await rowsOf("create a session", () =>
      this.executor.queryOne((scope) => createSessionStatement(scope, session)),
    );
    return creationFrom(rows);
  }

  /**
   * Live is four conditions in the one `where`: not revoked, before the absolute expiry, `last_seen_at` plus the idle
   * lifetime of the account's **current** role still ahead, and created no earlier than the account's
   * `password_changed_at`. The last is a second line behind the revocation a reset performs: a session that a login
   * racing the reset managed to write is older than the password and reads as not live. The column is `not null`, so
   * it needs no guard for a missing value.
   *
   * Residual: a request that read its session as live **before** a reset committed, and finishes its work after, acted
   * under the old password for that long. No store rule can close a window inside a single request.
   */
  async findLive(request: SessionLookupRequest): Promise<SessionLookup> {
    requireValidSessionLookupRequest(request, "look up a session");
    const rows = await rowsOf("look up a session", () =>
      this.executor.queryOne((scope) => findLiveStatement(scope, request)),
    );
    return lookupFrom(rows);
  }

  /**
   * `findLive`'s question, built by the same statement and sent **once**, with the caller's `signal` handed to the
   * driver's `fetch` (ADR 0187 decision 3): a transient failure is thrown, not repeated, and a lapsed deadline stops
   * the wait and rejects with the signal's reason, never with rows.
   *
   * Aborting stops the HTTP request on this side. Whether Neon then cancels the statement in Postgres is not
   * something this repository can observe.
   */
  async findLiveWithoutRetry(
    request: SessionLookupRequest,
    signal: AbortSignal,
  ): Promise<SessionLookup> {
    requireValidSessionLookupRequest(request, "look up a session");
    signal.throwIfAborted();
    const rows = await rowsUnlessAborted(signal, () =>
      this.executor.queryOne((scope) => findLiveStatement(scope, request), {
        repeat: "never",
        signal,
      }),
    );
    return lookupFrom(rows);
  }

  /**
   * Writes only a session that is live by `findLive`'s predicate (one fragment, `liveSessionPredicate`), and whose
   * `last_seen_at` is older than the touch interval. The idle lifetime is therefore asked here and not left to a caller's
   * earlier read: a touch of an idle-expired session changes nothing, so it cannot revive it.
   */
  async touch(request: SessionLookupRequest): Promise<void> {
    requireValidSessionLookupRequest(request, "touch a session");
    await rowsOf("touch a session", () =>
      this.executor.queryOne((scope) => touchSessionStatement(scope, request)),
    );
  }

  async revoke(tokenHash: string): Promise<void> {
    requireSessionTokenHash(tokenHash, "revoke a session");
    await rowsOf("revoke a session", () =>
      this.executor.queryOne((scope) =>
        revokeSessionStatement(scope, tokenHash),
      ),
    );
  }

  async revokeAllForAccount(accountId: string): Promise<void> {
    await rowsOf("revoke the sessions of an account", () =>
      this.executor.queryOne((scope) =>
        revokeAllSessionsOfAccountStatement(scope, accountId),
      ),
    );
  }
}

/** A statement sent once. A failure after the signal aborted is the abort's reason, not a store error, and rows that
 *  arrive after it are never answered. */
async function rowsUnlessAborted(
  signal: AbortSignal,
  send: () => Promise<readonly Row[]>,
): Promise<readonly Row[]> {
  let rows: readonly Row[];
  try {
    rows = await rowsOf("look up a session", send);
  } catch (failure) {
    signal.throwIfAborted();
    throw failure;
  }
  signal.throwIfAborted();
  return rows;
}

/** The rows of a statement, or the store error. A failure leaves as a store error holding a built cause (ADR 0146 B3),
 *  and the driver's own error is thrown by nothing here. */
async function rowsOf(
  operation: SessionStoreOperation,
  send: () => Promise<readonly Row[]>,
): Promise<readonly Row[]> {
  try {
    return await send();
  } catch (failure) {
    throw storeErrorFrom(operation, failure);
  }
}

/** The executor's failures arrive holding a built cause already; anything else is reduced here. */
function storeErrorFrom(
  operation: SessionStoreOperation,
  failure: unknown,
): SessionStoreError {
  if (failure instanceof ScopedExecutorError) {
    return new SessionStoreError(
      operation,
      failure.cause === undefined ? {} : { cause: failure.cause },
    );
  }
  return new SessionStoreError(operation, reducedCauseOf(failure));
}

function creationFrom(rows: readonly Row[]): SessionCreation {
  const outcomes = rows.map((row) => row["outcome"]);
  if (
    !outcomes.every((outcome) => outcome === "created" || outcome === "stale")
  ) {
    throw new SessionStoreError("create a session");
  }
  if (outcomes.includes("created")) return { kind: "created" };
  return outcomes.includes("stale") ? { kind: "stale" } : { kind: "refused" };
}

function lookupFrom(rows: readonly Row[]): SessionLookup {
  const [row, ...others] = rows;
  if (row === undefined) return { kind: "none" };
  if (others.length > 0) throw new SessionStoreError("look up a session");
  return liveSessionFrom(row);
}

function liveSessionFrom(row: Row): SessionLookup {
  const { id, email, role, is_email_verified, last_seen_ms } = row;
  if (
    typeof id !== "string" ||
    typeof email !== "string" ||
    typeof is_email_verified !== "boolean" ||
    typeof role !== "string" ||
    !isRole(role) ||
    typeof last_seen_ms !== "string"
  ) {
    throw new SessionStoreError("look up a session");
  }
  return {
    kind: "live",
    account: { id, email, role, isEmailVerified: is_email_verified },
    lastSeenAt: instantFromEpochMilliseconds(last_seen_ms),
  };
}

function instantFromEpochMilliseconds(text: string): Date {
  const milliseconds = Number(text);
  if (!Number.isSafeInteger(milliseconds)) {
    throw new SessionStoreError("look up a session");
  }
  return new Date(milliseconds);
}
