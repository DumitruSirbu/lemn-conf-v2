import { CURRENT_SCHEMA_VERSION } from "@lemnaria/configurator-domain";
import type { Design } from "@lemnaria/configurator-domain";

import type {
  AuthorizedDesignLookup,
  AuthorizedSave,
  MintVisitor,
  VisitorDesignsClaim,
} from "./neon-configuration-repository.js";
import type { StatementScope } from "./scoped-executor.js";

/**
 * `NeonConfigurationRepository`'s statements (ADR 0197 decisions 2 and 7), written once so the privilege test plans what
 * the repository sends. Every reference to `designs` is under its own alias and names the executor's organization, so a
 * statement cannot read or change another organization's row even when it shares a visitor hash, a write-token hash or
 * an account id with it: none of the three is a key.
 *
 * The organization predicate and the gate exclusion (`hidden_by_client_at is null and deleted_by_client_at is null`)
 * are written out in every statement rather than shared: the predicate is the security control, and the statement
 * tests read each statement's literal text for it, so a shared fragment would hide a missing one from them.
 */

/** What one mint inserts, once the id is drawn and the optional account is settled to a value or its absence. */
export interface MintedRow {
  readonly id: string;
  readonly design: Design;
  readonly writeTokenHash: string;
  readonly visitor: MintVisitor;
  readonly accountId: string | undefined;
}

/**
 * The statements one mint submits as one transaction, in order. Retry-safe under identical arguments: the insert is
 * `on conflict do nothing` and the final `select` reads by id and by the value being minted, so a repeat after a
 * lost acknowledgement moves and inserts nothing twice. The rotate branch's `update` touches only `visitor_hash`, in
 * this organization, leaving `updated_at` for resume order; the fresh branch issues no `update`.
 */
export function mintStatements<Statement>(
  scope: StatementScope<Statement>,
  row: MintedRow,
): readonly Statement[] {
  const { organizationId } = scope;
  const insert = mintInsertStatement(scope, row);
  const select = scope.sql`
    select m.revision::text as revision from designs m
    where m.organization_id = ${organizationId}::bigint and m.id = ${row.id} and m.visitor_hash = ${row.visitor.visitorHash}
  `;
  if (row.visitor.kind === "fresh") return [insert, select];
  return [
    scope.sql`
      update designs r set visitor_hash = ${row.visitor.visitorHash}
      where r.organization_id = ${organizationId}::bigint and r.visitor_hash = ${row.visitor.fromVisitorHash}
    `,
    insert,
    select,
  ];
}

/** The signed-out insert never names `account_id`, so it is what it was before claiming existed. */
function mintInsertStatement<Statement>(
  scope: StatementScope<Statement>,
  { id, design, writeTokenHash, visitor, accountId }: MintedRow,
): Statement {
  const { organizationId } = scope;
  if (accountId === undefined)
    return scope.sql`
      insert into designs (organization_id, id, schema_version, document, write_token_hash, visitor_hash)
      values (
        ${organizationId}::bigint, ${id}, ${CURRENT_SCHEMA_VERSION}, ${design}, ${writeTokenHash},
        ${visitor.visitorHash}
      )
      on conflict do nothing
    `;
  return scope.sql`
    insert into designs (organization_id, id, schema_version, document, write_token_hash, visitor_hash, account_id)
    values (
      ${organizationId}::bigint, ${id}, ${CURRENT_SCHEMA_VERSION}, ${design}, ${writeTokenHash}, ${visitor.visitorHash},
      ${accountId}
    )
    on conflict do nothing
  `;
}

/**
 * The write-token arm. On a repeat only, a row already at `expectedRevision + 1` holding this very document is the
 * first attempt's own write, so it answers as success rather than a false conflict; a first attempt never takes that
 * arm (`scope.isRetry`, ADR 0145). `schema_version` is restamped with the document, so a row left at its minted
 * version does not keep asking for an older normalisation arm on every load.
 */
export function saveByWriteTokenStatement<Statement>(
  scope: StatementScope<Statement>,
  { id, design, expectedRevision, requestVisitor }: AuthorizedSave,
  writeTokenHash: string,
): Statement {
  const { organizationId, isRetry } = scope;
  // `null` for "absent" is safe only here: it reaches no stored column, just the right side of the `coalesce`
  // comparison below, where `= null` answers "no" for every row.
  const requestVisitorHash =
    requestVisitor.kind === "present" ? requestVisitor.visitorHash : null;
  return scope.sql`
    with authorised as (
      select 1 from designs a
      where a.organization_id = ${organizationId}::bigint and a.id = ${id} and a.write_token_hash = ${writeTokenHash}
        and a.hidden_by_client_at is null and a.deleted_by_client_at is null
    ), updated as (
      update designs u
      set document = ${design}, schema_version = ${CURRENT_SCHEMA_VERSION},
          updated_at = now(), revision = u.revision + 1
      where u.organization_id = ${organizationId}::bigint
        and u.id = ${id}
        and u.write_token_hash = ${writeTokenHash}
        and u.hidden_by_client_at is null and u.deleted_by_client_at is null
        and u.revision::text = ${expectedRevision}
      returning u.revision, u.visitor_hash
    ), landed as (
      select l.revision, l.visitor_hash from designs l
      where ${isRetry}
        and l.organization_id = ${organizationId}::bigint
        and l.id = ${id}
        and l.write_token_hash = ${writeTokenHash}
        and l.hidden_by_client_at is null and l.deleted_by_client_at is null
        and (l.revision - 1)::text = ${expectedRevision}
        and l.document = ${design}
    )
    select
      exists (select 1 from authorised) as is_authorised,
      coalesce((select revision::text from updated), (select revision::text from landed)) as revision,
      coalesce(
        coalesce((select visitor_hash from updated), (select visitor_hash from landed)) = ${requestVisitorHash},
        false
      ) as owns_visitor
  `;
}

/**
 * The account arm (ADR 0172 D9): the same statement with `account_id = $a` where the token arm has the write-token
 * hash, in all three places, so the 409 is still reported only to a caller whose credential matched the row, and a row
 * no account has claimed matches nobody. The visitor is not this arm's concern: `owns_visitor` is always `false`.
 */
export function saveByAccountStatement<Statement>(
  scope: StatementScope<Statement>,
  { id, design, expectedRevision }: AuthorizedSave,
  accountId: string,
): Statement {
  const { organizationId, isRetry } = scope;
  return scope.sql`
    with authorised as (
      select 1 from designs a
      where a.organization_id = ${organizationId}::bigint and a.id = ${id} and a.account_id = ${accountId}
        and a.hidden_by_client_at is null and a.deleted_by_client_at is null
    ), updated as (
      update designs u
      set document = ${design}, schema_version = ${CURRENT_SCHEMA_VERSION},
          updated_at = now(), revision = u.revision + 1
      where u.organization_id = ${organizationId}::bigint
        and u.id = ${id}
        and u.account_id = ${accountId}
        and u.hidden_by_client_at is null and u.deleted_by_client_at is null
        and u.revision::text = ${expectedRevision}
      returning u.revision
    ), landed as (
      select l.revision from designs l
      where ${isRetry}
        and l.organization_id = ${organizationId}::bigint
        and l.id = ${id}
        and l.account_id = ${accountId}
        and l.hidden_by_client_at is null and l.deleted_by_client_at is null
        and (l.revision - 1)::text = ${expectedRevision}
        and l.document = ${design}
    )
    select
      exists (select 1 from authorised) as is_authorised,
      coalesce((select revision::text from updated), (select revision::text from landed)) as revision,
      false as owns_visitor
  `;
}

/** The ungated read: any id of this organization, no credential. Kept for the live suites, which read the raw row. */
export function loadDesignStatement<Statement>(
  scope: StatementScope<Statement>,
  id: string,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select d.schema_version, d.document, d.revision::text as revision
    from designs d
    where d.organization_id = ${organizationId}::bigint and d.id = ${id}
  `;
}

/**
 * The gated read (ADR 0114 Amendment H2, ADR 0172 D9): `id` and either credential in one predicate. An absent member
 * is bound as `null`, and `x = null` is never true. The owner flag comes from the same row.
 */
export function loadOwnedStatement<Statement>(
  scope: StatementScope<Statement>,
  {
    id,
    visitorHash,
    accountId,
  }: {
    id: string;
    visitorHash: string | null;
    accountId: string | null;
  },
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select d.schema_version, d.document, d.revision::text as revision,
      coalesce(d.account_id = ${accountId}, false) as is_owned_by_account
    from designs d
    where d.organization_id = ${organizationId}::bigint
      and d.id = ${id} and (d.visitor_hash = ${visitorHash} or d.account_id = ${accountId})
      and d.hidden_by_client_at is null and d.deleted_by_client_at is null
  `;
}

/** The read that proves authorship: the id, the write token's hash and the visitor's hash in one predicate. */
export function loadAuthorizedStatement<Statement>(
  scope: StatementScope<Statement>,
  { id, writeTokenHash, visitorHash }: AuthorizedDesignLookup,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select d.schema_version, d.document, d.revision::text as revision
    from designs d
    where d.organization_id = ${organizationId}::bigint
      and d.id = ${id}
      and d.write_token_hash = ${writeTokenHash}
      and d.visitor_hash = ${visitorHash}
      and d.hidden_by_client_at is null and d.deleted_by_client_at is null
  `;
}

/** Authorised as the write-token arm of the save is: the token's hash and no visitor, so a rotated browser is found. */
export function loadEditableByWriteTokenStatement<Statement>(
  scope: StatementScope<Statement>,
  { id, writeTokenHash }: { id: string; writeTokenHash: string },
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select d.schema_version, d.document, d.revision::text as revision, (d.sent_at is not null) as is_sent
    from designs d
    where d.organization_id = ${organizationId}::bigint and d.id = ${id} and d.write_token_hash = ${writeTokenHash}
      and d.hidden_by_client_at is null and d.deleted_by_client_at is null
  `;
}

/** Authorised as the account arm of the save is: the row's own `account_id`, so an unclaimed design matches nobody. */
export function loadEditableByAccountStatement<Statement>(
  scope: StatementScope<Statement>,
  { id, accountId }: { id: string; accountId: string },
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select d.schema_version, d.document, d.revision::text as revision, (d.sent_at is not null) as is_sent
    from designs d
    where d.organization_id = ${organizationId}::bigint and d.id = ${id} and d.account_id = ${accountId}
      and d.hidden_by_client_at is null and d.deleted_by_client_at is null
  `;
}

/**
 * Ordered by `updated_at desc, id desc` for a deterministic tie break. Each credential is its own indexed query with its
 * own `limit 1`, and the two candidates are merged by the same order, so a plain `or` never takes the planner off either
 * index. Hidden and deleted designs are excluded inside each candidate, before its `limit 1`. Each candidate reads
 * `designs` under its own alias, and each names the organization.
 */
export function resumeStatement<Statement>(
  scope: StatementScope<Statement>,
  {
    visitorHash,
    accountId,
  }: { visitorHash: string | null; accountId: string | null },
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select id from (
      (select dv.id, dv.updated_at from designs dv
        where dv.organization_id = ${organizationId}::bigint
          and dv.visitor_hash = ${visitorHash}
          and dv.hidden_by_client_at is null and dv.deleted_by_client_at is null
        order by dv.updated_at desc, dv.id desc limit 1)
      union all
      (select da.id, da.updated_at from designs da
        where da.organization_id = ${organizationId}::bigint
          and da.account_id = ${accountId}
          and da.hidden_by_client_at is null and da.deleted_by_client_at is null
        order by da.updated_at desc, da.id desc limit 1)
    ) as candidates
    order by updated_at desc, id desc
    limit 1
  `;
}

/** Served by `designs_visitor_hash_updated_at_idx` (`0005`): the visitor's designs in this organization no account holds. */
export function countClaimableStatement<Statement>(
  scope: StatementScope<Statement>,
  visitorHash: string,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select count(*)::int as claimable from designs d
    where d.organization_id = ${organizationId}::bigint and d.visitor_hash = ${visitorHash} and d.account_id is null
  `;
}

/**
 * One statement, and `account_id is null` is in its predicate: the claim is decided by the row at the instant it is
 * written, so a design some account already holds is never changed. It sets `account_id` and nothing else (ADR 0172 D8),
 * and only on this organization's rows.
 */
export function claimVisitorDesignsStatement<Statement>(
  scope: StatementScope<Statement>,
  { visitorHash, accountId }: VisitorDesignsClaim,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    update designs c set account_id = ${accountId}
    where c.organization_id = ${organizationId}::bigint and c.visitor_hash = ${visitorHash} and c.account_id is null
    returning c.id
  `;
}
