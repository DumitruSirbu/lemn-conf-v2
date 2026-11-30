import {
  TranslationStoreError,
  type StaffActingSession,
  type TranslationStore,
} from "@lemnaria/persistence";

import { countPublishableChanges } from "@/translations/text-status";

import { publishedAudit, restoredAudit } from "./translation-audit";
import { changesTurning } from "./translation-restore-plan";
import type { KeyCatalogue } from "./translation-deployed";
import {
  readSnapshot,
  snapshotWithin,
  type SnapshotStore,
} from "./translation-snapshot";
import {
  documentsAfterPublish,
  draftChangesOf,
  draftDocumentOf,
  isDraftEmpty,
} from "./translation-state";

// **Publish and restore** (ADR 0188 R4, R5).
//
// „Publică" stores the draft laid over the newest version as the next version, **complete** (never the delta), empties the
// draft and writes the audit row, in one transaction (the store's). It names the draft revision the dialog showed and the
// newest version it read, and changes nothing when either has moved. An empty draft is refused. It does not
// re-admit anything: a text whose base changed since the save is published as written, is stale against the deploy, and
// renders the file text (R5).
//
// „Restaurează în modificări" puts the changes that turn the newest version into version *n* into the draft, and never
// publishes. A draft that holds pending changes is replaced only when the request names how many it will drop.

export type PublishServiceStore = SnapshotStore &
  Pick<TranslationStore, "publish">;

export type RestoreServiceStore = SnapshotStore &
  Pick<TranslationStore, "readVersion" | "restoreToDraft">;

export interface PublishRequest {
  readonly expectedDraftRevision: string;
  /** The newest version the dialog was showing: a publish over a newer one would lay the draft on text nobody saw. */
  readonly expectedNewestSequenceNumber: number;
  readonly accountId: string;
  readonly session: StaffActingSession;
}

export type PublishResult =
  | {
      readonly kind: "published";
      readonly versionId: string;
      readonly sequenceNumber: number;
      readonly changeCount: number;
    }
  | { readonly kind: "changed-meanwhile" }
  | { readonly kind: "nothing-to-publish" }
  | { readonly kind: "too-large" };

export async function publishDraft(
  store: PublishServiceStore,
  request: PublishRequest,
): Promise<PublishResult> {
  const snapshot = await readSnapshot(store);
  const isShown =
    snapshot.draftRevision === request.expectedDraftRevision &&
    snapshot.newest.sequenceNumber === request.expectedNewestSequenceNumber;
  if (!isShown) return { kind: "changed-meanwhile" };
  if (isDraftEmpty(snapshot.draft)) return { kind: "nothing-to-publish" };
  const changeCount = countPublishableChanges(draftChangesOf(snapshot.draft));
  const documents = documentsAfterPublish(snapshot.published, snapshot.draft);
  try {
    const result = await store.publish({
      expectedDraftRevision: snapshot.draftRevision,
      expectedSequenceNumber: snapshot.newest.sequenceNumber,
      texts: documents.texts,
      reviews: documents.reviews,
      changeCount,
      audit: publishedAudit(request.session, {
        sequenceNumber: snapshot.newest.sequenceNumber + 1,
        changeCount,
      }),
    });
    if (result.kind !== "ok") return { kind: "changed-meanwhile" };
    return {
      kind: "published",
      versionId: result.versionId,
      sequenceNumber: result.sequenceNumber,
      changeCount,
    };
  } catch (failure) {
    if (isTooLarge(failure)) return { kind: "too-large" };
    throw failure;
  }
}

export interface RestoreRequest {
  readonly versionId: string;
  readonly expectedDraftRevision: string;
  readonly expectedNewestSequenceNumber: number;
  /** How many pending changes the person was told will be dropped; required exactly when the draft holds any. */
  readonly confirmDropped: number | undefined;
  /** The keys this request may judge: a pending change to any other is neither counted nor replaced. */
  readonly catalogue: KeyCatalogue;
  readonly accountId: string;
  readonly session: StaffActingSession;
  readonly at: Date;
}

export type RestoreResult =
  | {
      readonly kind: "restored";
      readonly draftRevision: string;
      readonly fromSequenceNumber: number;
    }
  | { readonly kind: "changed-meanwhile" }
  | { readonly kind: "version-not-found" }
  | { readonly kind: "confirm-required"; readonly pendingCount: number }
  | { readonly kind: "too-large" };

export async function restoreVersionToDraft(
  store: RestoreServiceStore,
  request: RestoreRequest,
): Promise<RestoreResult> {
  const target = await store.readVersion(request.versionId);
  if (target.kind !== "found") return { kind: "version-not-found" };
  const snapshot = snapshotWithin(await readSnapshot(store), request.catalogue);
  const isShown =
    snapshot.draftRevision === request.expectedDraftRevision &&
    snapshot.newest.sequenceNumber === request.expectedNewestSequenceNumber;
  if (!isShown) return { kind: "changed-meanwhile" };
  const pendingCount = countPublishableChanges(draftChangesOf(snapshot.draft));
  if (!isDropConfirmed(pendingCount, request.confirmDropped)) {
    return { kind: "confirm-required", pendingCount };
  }
  const restored = changesTurning({
    newest: snapshot.published,
    target: target.version,
    catalogue: request.catalogue,
    authorship: { by: request.accountId, at: request.at.toISOString() },
  });
  try {
    const result = await store.restoreToDraft({
      expectedDraftRevision: snapshot.draftRevision,
      expectedNewestSequenceNumber: snapshot.newest.sequenceNumber,
      changes: draftDocumentOf(restored),
      audit: restoredAudit(request.session, {
        fromSequenceNumber: target.version.sequenceNumber,
      }),
    });
    if (result.kind !== "ok") return { kind: "changed-meanwhile" };
    return {
      kind: "restored",
      draftRevision: result.draftRevision,
      fromSequenceNumber: target.version.sequenceNumber,
    };
  } catch (failure) {
    if (isTooLarge(failure)) return { kind: "too-large" };
    throw failure;
  }
}

/** The person names how many pending changes they will drop, exactly when there are any. */
function isDropConfirmed(
  pendingCount: number,
  confirmDropped: number | undefined,
): boolean {
  if (pendingCount === 0) {
    return confirmDropped === undefined || confirmDropped === 0;
  }
  return confirmDropped === pendingCount;
}

function isTooLarge(failure: unknown): boolean {
  return (
    failure instanceof TranslationStoreError && failure.failure === "too-large"
  );
}
