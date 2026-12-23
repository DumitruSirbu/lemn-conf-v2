import {
  CONSUMED_SIGN_UP_KEPT_HOURS,
  SIGN_UP_LIFETIME_HOURS,
} from "./provisioning-sign-up-store.js";
import type { NewSignUp } from "./provisioning-sign-up-store.js";
import type { StatementTag } from "./preset-statements.js";
import { processRulesBrokenBy } from "./sign-up-row-rules.js";

/**
 * The public side's statements on `organization_signups`, as text. The application's role holds `INSERT` on the
 * columns of `INSERT_COLUMNS` (not `consumed_at`, `organization_id` or `created_at`), `SELECT` on `slug`, `expires_at`
 * and `consumed_at`, and `DELETE`. Every statement here stays inside that: none names an e-mail, a hash, a token hash or
 * an id outside the insert's column list, and none reads a row back but its slug. The table has no organization, no row
 * security and no context.
 *
 * The table's migration does not exist yet, so these column names are the grant's and cannot be compared with one.
 */
export const INSERT_COLUMNS = [
  "id",
  "token_hash",
  "slug",
  "display_name",
  "email",
  "email_normal_form",
  "password_hash",
  "locales",
  "default_locale",
  "consent_version",
  "expires_at",
] as const;

/** The two statements of one hold, sent as one batch in this order. */
export function holdNameStatements<Statement>(
  sql: StatementTag<Statement>,
  signUp: NewSignUp,
): readonly [Statement, Statement] {
  const broken = processRulesBrokenBy(signUp);
  if (broken.length > 0) {
    throw new RangeError(
      `A sign-up row must keep the process's rules before it is held: ${broken.join("; ")}.`,
    );
  }
  return [
    deleteExpiredOfSlugStatement(sql, signUp.slug),
    insertSignUpStatement(sql, signUp),
  ];
}

/** Frees the name an expired, unconsumed row still holds. A live row of the slug is left alone. */
function deleteExpiredOfSlugStatement<Statement>(
  sql: StatementTag<Statement>,
  slug: string,
): Statement {
  return sql`
    delete from organization_signups
    where slug = ${slug}::text and consumed_at is null and expires_at <= now()
  `;
}

/**
 * Stores the row unless a live, unconsumed row holds the slug, and answers how many rows it stored (1 or 0). The
 * partial unique index on the slug is the backstop for two requests that pass the same check together. A store that
 * meets that violation does not read the index's name: it asks `isNameHeld` again, because an id or a token hash that
 * collides would raise the same error.
 */
function insertSignUpStatement<Statement>(
  sql: StatementTag<Statement>,
  signUp: NewSignUp,
): Statement {
  return sql`
    with stored as (
      insert into organization_signups (
        id, token_hash, slug, display_name, email, email_normal_form, password_hash, locales, default_locale,
        consent_version, expires_at
      )
      select ${signUp.id}::text, ${signUp.tokenHash}::text, ${signUp.slug}::text, ${signUp.displayName}::text,
        ${signUp.email}::text, ${signUp.emailNormalForm}::text, ${signUp.passwordHash}::text,
        ${[...signUp.locales]}::text[], ${signUp.defaultLocale}::text, ${signUp.consentVersion}::text,
        now() + (${SIGN_UP_LIFETIME_HOURS}::int * interval '1 hour')
      where not exists (
        select 1 from organization_signups
        where slug = ${signUp.slug}::text and consumed_at is null and expires_at > now()
      )
      returning slug
    )
    select count(*)::int as stored from stored
  `;
}

/** Whether a live, unconsumed row holds the slug. */
export function isNameHeldStatement<Statement>(
  sql: StatementTag<Statement>,
  slug: string,
): Statement {
  return sql`
    select exists (
      select 1 from organization_signups
      where slug = ${slug}::text and consumed_at is null and expires_at > now()
    ) as is_held
  `;
}

/** Deletes what is past its time and answers how many rows it deleted. A live row is never among them. */
export function pruneExpiredSignUpsStatement<Statement>(
  sql: StatementTag<Statement>,
): Statement {
  return sql`
    with removed as (
      delete from organization_signups
      where (consumed_at is null and expires_at <= now())
        or (consumed_at is not null and consumed_at <= now() - (${CONSUMED_SIGN_UP_KEPT_HOURS}::int * interval '1 hour'))
      returning slug
    )
    select count(*)::int as removed from removed
  `;
}
