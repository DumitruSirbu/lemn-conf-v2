import { isCount, isRecord } from "./neon-row-guards.js";
import type { Row } from "./neon-row-guards.js";
import { openApplicationDatabase } from "./open-application-database.js";
import { isNeonDbError } from "./open-database.js";
import {
  holdNameStatements,
  isNameHeldStatement,
  pruneExpiredSignUpsStatement,
} from "./provisioning-sign-up-store-statements.js";
import { SignUpStoreError } from "./provisioning-sign-up-store.js";
import type {
  HoldNameOutcome,
  NewSignUp,
  PublicSignUpStore,
} from "./provisioning-sign-up-store.js";
import { sendRepeatedUnder } from "./repeat-policy.js";
import type { RepeatPolicy } from "./repeat-policy.js";
import type { NeonStatement } from "./scoped-executor.js";

type ApplicationSql = ReturnType<typeof openApplicationDatabase>;
type StatementOf = (
  strings: TemplateStringsArray,
  ...values: unknown[]
) => NeonStatement;

const HOLD_OPERATION = "hold a name";
const CHECK_OPERATION = "check a name";
const PRUNE_OPERATION = "prune expired sign-ups";

const UNIQUE_VIOLATION = "23505";
const STATEMENTS_OF_ONE_HOLD = 2;

/** A hold is repeated only after the proxy's cold-start refusal, which means nothing ran. After an empty or lost reply
 *  it may have landed, and a second send of a row that landed answers `already-held` for the visitor's own name (see
 *  `PublicSignUpStore.holdName`), so it is sent once. */
const HOLD_IS_REPEATED_AFTER_COLD_START_ONLY: RepeatPolicy = "cold-start-only";
/** A read, and a delete that ends the same when run twice, are repeated after a transient failure. */
const READ_IS_REPEATED: RepeatPolicy = "any-transient";

/**
 * `PublicSignUpStore` on Neon Postgres, over `organization_signups` (migration `0059`), as the application role holds
 * it. It runs organization-free statements over a raw application connection, as the platform's rate-limit store does:
 * the table holds no organization, so there is no context to set.
 *
 * The connection is opened on the first call and inside the failure handling, so a missing or refused `DATABASE_URL` is
 * the typed error of that call and never a throw at construction. Every failure leaves as a `SignUpStoreError` holding
 * nothing of the row, and a driver's failure holds only its reduced cause (type name and code), because a driver echoes
 * its input and the input holds an address and a token hash. A reply of the wrong shape has no cause to keep.
 */
export class NeonPublicSignUpStore implements PublicSignUpStore {
  private readonly connectionUrl: string | undefined;
  private sql: ApplicationSql | undefined;

  /** `connectionUrl` defaults to `DATABASE_URL`; only the live tests pass it, to target their own database. */
  constructor(connectionUrl?: string) {
    this.connectionUrl = connectionUrl;
  }

  /**
   * The expired-row delete and the insert, in one transaction. A cold-start refusal is repeated, as nothing ran; an
   * empty or lost reply, and every other failure, is sent once and is an error, never `already-held`. Only a unique
   * violation is read further: it is what a second request for the same name meets between its check and its insert,
   * so the name is asked again, because an id or a token hash that collides raises the same error.
   */
  async holdName(signUp: NewSignUp): Promise<HoldNameOutcome> {
    try {
      const sql = this.connection();
      const statements = holdNameStatements<NeonStatement>(
        (strings, ...values) => sql(strings, ...values),
        signUp,
      );
      const reply = await sendRepeatedUnder(
        { policy: HOLD_IS_REPEATED_AFTER_COLD_START_ONLY, signal: undefined },
        () => sql.transaction([...statements]),
      );
      return outcomeOfHold(reply);
    } catch (failure) {
      return this.outcomeAfterFailedHold(signUp.slug, failure);
    }
  }

  async isNameHeld(slug: string): Promise<boolean> {
    try {
      const rows = await this.rowsOf(CHECK_OPERATION, (tag) =>
        isNameHeldStatement(tag, slug),
      );
      return isHeldIn(rows);
    } catch (failure) {
      throw signUpStoreFailureFrom(CHECK_OPERATION, failure);
    }
  }

  async pruneExpired(): Promise<number> {
    try {
      const rows = await this.rowsOf(
        PRUNE_OPERATION,
        pruneExpiredSignUpsStatement,
      );
      return removedCountOf(rows);
    } catch (failure) {
      throw signUpStoreFailureFrom(PRUNE_OPERATION, failure);
    }
  }

  private async outcomeAfterFailedHold(
    slug: string,
    failure: unknown,
  ): Promise<HoldNameOutcome> {
    if (failure instanceof SignUpStoreError) throw failure;
    if (isUniqueViolation(failure) && (await this.isHeldWhenAsked(slug))) {
      return "already-held";
    }
    throw new SignUpStoreError(HOLD_OPERATION, failure);
  }

  /** A failed read is "not known to be held": the hold then fails with the violation, which is the honest answer. */
  private async isHeldWhenAsked(slug: string): Promise<boolean> {
    try {
      return await this.isNameHeld(slug);
    } catch {
      return false;
    }
  }

  private async rowsOf(
    operation: string,
    build: (tag: StatementOf) => NeonStatement,
  ): Promise<readonly Row[]> {
    const sql = this.connection();
    const send = async (): Promise<unknown> => {
      const rows: unknown = await build((strings, ...values) =>
        sql(strings, ...values),
      );
      return rows;
    };
    const reply = await sendRepeatedUnder(
      { policy: READ_IS_REPEATED, signal: undefined },
      send,
    );
    return rowsOfReply(operation, reply);
  }

  private connection(): ApplicationSql {
    this.sql ??= openApplicationDatabase(this.connectionUrl);
    return this.sql;
  }
}

function outcomeOfHold(reply: unknown): HoldNameOutcome {
  if (!Array.isArray(reply) || reply.length !== STATEMENTS_OF_ONE_HOLD) {
    throw new SignUpStoreError(HOLD_OPERATION);
  }
  const rows = rowsOfReply(HOLD_OPERATION, reply[STATEMENTS_OF_ONE_HOLD - 1]);
  const stored = rows[0]?.["stored"];
  if (rows.length !== 1) throw new SignUpStoreError(HOLD_OPERATION);
  if (stored === 1) return "held";
  if (stored === 0) return "already-held";
  throw new SignUpStoreError(HOLD_OPERATION);
}

function isHeldIn(rows: readonly Row[]): boolean {
  const isHeld = rows[0]?.["is_held"];
  if (rows.length !== 1 || typeof isHeld !== "boolean") {
    throw new SignUpStoreError(CHECK_OPERATION);
  }
  return isHeld;
}

function removedCountOf(rows: readonly Row[]): number {
  const removed = rows[0]?.["removed"];
  if (rows.length !== 1 || !isCount(removed)) {
    throw new SignUpStoreError(PRUNE_OPERATION);
  }
  return removed;
}

function rowsOfReply(operation: string, reply: unknown): readonly Row[] {
  if (!Array.isArray(reply) || !reply.every(isRecord)) {
    throw new SignUpStoreError(operation);
  }
  return reply.map((row) => ({ ...row }));
}

function signUpStoreFailureFrom(
  operation: string,
  failure: unknown,
): SignUpStoreError {
  return failure instanceof SignUpStoreError
    ? failure
    : new SignUpStoreError(operation, failure);
}

function isUniqueViolation(failure: unknown): boolean {
  return isNeonDbError(failure) && failure.code === UNIQUE_VIOLATION;
}
