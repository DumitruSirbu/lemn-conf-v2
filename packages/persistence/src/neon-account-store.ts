import { isRole } from "@lemnaria/configurator-domain";

import {
  changePasswordStatements,
  completeResetStatements,
  confirmEmailStatement,
  createUnverifiedStatement,
  fillProfileBlanksStatement,
  findByIdStatement,
  findByLiveTokenStatement,
  findByNormalFormStatement,
  findProfileStatement,
  issueTokenStatement,
  replacePasswordHashStatement,
  replaceUnverifiedRegistrationStatement,
  updateProfileStatement,
} from "./account-statements.js";
import { requireAccountIdShape } from "./account-id-shape.js";
import {
  AccountStoreError,
  requireValidEmailConfirmation,
  requireValidLiveTokenLookup,
  requireValidNewAccount,
  requireValidPasswordChange,
  requireValidPasswordRehash,
  requireValidPasswordReset,
  requireValidProfileBlanksFill,
  requireValidProfileUpdate,
  requireValidRegistrationReplacement,
  requireValidTokenToIssue,
} from "./account-store.js";
import type {
  AccountCreation,
  AccountLookup,
  AccountStore,
  AccountStoreOperation,
  AddressReservationQuestion,
  EmailChangeConfirmation,
  EmailChangeOutcome,
  EmailChangeRevert,
  EmailChangeRevertOutcome,
  EmailChangeTokenToIssue,
  EmailConfirmation,
  EmailConfirmationOutcome,
  LiveTokenLookup,
  NewAccount,
  PasswordChange,
  PasswordChangeOutcome,
  PasswordRehash,
  PasswordRehashOutcome,
  PasswordReset,
  PasswordResetOutcome,
  ProfileBlanksFill,
  ProfileFillOutcome,
  ProfileLookup,
  ProfileUpdate,
  ProfileUpdateOutcome,
  RegistrationReplacement,
  RegistrationReplacementOutcome,
  RevertAddressLookup,
  StoredAccount,
  StoredProfile,
  TokenIssueOutcome,
  TokenToIssue,
} from "./account-store.js";
import { generateAccountId } from "./generate-account-id.js";
import {
  confirmEmailChange,
  findRevertAddress,
  isAddressReserved,
  issueEmailChangeToken,
  retireEmailChangeTokens,
  revertEmailChange,
} from "./neon-account-email-change.js";
import { isDone, queryRows } from "./neon-account-rows.js";
import type { NeonStatement, ScopedExecutor } from "./scoped-executor.js";

/**
 * `AccountStore` on Neon Postgres, over `accounts` and `account_email_tokens` (migrations `0012`, `0014`, `0018`), for
 * the one organization its executor is bound to (ADR 0197 decision 7). Its statements are `account-statements.ts`'s: every
 * one names that organization. Each method is **one statement**, so it is atomic without a transaction (a batch of
 * statements cannot branch on an earlier one): a token's `update … returning` is the gate, and the other writes are
 * driven from its `returning`. The four exceptions are `completeReset`, `changePassword`, `confirmEmailChange` and
 * `revertEmailChange`, transactions whose later statements need a snapshot taken after the first has finished waiting.
 * The executor repeats a send after a transient failure (ADR 0145) and tells each build whether it is a repeat.
 *
 * The statements write only columns the application role is granted: `accounts` INSERT of the eight registration
 * columns and `organization_id`, and UPDATE of the verification, password, phone, name, address, locale and notice
 * columns, and (only once the runbook's separate, security-reviewed grant is made) `email` and `email_normal_form`;
 * `account_email_tokens` INSERT and UPDATE of `used_at` alone. Only `confirmEmailChange` and `revertEmailChange` write
 * `email` and `email_normal_form`; none writes `role` or `id` after insert, and none deletes.
 *
 * A "newest live token" is unused, unexpired by the database's clock, and has no newer unused token of the same
 * account and purpose, ties broken by `token_hash`. Using one marks its unused siblings used, so retiring a newer
 * token can never revive an older one.
 */
export class NeonAccountStore implements AccountStore {
  private readonly executor: ScopedExecutor<NeonStatement>;

  constructor(executor: ScopedExecutor<NeonStatement>) {
    this.executor = executor;
  }

  async findByNormalForm(emailNormalForm: string): Promise<AccountLookup> {
    const rows = await queryRows("look up an account", () =>
      this.executor.queryOne((scope) =>
        findByNormalFormStatement(scope, emailNormalForm),
      ),
    );
    return lookupFrom(rows);
  }

  async findById(accountId: string): Promise<AccountLookup> {
    requireAccountIdShape(accountId, "look up an account");
    const rows = await queryRows("look up an account", () =>
      this.executor.queryOne((scope) => findByIdStatement(scope, accountId)),
    );
    return lookupFrom(rows);
  }

  async findProfile(accountId: string): Promise<ProfileLookup> {
    requireAccountIdShape(accountId, "read a profile");
    const rows = await queryRows("read a profile", () =>
      this.executor.queryOne((scope) => findProfileStatement(scope, accountId)),
    );
    return profileLookupFrom(rows);
  }

  /** One statement; repeating it after a lost acknowledgement writes the same values. */
  async updateProfile(update: ProfileUpdate): Promise<ProfileUpdateOutcome> {
    requireValidProfileUpdate(update);
    const rows = await queryRows("update a profile", () =>
      this.executor.queryOne((scope) => updateProfileStatement(scope, update)),
    );
    return onlyIdOf(rows, "update a profile") === undefined
      ? { kind: "none" }
      : { kind: "saved" };
  }

  /** One statement (ADR 0179); a value another request saved first is never overwritten, and a repeat writes the same. */
  async fillProfileBlanks(
    blanks: ProfileBlanksFill,
  ): Promise<ProfileFillOutcome> {
    requireValidProfileBlanksFill(blanks);
    const rows = await queryRows("fill a profile's blanks", () =>
      this.executor.queryOne((scope) =>
        fillProfileBlanksStatement(scope, blanks),
      ),
    );
    return onlyIdOf(rows, "fill a profile's blanks") === undefined
      ? { kind: "nothing-to-fill" }
      : { kind: "filled" };
  }

  async findByLiveToken(lookup: LiveTokenLookup): Promise<AccountLookup> {
    requireValidLiveTokenLookup(lookup);
    const rows = await queryRows("look up an account", () =>
      this.executor.queryOne((scope) =>
        findByLiveTokenStatement(scope, lookup),
      ),
    );
    return lookupFrom(rows);
  }

  /**
   * The id is minted before the send: a new one per attempt would insert a second account when only an acknowledgement
   * was lost. See `createUnverifiedStatement` for the two predicates, the reservation and the backstop.
   */
  async createUnverified(account: NewAccount): Promise<AccountCreation> {
    requireValidNewAccount(account);
    const accountId = generateAccountId();
    const rows = await queryRows("create an account", () =>
      this.executor.queryOne((scope) =>
        createUnverifiedStatement(scope, { account, accountId }),
      ),
    );
    return creationFrom(rows, accountId);
  }

  /** Repeating it writes the same values. */
  async replaceUnverifiedRegistration(
    replacement: RegistrationReplacement,
  ): Promise<RegistrationReplacementOutcome> {
    requireValidRegistrationReplacement(replacement);
    const rows = await queryRows("replace an unverified registration", () =>
      this.executor.queryOne((scope) =>
        replaceUnverifiedRegistrationStatement(scope, replacement),
      ),
    );
    const accountId = onlyIdOf(rows, "replace an unverified registration");
    return accountId === undefined
      ? { kind: "not-replaceable" }
      : { kind: "replaced", accountId };
  }

  /**
   * Repeating it after a lost acknowledgement finds its own row and answers issued. The account row is locked `for
   * share`, and `holdingEmailNormalForm`, when given, is a predicate on that locked row, so a confirmed address change
   * in flight is waited for and the link is not mailed to the address the account just left.
   */
  async issueToken(token: TokenToIssue): Promise<TokenIssueOutcome> {
    requireValidTokenToIssue(token);
    const rows = await queryRows("issue an e-mail token", () =>
      this.executor.queryOne((scope) => issueTokenStatement(scope, token)),
    );
    return rows.length === 0 ? { kind: "refused" } : { kind: "issued" };
  }

  /** `issueToken` for an `email-change` token; see `neon-account-email-change.ts`. */
  issueEmailChangeToken(
    token: EmailChangeTokenToIssue,
  ): Promise<TokenIssueOutcome> {
    return issueEmailChangeToken(this.executor, token);
  }

  /** Idempotent; see `neon-account-email-change.ts`. */
  retireEmailChangeTokens(accountId: string): Promise<void> {
    return retireEmailChangeTokens(this.executor, accountId);
  }

  /**
   * The token update is the gate, and it holds the password check (see `confirmEmailStatement`). A second call with the
   * same token blocks on the row, re-reads `used_at`, finds it set and changes nothing. On a retry only, a token
   * already used for this account whose account is verified under that same hash is the first attempt's own write, so
   * it answers confirmed rather than a false invalid.
   */
  async confirmEmail(
    confirmation: EmailConfirmation,
  ): Promise<EmailConfirmationOutcome> {
    requireValidEmailConfirmation(confirmation);
    const rows = await queryRows("confirm an e-mail address", () =>
      this.executor.queryOne((scope) =>
        confirmEmailStatement(scope, confirmation),
      ),
    );
    return isDone(rows, "confirm an e-mail address")
      ? { kind: "confirmed" }
      : { kind: "invalid" };
  }

  /**
   * The same gate over a `reset-password` token of a **verified** account; the account comes from the token. Two
   * statements in one transaction at READ COMMITTED, which the call names (`isolation`): the second statement's fresh
   * snapshot, taken after the first has waited on the account row, is load-bearing, and a repeatable-read snapshot
   * taken at the executor's context statement would reopen the race. Statement 2 cannot be a CTE of statement 1: a CTE
   * reads the snapshot taken before that wait, and so misses a session a login committed while the update waited.
   * `completeResetStatements` describes the rest: the token must have been issued no earlier than the account's last
   * password change, every other mailed link is retired while the undo link of an address change survives (ADR 0172
   * Amendment H), and sessions are revoked only for a token this transaction consumed.
   *
   * `password_changed_at` is `clock_timestamp()`, not the transaction's `now()`: `findLive` refuses a session created
   * before it, and a racing login's `created_at` can be later than this transaction's `now()`. The residual sliver
   * is caught by statement 2's revocation, which is the rule; the `findLive` comparison is a second line behind it.
   *
   * On a retry only, a used token whose account carries exactly this call's new hash is the first attempt's own write:
   * a PHC string holds a random salt, so no other call can have written the same one.
   */
  async completeReset(reset: PasswordReset): Promise<PasswordResetOutcome> {
    requireValidPasswordReset(reset);
    const rows = await queryRows("complete a password reset", async () => {
      const [consumptionRows] = await this.executor.queryAll(
        (scope) => completeResetStatements(scope, reset),
        { isolation: "ReadCommitted" },
      );
      return consumptionRows;
    });
    return isDone(rows, "complete a password reset")
      ? { kind: "password-changed" }
      : { kind: "invalid" };
  }

  /** A compare-and-set on the hash the login verified, so a rehash racing a reset cannot restore the old password. */
  async replacePasswordHash(
    rehash: PasswordRehash,
  ): Promise<PasswordRehashOutcome> {
    requireValidPasswordRehash(rehash);
    const rows = await queryRows("replace a password hash", () =>
      this.executor.queryOne((scope) =>
        replacePasswordHashStatement(scope, rehash),
      ),
    );
    return isDone(rows, "replace a password hash")
      ? { kind: "replaced" }
      : { kind: "stale" };
  }

  /**
   * The same shape as `completeReset`, at READ COMMITTED (named by the call; the fresh snapshots of statements 2 and 3
   * are load-bearing), for a password changed from a live session. See `changePasswordStatements` for what each
   * statement does. The caller's replacing session is created after this returns, so it is not revoked here.
   */
  async changePassword(change: PasswordChange): Promise<PasswordChangeOutcome> {
    requireValidPasswordChange(change);
    const rows = await queryRows("change a password", async () => {
      const [changeRows] = await this.executor.queryAll(
        (scope) => changePasswordStatements(scope, change),
        { isolation: "ReadCommitted" },
      );
      return changeRows;
    });
    return isDone(rows, "change a password")
      ? { kind: "changed" }
      : { kind: "stale" };
  }

  /** One transaction over an `email-change` token; see `neon-account-email-change.ts` for the gate. */
  confirmEmailChange(
    confirmation: EmailChangeConfirmation,
  ): Promise<EmailChangeOutcome> {
    return confirmEmailChange(this.executor, confirmation);
  }

  /** One transaction over an `email-change-revert` token; see `neon-account-email-change.ts` for the gate. */
  revertEmailChange(
    revert: EmailChangeRevert,
  ): Promise<EmailChangeRevertOutcome> {
    return revertEmailChange(this.executor, revert);
  }

  /** One read, using nothing up; see `neon-account-email-change.ts`. */
  findRevertAddress(tokenHash: string): Promise<RevertAddressLookup> {
    return findRevertAddress(this.executor, tokenHash);
  }

  /** One read; see `neon-account-email-change.ts`. */
  isAddressReserved(question: AddressReservationQuestion): Promise<boolean> {
    return isAddressReserved(this.executor, question);
  }
}

/** The one row `createUnverified` answers: this call's id when the account is there, else why it is not. */
function creationFrom(
  rows: readonly Record<string, unknown>[],
  accountId: string,
): AccountCreation {
  const [row, ...others] = rows;
  const found = row?.["account_id"];
  const isReserved = row?.["is_reserved"];
  const isReadable =
    others.length === 0 &&
    (found === null || typeof found === "string") &&
    typeof isReserved === "boolean";
  if (!isReadable) throw new AccountStoreError("create an account");
  if (found !== null) return { kind: "created", accountId };
  return isReserved ? { kind: "address-reserved" } : { kind: "address-taken" };
}

function lookupFrom(rows: readonly Record<string, unknown>[]): AccountLookup {
  const [row, ...others] = rows;
  if (row === undefined) return { kind: "none" };
  if (others.length > 0) throw new AccountStoreError("look up an account");
  return { kind: "found", account: storedAccountFrom(row) };
}

function storedAccountFrom(row: Record<string, unknown>): StoredAccount {
  const { id, email, password_hash, role, locale, is_email_verified } = row;
  if (
    typeof id !== "string" ||
    typeof email !== "string" ||
    typeof password_hash !== "string" ||
    typeof locale !== "string" ||
    typeof is_email_verified !== "boolean" ||
    typeof role !== "string" ||
    !isRole(role)
  ) {
    throw new AccountStoreError("look up an account");
  }
  return {
    id,
    email,
    passwordHash: password_hash,
    isEmailVerified: is_email_verified,
    role,
    locale,
  };
}

function profileLookupFrom(
  rows: readonly Record<string, unknown>[],
): ProfileLookup {
  const [row, ...others] = rows;
  if (row === undefined) return { kind: "none" };
  if (others.length > 0) throw new AccountStoreError("read a profile");
  return { kind: "found", profile: storedProfileFrom(row) };
}

function storedProfileFrom(row: Record<string, unknown>): StoredProfile {
  const { name, address, phone } = row;
  if (!isTextOrNull(name) || !isTextOrNull(address) || !isTextOrNull(phone)) {
    throw new AccountStoreError("read a profile");
  }
  return { name, address, phone };
}

function isTextOrNull(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

/** The id of the one row an `update … returning id` changed, or `undefined` when it changed none. */
function onlyIdOf(
  rows: readonly Record<string, unknown>[],
  operation: AccountStoreOperation,
): string | undefined {
  const [row, ...others] = rows;
  if (row === undefined) return undefined;
  if (others.length > 0 || typeof row["id"] !== "string") {
    throw new AccountStoreError(operation);
  }
  return row["id"];
}
