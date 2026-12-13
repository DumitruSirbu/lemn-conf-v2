import type { OrganizationId } from "./organization-directory.js";
import { sqlFragment } from "./sql-fragment.js";
import type { SqlFragment } from "./sql-fragment.js";
import type { PreparedStaffAuditRecord } from "./staff-audit-store.js";

/**
 * The `actor` branch of every dashboard write: the account of the live session behind it, administrators only, as
 * `NeonSessionStore.findLive` judges a session (a statements test compares the two word for word), and then the
 * session and the account both belonging to the organization (ADR 0197 decision 7). It is written once, so a write that
 * judged its actor differently from another cannot be written. A caller puts it first in its `with` list and refers to
 * `actor`.
 */
export function dashboardActorBranch(
  organizationId: OrganizationId,
  audit: PreparedStaffAuditRecord,
): SqlFragment {
  const lifetimes = JSON.stringify(audit.idleLifetimeSeconds);
  return sqlFragment`actor as (
      select s.account_id
      from account_sessions s
      join accounts a on a.id = s.account_id
      where s.token_hash = ${audit.sessionTokenHash}
        and s.revoked_at is null
        and s.absolute_expires_at > now()
        and s.created_at >= a.password_changed_at
        and s.last_seen_at
          + ((${lifetimes}::jsonb ->> a.role)::double precision * interval '1 second') > now()
        and s.organization_id = ${organizationId}::bigint
        and a.organization_id = ${organizationId}::bigint
        and a.role = 'administrator'
    )`;
}
