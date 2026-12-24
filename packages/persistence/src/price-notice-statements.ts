import type { StatementScope } from "./scoped-executor.js";

/**
 * `NeonPriceNoticeStore`'s statements (ADR 0178 A-11 and F8; migration `0028`). An availability revision is an opaque
 * digit string that is only ever compared here, in SQL, as a `bigint`: no statement hands one to code that orders it.
 * None of them writes an audit row, because a customer's marker has no staff actor. Every builder takes its
 * organization from the scope alone (ADR 0197 decision 7).
 *
 * **Both conflict clauses are permanent.** `design_id` is the table's only unique key, and no migration of M18 changes
 * it (ADR 0197 decision 10: a server-generated random id, global), so a design id another organization already holds
 * is a conflict whatever the organization of the writer. `recordIfAbsent` therefore names no target and
 * `recordAcknowledged` names the key that exists, and each leaves the other organization's row untouched.
 */

export interface PriceNoticePairInput {
  readonly designId: string;
  /** The shape of a version's id, judged by the store before the statement. */
  readonly versionId: string;
  /** A revision's digit shape that fits a `bigint`, judged by the store before the statement. */
  readonly availabilityRevision: string;
}

/** The marker of one design of this organization: at most one row. The revision is read back as text, so it stays
 * opaque. */
export function readAcknowledgedStatement<Statement>(
  scope: StatementScope<Statement>,
  designId: string,
): Statement {
  return scope.sql`
    select acknowledged_version_id, acknowledged_availability_revision::text as availability_revision
    from design_price_notices
    where organization_id = ${scope.organizationId}::bigint
      and design_id = ${designId}
  `;
}

/**
 * A first open: one row inserted with a targetless `on conflict do nothing`, so a design that already holds a marker,
 * whether from an earlier open or from an acknowledgement, keeps it, and so does a design id another organization
 * holds. The pair is the server's own current one, which this statement does not judge. It is sent with {@link
 * isMarkerHeldStatement} in one round trip.
 */
export function recordIfAbsentStatement<Statement>(
  scope: StatementScope<Statement>,
  input: PriceNoticePairInput,
): Statement {
  return scope.sql`
    insert into design_price_notices
      (organization_id, design_id, acknowledged_version_id, acknowledged_availability_revision)
    values (${scope.organizationId}::bigint, ${input.designId}, ${input.versionId},
      ${input.availabilityRevision}::bigint)
    on conflict do nothing
  `;
}

/**
 * Whether **this organization** holds a marker for the design, read after {@link recordIfAbsentStatement} in the same
 * transaction, so it sees the row just inserted and a row a racing writer of the same organization committed meanwhile.
 * `false` is another organization's row in the way, which the insert left byte-identical.
 */
export function isMarkerHeldStatement<Statement>(
  scope: StatementScope<Statement>,
  designId: string,
): Statement {
  return scope.sql`
    select exists (
      select 1
      from design_price_notices n
      where n.organization_id = ${scope.organizationId}::bigint
        and n.design_id = ${designId}
    ) as is_marker_held
  `;
}

/**
 * One acknowledgement, in one statement: the version the pair names, the availability head, and the upsert, which is
 * conditional on both (the version exists among this organization's `price_book_versions`, and the revision is not
 * greater than this organization's head's). Nothing is written otherwise, and the reply says which of the two refused.
 * The upsert replaces whatever pair the design held, so the last acknowledgement is the one kept. The head only rises,
 * so a revision at or below it when this statement reads it stays at or below it.
 *
 * The `do update` is guarded by `notice.organization_id = excluded.organization_id`: a design id another organization
 * holds is a conflict that updates nothing and returns no row, so `written_rows` is 0 and the store refuses the answer.
 */
export function recordAcknowledgedStatement<Statement>(
  scope: StatementScope<Statement>,
  input: PriceNoticePairInput,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    with known as (
      select v.id
      from price_book_versions v
      where v.organization_id = ${organizationId}::bigint
        and v.id = ${input.versionId}
    ),
    head as (
      select h.revision
      from catalogue_availability_head h
      where h.organization_id = ${organizationId}::bigint
    ),
    admitted as (
      select k.id
      from known k
      cross join head h
      where ${input.availabilityRevision}::bigint <= h.revision
    ),
    written as (
      insert into design_price_notices as notice
        (organization_id, design_id, acknowledged_version_id, acknowledged_availability_revision)
      select ${organizationId}::bigint, ${input.designId}::text, a.id, ${input.availabilityRevision}::bigint
      from admitted a
      on conflict (design_id) do update
      set acknowledged_version_id = excluded.acknowledged_version_id,
        acknowledged_availability_revision = excluded.acknowledged_availability_revision,
        acknowledged_at = now()
      where notice.organization_id = excluded.organization_id
      returning notice.design_id
    )
    select exists (select 1 from known) as is_version_known,
      exists (select 1 from head h where ${input.availabilityRevision}::bigint > h.revision) as is_revision_ahead,
      (select count(*) from written)::int as written_rows
  `;
}
