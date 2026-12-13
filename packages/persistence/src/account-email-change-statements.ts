import { EMAIL_CHANGE_REVERT_PURPOSE } from "./account-store.js";
import type {
  AddressReservationQuestion,
  EmailChangeConfirmation,
  EmailChangeRevert,
  EmailChangeTokenToIssue,
} from "./account-store.js";
import type { OrganizationId } from "./organization-directory.js";
import type { StatementScope } from "./scoped-executor.js";
import { sqlFragment, statementFrom } from "./sql-fragment.js";
import type { SqlFragment } from "./sql-fragment.js";

/**
 * The statements of the e-mail change (ADR 0172 Amendments G and H), written once and scoped to the executor's
 * organization at every place a row of `accounts`, `account_email_tokens` or `account_sessions` is named (ADR 0197
 * decisions 4 and 10): each insert's column list, each `where`, each sub-select and each join of two tables. A
 * common table expression is scoped where it reads its table, and is not re-scoped when another reads it. The token hash
 * and the account id stay global keys until the contract, so a token hash is also compared with its organization.
 *
 * Each `isRetry` arm binds the scope's flag as a boolean, so a first attempt never reads a row a repeat may.
 */

const EMAIL_CHANGE = "email-change";
const EMAIL_CHANGE_REVERT = EMAIL_CHANGE_REVERT_PURPOSE;

/** The purposes whose token row a lock or a session sweep is asked of. */
export type EmailChangePurpose =
  | typeof EMAIL_CHANGE
  | typeof EMAIL_CHANGE_REVERT;

export interface TokenSubject {
  readonly tokenHash: string;
  readonly purpose: EmailChangePurpose;
}

/**
 * Inserted from a `select` of its account, so an account that is gone inserts nothing and raises no foreign-key error.
 * The account row is locked `for share`, as `SessionStore.create` does: a password change in flight (`revertEmailChange`
 * holds the row `for update` until its commit) makes this statement wait, and when it resumes the row is re-checked
 * against `password_hash = verifiedPasswordHash`, which the change has replaced, so nothing is inserted. Without the
 * lock a request whose snapshot predates that commit would insert a token, stamped later than `password_changed_at`,
 * that the revert's sweep never saw. `token_hash` is a global key: a hash another organization holds conflicts, inserts
 * nothing, and the union reads only this organization's rows, so it answers no row.
 */
export function issueEmailChangeTokenStatement<Statement>(
  scope: StatementScope<Statement>,
  token: EmailChangeTokenToIssue,
): Statement {
  const { organizationId } = scope;
  const {
    accountId,
    verifiedPasswordHash,
    tokenHash,
    newEmail,
    newEmailNormalForm,
  } = token;
  const expiresAt = token.expiresAt.toISOString();
  return scope.sql`
    with inserted as (
      insert into account_email_tokens (
        organization_id, token_hash, account_id, purpose, expires_at, new_email, new_email_normal_form
      )
      select ${organizationId}::bigint, ${tokenHash}, a.id, ${EMAIL_CHANGE}, ${expiresAt}::timestamptz,
        ${newEmail}::text, ${newEmailNormalForm}::text
      from accounts a
      where a.organization_id = ${organizationId}::bigint
        and a.id = ${accountId} and a.email_verified_at is not null
        and a.password_hash = ${verifiedPasswordHash}
      for share of a
      on conflict (token_hash) do nothing
      returning token_hash
    )
    select token_hash from inserted
    union
    select token_hash from account_email_tokens
    where organization_id = ${organizationId}::bigint
      and token_hash = ${tokenHash} and account_id = ${accountId} and purpose = ${EMAIL_CHANGE}
  `;
}

export function retireEmailChangeTokensStatement<Statement>(
  scope: StatementScope<Statement>,
  accountId: string,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    update account_email_tokens
    set used_at = now()
    where organization_id = ${organizationId}::bigint
      and account_id = ${accountId} and purpose = ${EMAIL_CHANGE} and used_at is null
    returning token_hash
  `;
}

/**
 * Statement 1 of a confirmation and of a revert: it only locks the token's account row (`for update`), and it stands
 * alone on purpose, so that statement 2 takes its snapshot once the lock is held.
 */
export function lockTokenAccountStatement<Statement>(
  scope: StatementScope<Statement>,
  { tokenHash, purpose }: TokenSubject,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select a.id from accounts a
    where a.organization_id = ${organizationId}::bigint
      and a.id in (
        select t.account_id from account_email_tokens t
        where t.organization_id = ${organizationId}::bigint
          and t.token_hash = ${tokenHash} and t.purpose = ${purpose}
      )
    for update
  `;
}

/** No account of this organization other than the token's own holds the token's new address. */
function holdsNoOtherAccountTheAddress(
  organizationId: OrganizationId,
): SqlFragment {
  return sqlFragment`not exists (
    select 1 from accounts holder
    where holder.organization_id = ${organizationId}::bigint
      and holder.email_normal_form = t.new_email_normal_form and holder.id <> t.account_id
  )`;
}

/** No live undo link of another account of this organization names the token's new address (Amendment H). */
function hasNoOtherReservationOfTheAddress(
  organizationId: OrganizationId,
): SqlFragment {
  return sqlFragment`not exists (
    select 1 from account_email_tokens reservation
    where reservation.organization_id = ${organizationId}::bigint
      and reservation.purpose = ${EMAIL_CHANGE_REVERT}
      and reservation.used_at is null
      and reservation.expires_at > now()
      and reservation.new_email_normal_form = t.new_email_normal_form
      and reservation.account_id <> t.account_id
  )`;
}

/**
 * Statement 2 of a confirmation: the token consumed under every rule at once, the account's other unused tokens retired
 * (but not an undo link), the undo link written `from consumed`, and `email` replaced. The `reverted` insert has no
 * conflict clause: an undo-link hash that is already held raises the unique violation of the token key, which the
 * caller does not treat as a taken address.
 */
export function confirmEmailChangeStatement<Statement>(
  scope: StatementScope<Statement>,
  confirmation: EmailChangeConfirmation,
): Statement {
  const { organizationId, isRetry } = scope;
  const { tokenHash, revertTokenHash } = confirmation;
  const revertExpiresAt = confirmation.revertExpiresAt.toISOString();
  return statementFrom(
    scope.sql,
    sqlFragment`
      with locked as (
        select a.id, a.email, a.email_normal_form, a.locale, a.email_verified_at, a.password_changed_at
        from accounts a
        where a.organization_id = ${organizationId}::bigint
          and a.id in (
            select t.account_id from account_email_tokens t
            where t.organization_id = ${organizationId}::bigint and t.token_hash = ${tokenHash}
          )
        for update
      ), consumed as (
        update account_email_tokens t
        set used_at = now()
        from locked l
        where t.organization_id = ${organizationId}::bigint
          and t.token_hash = ${tokenHash}
          and t.account_id = l.id
          and t.purpose = ${EMAIL_CHANGE}
          and t.used_at is null
          and t.expires_at > now()
          and t.new_email is not null
          and t.new_email_normal_form is not null
          and l.email_verified_at is not null
          and t.created_at >= l.password_changed_at
          and not exists (
            select 1 from account_email_tokens newer
            where newer.organization_id = ${organizationId}::bigint
              and newer.account_id = t.account_id
              and newer.purpose = t.purpose
              and newer.used_at is null
              and (newer.created_at, newer.token_hash) > (t.created_at, t.token_hash)
          )
          and ${holdsNoOtherAccountTheAddress(organizationId)}
          and ${hasNoOtherReservationOfTheAddress(organizationId)}
        returning t.account_id, t.new_email, t.new_email_normal_form
      ), superseded as (
        update account_email_tokens s
        set used_at = now()
        where s.organization_id = ${organizationId}::bigint
          and s.account_id in (select account_id from consumed)
          and s.used_at is null
          and s.token_hash <> ${tokenHash}
          and s.purpose <> ${EMAIL_CHANGE_REVERT}
        returning s.token_hash
      ), reverted as (
        insert into account_email_tokens (
          organization_id, token_hash, account_id, purpose, expires_at, new_email, new_email_normal_form
        )
        select ${organizationId}::bigint, ${revertTokenHash}, c.account_id, ${EMAIL_CHANGE_REVERT},
          ${revertExpiresAt}::timestamptz, l.email, l.email_normal_form
        from consumed c
        join locked l on l.id = c.account_id
        returning token_hash
      ), previous_address as (
        select l.email, l.locale from locked l where exists (select 1 from consumed)
        union all
        select r.new_email, l.locale
        from account_email_tokens r
        join locked l on l.id = r.account_id
        where ${isRetry}::boolean
          and r.organization_id = ${organizationId}::bigint
          and r.token_hash = ${revertTokenHash}
          and r.purpose = ${EMAIL_CHANGE_REVERT}
          and not exists (select 1 from consumed)
      ), changed as (
        update accounts a
        set email = c.new_email, email_normal_form = c.new_email_normal_form, updated_at = now()
        from consumed c
        where a.organization_id = ${organizationId}::bigint and a.id = c.account_id
        returning a.id
      )
      select
        (
          exists (select 1 from consumed)
          or (
            ${isRetry}::boolean
            and exists (
              select 1 from account_email_tokens t
              join accounts a on a.id = t.account_id
              where t.organization_id = ${organizationId}::bigint
                and a.organization_id = ${organizationId}::bigint
                and t.token_hash = ${tokenHash}
                and t.purpose = ${EMAIL_CHANGE}
                and t.used_at is not null
                and a.email_normal_form = t.new_email_normal_form
            )
          )
        ) as is_done,
        (
          select t.account_id from account_email_tokens t
          where t.organization_id = ${organizationId}::bigint and t.token_hash = ${tokenHash}
        ) as account_id,
        (select p.email from previous_address p) as previous_email,
        (select p.locale from previous_address p) as previous_locale
    `,
  );
}

/**
 * Statement 2 of a revert, under the `email-change-revert` purpose and neither the newest-token rule nor the
 * password-change binding. It retires every other unused token of the account that is not an undo link, and every undo
 * link created after this one (the oldest wins).
 */
export function revertEmailChangeStatement<Statement>(
  scope: StatementScope<Statement>,
  revert: EmailChangeRevert,
): Statement {
  const { organizationId, isRetry } = scope;
  const { tokenHash, passwordHash } = revert;
  return statementFrom(
    scope.sql,
    sqlFragment`
      with locked as (
        select a.id, a.email, a.locale, a.email_verified_at
        from accounts a
        where a.organization_id = ${organizationId}::bigint
          and a.id in (
            select t.account_id from account_email_tokens t
            where t.organization_id = ${organizationId}::bigint and t.token_hash = ${tokenHash}
          )
        for update
      ), consumed as (
        update account_email_tokens t
        set used_at = now()
        from locked l
        where t.organization_id = ${organizationId}::bigint
          and t.token_hash = ${tokenHash}
          and t.account_id = l.id
          and t.purpose = ${EMAIL_CHANGE_REVERT}
          and t.used_at is null
          and t.expires_at > now()
          and t.new_email is not null
          and t.new_email_normal_form is not null
          and l.email_verified_at is not null
          and ${holdsNoOtherAccountTheAddress(organizationId)}
          and ${hasNoOtherReservationOfTheAddress(organizationId)}
        returning t.account_id, t.created_at, t.new_email, t.new_email_normal_form
      ), superseded as (
        update account_email_tokens s
        set used_at = now()
        from consumed c
        where s.organization_id = ${organizationId}::bigint
          and s.account_id = c.account_id
          and s.used_at is null
          and s.token_hash <> ${tokenHash}
          and (
            s.purpose <> ${EMAIL_CHANGE_REVERT}
            or (s.created_at, s.token_hash) > (c.created_at, ${tokenHash}::text)
          )
        returning s.token_hash
      ), changed as (
        update accounts a
        set email = c.new_email, email_normal_form = c.new_email_normal_form,
          password_hash = ${passwordHash}, password_changed_at = clock_timestamp(), updated_at = now()
        from consumed c
        where a.organization_id = ${organizationId}::bigint and a.id = c.account_id
        returning a.id
      ), restored as (
        select c.account_id, c.new_email as email, l.locale, l.email as left_email
        from consumed c
        join locked l on l.id = c.account_id
        union all
        select a.id, a.email, a.locale, null::text
        from account_email_tokens t
        join accounts a on a.id = t.account_id
        where ${isRetry}::boolean
          and t.organization_id = ${organizationId}::bigint
          and a.organization_id = ${organizationId}::bigint
          and t.token_hash = ${tokenHash}
          and t.purpose = ${EMAIL_CHANGE_REVERT}
          and t.used_at is not null
          and a.password_hash = ${passwordHash}
          and not exists (select 1 from consumed)
      )
      select
        exists (select 1 from restored) as is_done,
        (select r.account_id from restored r) as account_id,
        (select r.email from restored r) as restored_email,
        (select r.locale from restored r) as restored_locale,
        (select r.left_email from restored r) as left_email
    `,
  );
}

/**
 * Statement 3 of a confirmation and of a revert: every unrevoked session of the account, in a fresh snapshot, only for
 * a token **this transaction** consumed (`used_at = now()`).
 */
export function revokeSessionsOfUsedTokenStatement<Statement>(
  scope: StatementScope<Statement>,
  { tokenHash, purpose }: TokenSubject,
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
          and t.purpose = ${purpose}
          and t.used_at = now()
      )
    returning token_hash
  `;
}

export function isAddressReservedStatement<Statement>(
  scope: StatementScope<Statement>,
  { emailNormalForm, exceptAccountId }: AddressReservationQuestion,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select exists (
      select 1 from account_email_tokens reservation
      where reservation.organization_id = ${organizationId}::bigint
        and reservation.purpose = ${EMAIL_CHANGE_REVERT}
        and reservation.used_at is null
        and reservation.expires_at > now()
        and reservation.new_email_normal_form = ${emailNormalForm}
        and reservation.account_id <> ${exceptAccountId}
    ) as is_reserved
  `;
}

export function findRevertAddressStatement<Statement>(
  scope: StatementScope<Statement>,
  tokenHash: string,
): Statement {
  const { organizationId } = scope;
  return statementFrom(
    scope.sql,
    sqlFragment`
      select a.id as account_id, t.new_email as restored_email
      from account_email_tokens t
      join accounts a on a.id = t.account_id
      where t.organization_id = ${organizationId}::bigint
        and a.organization_id = ${organizationId}::bigint
        and t.token_hash = ${tokenHash}
        and t.purpose = ${EMAIL_CHANGE_REVERT}
        and t.used_at is null
        and t.expires_at > now()
        and t.new_email is not null
        and t.new_email_normal_form is not null
        and a.email_verified_at is not null
        and ${holdsNoOtherAccountTheAddress(organizationId)}
        and ${hasNoOtherReservationOfTheAddress(organizationId)}
    `,
  );
}
