import {
  EMAIL_CHANGE_REVERT_PURPOSE,
  profileColumnWritesOf,
} from "./account-store.js";
import type {
  EmailConfirmation,
  LiveTokenLookup,
  NewAccount,
  PasswordChange,
  PasswordRehash,
  PasswordReset,
  ProfileBlanksFill,
  ProfileUpdate,
  RegistrationReplacement,
  TokenToIssue,
} from "./account-store.js";
import type { OrganizationId } from "./organization-directory.js";
import type { StatementScope } from "./scoped-executor.js";
import { sqlFragment, statementFrom } from "./sql-fragment.js";
import type { SqlFragment } from "./sql-fragment.js";

/**
 * `NeonAccountStore`'s statements (ADR 0197 decisions 2 and 7), written once so the privilege test plans what the store
 * sends. Each names its organization, taken from the scope and never from a caller, in every `insert` column list, every
 * `where`, every sub-select and every join, on `accounts`, `account_email_tokens` and `account_sessions` alike. A key
 * that is still global (a token hash, an account id) is not a reason to leave a predicate unscoped: the organization is
 * what keeps an answer from being read off another organization's row.
 *
 * Every retry arm reads `scope.isRetry` (ADR 0145): it widens a predicate on a repeat only, and is scoped as the
 * statement around it is.
 */

const VERIFY_EMAIL = "verify-email";
const RESET_PASSWORD = "reset-password";

/** The columns login and every account lookup read, and the one place that reads the verification as a boolean. */
const ACCOUNT_COLUMNS = sqlFragment`
  a.id, a.email, a.password_hash, a.role, a.locale, (a.email_verified_at is not null) as is_email_verified
`;

export function findByNormalFormStatement<Statement>(
  scope: StatementScope<Statement>,
  emailNormalForm: string,
): Statement {
  const { organizationId } = scope;
  return statementFrom(
    scope.sql,
    sqlFragment`
      select ${ACCOUNT_COLUMNS}
      from accounts a
      where a.organization_id = ${organizationId}::bigint and a.email_normal_form = ${emailNormalForm}
    `,
  );
}

export function findByIdStatement<Statement>(
  scope: StatementScope<Statement>,
  accountId: string,
): Statement {
  const { organizationId } = scope;
  return statementFrom(
    scope.sql,
    sqlFragment`
      select ${ACCOUNT_COLUMNS}
      from accounts a
      where a.organization_id = ${organizationId}::bigint and a.id = ${accountId}
    `,
  );
}

/** Reads the three profile columns and nothing else of the row, so no credential can reach the caller. */
export function findProfileStatement<Statement>(
  scope: StatementScope<Statement>,
  accountId: string,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select a.name, a.address, a.phone from accounts a
    where a.organization_id = ${organizationId}::bigint and a.id = ${accountId}
  `;
}

/**
 * A column the request did not name is set to itself and keeps its value; a named one is set to the given text, or to
 * `null` to clear it. `phone` and `phone_normal_form` share one flag, so they are never written apart.
 */
export function updateProfileStatement<Statement>(
  scope: StatementScope<Statement>,
  update: ProfileUpdate,
): Statement {
  const { organizationId } = scope;
  const writes = profileColumnWritesOf(update.changes);
  return scope.sql`
    update accounts
    set name = case when ${writes.name !== undefined}::boolean then ${writes.name ?? null}::text else name end,
      address = case when ${writes.address !== undefined}::boolean then ${writes.address ?? null}::text else address end,
      phone = case when ${writes.phone !== undefined}::boolean then ${writes.phone ?? null}::text else phone end,
      phone_normal_form = case when ${writes.phoneNormalForm !== undefined}::boolean
        then ${writes.phoneNormalForm ?? null}::text else phone_normal_form end,
      updated_at = now()
    where organization_id = ${organizationId}::bigint and id = ${update.accountId}
    returning id
  `;
}

/**
 * Every right-hand side reads the row as it was, so `phone` and `phone_normal_form` both follow the one condition on
 * `phone`. The `where` leaves a row with no blank to fill untouched, `updated_at` included.
 */
export function fillProfileBlanksStatement<Statement>(
  scope: StatementScope<Statement>,
  { accountId, fill }: ProfileBlanksFill,
): Statement {
  const { organizationId } = scope;
  const address = fill.address ?? null;
  return scope.sql`
    update accounts
    set name = case when name is null then ${fill.name}::text else name end,
      address = case when address is null then ${address}::text else address end,
      phone = case when phone is null then ${fill.phone.entered}::text else phone end,
      phone_normal_form = case when phone is null then ${fill.phone.normalForm}::text else phone_normal_form end,
      updated_at = now()
    where organization_id = ${organizationId}::bigint and id = ${accountId}
      and (name is null or phone is null or (address is null and ${address}::text is not null))
    returning id
  `;
}

export function findByLiveTokenStatement<Statement>(
  scope: StatementScope<Statement>,
  { tokenHash, purpose }: LiveTokenLookup,
): Statement {
  const { organizationId } = scope;
  return statementFrom(
    scope.sql,
    sqlFragment`
      select ${ACCOUNT_COLUMNS}
      from account_email_tokens t
      join accounts a on a.id = t.account_id and a.organization_id = ${organizationId}::bigint
      where t.organization_id = ${organizationId}::bigint
        and t.token_hash = ${tokenHash}
        and t.purpose = ${purpose}
        and t.used_at is null
        and t.expires_at > now()
        and ${hasNoNewerUnusedToken(organizationId)}
    `,
  );
}

export interface AccountToCreate {
  readonly account: NewAccount;
  /** Minted before the retried send: a new id per attempt would insert a second account when only the reply was lost. */
  readonly accountId: string;
}

/**
 * The row is inserted from a `select` that holds two predicates over the statement's one snapshot: no account of this
 * organization holds the address, and no live `email-change-revert` row of this organization names it (the address is
 * reserved, ADR 0172 Amendment H). The reservation is read in one `materialized` CTE that the insert and the answer both
 * refer to, so `account_email_tokens` is scanned at most once. `on conflict do nothing` takes no target and stays as the
 * backstop for a racing registration: since `0048` the only unique key on the address is `(organization_id,
 * email_normal_form)`, so that key alone arbitrates it and another organization's address is no conflict (ADR 0197
 * decision 10). The final `select` finds the row by this call's own id, which is
 * what tells a retry that landed from an address that was already taken. No `on conflict do update` appears, so the
 * grant never needs more than INSERT.
 */
export function createUnverifiedStatement<Statement>(
  scope: StatementScope<Statement>,
  { account, accountId }: AccountToCreate,
): Statement {
  const { organizationId } = scope;
  const { emailNormalForm } = account;
  return statementFrom(
    scope.sql,
    sqlFragment`
      with reservation as materialized (
        select exists (
          select 1 from account_email_tokens r
          where r.organization_id = ${organizationId}::bigint
            and r.purpose = ${EMAIL_CHANGE_REVERT_PURPOSE}
            and r.used_at is null
            and r.expires_at > now()
            and r.new_email_normal_form = ${emailNormalForm}
        ) as is_live
      ), inserted as (
        insert into accounts (
          organization_id, id, email, email_normal_form, password_hash, locale, phone, phone_normal_form,
          privacy_notice_version
        )
        select ${organizationId}::bigint, ${accountId}, ${account.email}, ${emailNormalForm}, ${account.passwordHash},
          ${account.locale}, ${account.phone?.entered ?? null}::text, ${account.phone?.normalForm ?? null}::text,
          ${account.privacyNoticeVersion}
        where not exists (
            select 1 from accounts holder
            where holder.organization_id = ${organizationId}::bigint and holder.email_normal_form = ${emailNormalForm}
          )
          and not (select is_live from reservation)
        on conflict do nothing
        returning id
      )
      select
        coalesce(
          (select id from inserted),
          (select a.id from accounts a
            where a.organization_id = ${organizationId}::bigint
              and a.id = ${accountId} and a.email_normal_form = ${emailNormalForm})
        ) as account_id,
        (
          not exists (
            select 1 from accounts holder
            where holder.organization_id = ${organizationId}::bigint and holder.email_normal_form = ${emailNormalForm}
          )
          and (select is_live from reservation)
        ) as is_reserved
    `,
  );
}

/**
 * `email_verified_at is null` is in the predicate, so a verified account matches nothing and is never touched, and the
 * organization is in it too: the address alone would let one organization overwrite another's unverified password.
 */
export function replaceUnverifiedRegistrationStatement<Statement>(
  scope: StatementScope<Statement>,
  replacement: RegistrationReplacement,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    update accounts
    set password_hash = ${replacement.passwordHash},
      phone = ${replacement.phone?.entered ?? null}::text,
      phone_normal_form = ${replacement.phone?.normalForm ?? null}::text,
      locale = ${replacement.locale},
      privacy_notice_version = ${replacement.privacyNoticeVersion},
      updated_at = now()
    where organization_id = ${organizationId}::bigint
      and email_normal_form = ${replacement.emailNormalForm}
      and email_verified_at is null
    returning id
  `;
}

/**
 * The token is inserted from a `select` of its account, locked `for share`, so an account that is gone inserts nothing.
 * `holdingEmailNormalForm`, when given, is a predicate on that locked row. `on conflict (token_hash)` stays on the
 * global key, a server-generated random hash: the account's organization is what the insert reads, and the final
 * `union` arm finds only this organization's row, so a hash another organization holds answers refused.
 */
export function issueTokenStatement<Statement>(
  scope: StatementScope<Statement>,
  {
    accountId,
    purpose,
    tokenHash,
    expiresAt,
    holdingEmailNormalForm,
  }: TokenToIssue,
): Statement {
  const { organizationId } = scope;
  const holding = holdingEmailNormalForm ?? null;
  return scope.sql`
    with inserted as (
      insert into account_email_tokens (organization_id, token_hash, account_id, purpose, expires_at)
      select ${organizationId}::bigint, ${tokenHash}, a.id, ${purpose}, ${expiresAt.toISOString()}::timestamptz
      from accounts a
      where a.organization_id = ${organizationId}::bigint
        and a.id = ${accountId}
        and (${holding}::text is null or a.email_normal_form = ${holding}::text)
      for share of a
      on conflict (token_hash) do nothing
      returning token_hash
    )
    select token_hash from inserted
    union
    select t.token_hash from account_email_tokens t
    where t.organization_id = ${organizationId}::bigint
      and t.token_hash = ${tokenHash} and t.account_id = ${accountId} and t.purpose = ${purpose}
  `;
}

/**
 * The token update is the gate, and it holds the password check: the token must be this account's newest live
 * `verify-email` token and the account's hash must still be the one the caller verified. The hash check is a locking
 * read (`locked`, `for update`), not a subquery of the token update, so a registration replacement committing after the
 * statement's snapshot cannot go unseen. On a retry only, a token already used for this account whose account is
 * verified under that same hash is the first attempt's own write.
 */
export function confirmEmailStatement<Statement>(
  scope: StatementScope<Statement>,
  { tokenHash, accountId, verifiedPasswordHash }: EmailConfirmation,
): Statement {
  const { organizationId } = scope;
  return statementFrom(
    scope.sql,
    sqlFragment`
      with locked as (
        select l.id from accounts l
        where l.organization_id = ${organizationId}::bigint
          and l.id = ${accountId} and l.password_hash = ${verifiedPasswordHash}
        for update
      ), consumed as (
        update account_email_tokens t
        set used_at = now()
        where t.organization_id = ${organizationId}::bigint
          and t.token_hash = ${tokenHash}
          and t.account_id in (select id from locked)
          and t.purpose = ${VERIFY_EMAIL}
          and t.used_at is null
          and t.expires_at > now()
          and ${hasNoNewerUnusedToken(organizationId)}
        returning t.account_id
      ), superseded as (
        update account_email_tokens s
        set used_at = now()
        where s.organization_id = ${organizationId}::bigint
          and s.account_id in (select account_id from consumed)
          and s.purpose = ${VERIFY_EMAIL}
          and s.used_at is null
          and s.token_hash <> ${tokenHash}
        returning s.token_hash
      ), confirmed as (
        update accounts c
        set email_verified_at = coalesce(c.email_verified_at, now()), updated_at = now()
        where c.organization_id = ${organizationId}::bigint
          and c.id in (select account_id from consumed)
        returning c.id
      )
      select (
        exists (select 1 from consumed)
        or (
          ${scope.isRetry}::boolean
          and exists (
            select 1 from account_email_tokens t
            join accounts a on a.id = t.account_id and a.organization_id = ${organizationId}::bigint
            where t.organization_id = ${organizationId}::bigint
              and t.token_hash = ${tokenHash}
              and t.account_id = ${accountId}
              and t.purpose = ${VERIFY_EMAIL}
              and t.used_at is not null
              and a.email_verified_at is not null
              and a.password_hash = ${verifiedPasswordHash}
          )
        )
      ) as is_done
    `,
  );
}

/**
 * `completeReset`'s two statements, one transaction. Statement 1 consumes the token, which must have been issued no
 * earlier than the account's last password change, retires every other unused token of the account but the undo link of
 * an address change, and sets the password. Statement 2 revokes the account's unrevoked sessions in a snapshot taken
 * after statement 1 has finished waiting, so a session a racing login committed is revoked too; it revokes only for a
 * token this transaction consumed (`used_at = now()`). Both are scoped to the organization, and so is the retry arm:
 * a used token whose account carries exactly this call's new hash is the first attempt's own write.
 */
export function completeResetStatements<Statement>(
  scope: StatementScope<Statement>,
  reset: PasswordReset,
): readonly Statement[] {
  return [
    consumeResetTokenStatement(scope, reset),
    revokeSessionsOfResetStatement(scope, reset),
  ];
}

function consumeResetTokenStatement<Statement>(
  scope: StatementScope<Statement>,
  { tokenHash, passwordHash }: PasswordReset,
): Statement {
  const { organizationId } = scope;
  return statementFrom(
    scope.sql,
    sqlFragment`
      with consumed as (
        update account_email_tokens t
        set used_at = now()
        where t.organization_id = ${organizationId}::bigint
          and t.token_hash = ${tokenHash}
          and t.purpose = ${RESET_PASSWORD}
          and t.used_at is null
          and t.expires_at > now()
          and exists (
            select 1 from accounts a
            where a.organization_id = ${organizationId}::bigint
              and a.id = t.account_id and a.email_verified_at is not null
              and t.created_at >= a.password_changed_at
          )
          and ${hasNoNewerUnusedToken(organizationId)}
        returning t.account_id
      ), superseded as (
        update account_email_tokens s
        set used_at = now()
        where s.organization_id = ${organizationId}::bigint
          and s.account_id in (select account_id from consumed)
          and s.used_at is null
          and s.token_hash <> ${tokenHash}
          and s.purpose <> ${EMAIL_CHANGE_REVERT_PURPOSE}
        returning s.token_hash
      ), changed as (
        update accounts c
        set password_hash = ${passwordHash}, password_changed_at = clock_timestamp(), updated_at = now()
        where c.organization_id = ${organizationId}::bigint
          and c.id in (select account_id from consumed)
        returning c.id
      )
      select (
        exists (select 1 from consumed)
        or (
          ${scope.isRetry}::boolean
          and exists (
            select 1 from account_email_tokens t
            join accounts a on a.id = t.account_id and a.organization_id = ${organizationId}::bigint
            where t.organization_id = ${organizationId}::bigint
              and t.token_hash = ${tokenHash}
              and t.purpose = ${RESET_PASSWORD}
              and t.used_at is not null
              and a.password_hash = ${passwordHash}
          )
        )
      ) as is_done
    `,
  );
}

function revokeSessionsOfResetStatement<Statement>(
  scope: StatementScope<Statement>,
  { tokenHash }: PasswordReset,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    update account_sessions
    set revoked_at = now()
    where organization_id = ${organizationId}::bigint
      and revoked_at is null
      and account_id in (
        select t.account_id from account_email_tokens t
        where t.organization_id = ${organizationId}::bigint
          and t.token_hash = ${tokenHash}
          and t.purpose = ${RESET_PASSWORD}
          and t.used_at = now()
      )
    returning token_hash
  `;
}

/**
 * A compare-and-set on the hash the login verified, so a rehash racing a reset cannot restore the old password. It
 * leaves `password_changed_at` alone: the password did not change. On a retry only, an account already holding the new
 * hash is the first attempt's own write.
 */
export function replacePasswordHashStatement<Statement>(
  scope: StatementScope<Statement>,
  { accountId, expectedPasswordHash, passwordHash }: PasswordRehash,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    with replaced as (
      update accounts
      set password_hash = ${passwordHash}, updated_at = now()
      where organization_id = ${organizationId}::bigint
        and id = ${accountId} and password_hash = ${expectedPasswordHash}
      returning id
    )
    select (
      exists (select 1 from replaced)
      or (
        ${scope.isRetry}::boolean
        and exists (
          select 1 from accounts a
          where a.organization_id = ${organizationId}::bigint
            and a.id = ${accountId} and a.password_hash = ${passwordHash}
        )
      )
    ) as is_done
  `;
}

/**
 * `changePassword`'s three statements, one transaction. Statement 1 is a compare-and-set on the hash, with
 * `password_changed_at` at `clock_timestamp()`. Statements 2 and 3 revoke the account's unrevoked sessions and retire
 * its unused tokens of any purpose but `email-change-revert`, each in a fresh snapshot and only when the account holds
 * this call's new hash and was updated in this transaction (`updated_at = now()`), so a repeat after a lost
 * acknowledgement revokes nothing.
 */
export function changePasswordStatements<Statement>(
  scope: StatementScope<Statement>,
  change: PasswordChange,
): readonly Statement[] {
  return [
    compareAndSetPasswordStatement(scope, change),
    revokeSessionsOfChangeStatement(scope, change),
    retireTokensOfChangeStatement(scope, change),
  ];
}

function compareAndSetPasswordStatement<Statement>(
  scope: StatementScope<Statement>,
  { accountId, expectedPasswordHash, passwordHash }: PasswordChange,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    with changed as (
      update accounts
      set password_hash = ${passwordHash}, password_changed_at = clock_timestamp(), updated_at = now()
      where organization_id = ${organizationId}::bigint
        and id = ${accountId} and password_hash = ${expectedPasswordHash}
      returning id
    )
    select (
      exists (select 1 from changed)
      or (
        ${scope.isRetry}::boolean
        and exists (
          select 1 from accounts a
          where a.organization_id = ${organizationId}::bigint
            and a.id = ${accountId} and a.password_hash = ${passwordHash}
        )
      )
    ) as is_done
  `;
}

function revokeSessionsOfChangeStatement<Statement>(
  scope: StatementScope<Statement>,
  { accountId, passwordHash }: PasswordChange,
): Statement {
  const { organizationId } = scope;
  return statementFrom(
    scope.sql,
    sqlFragment`
      update account_sessions
      set revoked_at = now()
      where organization_id = ${organizationId}::bigint
        and revoked_at is null
        and account_id = ${accountId}
        and ${holdsPasswordChangedByThisTransaction(organizationId, { accountId, passwordHash })}
    `,
  );
}

function retireTokensOfChangeStatement<Statement>(
  scope: StatementScope<Statement>,
  { accountId, passwordHash }: PasswordChange,
): Statement {
  const { organizationId } = scope;
  return statementFrom(
    scope.sql,
    sqlFragment`
      update account_email_tokens
      set used_at = now()
      where organization_id = ${organizationId}::bigint
        and used_at is null
        and purpose <> ${EMAIL_CHANGE_REVERT_PURPOSE}
        and account_id = ${accountId}
        and ${holdsPasswordChangedByThisTransaction(organizationId, { accountId, passwordHash })}
    `,
  );
}

/** The account holds this call's new hash and was updated by this transaction, the one instant a repeat cannot share. */
function holdsPasswordChangedByThisTransaction(
  organizationId: OrganizationId,
  {
    accountId,
    passwordHash,
  }: Pick<PasswordChange, "accountId" | "passwordHash">,
): SqlFragment {
  return sqlFragment`exists (
    select 1 from accounts a
    where a.organization_id = ${organizationId}::bigint
      and a.id = ${accountId}
      and a.password_hash = ${passwordHash}
      and a.updated_at = now()
  )`;
}

/** The token has no newer unused sibling of its account and purpose, ties broken by `token_hash`; `t` is the token. */
function hasNoNewerUnusedToken(organizationId: OrganizationId): SqlFragment {
  return sqlFragment`not exists (
    select 1 from account_email_tokens newer
    where newer.organization_id = ${organizationId}::bigint
      and newer.account_id = t.account_id
      and newer.purpose = t.purpose
      and newer.used_at is null
      and (newer.created_at, newer.token_hash) > (t.created_at, t.token_hash)
  )`;
}
