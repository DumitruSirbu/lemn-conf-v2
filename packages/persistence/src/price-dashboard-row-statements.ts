import type { StatementScope } from "./scoped-executor.js";

/**
 * The statements of `price-dashboard-row-source.ts` (ADR 0012; ADR 0197 decision 7). Each
 * reads the one table of the organization the scope names, every row of it, so a backup of one manufacturer holds
 * none of another's. Every builder takes its organization from the scope alone (ADR 0197 decision 7), and each side
 * of the one join names `organization_id`. They are builders, not inline templates, so the privilege test can plan
 * each as the application role.
 *
 * Every export row also says which organization owns it (`organization_id`, as text; ADR 0012 amendment).
 * It is the database's own column, not the job's variable, so a restore compares two sources: the folder a file sat in
 * and the rows inside it.
 *
 * A bigint is read as text (`::text`) and a keyset bound is compared as a `bigint`, so no digit is lost to a
 * JavaScript number. An `order by` names the column through its alias, never the bare name: a bare name binds to the
 * `::text` output column and sorts version 9 after version 10.
 */

/** The most sequence numbers the cross-check answers: a mismatch is a signal, not a list to page through. */
export const UNAUDITED_TRANSLATION_VERSIONS_LIMIT = 100;

export interface VersionPageStatementInput {
  /** Exclusive lower bound: the last `sequence_number` (its text) the previous page returned. Absent for the first. */
  readonly afterSequenceNumber?: string;
  readonly pageSize: number;
}

export interface ChangePageStatementInput {
  /** Exclusive lower bound: the last `revision` (its text) the previous page returned. Absent for the first. */
  readonly afterRevision?: string;
  readonly pageSize: number;
}

export function versionPageStatement<Statement>(
  scope: StatementScope<Statement>,
  { afterSequenceNumber, pageSize }: VersionPageStatementInput,
): Statement {
  const organization = scope.organizationId;
  return afterSequenceNumber === undefined
    ? scope.sql`
        select v.id, v.organization_id::text as organization_id, v.sequence_number::text as sequence_number,
               v.label, v.note, v.book, v.change_summary, v.change_count, v.published_at,
               v.published_by_account_id
        from price_book_versions v
        where v.organization_id = ${organization}::bigint
        order by v.sequence_number
        limit ${pageSize}
      `
    : scope.sql`
        select v.id, v.organization_id::text as organization_id, v.sequence_number::text as sequence_number,
               v.label, v.note, v.book, v.change_summary, v.change_count, v.published_at,
               v.published_by_account_id
        from price_book_versions v
        where v.organization_id = ${organization}::bigint
          and v.sequence_number > ${afterSequenceNumber}::bigint
        order by v.sequence_number
        limit ${pageSize}
      `;
}

export function changePageStatement<Statement>(
  scope: StatementScope<Statement>,
  { afterRevision, pageSize }: ChangePageStatementInput,
): Statement {
  const organization = scope.organizationId;
  return afterRevision === undefined
    ? scope.sql`
        select c.organization_id::text as organization_id, c.revision::text as revision, c.item_kind, c.item_id,
               c.active, c.changed_at,
               c.changed_by_account_id
        from catalogue_availability_changes c
        where c.organization_id = ${organization}::bigint
        order by c.revision
        limit ${pageSize}
      `
    : scope.sql`
        select c.organization_id::text as organization_id, c.revision::text as revision, c.item_kind, c.item_id,
               c.active, c.changed_at,
               c.changed_by_account_id
        from catalogue_availability_changes c
        where c.organization_id = ${organization}::bigint
          and c.revision > ${afterRevision}::bigint
        order by c.revision
        limit ${pageSize}
      `;
}

export function availabilityHeadStatement<Statement>(
  scope: StatementScope<Statement>,
): Statement {
  return scope.sql`
    select h.organization_id::text as organization_id, h.revision::text as revision
    from catalogue_availability_head h
    where h.organization_id = ${scope.organizationId}::bigint
  `;
}

export function kitchenDefaultsExportStatement<Statement>(
  scope: StatementScope<Statement>,
): Statement {
  return scope.sql`
    select d.organization_id::text as organization_id, d.revision::text as revision, d.defaults, d.saved_at,
           d.saved_by_account_id
    from kitchen_defaults d
    where d.organization_id = ${scope.organizationId}::bigint
  `;
}

export function translationVersionPageStatement<Statement>(
  scope: StatementScope<Statement>,
  { afterSequenceNumber, pageSize }: VersionPageStatementInput,
): Statement {
  const organization = scope.organizationId;
  return afterSequenceNumber === undefined
    ? scope.sql`
        select v.id, v.organization_id::text as organization_id, v.sequence_number::text as sequence_number,
               v.texts, v.reviews, v.change_count,
               v.published_at, v.published_by_account_id
        from translation_versions v
        where v.organization_id = ${organization}::bigint
        order by v.sequence_number
        limit ${pageSize}
      `
    : scope.sql`
        select v.id, v.organization_id::text as organization_id, v.sequence_number::text as sequence_number,
               v.texts, v.reviews, v.change_count,
               v.published_at, v.published_by_account_id
        from translation_versions v
        where v.organization_id = ${organization}::bigint
          and v.sequence_number > ${afterSequenceNumber}::bigint
        order by v.sequence_number
        limit ${pageSize}
      `;
}

export function translationDraftStatement<Statement>(
  scope: StatementScope<Statement>,
): Statement {
  return scope.sql`
    select d.organization_id::text as organization_id, d.revision::text as revision, d.changes,
           d.base_sequence_number::text as base_sequence_number,
           d.updated_at, d.updated_by_account_id
    from translation_draft d
    where d.organization_id = ${scope.organizationId}::bigint
  `;
}

/**
 * The organization's one `organization_settings` row (migration `0057`), every column. `locales` is read as `jsonb` so
 * the array reaches the file as the driver's own parsed JSON, whatever the driver does with a `text[]`, as
 * `organization-settings-statements.ts` reads it; this is the one function the export's statements hold, and it changes
 * the type, never the content.
 */
export function organizationSettingsExportStatement<Statement>(
  scope: StatementScope<Statement>,
): Statement {
  return scope.sql`
    select s.organization_id::text as organization_id, to_jsonb(s.locales) as locales, s.default_locale,
           s.display_name, s.notification_address, s.uses_deployment_notification_address,
           s.uses_deployment_shop_phone, s.uses_deployment_origin
    from organization_settings s
    where s.organization_id = ${scope.organizationId}::bigint
  `;
}

/**
 * The cross-check of the translation versions, **the one statement of the source that joins two tables**: a version
 * after the first that no `translation-published` row of the staff audit log accounts for, with its own
 * `sequenceNumber` and an equal `changeCount`. Both tables are the organization's own.
 */
export function unauditedTranslationVersionsStatement<Statement>(
  scope: StatementScope<Statement>,
): Statement {
  const organization = scope.organizationId;
  return scope.sql`
    select v.sequence_number::text as sequence_number
    from translation_versions v
    where v.organization_id = ${organization}::bigint
      and v.sequence_number > 1
      and not exists (
        select 1
        from staff_audit_events e
        where e.organization_id = ${organization}::bigint
          and e.action = 'translation-published'
          and e.detail ->> 'sequenceNumber' = v.sequence_number::text
          and e.detail ->> 'changeCount' = v.change_count::text
      )
    order by v.sequence_number desc
    limit ${UNAUDITED_TRANSLATION_VERSIONS_LIMIT}
  `;
}
