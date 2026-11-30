import {
  TranslationStoreError,
  type NewestTranslationVersion,
  type TranslationStore,
} from "@lemnaria/persistence";

import {
  draftStateOf,
  publishedStateOf,
  type DraftState,
  type PublishedState,
} from "./translation-state";

/** What the services read: the newest version's documents, and the draft. */
export type SnapshotStore = Pick<
  TranslationStore,
  "readNewestVersionId" | "readTexts" | "readReviews" | "readDraft"
>;

/** The newest version and the draft, each as the store answered. The draft is read last, so its revision is the freshest. */
export interface TranslationSnapshot {
  readonly newest: NewestTranslationVersion;
  readonly published: PublishedState;
  readonly draftRevision: string;
  readonly draft: DraftState;
}

export async function readSnapshot(
  store: SnapshotStore,
): Promise<TranslationSnapshot> {
  const newest = await store.readNewestVersionId();
  const [texts, reviews] = await Promise.all([
    store.readTexts(newest.versionId),
    store.readReviews(newest.versionId),
  ]);
  if (texts.kind !== "found")
    throw unexpectedAnswer("read the texts of a translation version");
  if (reviews.kind !== "found")
    throw unexpectedAnswer("read the reviews of a translation version");
  const draft = await store.readDraft();
  return {
    newest,
    published: publishedStateOf(texts.texts, reviews.reviews),
    draftRevision: draft.draftRevision,
    draft: draftStateOf(draft.changes),
  };
}

/** A version the store named a moment ago and cannot find is the store's defect, never the request's. */
function unexpectedAnswer(
  operation: ConstructorParameters<typeof TranslationStoreError>[0],
): TranslationStoreError {
  return new TranslationStoreError(operation, "unexpected-answer");
}
