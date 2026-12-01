import {
  TranslationStoreError,
  type NewestTranslationVersion,
  type TranslationStore,
} from "@lemnaria/persistence";

import type { KeyCatalogue } from "./translation-deployed";
import {
  draftOfKeys,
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

/**
 * The snapshot as the panel judges it: the draft's changes to keys the catalogue no longer holds are left out of every
 * count, list and replacement, so a key a deploy removed, or a created row no longer active, is never listed or counted.
 */
export function snapshotWithin(
  snapshot: TranslationSnapshot,
  catalogue: KeyCatalogue,
): TranslationSnapshot {
  return {
    ...snapshot,
    draft: draftOfKeys(snapshot.draft, (key) => catalogue.isEditableKey(key)),
  };
}

/**
 * The newest version and the draft, read newest first. A publish between the two reads leaves a draft that starts from a
 * version newer than the one just read, which is a torn pair: it is read again once, and a pair that is still torn is the
 * store's defect, not the request's.
 */
export async function readSnapshot(
  store: SnapshotStore,
): Promise<TranslationSnapshot> {
  const first = await readOnce(store);
  if (!first.isTorn) return first.snapshot;
  const second = await readOnce(store);
  if (second.isTorn) {
    throw unexpectedAnswer("read the translation draft");
  }
  return second.snapshot;
}

async function readOnce(store: SnapshotStore): Promise<{
  readonly snapshot: TranslationSnapshot;
  readonly isTorn: boolean;
}> {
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
  const startsFrom = draft.baseSequenceNumber;
  return {
    isTorn: startsFrom !== undefined && startsFrom > newest.sequenceNumber,
    snapshot: {
      newest,
      published: publishedStateOf(texts.texts, reviews.reviews),
      draftRevision: draft.draftRevision,
      draft: draftStateOf(draft.changes),
    },
  };
}

/** A version the store named a moment ago and cannot find is the store's defect, never the request's. */
function unexpectedAnswer(
  operation: ConstructorParameters<typeof TranslationStoreError>[0],
): TranslationStoreError {
  return new TranslationStoreError(operation, "unexpected-answer");
}
