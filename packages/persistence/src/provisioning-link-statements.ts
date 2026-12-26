import type { StatementTag } from "./preset-statements.js";

/**
 * The provisioning store's own reads, as text: the identity sequence and the state of one sign-up row, as
 * `app_provisioning` holds the grants of ADR 0201 decision 2. The role may read `id`, `token_hash`, `slug`,
 * `display_name`, `email`, `email_normal_form`, `locales`, `default_locale`, `expires_at`, `consumed_at` and
 * `organization_id` of `organization_signups`; none of these statements names another column (`created_at` is not
 * granted). Whether a row is consumed or expired is decided here, by the database's own clock (`now()`), and never by the
 * process's.
 */

/**
 * The next organization id, drawn on its own: a gap after a failed batch is harmless. It also says which role the
 * connection is twice over, `current_user` (the role migration 0060's guard names) and `session_user` (the role that
 * logged in), so the store can refuse any connection where either is not that role: a login that switched role would
 * satisfy the first alone.
 */
export function allocateOrganizationIdStatement<Statement>(
  sql: StatementTag<Statement>,
): Statement {
  return sql`select nextval('public.organizations_id_seq')::text as organization_id, current_user::text as connected_role, session_user::text as session_role`;
}

/** The slug of the row this link names, whatever its state: the first read of a settlement. */
export function slugOfLinkStatement<Statement>(
  sql: StatementTag<Statement>,
  tokenHash: string,
): Statement {
  return sql`select slug from organization_signups where token_hash = ${tokenHash}::text`;
}

/**
 * What the row says now: its id, its text, and whether it is consumed or past its time. A row that is consumed is never
 * also called expired: the caller tests consumed first.
 */
export function signUpRowOfLinkStatement<Statement>(
  sql: StatementTag<Statement>,
  tokenHash: string,
): Statement {
  return sql`
    select id, slug, display_name, email, default_locale,
      consumed_at is not null as is_consumed,
      consumed_at is null and expires_at <= now() as is_expired,
      organization_id::text as organization_id
    from organization_signups
    where token_hash = ${tokenHash}::text
  `;
}
