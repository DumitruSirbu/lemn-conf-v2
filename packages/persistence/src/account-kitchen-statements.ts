import { MAX_EXPORTED_KITCHENS } from "./account-kitchen-store.js";
import type { KitchenCursor } from "./account-kitchen-store.js";
import type { StatementScope } from "./scoped-executor.js";

/**
 * `NeonAccountKitchenStore`'s and `NeonSentMarkStore`'s statements (ADR 0197 decision 2), written once so the privilege
 * test plans what the stores send. Every one names the executor's organization in each place it reads or writes a tenant
 * row: every `from` and `join` (so `designs` as much as `design_share_links`), every sub-select, every `where` and the
 * column list of the one insert. The id comes from the scope, never from a caller.
 */

export interface KitchenOwner {
  readonly accountId: string;
}

export interface PageInput extends KitchenOwner {
  readonly limit: number;
}

export interface PageAfterInput extends PageInput {
  readonly after: KitchenCursor;
}

export interface RenameInput extends KitchenOwner {
  readonly designId: string;
  readonly name: string;
}

export interface DuplicateInput extends KitchenOwner {
  readonly designId: string;
  readonly name: string;
  /** Drawn by the store before the retried send, so a repeat finds its own earlier insert (see the union arm). */
  readonly copyId: string;
}

export interface MarkInput extends KitchenOwner {
  readonly designId: string;
}

/**
 * One statement carries the page and the count, so `total` and the kitchens come from one snapshot, and a page that is
 * empty still reports the total (`left join lateral … on true` always yields a row). It asks for one kitchen more than
 * `limit`; that extra row only decides whether a next page exists, so its `document` is selected as null.
 */
export function listFirstPageStatement<Statement>(
  scope: StatementScope<Statement>,
  { accountId, limit }: PageInput,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select t.total, p.id, p.name, p.is_sent, p.cursor_updated_at, p.schema_version, p.document
    from (
      select count(*)::int as total from designs
      where organization_id = ${organizationId}::bigint and account_id = ${accountId}
        and hidden_by_client_at is null and deleted_by_client_at is null
    ) t
    left join lateral (
      select id, name, (sent_at is not null) as is_sent, schema_version,
        case when row_number() over (order by updated_at desc, id desc) <= ${limit}::int then document end as document,
        to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as cursor_updated_at
      from designs
      where organization_id = ${organizationId}::bigint and account_id = ${accountId}
        and hidden_by_client_at is null and deleted_by_client_at is null
      order by updated_at desc, id desc
      limit ${limit + 1}
    ) p on true
    order by p.cursor_updated_at desc nulls last, p.id desc
  `;
}

/** The page after a cursor: the first page's statement with the keyset row comparison in the lateral's `where`. */
export function listPageAfterStatement<Statement>(
  scope: StatementScope<Statement>,
  { accountId, limit, after }: PageAfterInput,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select t.total, p.id, p.name, p.is_sent, p.cursor_updated_at, p.schema_version, p.document
    from (
      select count(*)::int as total from designs
      where organization_id = ${organizationId}::bigint and account_id = ${accountId}
        and hidden_by_client_at is null and deleted_by_client_at is null
    ) t
    left join lateral (
      select id, name, (sent_at is not null) as is_sent, schema_version,
        case when row_number() over (order by updated_at desc, id desc) <= ${limit}::int then document end as document,
        to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as cursor_updated_at
      from designs
      where organization_id = ${organizationId}::bigint and account_id = ${accountId}
        and hidden_by_client_at is null and deleted_by_client_at is null
        and (updated_at, id) < (${after.updatedAt}::timestamptz, ${after.id}::text)
      order by updated_at desc, id desc
      limit ${limit + 1}
    ) p on true
    order by p.cursor_updated_at desc nulls last, p.id desc
  `;
}

export function countListedStatement<Statement>(
  scope: StatementScope<Statement>,
  { accountId }: KitchenOwner,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select count(*)::int as total from designs
    where organization_id = ${organizationId}::bigint and account_id = ${accountId}
      and hidden_by_client_at is null and deleted_by_client_at is null
  `;
}

/** The count `exportAllStatement` bounds, over the same predicate and with no document selected. */
export function measureExportStatement<Statement>(
  scope: StatementScope<Statement>,
  { accountId }: KitchenOwner,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select count(*)::int as total from designs
    where organization_id = ${organizationId}::bigint and account_id = ${accountId} and deleted_by_client_at is null
  `;
}

/**
 * One read in one snapshot: the count and the rows. The rows are selected only while the count is within
 * `MAX_EXPORTED_KITCHENS` (the lateral's `where`), so an account over the bound costs a count and no documents. Hidden
 * kitchens are included, deleted ones are not. Columns are named: no hash, token or visitor is selected.
 */
export function exportAllStatement<Statement>(
  scope: StatementScope<Statement>,
  { accountId }: KitchenOwner,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select t.total, p.id, p.name, p.is_sent, p.is_hidden, p.cursor_updated_at, p.schema_version, p.document
    from (
      select count(*)::int as total from designs
      where organization_id = ${organizationId}::bigint and account_id = ${accountId} and deleted_by_client_at is null
    ) t
    left join lateral (
      select id, name, (sent_at is not null) as is_sent, (hidden_by_client_at is not null) as is_hidden,
        schema_version, document,
        to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as cursor_updated_at
      from designs
      where organization_id = ${organizationId}::bigint and account_id = ${accountId}
        and deleted_by_client_at is null
        and t.total <= ${MAX_EXPORTED_KITCHENS}::int
    ) p on true
    order by p.cursor_updated_at desc nulls last, p.id desc
  `;
}

export function renameStatement<Statement>(
  scope: StatementScope<Statement>,
  { accountId, designId, name }: RenameInput,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    update designs set name = ${name}
    where organization_id = ${organizationId}::bigint and id = ${designId} and account_id = ${accountId}
      and hidden_by_client_at is null and deleted_by_client_at is null
    returning id
  `;
}

/**
 * The copy is inserted from a `select` of the source under the account's listed predicate, so another account's
 * kitchen, a missing one, a hidden one and a deleted one insert nothing. The copy takes the scope's organization, not
 * the source row's column, and the source is read only inside it. `schema_version` and `document` are copied as stored.
 * `write_token_hash`, `visitor_hash`, `sent_at` and both marks take their null defaults, and `revision` starts at 1.
 *
 * `on conflict do nothing` names no target, by the coordinator's ruling for every M18 wave: an insert-or-skip on a table
 * with both an old and a new unique index arbitrates on every one of them. `designs` has its primary key `(id)` and
 * `designs_organization_id_unique` `(organization_id, id)`; a named `(id)` target could still raise 23505 on the unnamed
 * index under a concurrent same-organization race. Skipping on either index means this copy already landed or cannot
 * land. The final `union` arm finds a row this call's own earlier attempt inserted (the retry then inserts nothing); that
 * id is unguessable and the arm also names the organization and the account, so it matches no row but this call's own.
 */
export function duplicateStatement<Statement>(
  scope: StatementScope<Statement>,
  { accountId, designId, name, copyId }: DuplicateInput,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    with copied as (
      insert into designs (organization_id, id, schema_version, document, account_id, name)
      select ${organizationId}::bigint, ${copyId}::text, schema_version, document, account_id, ${name}::text
      from designs
      where organization_id = ${organizationId}::bigint and id = ${designId} and account_id = ${accountId}
        and hidden_by_client_at is null and deleted_by_client_at is null
      on conflict do nothing
      returning id
    )
    select id from copied
    union
    select id from designs
    where organization_id = ${organizationId}::bigint and id = ${copyId} and account_id = ${accountId}
  `;
}

/**
 * Step one of a mark: locks the design row under the organization and the account alone, so a refused mark still
 * queues behind a share `issue` in flight. The mark's own statement then takes a snapshot that holds what that issue
 * committed.
 */
export function lockKitchenStatement<Statement>(
  scope: StatementScope<Statement>,
  { accountId, designId }: MarkInput,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select 1 from designs
    where organization_id = ${organizationId}::bigint and id = ${designId} and account_id = ${accountId}
    for update
  `;
}

/**
 * Step two of a hide: marks the row under its full predicate and revokes the active links of the rows it marked, in one
 * statement. `is_already_marked` reads the mark on a retry only (`scope.isRetry`), so a first attempt that finds an
 * already-marked row still gets the refusal every other caller gets, and a repeat after a lost acknowledgement answers
 * as the first send would have.
 */
export function hideKitchenStatement<Statement>(
  scope: StatementScope<Statement>,
  { accountId, designId }: MarkInput,
): Statement {
  const { organizationId, isRetry } = scope;
  return scope.sql`
    with marked as (
      update designs set hidden_by_client_at = now()
      where organization_id = ${organizationId}::bigint and id = ${designId} and account_id = ${accountId}
        and sent_at is not null
        and hidden_by_client_at is null and deleted_by_client_at is null
      returning id
    ), revoked as (
      update design_share_links set revoked_at = now()
      where organization_id = ${organizationId}::bigint and design_id in (select id from marked) and revoked_at is null
      returning token_hash
    )
    select
      exists (select 1 from marked) as is_marked,
      (select d.sent_at is not null from designs d
        where d.organization_id = ${organizationId}::bigint and d.id = ${designId} and d.account_id = ${accountId}
          and d.hidden_by_client_at is null and d.deleted_by_client_at is null) as is_sent,
      exists (select 1 from designs d
        where ${isRetry} and d.organization_id = ${organizationId}::bigint and d.id = ${designId}
          and d.account_id = ${accountId}
          and d.hidden_by_client_at is not null and d.deleted_by_client_at is null) as is_already_marked
  `;
}

/** Step two of a delete: a hide's shape, plus the card thumbnail of the rows it marked, deleted in the same statement. */
export function deleteKitchenStatement<Statement>(
  scope: StatementScope<Statement>,
  { accountId, designId }: MarkInput,
): Statement {
  const { organizationId, isRetry } = scope;
  return scope.sql`
    with marked as (
      update designs set deleted_by_client_at = now()
      where organization_id = ${organizationId}::bigint and id = ${designId} and account_id = ${accountId}
        and sent_at is null
        and hidden_by_client_at is null and deleted_by_client_at is null
      returning id
    ), revoked as (
      update design_share_links set revoked_at = now()
      where organization_id = ${organizationId}::bigint and design_id in (select id from marked) and revoked_at is null
      returning token_hash
    ), removed as (
      delete from design_thumbnails
      where organization_id = ${organizationId}::bigint and design_id in (select id from marked)
      returning design_id
    )
    select
      exists (select 1 from marked) as is_marked,
      (select d.sent_at is not null from designs d
        where d.organization_id = ${organizationId}::bigint and d.id = ${designId} and d.account_id = ${accountId}
          and d.hidden_by_client_at is null and d.deleted_by_client_at is null) as is_sent,
      exists (select 1 from designs d
        where ${isRetry} and d.organization_id = ${organizationId}::bigint and d.id = ${designId}
          and d.account_id = ${accountId}
          and d.deleted_by_client_at is not null) as is_already_marked
  `;
}

/**
 * Sets `sent_at` once, on a listed draft of the organization, under no account: the contact flow also sends designs no
 * account owns. A no-op when `sent_at` is already set, so a repeat changes nothing. Writes no other column.
 */
export function markSentStatement<Statement>(
  scope: StatementScope<Statement>,
  designId: string,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    update designs set sent_at = now()
    where organization_id = ${organizationId}::bigint and id = ${designId} and sent_at is null
      and hidden_by_client_at is null and deleted_by_client_at is null
  `;
}
