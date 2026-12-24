import { nanoid } from "nanoid";

import {
  isJsonObject,
  isMintedId,
  sequenceNumberOf,
  stampedWithVersion,
} from "./dashboard-store-shapes.js";
import type { OrganizationId } from "./organization-directory.js";
import { requireTestRunner } from "./require-test-runner.js";
import { scopedExecutorOver } from "./scoped-executor.js";
import type {
  NeonStatement,
  ScopedExecutor,
  StatementScope,
} from "./scoped-executor.js";
import { openTestDatabase } from "./test-database-url.js";

export interface AppendedPriceVersion {
  readonly versionId: string;
  readonly sequenceNumber: number;
}

const TEST_VERSION_LABEL = "Test version";

export interface AppendPriceVersionStatementInput {
  readonly versionId: string;
  readonly bookJson: string;
  readonly publishedByAccountId: string;
}

/**
 * The one insert, for the organization the scope names. The next sequence number is that organization's own newest plus
 * one: `0049` made the key `(organization_id, sequence_number)`, so two organizations may both hold 1 and a number
 * another organization holds is not this one's to skip.
 */
export function appendPriceVersionStatement<Statement>(
  scope: StatementScope<Statement>,
  input: AppendPriceVersionStatementInput,
): Statement {
  return scope.sql`
    insert into price_book_versions (
      organization_id, id, sequence_number, label, note, book, change_summary, change_count, published_by_account_id
    )
    select ${scope.organizationId}::bigint, ${input.versionId}::text, coalesce(max(sequence_number), 0) + 1,
      ${TEST_VERSION_LABEL}::text, ''::text, ${input.bookJson}::jsonb, '[]'::jsonb, 0,
      ${input.publishedByAccountId}::text
    from price_book_versions
    where organization_id = ${scope.organizationId}::bigint
    returning id, sequence_number::text as sequence_number
  `;
}

/**
 * Appends one published version of `organizationId` to the **test database** and answers it, so a live suite or an
 * e2e run that needs an active book seeds its own: versions are append-only, so a test must not assume the book an
 * earlier run left. It always appends, at the next sequence number, where the owner-run seed refuses once any version
 * exists. The connection is never accepted and the publisher is a shape-checked account id, so nothing here reaches
 * another database or row. The book is stored with its `version` set to the new version's id.
 *
 * One statement, never repeated: two callers racing for one number meet its uniqueness and one fails, so seed serially.
 */
export async function appendPriceVersionForTests(
  organizationId: OrganizationId,
  book: unknown,
  publishedByAccountId: string,
): Promise<AppendedPriceVersion> {
  requireTestRunner({
    functionName: "appendPriceVersionForTests",
    effect: "appends a published price book version",
  });
  if (!isJsonObject(book) || !isMintedId(publishedByAccountId)) {
    throw new Error(
      "appendPriceVersionForTests needs a book that is an object and a publisher account id of 21 characters.",
    );
  }
  const versionId = nanoid();
  const rows = await testExecutorOf(organizationId).queryOne(
    (scope) =>
      appendPriceVersionStatement(scope, {
        versionId,
        bookJson: JSON.stringify(stampedWithVersion(versionId, book)),
        publishedByAccountId,
      }),
    { repeat: "never" },
  );
  const [row] = rows;
  const sequenceNumber = sequenceNumberOf(row?.["sequence_number"]);
  if (row?.["id"] !== versionId || sequenceNumber === undefined) {
    throw new Error("appendPriceVersionForTests did not append one version.");
  }
  return { versionId, sequenceNumber };
}

/** The executor over the guarded test connection, never one the caller hands in: it reaches no other database. */
function testExecutorOf(
  organizationId: OrganizationId,
): ScopedExecutor<NeonStatement> {
  return scopedExecutorOver(organizationId, openTestDatabase());
}
