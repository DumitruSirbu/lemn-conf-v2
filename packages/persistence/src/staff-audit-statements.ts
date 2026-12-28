import { includesUnsentKitchens } from "@lemnaria/configurator-domain";
import type { StaffKitchenVisibility } from "@lemnaria/configurator-domain";

import type { StatementScope } from "./scoped-executor.js";
import {
  STAFF_AUDIT_PAGE_SIZE,
  offsetOfStaffAuditPage,
} from "./staff-audit-store.js";
import type { StaffAuditPageRequest } from "./staff-audit-store.js";

/**
 * The audit page as one statement over `staff_audit_events` (migration `0020`, `organization_id` from `0039`), joined
 * to `accounts`, `designs` and `presets`, for the one organization of the scope. The organization is a conjunct of the
 * `where` of the events and of the `on` of every join: a left join stays a left join, so a row whose actor, subject,
 * kitchen or preset no longer resolves in this organization stays, with nulls, and another organization's same-named
 * row is never resolved.
 *
 * One statement carries the page and the count, so `total` and the rows come from one snapshot, and an empty page still
 * reports the total. A stamp of `infinity`, or a finite one past what a `Date` holds, reads as the latest instant a
 * `Date` holds, and `-infinity` or one before it as the earliest, so such a row is listed and the page does not fail.
 * The walk is `staff_audit_events_newest_first_idx` (`0020`); `not materialized` lets the page's `limit` use that index
 * (measured: an index scan of 25 rows against a scan and top-N sort of every row) while the count scans.
 *
 * A preset row names its preset in `detail`, so `presets` is left-joined on `detail ->> 'presetId'` for the columns of
 * its name only (`typed_name`, the room's shape and walls, `finish`), never its document or its image: a preset that
 * was deleted leaves the row, with a null name. A kitchen its client deleted is not resolved, as the staff area refuses
 * it everywhere. Whether a row is a preset action is the domain's reading, made after the statement
 * (`presetIdNamedBy`).
 *
 * **Which kitchens (M20 Q5)** is one more conjunct of the `filtered` CTE, so `total` and the paging agree: under
 * `sent-only` a row that names a kitchen that exists and was never sent is left out. A row naming a kitchen that no
 * longer exists, or that was sent and then deleted by its client, is listed as before.
 */
export function staffAuditPageStatement<Statement>(
  scope: StatementScope<Statement>,
  request: StaffAuditPageRequest,
  visibility: StaffKitchenVisibility,
): Statement {
  const { organizationId } = scope;
  const includesUnsent = includesUnsentKitchens(visibility);
  const { actorAccountId, action } = request;
  const from = request.occurredFrom?.toISOString() ?? null;
  const before = request.occurredBefore?.toISOString() ?? null;
  return scope.sql`
    with filtered as not materialized (
      select e.id, e.occurred_at, e.actor_account_id, e.action, e.design_id, e.subject_account_id, e.detail
      from staff_audit_events e
      where e.organization_id = ${organizationId}::bigint
        and (${actorAccountId}::text is null or e.actor_account_id = ${actorAccountId}::text)
        and (${action}::text is null or e.action = ${action}::text)
        and (${from}::timestamptz is null or e.occurred_at >= ${from}::timestamptz)
        and (${before}::timestamptz is null or e.occurred_at < ${before}::timestamptz)
        and (${includesUnsent}::boolean or not exists (
          select 1 from designs u
          where u.organization_id = ${organizationId}::bigint and u.id = e.design_id and u.sent_at is null
        ))
    )
    select t.total, p.id, p.occurred_ms, p.action, p.detail,
      p.actor_account_id, p.actor_email, p.actor_name,
      p.subject_account_id, p.subject_email, p.subject_name,
      p.design_id, p.design_name,
      p.client_account_id, p.client_email, p.client_name,
      p.preset_id, p.preset_typed_name, p.preset_shape,
      p.preset_wall_a_mm, p.preset_wall_b_mm, p.preset_wall_c_mm, p.preset_finish
    from (select count(*)::int as total from filtered) t
    left join lateral (
      select f.id, f.occurred_at,
        case
          when f.occurred_at = 'infinity'::timestamptz then '8640000000000000'
          when f.occurred_at = '-infinity'::timestamptz then '-8640000000000000'
          else least(
            greatest(floor(extract(epoch from f.occurred_at) * 1000), -8640000000000000),
            8640000000000000
          )::bigint::text
        end as occurred_ms,
        f.action, f.detail,
        f.actor_account_id, actor_account.email as actor_email, actor_account.name as actor_name,
        f.subject_account_id, subject_account.email as subject_email, subject_account.name as subject_name,
        f.design_id, kitchen.name as design_name,
        kitchen.account_id as client_account_id, client_account.email as client_email,
        client_account.name as client_name,
        preset.id as preset_id, preset.typed_name as preset_typed_name, preset.shape as preset_shape,
        preset.wall_a_mm as preset_wall_a_mm, preset.wall_b_mm as preset_wall_b_mm,
        preset.wall_c_mm as preset_wall_c_mm, preset.finish as preset_finish
      from filtered f
      left join accounts actor_account
        on actor_account.organization_id = ${organizationId}::bigint and actor_account.id = f.actor_account_id
      left join accounts subject_account
        on subject_account.organization_id = ${organizationId}::bigint and subject_account.id = f.subject_account_id
      left join designs kitchen
        on kitchen.organization_id = ${organizationId}::bigint and kitchen.id = f.design_id
        and kitchen.deleted_by_client_at is null
      left join accounts client_account
        on client_account.organization_id = ${organizationId}::bigint and client_account.id = kitchen.account_id
      left join presets preset
        on preset.organization_id = ${organizationId}::bigint and preset.id = f.detail ->> 'presetId'
      order by f.occurred_at desc, f.id desc
      limit ${STAFF_AUDIT_PAGE_SIZE}::int offset ${offsetOfStaffAuditPage(request.page)}::int
    ) p on true
    order by p.occurred_at desc nulls last, p.id desc
  `;
}
