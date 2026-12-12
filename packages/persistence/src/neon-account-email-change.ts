import {
  AccountStoreError,
  requireValidAddressReservationQuestion,
  requireValidEmailChangeConfirmation,
  requireValidEmailChangeRetirement,
  requireValidEmailChangeRevert,
  requireValidEmailChangeTokenToIssue,
  requireValidRevertAddressLookup,
} from "./account-store.js";
import type {
  AccountStoreOperation,
  AddressReservationQuestion,
  EmailChangeConfirmation,
  EmailChangeOutcome,
  EmailChangeRevert,
  EmailChangeRevertOutcome,
  EmailChangeTokenToIssue,
  RevertAddressLookup,
  TokenIssueOutcome,
} from "./account-store.js";
import {
  confirmEmailChangeStatement,
  findRevertAddressStatement,
  isAddressReservedStatement,
  issueEmailChangeTokenStatement,
  lockTokenAccountStatement,
  retireEmailChangeTokensStatement,
  revertEmailChangeStatement,
  revokeSessionsOfUsedTokenStatement,
} from "./account-email-change-statements.js";
import type { TokenSubject } from "./account-email-change-statements.js";
import { reducedCauseOf } from "./migration-errors.js";
import type { ReducedCause } from "./migration-errors.js";
import { isDone } from "./neon-account-rows.js";
import type { Row } from "./neon-row-guards.js";
import { ScopedExecutorError } from "./scoped-executor.js";
import type {
  ScopedExecutor,
  StatementBuilder,
  StatementListBuilder,
} from "./scoped-executor.js";

const UNIQUE_VIOLATION = "23505";

/**
 * The two keys that make an address unique, either of which a taken address violates: `0012`'s constraint on
 * `email_normal_form` alone, and `0044`'s index on `(organization_id, email_normal_form)`, which is the only one left
 * once the contract drops the first (ADR 0197 decision 10). The old one fires first while both exist. No other
 * unique violation is an address that was taken: a revert hash that is already held is a violation of the token key.
 */
const ADDRESS_UNIQUENESS_CONSTRAINTS: readonly string[] = [
  "accounts_email_normal_form_is_unique",
  "accounts_organization_email_normal_form_unique",
];

const CONFIRM_SUBJECT = "email-change";
const REVERT_SUBJECT = "email-change-revert";

/** What `confirmEmailChange` answers when the new address was taken between the predicate's snapshot and the update. */
const ADDRESS_TAKEN_ROWS: readonly Row[] = Object.freeze([
  Object.freeze({
    is_done: false,
    account_id: null,
    previous_email: null,
    previous_locale: null,
  }),
]);

/**
 * `issueToken` for an `email-change` token: the row carries the new address (`0018`), and only a **verified** account
 * that still holds the hash the caller verified gets one. Inserted from a `select` of its account, so an account that
 * is gone inserts nothing and raises no foreign-key error. Repeating it after a lost acknowledgement finds its own
 * row and answers issued.
 *
 * The account row is locked `for share`, as `SessionStore.create` does: a password change in flight (`revertEmailChange`
 * holds the row `for update` until its commit) makes this statement wait, and when it resumes the row is re-checked
 * against `password_hash = verifiedPasswordHash`, which the change has replaced, so nothing is inserted. Without the
 * lock a request whose snapshot predates that commit would insert a token, stamped later than `password_changed_at`,
 * that the revert's sweep never saw.
 */
export async function issueEmailChangeToken<Statement>(
  executor: ScopedExecutor<Statement>,
  token: EmailChangeTokenToIssue,
): Promise<TokenIssueOutcome> {
  requireValidEmailChangeTokenToIssue(token);
  const rows = await rowsOfOneStatement(
    "issue an e-mail change token",
    executor,
    (scope) => issueEmailChangeTokenStatement(scope, token),
  );
  return rows.length === 0 ? { kind: "refused" } : { kind: "issued" };
}

/** Idempotent: a repeat finds nothing unused and changes nothing. Names `account_id` and the purpose, so no other
 *  account's token and no reset or confirmation link is touched. */
export async function retireEmailChangeTokens<Statement>(
  executor: ScopedExecutor<Statement>,
  accountId: string,
): Promise<void> {
  requireValidEmailChangeRetirement(accountId);
  await rowsOfOneStatement("retire e-mail change tokens", executor, (scope) =>
    retireEmailChangeTokensStatement(scope, accountId),
  );
}

/**
 * The same shape as `completeReset`, at READ COMMITTED, with the token alone as the subject. **Three statements.**
 * Statement 1 only locks the token's account row (`for update`: it waits for a `SessionStore.create` or an `issueToken`
 * holding it `for share`, and holds the row until the commit), and it stands alone on purpose, as in `revertEmailChange`:
 * a statement reads the snapshot taken when it **starts**, before it waits on a row lock, so the sweep below, were it in
 * the same statement as the lock, could not see a reset token that `issueToken` committed during the wait, and that
 * token, mailed to the address being left, would survive the change. The statement after the lock takes its snapshot
 * once the lock is held. Statement 2 consumes the token under every rule at once: `email-change` purpose, unused,
 * unexpired, the newest live of its account, a row that carries an address, an account that is verified, **issued no earlier than the
 * account's last password change** (a link mailed before a change of password is refused even if it was never
 * retired), and a new address no other account holds **or has reserved** (a live `email-change-revert` row of another
 * account names it: ADR 0172 Amendment H; the account's own undo link does not block its own change). Both address
 * rules read the statement's one snapshot, in which the move off an address and the undo row that reserves it are
 * either both visible or both absent. It then retires every other unused token of the account of any
 * purpose **except `email-change-revert`**, so a reset link mailed to the old address cannot outlive it but an earlier
 * undo link can (ADR 0172 Amendment H), and replaces `email` and `email_normal_form`. Statement 3 revokes the account's
 * unrevoked sessions in a fresh snapshot, only for a token **this transaction** consumed (`used_at = now()`).
 *
 * The undo link is written by statement 2 as well: one `email-change-revert` row, holding the address being left, the
 * caller's `revertTokenHash` and `revertExpiresAt`, inserted `from consumed`. It is **not** inserted from `locked`
 * alone: `locked` matches the account of any hash submitted, valid or not, so a refused confirmation (a used link
 * clicked again) would write a row that reserves the account's current address. A rolled-back confirmation leaves no
 * row either. The value is minted by the caller once, outside the retry, so every attempt names the same hash.
 *
 * A new address another account took after statement 2's snapshot raises the unique violation of one of the two address
 * keys (see `ADDRESS_UNIQUENESS_CONSTRAINTS`); the transaction rolls back, the token stays whole, and the answer is
 * `invalid`, the same as for an expired link. Any other failure propagates, a revert hash already held included.
 *
 * The old address and language are read from the locked row, for the notice to the old address. On a retry only, a
 * used token whose account already holds its new address is the first attempt's own write: it answers `changed`, and
 * the old address comes from the revert row **by this call's hash** (the language from the account, which a change of
 * address leaves alone). No such row means another call made the change: `previous` is absent, so no notice and no
 * link whose hash is in no row is sent.
 */
export async function confirmEmailChange<Statement>(
  executor: ScopedExecutor<Statement>,
  confirmation: EmailChangeConfirmation,
): Promise<EmailChangeOutcome> {
  requireValidEmailChangeConfirmation(confirmation);
  const subject: TokenSubject = {
    tokenHash: confirmation.tokenHash,
    purpose: CONFIRM_SUBJECT,
  };
  const rows = await rowsOfSecondStatement(
    "change an e-mail address",
    executor,
    (scope) => [
      lockTokenAccountStatement(scope, subject),
      confirmEmailChangeStatement(scope, confirmation),
      revokeSessionsOfUsedTokenStatement(scope, subject),
    ],
    ADDRESS_TAKEN_ROWS,
  );
  return emailChangeOutcomeFrom(rows);
}

/** What `revertEmailChange` answers when the address was taken between the predicate's snapshot and the update. */
const REVERT_ADDRESS_TAKEN_ROWS: readonly Row[] = Object.freeze([
  Object.freeze({
    is_done: false,
    account_id: null,
    restored_email: null,
    restored_locale: null,
    left_email: null,
  }),
]);

/**
 * Whether a failure is the unique violation of an address another account took after the predicate's snapshot: the
 * executor's error, with a cause whose code is `23505` and the name of one of the two address keys. A violation of any
 * other key, and any other code, is no taken address.
 */
function isAddressTakenViolation(failure: unknown): boolean {
  if (!(failure instanceof ScopedExecutorError)) return false;
  const { constraint } = failure;
  return (
    constraint !== undefined &&
    causeCodeOf(failure) === UNIQUE_VIOLATION &&
    ADDRESS_UNIQUENESS_CONSTRAINTS.includes(constraint)
  );
}

function causeCodeOf(failure: ScopedExecutorError): string | undefined {
  const cause = failure.cause as ReducedCause | undefined;
  return cause?.code;
}

/** The old address and language arrive together or not at all: both null is the retry arm. */
function emailChangeOutcomeFrom(rows: readonly Row[]): EmailChangeOutcome {
  const operation = "change an e-mail address";
  if (!isDone(rows, operation)) return { kind: "invalid" };
  const accountId = rows[0]?.["account_id"];
  const email = rows[0]?.["previous_email"];
  const locale = rows[0]?.["previous_locale"];
  if (typeof accountId !== "string") throw new AccountStoreError(operation);
  if (email === null && locale === null) {
    return { kind: "changed", accountId, previous: undefined };
  }
  if (typeof email !== "string" || typeof locale !== "string") {
    throw new AccountStoreError(operation);
  }
  return { kind: "changed", accountId, previous: { email, locale } };
}

/**
 * The undo link's transaction, at READ COMMITTED, the token alone as the subject (ADR 0172 Amendment H). **Three
 * statements.** Statement 1 only locks the token's account row (`for update`, as `confirmEmailChange` does), and it
 * stands alone on purpose: a statement reads the snapshot taken when it **starts**, before it waits on a row lock, so
 * the oldest-wins retirement below, were it in the same statement as the lock, could not see an undo link that a
 * concurrent `confirmEmailChange` (which holds the row, and writes one while it does) committed during the wait. That
 * undo link, mailed to whoever confirmed, would survive this revert and take the account back. The lock is held to
 * the commit, and no confirm writes an undo link without first taking it, so statement 2's fresh snapshot is the last
 * word on the account's tokens. It is the reason `completeReset` gives for revoking sessions in a statement of its own.
 * The same lock is why `issueEmailChangeToken` locks the row `for share`: a request that began after this transaction
 * took it waits, and finds the hash replaced.
 *
 * Statement 2 consumes the token under: the `email-change-revert` purpose, unused, unexpired, a row that carries an
 * address, an account that is verified, an address no other account holds, and an address no **other** account's live
 * undo link reserves. It has **neither** of the two rules every other token obeys: it need not be the newest of its
 * purpose (any live undo link is valid), and it need not be issued after the last password change (a change of
 * password is no reason to lose the way back). It then retires every other unused token of the account that is not an
 * undo link, **and every undo link created after this one** (`(created_at, token_hash) >`, as everywhere else): the
 * oldest wins, so using a later link never kills an earlier one. It replaces `email` and `email_normal_form` from the
 * row and sets the new hash, `password_changed_at` (`clock_timestamp()`, see `completeReset`) and `updated_at`.
 * Statement 3 revokes every unrevoked session of the account in a fresh snapshot, only for a token **this
 * transaction** consumed (`used_at = now()`).
 *
 * A unique violation (an address another account took after the snapshot) rolls the transaction back and answers
 * `invalid`, as for any refusal. Any other failure propagates.
 *
 * On a retry only, a used undo link whose account already holds exactly this call's new hash is the first attempt's own
 * write (a PHC string holds a random salt): it answers `reverted`, the address and language read from the account.
 */
export async function revertEmailChange<Statement>(
  executor: ScopedExecutor<Statement>,
  revert: EmailChangeRevert,
): Promise<EmailChangeRevertOutcome> {
  requireValidEmailChangeRevert(revert);
  const subject: TokenSubject = {
    tokenHash: revert.tokenHash,
    purpose: REVERT_SUBJECT,
  };
  const rows = await rowsOfSecondStatement(
    "revert an e-mail address change",
    executor,
    (scope) => [
      lockTokenAccountStatement(scope, subject),
      revertEmailChangeStatement(scope, revert),
      revokeSessionsOfUsedTokenStatement(scope, subject),
    ],
    REVERT_ADDRESS_TAKEN_ROWS,
  );
  return revertOutcomeFrom(rows);
}

function revertOutcomeFrom(rows: readonly Row[]): EmailChangeRevertOutcome {
  const operation = "revert an e-mail address change";
  if (!isDone(rows, operation)) return { kind: "invalid" };
  const accountId = rows[0]?.["account_id"];
  const email = rows[0]?.["restored_email"];
  const locale = rows[0]?.["restored_locale"];
  const leftEmail = rows[0]?.["left_email"];
  if (
    typeof accountId !== "string" ||
    typeof email !== "string" ||
    typeof locale !== "string" ||
    (typeof leftEmail !== "string" && leftEmail !== null)
  ) {
    throw new AccountStoreError(operation);
  }
  return {
    kind: "reverted",
    accountId,
    email,
    locale,
    leftEmail: leftEmail ?? undefined,
  };
}

/**
 * One read: whether a live (unused, unexpired by the database's clock) `email-change-revert` row of an account other
 * than `exceptAccountId` names the address. The account's own row does not reserve the address against it.
 */
export async function isAddressReserved<Statement>(
  executor: ScopedExecutor<Statement>,
  question: AddressReservationQuestion,
): Promise<boolean> {
  requireValidAddressReservationQuestion(question);
  const rows = await rowsOfOneStatement(
    "look up an address reservation",
    executor,
    (scope) => isAddressReservedStatement(scope, question),
  );
  return isReservedFrom(rows);
}

function isReservedFrom(rows: readonly Row[]): boolean {
  const [row, ...others] = rows;
  if (row === undefined || others.length > 0) {
    throw new AccountStoreError("look up an address reservation");
  }
  const isReserved = row["is_reserved"];
  if (typeof isReserved !== "boolean") {
    throw new AccountStoreError("look up an address reservation");
  }
  return isReserved;
}

/**
 * One read, for the screen that must judge a new password against the address the link restores before it spends the
 * link. It asks what `revertEmailChange`'s consuming statement asks, **without** consuming: the `email-change-revert`
 * purpose bound as a constant (the generic `findByLiveToken` refuses it, and stays so), unused, unexpired by the
 * database's clock, a row that carries an address, an account that is verified, an address no other account holds and
 * no other account's live undo link names. It has **not** the newest-token rule: every live undo link is valid, so an
 * earlier one is found while a later one exists (oldest wins).
 *
 * It is not an oracle. One `none` answers every miss, and a hit returns the address of the link's own account to the
 * holder of its 256-bit value, who is the one person the address is meant for. The row is found by hash alone and
 * nothing else of it leaves the store.
 */
export async function findRevertAddress<Statement>(
  executor: ScopedExecutor<Statement>,
  tokenHash: string,
): Promise<RevertAddressLookup> {
  requireValidRevertAddressLookup(tokenHash);
  const rows = await rowsOfOneStatement(
    "look up an undo link",
    executor,
    (scope) => findRevertAddressStatement(scope, tokenHash),
  );
  return revertAddressFrom(rows);
}

function revertAddressFrom(rows: readonly Row[]): RevertAddressLookup {
  const operation = "look up an undo link";
  const [row, ...others] = rows;
  if (row === undefined) return { kind: "none" };
  const accountId = row["account_id"];
  const email = row["restored_email"];
  if (
    others.length > 0 ||
    typeof accountId !== "string" ||
    typeof email !== "string"
  ) {
    throw new AccountStoreError(operation);
  }
  return { kind: "found", accountId, email };
}

/**
 * Read committed is **load-bearing** for both transactions: statement 2 must take a fresh snapshot after statement 1
 * has waited on the row lock, and under repeatable read its snapshot would be the executor's first statement's,
 * which predates the wait. It is named on the call, so the executor sends it and no server default stands in.
 */
const TRANSACTION_OPTIONS = { isolation: "ReadCommitted" } as const;

/** The rows of the one statement `build` makes, or the store error for `operation`. */
async function rowsOfOneStatement<Statement>(
  operation: AccountStoreOperation,
  executor: ScopedExecutor<Statement>,
  build: StatementBuilder<Statement>,
): Promise<readonly Row[]> {
  try {
    return await executor.queryOne(build);
  } catch (failure) {
    throw storeErrorFrom(operation, failure);
  }
}

/**
 * The rows of the middle statement of a three-statement transaction. An address another account took after the
 * predicate's snapshot answers `ifAddressTaken` (the transaction has rolled back, so the token stays whole); any other
 * failure is the store error.
 */
async function rowsOfSecondStatement<Statement>(
  operation: AccountStoreOperation,
  executor: ScopedExecutor<Statement>,
  build: StatementListBuilder<Statement>,
  ifAddressTaken: readonly Row[],
): Promise<readonly Row[]> {
  let results: readonly (readonly Row[])[];
  try {
    results = await executor.queryAll(build, TRANSACTION_OPTIONS);
  } catch (failure) {
    if (isAddressTakenViolation(failure)) return ifAddressTaken;
    throw storeErrorFrom(operation, failure);
  }
  const [, rows] = results;
  if (rows === undefined) throw new AccountStoreError(operation);
  return rows;
}

/** The executor's error keeps the cause it built (ADR 0146); any other failure gets one built here. */
function storeErrorFrom(
  operation: AccountStoreOperation,
  failure: unknown,
): AccountStoreError {
  if (failure instanceof ScopedExecutorError) {
    const options = failure.cause === undefined ? {} : { cause: failure.cause };
    return new AccountStoreError(operation, options);
  }
  return new AccountStoreError(operation, reducedCauseOf(failure));
}
