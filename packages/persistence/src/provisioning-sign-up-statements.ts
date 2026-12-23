import { requireAccountIdShape } from "./account-id-shape.js";
import { isStoredHostShape } from "./organization-directory.js";
import type { StatementScope } from "./scoped-executor.js";

/**
 * The statements of the provisioning batch that read the sign-up row: the guard, then copies from the row it locked.
 *
 * `organization_signups` is made by a migration that does not exist yet, so the column names here are the ones the
 * provisioning role is to be granted `SELECT` on, and no migration text can be compared with them until it is written.
 * The statements ask only for those columns, and the columns they copy into must be at least as strict there.
 *
 * The guard locks the sign-up row, and every statement after it copies from that locked row, so the password hash goes
 * from table to table and never passes through the process. It is written to abort the batch by raising `2201F`
 * through `power(0, -1)`, the repository's existing abort (`price-book-statements.ts`).
 */

/** Guards and copies read this one row, never a list, so each names the sign-up it is for as a bound value. */
export interface SignUpReference {
  readonly signUpId: string;
}

/**
 * Locks the live sign-up row, or aborts the batch. "Live" is unconsumed and unexpired; `for update` makes a second
 * submit of the same link wait for this transaction and then find no live row.
 */
export function liveSignUpGuardStatement<Statement>(
  scope: StatementScope<Statement>,
  { signUpId }: SignUpReference,
): Statement {
  return scope.sql`
    with live as (
      select id from organization_signups
      where id = ${signUpId}::text and consumed_at is null and expires_at > now()
      for update
    )
    select power(case when (select count(*) from live) = 1 then 1 else 0 end, -1) as is_sign_up_live
  `;
}

/**
 * The organization, under the id drawn for it. `status`, `is_fallback_for_unmapped_hosts` and `created_at` are not
 * written: the role has no grant on them, and their defaults (active, not the fallback, now) are the only values it
 * can create.
 */
export function insertOrganizationStatement<Statement>(
  scope: StatementScope<Statement>,
  { signUpId }: SignUpReference,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    insert into organizations (id, slug, kind, display_name)
    select ${organizationId}::bigint, s.slug, 'manufacturer', s.display_name
    from organization_signups s
    where s.id = ${signUpId}::text
  `;
}

export interface CanonicalDomainInput extends SignUpReference {
  /** The deployment's tenant apex, lower case with no port and no trailing dot: the host is `<slug>.<apex>`. */
  readonly tenantApex: string;
}

/** The `organizations_slug_is_a_dns_label` shape, which is the shape of any label of a host. */
const DNS_LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * Refuses an apex that is not a plain lower-case host of at least two labels, each a valid DNS label, so that
 * `<slug>.<apex>` is a host the table accepts and a resolver can reach. `isStoredHostShape` is the package's rule for a
 * stored host and goes first (alphabet, length, no trailing dot), but it also admits a leading `.`, `-` or `_`, an empty
 * label and an underscore, so each label is then held to the label shape. The value is left out of the message.
 * @throws RangeError
 */
export function requireTenantApexShape(tenantApex: string): void {
  const labels = tenantApex.split(".");
  const isPlainHost =
    isStoredHostShape(tenantApex) &&
    labels.length >= 2 &&
    labels.every((label) => DNS_LABEL.test(label));
  if (isPlainHost) return;
  throw new RangeError(
    "The tenant apex must be a lower-case host of at least two valid DNS labels.",
  );
}

/** The organization's one canonical host, `<slug>.<apex>`, verified at once: it is under the platform's own apex. */
export function insertCanonicalDomainStatement<Statement>(
  scope: StatementScope<Statement>,
  { signUpId, tenantApex }: CanonicalDomainInput,
): Statement {
  const { organizationId } = scope;
  requireTenantApexShape(tenantApex);
  return scope.sql`
    insert into organization_domains (host, organization_id, kind, verified_at, is_canonical)
    select s.slug || '.' || ${tenantApex}::text, ${organizationId}::bigint, 'subdomain', now(), true
    from organization_signups s
    where s.id = ${signUpId}::text
  `;
}

export interface AdministratorInput extends SignUpReference {
  /** The 21 characters an account is given, made by the process: it is also the first price book version's publisher. */
  readonly accountId: string;
}

/**
 * The organization's administrator, from the sign-up row: its address as verified now, the stored hash, the default
 * language and the consent version.
 */
export function insertAdministratorStatement<Statement>(
  scope: StatementScope<Statement>,
  { signUpId, accountId }: AdministratorInput,
): Statement {
  const { organizationId } = scope;
  requireAccountIdShape(accountId, "insert the administrator");
  return scope.sql`
    insert into accounts (
      organization_id, id, email, email_normal_form, email_verified_at, password_hash, role, locale,
      privacy_notice_version
    )
    select ${organizationId}::bigint, ${accountId}::text, s.email, s.email_normal_form, now(), s.password_hash,
      'administrator', s.default_locale, s.consent_version
    from organization_signups s
    where s.id = ${signUpId}::text
  `;
}

/**
 * The organization's settings: the languages and name it signed up with, and the administrator's address as its
 * notification address. The three `uses_deployment_*` flags are not written, so each takes its default, false: a
 * provisioned organization never uses the deployment's inbox, phone or origin, and the role has no grant to say
 * otherwise.
 */
export function insertOrganizationSettingsStatement<Statement>(
  scope: StatementScope<Statement>,
  { signUpId }: SignUpReference,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    insert into organization_settings (organization_id, locales, default_locale, display_name, notification_address)
    select ${organizationId}::bigint, s.locales, s.default_locale, s.display_name, s.email
    from organization_signups s
    where s.id = ${signUpId}::text
  `;
}
