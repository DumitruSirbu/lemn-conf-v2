import type { StatementTag } from "./preset-statements.js";
import type { PreparedStaffAuditRecord } from "./staff-audit-store.js";

/**
 * `NeonTranslationStore`'s statements (ADR 0188, plan M14 W2). Every write is one `with` statement, which Postgres runs as
 * one transaction, because a Neon HTTP batch cannot read an earlier statement's result: the audit insert reads the change
 * it records, so a refused write leaves no audit row. A tagged template cannot be interpolated into another, so the actor
 * test (`NeonSessionStore.findLive`'s, administrators only) is repeated in each write, **verbatim from
 * `price-book-statements.ts`**; a statements test compares the copies (security note S9: the session is checked inside the
 * statement, not only at the request).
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

/** The newest version's id and number: `id` and `sequence_number` only (A2-5). */
export function readNewestVersionIdStatement<Statement>(
  sql: StatementTag<Statement>,
): Statement {
  return sql`
    select v.id, v.sequence_number::text as sequence_number
    from translation_versions v
    order by v.sequence_number desc
    limit 1
  `;
}

/** One version's `texts` alone: the customer path's read, which never touches `reviews` (A2-5). */
export function readTextsStatement<Statement>(
  sql: StatementTag<Statement>,
  versionId: string,
): Statement {
  return sql`
    select v.texts
    from translation_versions v
    where v.id = ${versionId}::text
  `;
}

export function readReviewsStatement<Statement>(
  sql: StatementTag<Statement>,
  versionId: string,
): Statement {
  return sql`
    select v.reviews
    from translation_versions v
    where v.id = ${versionId}::text
  `;
}

/** The version with its documents, and whether it is the newest, in one snapshot. */
export function readVersionStatement<Statement>(
  sql: StatementTag<Statement>,
  versionId: string,
): Statement {
  return sql`
    select v.id, v.sequence_number::text as sequence_number,
      floor(extract(epoch from v.published_at) * 1000)::bigint::text as published_ms,
      v.published_by_account_id, v.change_count, v.texts, v.reviews,
      v.sequence_number = (select max(sequence_number) from translation_versions) as is_newest
    from translation_versions v
    where v.id = ${versionId}::text
  `;
}

/**
 * One statement carries the page and the count, so `total` and the rows come from one snapshot, and an empty page still
 * reports the total (one row with no `id`). Newest first. The documents are never loaded here.
 */
export function listVersionsStatement<Statement>(
  sql: StatementTag<Statement>,
  page: { readonly offset: number; readonly limit: number },
): Statement {
  return sql`
    select t.total, p.id, p.sequence_number::text as sequence_number, p.published_ms, p.published_by_account_id,
      p.change_count, p.is_newest
    from (select count(*)::int as total from translation_versions) t
    left join lateral (
      select v.id, v.sequence_number,
        floor(extract(epoch from v.published_at) * 1000)::bigint::text as published_ms,
        v.published_by_account_id, v.change_count,
        v.sequence_number = (select max(sequence_number) from translation_versions) as is_newest
      from translation_versions v
      order by v.sequence_number desc
      limit ${page.limit}::int offset ${page.offset}::int
    ) p on true
    order by p.sequence_number desc nulls last
  `;
}

export function readDraftStatement<Statement>(
  sql: StatementTag<Statement>,
): Statement {
  return sql`
    select revision::text as revision, changes, base_sequence_number::text as base_sequence_number
    from translation_draft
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
  sql: StatementTag<Statement>,
  input: WriteDraftStatementInput,
): Statement {
  const { expectedRevision, changesJson, detailJson, audit } = input;
  const lifetimes = JSON.stringify(audit.idleLifetimeSeconds);
  return sql`
    with actor as (
      select s.account_id
      from account_sessions s
      join accounts a on a.id = s.account_id
      where s.token_hash = ${audit.sessionTokenHash}
        and s.revoked_at is null
        and s.absolute_expires_at > now()
        and s.created_at >= a.password_changed_at
        and s.last_seen_at
          + ((${lifetimes}::jsonb ->> a.role)::double precision * interval '1 second') > now()
        and a.role = 'administrator'
    ),
    moved as (
      update translation_draft
      set revision = revision + 1, changes = ${changesJson}::jsonb, updated_at = now(),
        updated_by_account_id = (select account_id from actor)
      where revision = ${expectedRevision}::bigint
        and exists (select 1 from actor)
      returning revision
    ),
    audited as (
      insert into staff_audit_events (id, actor_account_id, action, design_id, subject_account_id, detail)
      select ${audit.id}::text, a.account_id, ${audit.entry.action}::text, null, null, ${detailJson}::jsonb
      from actor a
      where exists (select 1 from moved)
      returning id
    )
    select (select revision::text from moved) as revision,
      exists (select 1 from actor) as is_session_live,
      (select count(*) from audited)::int as audited_rows
  `;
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
 * while** its revision is the one the dialog showed (`expectedDraftRevision`, security note S1) and the newest version is
 * still `expectedSequenceNumber`, for a live administrator session; two publishes meet at the draft row's lock, and the
 * second re-reads the moved revision and writes nothing. `inserted_version` takes the next number from `reset_draft`, so a
 * draft that did not move inserts no version, and `audited` takes its `sequenceNumber` and `changeCount` from that row.
 * The last select reports each branch and raises `TRANSLATION_PUBLISH_RACED` for the one state it must not leave (the draft
 * reset with no version or no audit row). A sequence number taken raises 23505 on the table's uniqueness; a number above
 * the table's bound raises 23514, which the store reads as a failure, never as `changed-meanwhile`.
 */
export function publishStatement<Statement>(
  sql: StatementTag<Statement>,
  input: PublishStatementInput,
): Statement {
  const { audit } = input;
  const lifetimes = JSON.stringify(audit.idleLifetimeSeconds);
  return sql`
    with actor as (
      select s.account_id
      from account_sessions s
      join accounts a on a.id = s.account_id
      where s.token_hash = ${audit.sessionTokenHash}
        and s.revoked_at is null
        and s.absolute_expires_at > now()
        and s.created_at >= a.password_changed_at
        and s.last_seen_at
          + ((${lifetimes}::jsonb ->> a.role)::double precision * interval '1 second') > now()
        and a.role = 'administrator'
    ),
    reset_draft as (
      update translation_draft
      set revision = revision + 1, changes = '{}'::jsonb, base_sequence_number = ${input.expectedSequenceNumber}::bigint + 1,
        updated_at = now(), updated_by_account_id = (select account_id from actor)
      where revision = ${input.expectedDraftRevision}::bigint
        and exists (select 1 from actor)
        and (select coalesce(max(v.sequence_number), 0) from translation_versions v)
          = ${input.expectedSequenceNumber}::bigint
      returning revision
    ),
    inserted_version as (
      insert into translation_versions (id, sequence_number, texts, reviews, change_count, published_by_account_id)
      select ${input.versionId}::text, ${input.expectedSequenceNumber}::bigint + 1, ${input.textsJson}::jsonb,
        ${input.reviewsJson}::jsonb, ${input.changeCount}::int, a.account_id
      from reset_draft
      cross join actor a
      returning id, sequence_number, change_count
    ),
    audited as (
      insert into staff_audit_events (id, actor_account_id, action, design_id, subject_account_id, detail)
      select ${audit.id}::text, a.account_id, ${audit.entry.action}::text, null, null,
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
  `;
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
 * the newest version is still the one it showed (S1), with the audit row of the live session's account, as branches of one
 * statement. The draft's `base_sequence_number` becomes that newest number. A restore that no longer holds finds `revision`
 * null and writes nothing, the audit row included.
 */
export function restoreToDraftStatement<Statement>(
  sql: StatementTag<Statement>,
  input: RestoreStatementInput,
): Statement {
  const { audit } = input;
  const lifetimes = JSON.stringify(audit.idleLifetimeSeconds);
  return sql`
    with actor as (
      select s.account_id
      from account_sessions s
      join accounts a on a.id = s.account_id
      where s.token_hash = ${audit.sessionTokenHash}
        and s.revoked_at is null
        and s.absolute_expires_at > now()
        and s.created_at >= a.password_changed_at
        and s.last_seen_at
          + ((${lifetimes}::jsonb ->> a.role)::double precision * interval '1 second') > now()
        and a.role = 'administrator'
    ),
    moved as (
      update translation_draft
      set revision = revision + 1, changes = ${input.changesJson}::jsonb,
        base_sequence_number = ${input.expectedNewestSequenceNumber}::bigint,
        updated_at = now(), updated_by_account_id = (select account_id from actor)
      where revision = ${input.expectedDraftRevision}::bigint
        and exists (select 1 from actor)
        and (select coalesce(max(v.sequence_number), 0) from translation_versions v)
          = ${input.expectedNewestSequenceNumber}::bigint
      returning revision
    ),
    audited as (
      insert into staff_audit_events (id, actor_account_id, action, design_id, subject_account_id, detail)
      select ${audit.id}::text, a.account_id, ${audit.entry.action}::text, null, null, ${input.detailJson}::jsonb
      from actor a
      where exists (select 1 from moved)
      returning id
    )
    select (select revision::text from moved) as revision,
      exists (select 1 from actor) as is_session_live,
      (select count(*) from audited)::int as audited_rows
  `;
}
