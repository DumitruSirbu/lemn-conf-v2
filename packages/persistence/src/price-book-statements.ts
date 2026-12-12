import { dashboardActorBranch } from "./dashboard-actor-statement.js";
import {
  designChoosesTier,
  designPlacesBodies,
  tierSettingKeyOf,
} from "./kitchen-usage-statements.js";
import { buildIdsOf } from "./m10-ports.js";
import type { DeletedItem } from "./m10-ports.js";
import type { StatementScope } from "./scoped-executor.js";
import { sqlFragment, statementFrom } from "./sql-fragment.js";
import type { SqlFragment } from "./sql-fragment.js";
import type { PreparedStaffAuditRecord } from "./staff-audit-store.js";

/**
 * `NeonPriceBookStore`'s statements (ADR 0178). Every write is one `with` statement, which Postgres runs as one
 * transaction, because a Neon HTTP batch cannot read an earlier statement's result: the audit insert reads the change it
 * records, so a refused write leaves no audit row. The actor test (`NeonSessionStore.findLive`'s, administrators only,
 * and both the session and the account of this organization) is the one fragment `dashboard-actor-statement.ts` writes.
 * A predicate that two statements must share is a fragment (`sql-fragment.ts`), which `statementFrom` sends as one
 * tagged template; the publish's use of the designs is the one such case. Every builder takes its organization from the
 * scope alone (ADR 0197 decision 7): every table it names is filtered on it, and every insert lists it first.
 */

/**
 * Raised by the publish statement alone when the head moved but another branch wrote nothing: the statement rolls back and
 * the store answers `changed-meanwhile`. 2201F is "zero raised to a negative power".
 */
export const PUBLISH_RACED = "2201F";

/** The unique constraint of `0023` that two publishes at one sequence number meet. */
export const SEQUENCE_NUMBER_IS_UNIQUE =
  "price_book_versions_sequence_number_is_unique";

/**
 * The unique index of `0046` that two publishes of one organization at one sequence number meet. Both this and the old
 * constraint are named while the old key is global (the expand window of M18): Postgres names whichever it checks first.
 */
export const ORGANIZATION_SEQUENCE_NUMBER_IS_UNIQUE =
  "price_book_versions_organization_sequence_number_unique";

/**
 * The newest version. **Every `order by` here names its column through a table alias**: a bare name in `order by` binds to
 * an output column of that name first, and `sequence_number::text as sequence_number` is one, so a bare
 * `order by sequence_number` sorts the text and puts version 9 after version 10.
 */
export function readActiveVersionStatement<Statement>(
  scope: StatementScope<Statement>,
): Statement {
  return scope.sql`
    select v.id, v.sequence_number::text as sequence_number, v.label,
      floor(extract(epoch from v.published_at) * 1000)::bigint::text as published_ms, v.book
    from price_book_versions v
    where v.organization_id = ${scope.organizationId}::bigint
    order by v.sequence_number desc
    limit 1
  `;
}

/** The version with its note and change summary, and whether it is the newest (the active one), in one snapshot. */
export function readVersionStatement<Statement>(
  scope: StatementScope<Statement>,
  versionId: string,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select v.id, v.sequence_number::text as sequence_number, v.label, v.note,
      floor(extract(epoch from v.published_at) * 1000)::bigint::text as published_ms, v.book, v.change_summary,
      v.sequence_number = (
        select max(sequence_number) from price_book_versions where organization_id = ${organizationId}::bigint
      ) as is_active
    from price_book_versions v
    where v.organization_id = ${organizationId}::bigint and v.id = ${versionId}::text
  `;
}

/**
 * One statement carries the page and the count, so `total` and the rows come from one snapshot, and an empty page still
 * reports the total (one row with no `id`). Newest first. `change_count` is the stored column, written once at publish;
 * the summary is never loaded here.
 */
export function listVersionsStatement<Statement>(
  scope: StatementScope<Statement>,
  page: { readonly offset: number; readonly limit: number },
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select t.total, p.id, p.sequence_number::text as sequence_number, p.label, p.published_ms, p.change_count,
      p.is_active
    from (
      select count(*)::int as total from price_book_versions where organization_id = ${organizationId}::bigint
    ) t
    left join lateral (
      select v.id, v.sequence_number, v.label,
        floor(extract(epoch from v.published_at) * 1000)::bigint::text as published_ms,
        v.change_count,
        v.sequence_number = (
          select max(sequence_number) from price_book_versions where organization_id = ${organizationId}::bigint
        ) as is_active
      from price_book_versions v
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
    select revision::text as revision, changes from price_book_draft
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
      update price_book_draft
      set revision = revision + 1, changes = ${changesJson}::jsonb, updated_at = now(),
        updated_by_account_id = (select account_id from actor)
      where organization_id = ${organizationId}::bigint
        and revision = ${expectedRevision}::bigint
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
  readonly expectedActiveSequence: string;
  readonly expectedAvailabilityRevision: string;
  readonly versionId: string;
  readonly label: string;
  readonly note: string;
  readonly bookJson: string;
  readonly changeSummaryJson: string;
  /** The prices the summary holds, counted by the store (`countPendingPrices`); never taken from the request. */
  readonly changeCount: number;
  /** The created items, in order, as two lists of one length: the kind of each, then its id. */
  readonly createdItemKinds: readonly string[];
  readonly createdItemIds: readonly string[];
  /** The deleted items as `deletedItemsJsonOf` writes them. */
  readonly deletedItemsJson: string;
  /** The audit detail's members the caller supplies; the statement stamps `sequenceNumber` and `changeCount`. */
  readonly detailJson: string;
  readonly audit: PreparedStaffAuditRecord;
}

/**
 * The deleted items as the publish statement reads them: one object per item, `position` from 1 in the request's order, so
 * the statement can answer which of them is in use without echoing a value. `setting_key` is the `settings` key a tier is
 * named under, and `build_ids` the set a linked accessory is placed by (empty for a tier).
 */
export function deletedItemsJsonOf(
  deletedItems: readonly DeletedItem[],
): string {
  return JSON.stringify(
    deletedItems.map((deleted, index) => ({
      position: index + 1,
      kind: deleted.item.kind,
      item_id:
        deleted.item.kind === "accessory"
          ? deleted.item.accessoryId
          : deleted.item.tierId,
      setting_key:
        deleted.item.kind === "accessory"
          ? null
          : tierSettingKeyOf(deleted.item.kind),
      build_ids: buildIdsOf(deleted),
    })),
  );
}

/**
 * The organization's designs that use a deleted item, over `designs d`, in the words the usage reader's counts use
 * (`kitchen-usage-statements.ts`), so a design of another organization never makes an item look in use.
 */
function deletedItemIsUsed(organizationId: SqlFragment): SqlFragment {
  const choosesTier = designChoosesTier({
    organizationId,
    settingKey: sqlFragment`deleted.setting_key`,
    tierId: sqlFragment`deleted.item_id`,
    isFallback: sqlFragment`(
      deleted.item_id = (select b.book #>> array[deleted.kind, 'defaultTierId'] from active_book b)
    )`,
  });
  const placesBodies = designPlacesBodies({
    organizationId,
    buildIds: sqlFragment`array(select jsonb_array_elements_text(deleted.build_ids))`,
  });
  return sqlFragment`
    (deleted.kind in ('material', 'hardware') and exists (select 1 from designs d where ${choosesTier}))
      or (deleted.kind = 'accessory' and exists (select 1 from designs d where ${placesBodies}))
  `;
}

/**
 * The publish, in one statement whose branches depend on one another in this order: `active_book` is the version at
 * `expectedActiveSequence` (versions are append-only, so it is the book the plan was built from, however many have
 * followed); `in_use` lists each deleted item a saved design names, `unlinked_deletions` each deleted accessory whose build
 * ids lack the `linkedBuildId` of its rule in that book, and `restated_creations` each created row that book already
 * states; `draft_row` locks the draft at the revision read (two publishes meet here first); `moved_head` moves the
 * availability head by `greatest(k, 1)` only while it is still at the revision read and none of those three is non-empty,
 * and a head that did not move changes no row and then nothing else is written; `reset_draft`, `inserted_version`,
 * `logged` and `audited` follow. The audit row's `sequenceNumber` and `changeCount` are read from the inserted version
 * row's columns. The book is stored with its `version` set to the version's id. The last select reports each branch, and
 * raises `PUBLISH_RACED` for the one state it must not leave. A sequence number taken raises 23505. `in_use` is read only
 * for a live administrator session, so a caller who may not publish learns nothing of the designs.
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
    created_items as (
      select t.kind, t.item_id, t.position
      from unnest(${input.createdItemKinds}::text[], ${input.createdItemIds}::text[])
        with ordinality as t(kind, item_id, position)
    ),
    active_book as (
      select v.book
      from price_book_versions v
      where v.organization_id = ${organizationId}::bigint
        and v.sequence_number = ${input.expectedActiveSequence}::bigint
    ),
    deleted_items as (
      select t.position, t.kind, t.item_id, t.setting_key, t.build_ids
      from jsonb_to_recordset(${input.deletedItemsJson}::jsonb)
        as t(position int, kind text, item_id text, setting_key text, build_ids jsonb)
    ),
    unlinked_deletions as (
      select deleted.position
      from deleted_items deleted
      where deleted.kind = 'accessory'
        and not exists (
          select 1
          from active_book b
          cross join lateral jsonb_array_elements(
            case when jsonb_typeof(b.book -> 'linkedAccessories') = 'array' then b.book -> 'linkedAccessories' else '[]'::jsonb end
          ) as linked
          where linked ->> 'accessoryId' = deleted.item_id
            and linked ->> 'linkedBuildId' in (select jsonb_array_elements_text(deleted.build_ids))
        )
    ),
    restated_creations as (
      select c.position
      from created_items c
      cross join active_book b
      where (
          c.kind = 'accessory'
          and jsonb_path_exists(b.book, '$.linkedAccessories[*] ? (@.accessoryId == $id)', jsonb_build_object('id', c.item_id))
        )
        or (
          c.kind = 'hardware'
          and (
            jsonb_path_exists(b.book, '$.hardware.tiers[*] ? (@.tierId == $id)', jsonb_build_object('id', c.item_id))
            or jsonb_path_exists(b.book, '$.material.tiers[*] ? (@.tierId == $id)', jsonb_build_object('id', c.item_id))
          )
        )
    ),
    in_use as (
      select deleted.position
      from deleted_items deleted
      where exists (select 1 from actor)
        and (${deletedItemIsUsed(sqlFragment`${organizationId}`)})
    ),
    draft_row as materialized (
      select revision from price_book_draft
      where organization_id = ${organizationId}::bigint
        and revision = ${input.expectedDraftRevision}::bigint
      for update
    ),
    moved_head as (
      update catalogue_availability_head
      set revision = revision + greatest((select count(*) from created_items), 1)
      where organization_id = ${organizationId}::bigint
        and revision = ${input.expectedAvailabilityRevision}::bigint
        and exists (select 1 from actor)
        and exists (select 1 from draft_row)
        and not exists (select 1 from in_use)
        and not exists (select 1 from unlinked_deletions)
        and not exists (select 1 from restated_creations)
        and (
          select coalesce(max(sequence_number), 0) from price_book_versions
          where organization_id = ${organizationId}::bigint
        ) = ${input.expectedActiveSequence}::bigint
      returning revision
    ),
    reset_draft as (
      update price_book_draft
      set revision = revision + 1, changes = '[]'::jsonb, base_version_id = ${input.versionId}::text,
        updated_at = now(), updated_by_account_id = (select account_id from actor)
      where organization_id = ${organizationId}::bigint
        and revision = ${input.expectedDraftRevision}::bigint
        and exists (select 1 from moved_head)
      returning revision
    ),
    inserted_version as (
      insert into price_book_versions (
        organization_id, id, sequence_number, label, note, book, change_summary, change_count,
        published_by_account_id
      )
      select ${organizationId}::bigint, ${input.versionId}::text, ${input.expectedActiveSequence}::bigint + 1,
        ${input.label}::text,
        ${input.note}::text,
        ${input.bookJson}::jsonb || jsonb_build_object('version', ${input.versionId}::text),
        ${input.changeSummaryJson}::jsonb, ${input.changeCount}::int, a.account_id
      from reset_draft
      cross join actor a
      returning id, sequence_number, change_count
    ),
    logged as (
      insert into catalogue_availability_changes
        (organization_id, revision, item_kind, item_id, active, changed_by_account_id)
      select ${organizationId}::bigint,
        h.revision - greatest((select count(*) from created_items), 1) + c.position, c.kind, c.item_id, false,
        a.account_id
      from moved_head h
      cross join actor a
      join created_items c on true
      where exists (select 1 from reset_draft)
      returning revision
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
    select (select count(*) from draft_row)::int as draft_rows,
      (select revision::text from moved_head) as availability_revision,
      (select id from inserted_version) as version_id,
      (select sequence_number::text from inserted_version) as sequence_number,
      exists (select 1 from actor) as is_session_live,
      (
        select coalesce(max(sequence_number), 0) from price_book_versions
        where organization_id = ${organizationId}::bigint
      ) = ${input.expectedActiveSequence}::bigint as is_sequence_current,
      (select coalesce(jsonb_agg(u.position order by u.position), '[]'::jsonb) from in_use u) as in_use_positions,
      (select count(*) from unlinked_deletions)::int as unlinked_accessories,
      (select count(*) from restated_creations)::int as restated_creations,
      power(
        case
          when (select count(*) from moved_head) = 1
            and ((select count(*) from reset_draft) <> 1
              or (select count(*) from inserted_version) <> 1
              or (select count(*) from audited) <> 1
              or (select count(*) from logged) <> (select count(*) from created_items))
          then 0
          else 1
        end, -1) as publish_complete
  `,
  );
}

export interface SeedPriceBookStatementInput {
  readonly versionId: string;
  readonly label: string;
  readonly note: string;
  readonly bookJson: string;
  readonly ownerAccountId: string;
}

/**
 * The owner-run seed: version 1 of the organization's book, inserted only while the organization holds no version and
 * only for an account of the organization that exists, and its draft pointed at it (`base_version_id`). It writes no
 * audit row. The reply says what was there before the statement ran, so a refusal can be told apart: `seeded_id` is null
 * when nothing was inserted. A second seed racing this one meets the uniqueness of the sequence number and fails. While
 * the old key is global (the expand window of M18) sequence number 1 is also taken by any organization that holds one.
 */
export function seedPriceBookStatement<Statement>(
  scope: StatementScope<Statement>,
  input: SeedPriceBookStatementInput,
): Statement {
  const { versionId, label, note, bookJson, ownerAccountId } = input;
  const { organizationId } = scope;
  return scope.sql`
    with seeded as (
      insert into price_book_versions (
        organization_id, id, sequence_number, label, note, book, change_summary, change_count,
        published_by_account_id
      )
      select ${organizationId}::bigint, ${versionId}::text, 1, ${label}::text, ${note}::text,
        ${bookJson}::jsonb, '[]'::jsonb, 0, ${ownerAccountId}::text
      where not exists (select 1 from price_book_versions where organization_id = ${organizationId}::bigint)
        and exists (
          select 1 from accounts where organization_id = ${organizationId}::bigint and id = ${ownerAccountId}::text
        )
      returning id
    ),
    based as (
      update price_book_draft set base_version_id = ${versionId}::text
      where organization_id = ${organizationId}::bigint
        and exists (select 1 from seeded)
      returning singleton
    )
    select (select id from seeded) as seeded_id,
      exists (
        select 1 from price_book_versions where organization_id = ${organizationId}::bigint
      ) as are_versions_present,
      exists (
        select 1 from accounts where organization_id = ${organizationId}::bigint and id = ${ownerAccountId}::text
      ) as is_owner_account
  `;
}
