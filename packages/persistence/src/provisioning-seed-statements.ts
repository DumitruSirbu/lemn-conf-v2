import { requireAccountIdShape } from "./account-id-shape.js";
import {
  requireVersionIdShape,
  templatePriceBookVersion,
} from "./provisioning-template-price-book.js";
import type { StatementScope } from "./scoped-executor.js";

/**
 * The rows every organization has from its first moment, as insert-only statements: the
 * rows a migration seeded for the first shop, with the migrations' own literals, and the template price book's
 * version 1 with the draft already pointed at it. Each is built from the scope of the organization being created, so it
 * writes that organization's id and no other.
 *
 * Insert only. The role these run as holds `INSERT` on these tables and nothing else, so none of them reads a table,
 * selects what it just wrote, or names a conflict: a conflict must fail the batch, because a skipped insert would leave
 * a partly made organization. Every value that varies is bound; what stays in the text is a migration's own literal.
 */

/** `0009:52`. */
export function seedCspReportCursorStatement<Statement>(
  scope: StatementScope<Statement>,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    insert into csp_report_cursor (organization_id, singleton, last_number)
    values (${organizationId}::bigint, true, 0)
  `;
}

/** `0025:76`. */
export function seedCatalogueAvailabilityHeadStatement<Statement>(
  scope: StatementScope<Statement>,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    insert into catalogue_availability_head (organization_id, singleton, revision)
    values (${organizationId}::bigint, true, 0)
  `;
}

/** `0029:68`. */
export function seedKitchenDefaultsStatement<Statement>(
  scope: StatementScope<Statement>,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    insert into kitchen_defaults (organization_id, singleton, revision, defaults)
    values (${organizationId}::bigint, true, 0, '{}')
  `;
}

/** `0034:76`: the first version, which has no publisher. */
export function seedTranslationVersionOneStatement<Statement>(
  scope: StatementScope<Statement>,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    insert into translation_versions (organization_id, id, sequence_number, texts, reviews, change_count)
    values (${organizationId}::bigint, 'translationVersion001', 1, '{}', '{}', 0)
  `;
}

/** `0035:56`. */
export function seedTranslationDraftStatement<Statement>(
  scope: StatementScope<Statement>,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    insert into translation_draft (organization_id, singleton, revision, changes)
    values (${organizationId}::bigint, true, 0, '{}')
  `;
}

export interface PriceBookVersionOneInput {
  /** The new row's id: the 21 characters every version is given. It is also stamped into the book. */
  readonly versionId: string;
  /** The organization's administrator, made earlier in the same batch. */
  readonly publishedByAccountId: string;
}

/**
 * Version 1 of the price book: the platform template, stamped with the row's own id. The owner-run seed
 * (`seedPriceBookStatement`) updates the draft and reads the table, so this role cannot run it; this one only inserts.
 */
export function seedPriceBookVersionOneStatement<Statement>(
  scope: StatementScope<Statement>,
  input: PriceBookVersionOneInput,
): Statement {
  const { organizationId } = scope;
  requireAccountIdShape(
    input.publishedByAccountId,
    "seed the first price book version",
  );
  const { versionId, label, note, bookJson } = templatePriceBookVersion(
    input.versionId,
  );
  return scope.sql`
    insert into price_book_versions (
      organization_id, id, sequence_number, label, note, book, change_summary, change_count, published_by_account_id
    )
    values (
      ${organizationId}::bigint, ${versionId}::text, 1, ${label}::text, ${note}::text, ${bookJson}::jsonb, '[]'::jsonb, 0,
      ${input.publishedByAccountId}::text
    )
  `;
}

/** `0024:62`, with `base_version_id` already set: the draft starts from version 1 and nothing is edited. */
export function seedPriceBookDraftStatement<Statement>(
  scope: StatementScope<Statement>,
  input: { readonly versionId: string },
): Statement {
  const { organizationId } = scope;
  const { versionId } = input;
  requireVersionIdShape(versionId);
  return scope.sql`
    insert into price_book_draft (organization_id, singleton, revision, changes, base_version_id)
    values (${organizationId}::bigint, true, 0, '[]', ${versionId}::text)
  `;
}
