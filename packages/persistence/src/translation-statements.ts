import { dashboardActorBranch } from "./dashboard-actor-statement.js";
import type { StatementScope } from "./scoped-executor.js";
import { sqlFragment, statementFrom } from "./sql-fragment.js";
import type { PreparedStaffAuditRecord } from "./staff-audit-store.js";

/**
 * `NeonTranslationStore`'s statements (ADR 0188). Every write is one `with` statement, which Postgres runs as
 * one transaction, because a Neon HTTP batch cannot read an earlier statement's result: the audit insert reads the change
 * it records, so a refused write leaves no audit row. The actor test (`NeonSessionStore.findLive`'s, administrators only,
 * with the session and the account both of this organization) is the one fragment `dashboard-actor-statement.ts` writes,
 * the price book's own, so a statements test compares the two (the session is checked inside the statement, not only at
 * the request). Every builder takes its organization from the scope alone (ADR 0197 decision 7): every table it names is
 * filtered on it, and every insert lists it first.
 *
 * **Every `order by` here names its column through a table alias**: a bare name binds to an output column of that name
 * first, and `sequence_number::text as sequence_number` is one, so a bare `order by sequence_number` would sort the text and
 * put version 9 after version 10.
 */

/**
 * Raised by the publish statement alone when the draft moved but another branch wrote nothing: the statement rolls back and
 * the store answers `changed-meanwhile`. 2201F is "zero raised to a negative power".
 */
export const TRANSLATION_PUBLISH_RACED = "2201F";

/** The unique constraint of `0034` that two publishes at one sequence number meet. */
export const TRANSLATION_SEQUENCE_NUMBER_IS_UNIQUE =
  "translation_versions_sequence_number_is_unique";

/**
 * The unique index of `0047` that two publishes of one organization at one sequence number meet. Both this and the old
 * constraint are named while the old key is global (the expand window of M18): Postgres names whichever it checks first.
 */
export const TRANSLATION_ORGANIZATION_SEQUENCE_NUMBER_IS_UNIQUE =
  "translation_versions_organization_sequence_number_unique";

/** The newest version's id and number: `id` and `sequence_number` only. */
export function readNewestVersionIdStatement<Statement>(
  scope: StatementScope<Statement>,
): Statement {
  return scope.sql`
    select v.id, v.sequence_number::text as sequence_number
    from translation_versions v
    where v.organization_id = ${scope.organizationId}::bigint
    order by v.sequence_number desc
    limit 1
  `;
}

/** One version's `texts` alone: the customer path's read, which never touches `reviews`. */
export function readTextsStatement<Statement>(
  scope: StatementScope<Statement>,
  versionId: string,
): Statement {
  return scope.sql`
    select v.texts
    from translation_versions v
    where v.id = ${versionId}::text and v.organization_id = ${scope.organizationId}::bigint
  `;
}

export function readReviewsStatement<Statement>(
  scope: StatementScope<Statement>,
  versionId: string,
): Statement {
  return scope.sql`
    select v.reviews
    from translation_versions v
    where v.id = ${versionId}::text and v.organization_id = ${scope.organizationId}::bigint
  `;
}

/** The version with its documents, and whether it is the newest, in one snapshot. */
export function readVersionStatement<Statement>(
  scope: StatementScope<Statement>,
  versionId: string,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select v.id, v.sequence_number::text as sequence_number,
      floor(extract(epoch from v.published_at) * 1000)::bigint::text as published_ms,
      v.published_by_account_id, v.change_count, v.texts, v.reviews,
      v.sequence_number = (
        select max(sequence_number) from translation_versions where organization_id = ${organizationId}::bigint
      ) as is_newest
    from translation_versions v
    where v.id = ${versionId}::text and v.organization_id = ${organizationId}::bigint
  `;
}

/**
 * One statement carries the page and the count, so `total` and the rows come from one snapshot, and an empty page still
 * reports the total (one row with no `id`). Newest first. The documents are never loaded here.
 */
export function listVersionsStatement<Statement>(
  scope: StatementScope<Statement>,
  page: { readonly offset: number; readonly limit: number },
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select t.total, p.id, p.sequence_number::text as sequence_number, p.published_ms, p.published_by_account_id,
      p.change_count, p.is_newest
    from (
      select count(*)::int as total from translation_versions where organization_id = ${organizationId}::bigint
    ) t
    left join lateral (
      select v.id, v.sequence_number,
        floor(extract(epoch from v.published_at) * 1000)::bigint::text as published_ms,
        v.published_by_account_id, v.change_count,
        v.sequence_number = (
          select max(sequence_number) from translation_versions where organization_id = ${organizationId}::bigint
        ) as is_newest
      from translation_versions v
      where v.organization_id = ${organizationId}::bigint
      order by v.sequence_number desc
      limit ${page.limit}::int offset ${page.offset}::int
    ) p on true
    order by p.sequence_number desc nulls last
  `;
}

export function readDraftStatement<Statement>(
  scope: StatementScope<Statement>,
): Statement {
  return scope.sql`
    select revision::text as revision, changes, base_sequence_number::text as base_sequence_number
    from translation_draft
    where organization_id = ${scope.organizationId}::bigint
  `;
}

export interface WriteDraftStatementInput {
  readonly expectedRevision: string;
  readonly changesJson: string;
  readonly detailJson: string;
  readonly audit: PreparedStaffAuditRecord;
}

/**
 * The draft write: the compare-and-set and the audit row of the live session's account, as branches of one statement. A
 * stale writer changes nothing and finds `revision` null; a call with no live session finds `is_session_live` false.
 */
export function writeDraftStatement<Statement>(
  scope: StatementScope<Statement>,
  input: WriteDraftStatementInput,
): Statement {
  const { expectedRevision, changesJson, detailJson, audit } = input;
  const { organizationId } = scope;
  return statementFrom(
    scope.sql,
    sqlFragment`
    with ${dashboardActorBranch(organizationId, audit)},
    moved as (
      update translation_draft
      set revision = revision + 1, changes = ${changesJson}::jsonb, updated_at = now(),
        updated_by_account_id = (select account_id from actor)
      where revision = ${expectedRevision}::bigint
        and organization_id = ${organizationId}::bigint
        and exists (select 1 from actor)
      returning revision
    ),
    audited as (
      insert into staff_audit_events
        (organization_id, id, actor_account_id, action, design_id, subject_account_id, detail)
      select ${organizationId}::bigint, ${audit.id}::text, a.account_id, ${audit.entry.action}::text, null, null,
        ${detailJson}::jsonb
      from actor a
      where exists (select 1 from moved)
      returning id
    )
    select (select revision::text from moved) as revision,
      exists (select 1 from actor) as is_session_live,
      (select count(*) from audited)::int as audited_rows
  `,
  );
}

export interface PublishStatementInput {
  readonly expectedDraftRevision: string;
  readonly expectedSequenceNumber: string;
  readonly versionId: string;
  readonly textsJson: string;
  readonly reviewsJson: string;
  readonly changeCount: number;
  /** The audit detail's members the caller supplies; the statement stamps `sequenceNumber` and `changeCount`. */
  readonly detailJson: string;
  readonly audit: PreparedStaffAuditRecord;
}

/**
 * The publish, in one statement whose branches depend on one another in this order: `reset_draft` empties the draft **only
 * while** its revision is the one the dialog showed (`expectedDraftRevision`) and the newest version is
 * still `expectedSequenceNumber`, for a live administrator session; two publishes meet at the draft row's lock, and the
 * second re-reads the moved revision and writes nothing. `inserted_version` takes the next number from `reset_draft`, so a
 * draft that did not move inserts no version, and `audited` takes its `sequenceNumber` and `changeCount` from that row.
 * The last select reports each branch and raises `TRANSLATION_PUBLISH_RACED` for the one state it must not leave (the draft
 * reset with no version or no audit row). A sequence number taken raises 23505 on the table's uniqueness; a number above
 * the table's bound raises 23514, which the store reads as a failure, never as `changed-meanwhile`.
 */
export function publishStatement<Statement>(
  scope: StatementScope<Statement>,
  input: PublishStatementInput,
): Statement {
  const { audit } = input;
  const { organizationId } = scope;
  return statementFrom(
    scope.sql,
    sqlFragment`
    with ${dashboardActorBranch(organizationId, audit)},
    reset_draft as (
      update translation_draft
      set revision = revision + 1, changes = '{}'::jsonb, base_sequence_number = ${input.expectedSequenceNumber}::bigint + 1,
        updated_at = now(), updated_by_account_id = (select account_id from actor)
      where revision = ${input.expectedDraftRevision}::bigint
        and organization_id = ${organizationId}::bigint
        and exists (select 1 from actor)
        and (
          select coalesce(max(v.sequence_number), 0) from translation_versions v
          where v.organization_id = ${organizationId}::bigint
        ) = ${input.expectedSequenceNumber}::bigint
      returning revision
    ),
    inserted_version as (
      insert into translation_versions
        (organization_id, id, sequence_number, texts, reviews, change_count, published_by_account_id)
      select ${organizationId}::bigint, ${input.versionId}::text, ${input.expectedSequenceNumber}::bigint + 1,
        ${input.textsJson}::jsonb, ${input.reviewsJson}::jsonb, ${input.changeCount}::int, a.account_id
      from reset_draft
      cross join actor a
      returning id, sequence_number, change_count
    ),
    audited as (
      insert into staff_audit_events
        (organization_id, id, actor_account_id, action, design_id, subject_account_id, detail)
      select ${organizationId}::bigint, ${audit.id}::text, a.account_id, ${audit.entry.action}::text, null, null,
        ${input.detailJson}::jsonb
          || jsonb_build_object('sequenceNumber', v.sequence_number, 'changeCount', v.change_count)
      from inserted_version v
      cross join actor a
      returning id
    )
    select (select count(*) from reset_draft)::int as draft_rows,
      (select id from inserted_version) as version_id,
      (select sequence_number::text from inserted_version) as sequence_number,
      exists (select 1 from actor) as is_session_live,
      power(
        case
          when (select count(*) from reset_draft) = 1
            and ((select count(*) from inserted_version) <> 1 or (select count(*) from audited) <> 1)
          then 0
          else 1
        end, -1) as publish_complete
  `,
  );
}

export interface RestoreStatementInput {
  readonly expectedDraftRevision: string;
  readonly expectedNewestSequenceNumber: string;
  readonly changesJson: string;
  readonly detailJson: string;
  readonly audit: PreparedStaffAuditRecord;
}

/**
 * The restore: the draft takes the restored version's changes **only while** its revision is the one the dialog showed and
 * the newest version is still the one it showed, with the audit row of the live session's account, as branches of one
 * statement. The draft's `base_sequence_number` becomes that newest number. A restore that no longer holds finds `revision`
 * null and writes nothing, the audit row included.
 */
export function restoreToDraftStatement<Statement>(
  scope: StatementScope<Statement>,
  input: RestoreStatementInput,
): Statement {
  const { audit } = input;
  const { organizationId } = scope;
  return statementFrom(
    scope.sql,
    sqlFragment`
    with ${dashboardActorBranch(organizationId, audit)},
    moved as (
      update translation_draft
      set revision = revision + 1, changes = ${input.changesJson}::jsonb,
        base_sequence_number = ${input.expectedNewestSequenceNumber}::bigint,
        updated_at = now(), updated_by_account_id = (select account_id from actor)
      where revision = ${input.expectedDraftRevision}::bigint
        and organization_id = ${organizationId}::bigint
        and exists (select 1 from actor)
        and (
          select coalesce(max(v.sequence_number), 0) from translation_versions v
          where v.organization_id = ${organizationId}::bigint
        ) = ${input.expectedNewestSequenceNumber}::bigint
      returning revision
    ),
    audited as (
      insert into staff_audit_events
        (organization_id, id, actor_account_id, action, design_id, subject_account_id, detail)
      select ${organizationId}::bigint, ${audit.id}::text, a.account_id, ${audit.entry.action}::text, null, null,
        ${input.detailJson}::jsonb
      from actor a
      where exists (select 1 from moved)
      returning id
    )
    select (select revision::text from moved) as revision,
      exists (select 1 from actor) as is_session_live,
      (select count(*) from audited)::int as audited_rows
  `,
  );
}
