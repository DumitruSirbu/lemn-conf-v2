import { requireAccountIdShape } from "./account-id-shape.js";
import { requirePasswordHashShape } from "./password-hash-shape.js";
import { requirePrivacyNoticeVersionShape } from "./privacy-notice-version-shape.js";
import { PROVISION_OPERATION } from "./provisioning-store.js";
import { requireTenantApexShape } from "./tenant-apex-shape.js";
import type { StatementScope } from "./scoped-executor.js";

/**
 * The statements of the provisioning batch that read the sign-up row: the guard, then copies from the row it locked.
 *
 * `organization_signups` is made by migration `0059`. The column names here are the
 * ones the provisioning role is to be granted `SELECT` on, and `sign-up-table-agreement.test.ts` holds them to that
 * migration's text. The statements ask only for those columns, and the columns they copy into must be at least as
 * strict there: the table checks each copied value as strictly as the target table does.
 *
 * The guard locks the sign-up row, and every statement after it copies from that locked row. The row holds no password:
 * the administrator's hash is a bound input of the one statement that writes it. The guard aborts the batch by raising
 * `2201F` through `power(0, -1)`, the repository's existing abort (`price-book-statements.ts`). Each copy also asks for
 * a live row itself, so a batch whose guard was dropped creates nothing.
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
    where s.id = ${signUpId}::text and s.consumed_at is null and s.expires_at > now()
  `;
}

export interface CanonicalDomainInput extends SignUpReference {
  /** The deployment's tenant apex, lower case with no port and no trailing dot: the host is `<slug>.<apex>`. */
  readonly tenantApex: string;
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
    where s.id = ${signUpId}::text and s.consumed_at is null and s.expires_at > now()
  `;
}

export interface AdministratorInput extends SignUpReference {
  /** The 21 characters an account is given, made by the process: it is also the first price book version's publisher. */
  readonly accountId: string;
  /** The hash of the password chosen at confirmation: bound here and nowhere else, never read from the sign-up row. */
  readonly passwordHash: string;
  /** The version of the terms accepted at confirmation: bound here and nowhere else, never read from the sign-up row. */
  readonly consentVersion: string;
}

/**
 * The organization's administrator: from the sign-up row its address as verified now and the default language; from
 * the call its password hash and the version of the terms accepted. A hash that is not an argon2id PHC string, or a
 * version `accounts` would refuse, is refused before the batch is sent.
 */
export function insertAdministratorStatement<Statement>(
  scope: StatementScope<Statement>,
  { signUpId, accountId, passwordHash, consentVersion }: AdministratorInput,
): Statement {
  const { organizationId } = scope;
  requireAccountIdShape(accountId, "insert the administrator");
  requirePasswordHashShape(passwordHash, PROVISION_OPERATION);
  requirePrivacyNoticeVersionShape(consentVersion, PROVISION_OPERATION);
  return scope.sql`
    insert into accounts (
      organization_id, id, email, email_normal_form, email_verified_at, password_hash, role, locale,
      privacy_notice_version
    )
    select ${organizationId}::bigint, ${accountId}::text, s.email, s.email_normal_form, now(), ${passwordHash}::text,
      'administrator', s.default_locale, ${consentVersion}::text
    from organization_signups s
    where s.id = ${signUpId}::text and s.consumed_at is null and s.expires_at > now()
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
    where s.id = ${signUpId}::text and s.consumed_at is null and s.expires_at > now()
  `;
}
