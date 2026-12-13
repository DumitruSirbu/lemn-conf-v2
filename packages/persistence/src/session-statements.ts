import type { OrganizationId } from "./organization-directory.js";
import type { StatementScope } from "./scoped-executor.js";
import { SESSION_TOUCH_INTERVAL_SECONDS } from "./session-store.js";
import type { NewSession, SessionLookupRequest } from "./session-store.js";
import { sqlFragment, statementFrom } from "./sql-fragment.js";
import type { SqlFragment } from "./sql-fragment.js";

/**
 * `NeonSessionStore`'s statements (ADR 0172 D3, ADR 0197 decision 4), written once so the privilege test plans what the
 * store sends and so `findLive` and `findLiveWithoutRetry` cannot drift into two questions. A session belongs to its
 * account's organization, so every reference to `account_sessions` and to `accounts` names that organization.
 */

/**
 * Whether the session `s` of the account `a` is live, **in one organization**: not revoked, before its absolute expiry,
 * created no earlier than the account's `password_changed_at`, and seen within the idle lifetime of the account's
 * **current** role. The lifetimes travel as one JSON object keyed by role name, so a role with no figure reads as null,
 * the comparison is not true and the session is not live.
 *
 * The text ends at the terminator `interval '1 second') > now()` and then names the organization on both tables: that
 * tail is the canonical spelling (M18 W4b plan, ruling C-1), which the staff stores' copies of this predicate repeat
 * word for word up to the terminator, followed by their own `a.role` clause. The `s.token_hash` test and the caller's
 * own conditions sit outside it.
 */
export function liveSessionPredicate(
  organizationId: OrganizationId,
  idleLifetimesJson: string,
): SqlFragment {
  return sqlFragment`
    s.revoked_at is null
      and s.absolute_expires_at > now()
      and s.created_at >= a.password_changed_at
      and s.last_seen_at
        + ((${idleLifetimesJson}::jsonb ->> a.role)::double precision * interval '1 second') > now()
      and s.organization_id = ${organizationId}::bigint and a.organization_id = ${organizationId}::bigint
  `;
}

/**
 * A compare-and-set on the account's hash. The row is inserted from a `select` of its account **where the hash is
 * still `expectedPasswordHash`**, locked `for share`: a reset or rehash committing after the statement's snapshot is
 * waited for and the row re-checked, so a session never lands under a hash that was just replaced. An account that is
 * gone, or that belongs to another organization, inserts nothing and raises no foreign-key error.
 *
 * `token_hash` is a global key (ADR 0197 decision 10): a hash another organization holds conflicts, nothing is written
 * and no row answers, which reads `refused`. The conflict clause is `do nothing`; it never updates a row.
 *
 * The answer is a row per outcome: `created` for the insert, or for a repeat after a lost acknowledgement that finds its
 * own live row; `stale` when the statement's snapshot shows the account under another hash; no row at all otherwise.
 */
export function createSessionStatement<Statement>(
  scope: StatementScope<Statement>,
  { tokenHash, accountId, expectedPasswordHash, absoluteExpiresAt }: NewSession,
): Statement {
  const { organizationId } = scope;
  return statementFrom(
    scope.sql,
    sqlFragment`
      with inserted as (
        insert into account_sessions (organization_id, token_hash, account_id, absolute_expires_at)
        select ${organizationId}::bigint, ${tokenHash}, a.id, ${absoluteExpiresAt.toISOString()}::timestamptz
        from accounts a
        where a.organization_id = ${organizationId}::bigint
          and a.id = ${accountId} and a.password_hash = ${expectedPasswordHash}
        for share of a
        on conflict (token_hash) do nothing
        returning token_hash
      )
      select 'created' as outcome from inserted
      union
      select 'created' from account_sessions s
      where s.organization_id = ${organizationId}::bigint
        and s.token_hash = ${tokenHash} and s.account_id = ${accountId} and s.revoked_at is null
      union
      select 'stale'
      where exists (
          select 1 from accounts x where x.organization_id = ${organizationId}::bigint and x.id = ${accountId}
        )
        and not exists (
          select 1 from accounts x
          where x.organization_id = ${organizationId}::bigint
            and x.id = ${accountId} and x.password_hash = ${expectedPasswordHash}
        )
    `,
  );
}

/**
 * The account of the live session `tokenHash` names **in the executor's organization**, so a cookie presented on
 * another organization's host finds nothing. `last_seen_at` is read as epoch milliseconds in text, so the driver's
 * rendering of a timestamp never matters.
 */
export function findLiveStatement<Statement>(
  scope: StatementScope<Statement>,
  { tokenHash, idleLifetimeSeconds }: SessionLookupRequest,
): Statement {
  return statementFrom(
    scope.sql,
    sqlFragment`
      select a.id, a.email, a.role,
        (a.email_verified_at is not null) as is_email_verified,
        (extract(epoch from s.last_seen_at) * 1000)::bigint::text as last_seen_ms
      from account_sessions s
      join accounts a on a.id = s.account_id
      where s.token_hash = ${tokenHash}
        and ${liveSessionPredicate(scope.organizationId, JSON.stringify(idleLifetimeSeconds))}
    `,
  );
}

/**
 * Writes only a session that is live by `findLiveStatement`'s own predicate, and whose `last_seen_at` is older than the
 * touch interval. The idle lifetime is therefore asked here and not left to a caller's earlier read: a touch of an
 * idle-expired session changes nothing, so it cannot revive it.
 */
export function touchSessionStatement<Statement>(
  scope: StatementScope<Statement>,
  { tokenHash, idleLifetimeSeconds }: SessionLookupRequest,
): Statement {
  return statementFrom(
    scope.sql,
    sqlFragment`
      update account_sessions s
      set last_seen_at = now()
      from accounts a
      where s.token_hash = ${tokenHash}
        and a.id = s.account_id
        and ${liveSessionPredicate(scope.organizationId, JSON.stringify(idleLifetimeSeconds))}
        and s.last_seen_at < now() - (${SESSION_TOUCH_INTERVAL_SECONDS}::double precision * interval '1 second')
      returning s.token_hash
    `,
  );
}

/** Revokes one session of the executor's organization; a hash another organization holds is not found. */
export function revokeSessionStatement<Statement>(
  scope: StatementScope<Statement>,
  tokenHash: string,
): Statement {
  return statementFrom(
    scope.sql,
    sqlFragment`
      update account_sessions s
      set revoked_at = now()
      where s.organization_id = ${scope.organizationId}::bigint and s.token_hash = ${tokenHash}
        and s.revoked_at is null
      returning s.token_hash
    `,
  );
}

/** Revokes every unrevoked session of one account of the executor's organization. */
export function revokeAllSessionsOfAccountStatement<Statement>(
  scope: StatementScope<Statement>,
  accountId: string,
): Statement {
  return statementFrom(
    scope.sql,
    sqlFragment`
      update account_sessions s
      set revoked_at = now()
      where s.organization_id = ${scope.organizationId}::bigint and s.account_id = ${accountId}
        and s.revoked_at is null
      returning s.token_hash
    `,
  );
}
