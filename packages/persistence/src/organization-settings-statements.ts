import type { StatementScope } from "./scoped-executor.js";

/**
 * `NeonOrganizationSettingsStore`'s one statement, on `organization_settings` (migration `0057`, M23 W2 section 5). The
 * organization comes from the scope alone (ADR 0197 decision 7), so the table's policy and this predicate name the same
 * organization. The role holds `select` on the table and nothing else.
 */

/**
 * The organization's one row. `locales` is read as `jsonb` so that the array reaches the store as the driver's own
 * parsed JSON, whatever the driver does with a `text[]`; a null element stays a null, which the store refuses.
 */
export function readOrganizationSettingsStatement<Statement>(
  scope: StatementScope<Statement>,
): Statement {
  return scope.sql`
    select to_jsonb(s.locales) as locales, s.default_locale, s.display_name, s.notification_address,
      s.uses_deployment_notification_address, s.uses_deployment_shop_phone, s.uses_deployment_origin
    from organization_settings s
    where s.organization_id = ${scope.organizationId}::bigint
  `;
}
