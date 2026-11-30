import { nanoid } from "nanoid";

import { isMintedId, sequenceNumberOf } from "./dashboard-store-shapes.js";
import { requireTestRunner } from "./require-test-runner.js";
import { openTestDatabase } from "./test-database-url.js";
import { storableDocumentJsonOf } from "./translation-store.js";

export interface AppendedTranslationVersion {
  readonly versionId: string;
  readonly sequenceNumber: number;
}

/**
 * Appends one published translation version to the **test database** and answers it, so a live suite, an e2e run or a
 * manual smoke check that needs texts live seeds its own: versions are append-only, so a test must not assume the texts an
 * earlier run left. It always appends, at the next sequence number. It writes **no audit row**, so the cross-check of the
 * nightly export reports it as a mismatch (M14 A2-9), which is what the check is for.
 *
 * **Tests never delete a version**: the application role has no `DELETE` and none is added. A test that published restores
 * the files by appending an **empty** version (`{}`, `{}`) and resets the draft through the store's own `writeDraft`;
 * version 1 is never touched. The connection is never accepted and the publisher is a shape-checked account id, so nothing
 * here reaches another database or row.
 *
 * One statement, never repeated: two callers racing for one number meet its uniqueness and one fails, so seed serially.
 */
export async function appendTranslationVersionForTests(
  texts: unknown,
  reviews: unknown,
  publishedByAccountId: string,
): Promise<AppendedTranslationVersion> {
  requireTestRunner({
    functionName: "appendTranslationVersionForTests",
    effect: "appends a published translation version",
  });
  if (!isMintedId(publishedByAccountId)) {
    throw new Error(
      "appendTranslationVersionForTests needs a publisher account id of 21 characters.",
    );
  }
  const textsJson = storableDocumentJsonOf(texts, "publish the translations");
  const reviewsJson = storableDocumentJsonOf(
    reviews,
    "publish the translations",
  );
  const versionId = nanoid();
  const sql = openTestDatabase();
  const rows = (await sql`
    insert into translation_versions (id, sequence_number, texts, reviews, change_count, published_by_account_id)
    select ${versionId}::text, coalesce(max(sequence_number), 0) + 1, ${textsJson}::jsonb, ${reviewsJson}::jsonb, 0,
      ${publishedByAccountId}::text
    from translation_versions
    returning id, sequence_number::text as sequence_number
  `) as { id?: unknown; sequence_number?: unknown }[];
  const [row] = rows;
  const sequenceNumber = sequenceNumberOf(row?.sequence_number);
  if (row?.id !== versionId || sequenceNumber === undefined) {
    throw new Error(
      "appendTranslationVersionForTests did not append one version.",
    );
  }
  return { versionId, sequenceNumber };
}
