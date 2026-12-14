import { nanoid } from "nanoid";

import { isMintedId, sequenceNumberOf } from "./dashboard-store-shapes.js";
import type { OrganizationId } from "./organization-directory.js";
import { requireTestRunner } from "./require-test-runner.js";
import { scopedExecutorOver } from "./scoped-executor.js";
import type {
  NeonStatement,
  ScopedExecutor,
  StatementScope,
} from "./scoped-executor.js";
import { openTestDatabase } from "./test-database-url.js";
import { storableDocumentJsonOf } from "./translation-store.js";

export interface AppendedTranslationVersion {
  readonly versionId: string;
  readonly sequenceNumber: number;
}

/** What a test says of the version it plants: the number is the caller's, so no read of the table decides it. */
export interface TranslationVersionToAppend {
  readonly sequenceNumber: number;
  readonly texts: unknown;
  readonly reviews: unknown;
  readonly publishedByAccountId: string;
}

export interface AppendTranslationVersionStatementInput {
  readonly versionId: string;
  readonly sequenceNumber: number;
  readonly textsJson: string;
  readonly reviewsJson: string;
  readonly publishedByAccountId: string;
}

/**
 * The one insert, for the organization the scope names, at the number the caller chose. It reads no table: a `max` over
 * every organization's versions would hand one organization the number another holds (ADR 0197 decision 10).
 */
export function appendTranslationVersionStatement<Statement>(
  scope: StatementScope<Statement>,
  input: AppendTranslationVersionStatementInput,
): Statement {
  return scope.sql`
    insert into translation_versions
      (organization_id, id, sequence_number, texts, reviews, change_count, published_by_account_id)
    values (${scope.organizationId}::bigint, ${input.versionId}::text, ${input.sequenceNumber}::bigint,
      ${input.textsJson}::jsonb, ${input.reviewsJson}::jsonb, 0, ${input.publishedByAccountId}::text)
    returning id, sequence_number::text as sequence_number
  `;
}

/**
 * Appends one published version of `organizationId` to the **test database** and answers it. Versions are append-only,
 * so a test seeds the texts it needs and never assumes an earlier run's.
 *
 * - The caller owns `sequenceNumber`; the table refuses one that is taken or above its bound.
 * - It writes no audit row, so the nightly export's cross-check reports a mismatch, which is what that check is for.
 * - The application role cannot delete: a test that published appends an empty version (`{}`, `{}`) and resets the
 *   draft through `writeDraft`; a test that planted another organization's versions removes them as the owner.
 */
export async function appendTranslationVersionForTests(
  organizationId: OrganizationId,
  version: TranslationVersionToAppend,
): Promise<AppendedTranslationVersion> {
  requireTestRunner({
    functionName: "appendTranslationVersionForTests",
    effect: "appends a published translation version",
  });
  const { sequenceNumber, publishedByAccountId } = version;
  if (!isMintedId(publishedByAccountId)) {
    throw new Error(
      "appendTranslationVersionForTests needs a publisher account id of 21 characters.",
    );
  }
  if (!Number.isSafeInteger(sequenceNumber) || sequenceNumber < 1) {
    throw new Error(
      "appendTranslationVersionForTests needs a sequence number that is a positive whole number.",
    );
  }
  const textsJson = storableDocumentJsonOf(
    version.texts,
    "publish the translations",
  );
  const reviewsJson = storableDocumentJsonOf(
    version.reviews,
    "publish the translations",
  );
  const versionId = nanoid();
  const rows = await testExecutorOf(organizationId).queryOne(
    (scope) =>
      appendTranslationVersionStatement(scope, {
        versionId,
        sequenceNumber,
        textsJson,
        reviewsJson,
        publishedByAccountId,
      }),
    { repeat: "never" },
  );
  const [row] = rows;
  const appendedNumber = sequenceNumberOf(row?.["sequence_number"]);
  if (row?.["id"] !== versionId || appendedNumber === undefined) {
    throw new Error(
      "appendTranslationVersionForTests did not append one version.",
    );
  }
  return { versionId, sequenceNumber: appendedNumber };
}

/** The executor over the guarded test connection, never one the caller hands in: it reaches no other database. */
function testExecutorOf(
  organizationId: OrganizationId,
): ScopedExecutor<NeonStatement> {
  return scopedExecutorOver(organizationId, openTestDatabase());
}
