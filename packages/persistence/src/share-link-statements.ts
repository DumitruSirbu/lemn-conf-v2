import type { StatementScope } from "./scoped-executor.js";
import type { ShareCredential } from "./share-link-repository.js";

/**
 * `NeonShareLinkRepository`'s statements (ADR 0197 decisions 2 and 7), written once so the privilege test plans what the
 * repository sends. Every reference to `designs` and to `design_share_links` is under an alias of its own and names the
 * executor's organization, on both sides of a join: a link stamped with one organization under a design another holds
 * opens on neither (M18 W4a plan R6). Every statement also carries the gate exclusion (ADR 0172 D9): a design the client
 * hid or deleted is refused exactly like an unauthorised one. `token_hash` stays a global key (ADR 0197 decision 10).
 *
 * Both predicates are written out in every statement rather than shared: they are the security control, and the
 * statement tests read each statement's literal text for them, so a shared fragment would hide a missing one.
 */

type WriteTokenCredential = Extract<ShareCredential, { kind: "write-token" }>;
type AccountCredential = Extract<ShareCredential, { kind: "account" }>;

/** What `issue`'s statements name: the design, the credential that authorises it and the hash of the new token. */
export interface IssueStatementsInput<Credential> {
  readonly designId: string;
  readonly credential: Credential;
  readonly tokenHash: string;
}

/** What `revoke`'s and `status`'s statements name: the design and the credential that authorises it. */
export interface CredentialedDesign<Credential> {
  readonly designId: string;
  readonly credential: Credential;
}

/**
 * `issue`'s four statements for the write-token arm, one transaction. Each carries the full credential predicate,
 * because the predicate is the security control: (1) locks the design row; (2) revokes this organization's other active
 * links of the design, once the token is not yet one of this organization's own; (3) inserts the new link from a
 * credentialed `select`, so an unauthorised call inserts nothing; (4) reads back the link under this token, active or
 * not, and its presence tells `issued` from `refused`.
 *
 * (2) and (4) read the token among this organization's links only, while (3) conflicts on the global `token_hash`: a
 * token another organization holds revokes this organization's own link and inserts nothing, and (4) answers
 * `refused` (plan R5, pinned). On a repeat only (`scope.isRetry`), (4) drops the visitor condition: a mint in another tab
 * may have rotated the visitor since the first attempt landed, and a link under this call's own token proves that
 * attempt was authorised.
 */
export function issueStatementsByWriteToken<Statement>(
  scope: StatementScope<Statement>,
  {
    designId,
    credential: { writeTokenHash, visitorHash },
    tokenHash,
  }: IssueStatementsInput<WriteTokenCredential>,
): readonly Statement[] {
  const { organizationId, isRetry } = scope;
  return [
    scope.sql`
      select 1 from designs l
      where l.organization_id = ${organizationId}::bigint
        and l.id = ${designId}
        and l.write_token_hash = ${writeTokenHash}
        and l.visitor_hash = ${visitorHash}
        and l.hidden_by_client_at is null and l.deleted_by_client_at is null
      for update
    `,
    scope.sql`
      update design_share_links u
      set revoked_at = now()
      where u.organization_id = ${organizationId}::bigint
        and u.revoked_at is null
        and not exists (
          select 1 from design_share_links t
          where t.organization_id = ${organizationId}::bigint and t.token_hash = ${tokenHash}
        )
        and u.design_id = (
          select a.id from designs a
          where a.organization_id = ${organizationId}::bigint
            and a.id = ${designId}
            and a.write_token_hash = ${writeTokenHash}
            and a.visitor_hash = ${visitorHash}
            and a.hidden_by_client_at is null and a.deleted_by_client_at is null
        )
    `,
    scope.sql`
      insert into design_share_links (organization_id, token_hash, design_id)
      select ${organizationId}::bigint, ${tokenHash}, i.id from designs i
      where i.organization_id = ${organizationId}::bigint
        and i.id = ${designId}
        and i.write_token_hash = ${writeTokenHash}
        and i.visitor_hash = ${visitorHash}
        and i.hidden_by_client_at is null and i.deleted_by_client_at is null
      on conflict (token_hash) do nothing
    `,
    scope.sql`
      select s.token_hash from design_share_links s
      join designs d on d.id = s.design_id
      where s.organization_id = ${organizationId}::bigint
        and d.organization_id = ${organizationId}::bigint
        and s.token_hash = ${tokenHash}
        and d.id = ${designId}
        and d.write_token_hash = ${writeTokenHash}
        and (d.visitor_hash = ${visitorHash} or ${isRetry})
        and d.hidden_by_client_at is null and d.deleted_by_client_at is null
    `,
  ];
}

/**
 * `issue`'s four statements for the account arm: the same four with `account_id = $a` as the whole predicate. The last
 * has no retry relaxation, because there is no visitor condition for a rotation to have moved: a link under this call's
 * token on a design the account owns is already the proof.
 */
export function issueStatementsByAccount<Statement>(
  scope: StatementScope<Statement>,
  {
    designId,
    credential: { accountId },
    tokenHash,
  }: IssueStatementsInput<AccountCredential>,
): readonly Statement[] {
  const { organizationId } = scope;
  return [
    scope.sql`
      select 1 from designs l
      where l.organization_id = ${organizationId}::bigint
        and l.id = ${designId} and l.account_id = ${accountId}
        and l.hidden_by_client_at is null and l.deleted_by_client_at is null
      for update
    `,
    scope.sql`
      update design_share_links u
      set revoked_at = now()
      where u.organization_id = ${organizationId}::bigint
        and u.revoked_at is null
        and not exists (
          select 1 from design_share_links t
          where t.organization_id = ${organizationId}::bigint and t.token_hash = ${tokenHash}
        )
        and u.design_id = (
          select a.id from designs a
          where a.organization_id = ${organizationId}::bigint
            and a.id = ${designId} and a.account_id = ${accountId}
            and a.hidden_by_client_at is null and a.deleted_by_client_at is null
        )
    `,
    scope.sql`
      insert into design_share_links (organization_id, token_hash, design_id)
      select ${organizationId}::bigint, ${tokenHash}, i.id from designs i
      where i.organization_id = ${organizationId}::bigint
        and i.id = ${designId} and i.account_id = ${accountId}
        and i.hidden_by_client_at is null and i.deleted_by_client_at is null
      on conflict (token_hash) do nothing
    `,
    scope.sql`
      select s.token_hash from design_share_links s
      join designs d on d.id = s.design_id
      where s.organization_id = ${organizationId}::bigint
        and d.organization_id = ${organizationId}::bigint
        and s.token_hash = ${tokenHash}
        and d.id = ${designId}
        and d.account_id = ${accountId}
        and d.hidden_by_client_at is null and d.deleted_by_client_at is null
    `,
  ];
}

/**
 * One statement, one snapshot: the CTE asks whether the credential authorises anything, the update revokes this
 * organization's active link of the design if so, and the answer covers both "revoked something" and "authorised,
 * nothing active" (idempotent). A credential naming no design of this organization, or a design the client hid or
 * deleted, is not authorised.
 */
export function revokeByWriteTokenStatement<Statement>(
  scope: StatementScope<Statement>,
  {
    designId,
    credential: { writeTokenHash, visitorHash },
  }: CredentialedDesign<WriteTokenCredential>,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    with authorised as (
      select 1 from designs a
      where a.organization_id = ${organizationId}::bigint
        and a.id = ${designId}
        and a.write_token_hash = ${writeTokenHash}
        and a.visitor_hash = ${visitorHash}
        and a.hidden_by_client_at is null and a.deleted_by_client_at is null
    ), revoked as (
      update design_share_links u
      set revoked_at = now()
      where u.organization_id = ${organizationId}::bigint
        and u.design_id = ${designId}
        and u.revoked_at is null
        and exists (select 1 from authorised)
      returning u.token_hash
    )
    select exists (select 1 from authorised) as is_authorised
  `;
}

/** The account arm of {@link revokeByWriteTokenStatement}: `account_id = $a` is the whole credential predicate. */
export function revokeByAccountStatement<Statement>(
  scope: StatementScope<Statement>,
  {
    designId,
    credential: { accountId },
  }: CredentialedDesign<AccountCredential>,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    with authorised as (
      select 1 from designs a
      where a.organization_id = ${organizationId}::bigint
        and a.id = ${designId} and a.account_id = ${accountId}
        and a.hidden_by_client_at is null and a.deleted_by_client_at is null
    ), revoked as (
      update design_share_links u
      set revoked_at = now()
      where u.organization_id = ${organizationId}::bigint
        and u.design_id = ${designId}
        and u.revoked_at is null
        and exists (select 1 from authorised)
      returning u.token_hash
    )
    select exists (select 1 from authorised) as is_authorised
  `;
}

/**
 * One select, two independent `exists` checks: `active` is never reported without `is_authorised`, so a refused caller
 * learns nothing about whether a link exists.
 */
export function statusByWriteTokenStatement<Statement>(
  scope: StatementScope<Statement>,
  {
    designId,
    credential: { writeTokenHash, visitorHash },
  }: CredentialedDesign<WriteTokenCredential>,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select
      exists (
        select 1 from designs a
        where a.organization_id = ${organizationId}::bigint
          and a.id = ${designId}
          and a.write_token_hash = ${writeTokenHash}
          and a.visitor_hash = ${visitorHash}
          and a.hidden_by_client_at is null and a.deleted_by_client_at is null
      ) as is_authorised,
      exists (
        select 1 from design_share_links s
        join designs d on d.id = s.design_id
        where s.organization_id = ${organizationId}::bigint
          and d.organization_id = ${organizationId}::bigint
          and d.id = ${designId}
          and d.write_token_hash = ${writeTokenHash}
          and d.visitor_hash = ${visitorHash}
          and d.hidden_by_client_at is null and d.deleted_by_client_at is null
          and s.revoked_at is null
      ) as active
  `;
}

/** The account arm of {@link statusByWriteTokenStatement}. */
export function statusByAccountStatement<Statement>(
  scope: StatementScope<Statement>,
  {
    designId,
    credential: { accountId },
  }: CredentialedDesign<AccountCredential>,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select
      exists (
        select 1 from designs a
        where a.organization_id = ${organizationId}::bigint
          and a.id = ${designId} and a.account_id = ${accountId}
          and a.hidden_by_client_at is null and a.deleted_by_client_at is null
      ) as is_authorised,
      exists (
        select 1 from design_share_links s
        join designs d on d.id = s.design_id
        where s.organization_id = ${organizationId}::bigint
          and d.organization_id = ${organizationId}::bigint
          and d.id = ${designId}
          and d.account_id = ${accountId}
          and d.hidden_by_client_at is null and d.deleted_by_client_at is null
          and s.revoked_at is null
      ) as active
  `;
}

/**
 * No credential: a share link opens for anyone holding it, on its own organization's hosts only (plan R8). It selects
 * no id, so the caller learns only the migrated document. A design the client hid or deleted is `none`, like an unknown
 * link, even if its link row somehow stayed active; so is a link and a design that name different organizations.
 */
export function loadSharedStatement<Statement>(
  scope: StatementScope<Statement>,
  tokenHash: string,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select d.schema_version, d.document
    from design_share_links s
    join designs d on d.id = s.design_id
    where s.organization_id = ${organizationId}::bigint
      and d.organization_id = ${organizationId}::bigint
      and s.token_hash = ${tokenHash} and s.revoked_at is null
      and d.hidden_by_client_at is null and d.deleted_by_client_at is null
  `;
}
