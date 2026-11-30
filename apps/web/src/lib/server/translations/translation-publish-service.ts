import {
  TranslationStoreError,
  type StaffActingSession,
  type TranslationStore,
} from "@lemnaria/persistence";

import { routing, type AppLocale } from "@/i18n/routing";
import type {
  DraftReviewChange,
  DraftTextChange,
  Authorship,
} from "@/translations/text-status";
import { countPublishableChanges } from "@/translations/text-status";

import { publishedAudit, restoredAudit } from "./translation-audit";
import { readSnapshot, type SnapshotStore } from "./translation-snapshot";
import {
  documentsAfterPublish,
  draftChangesOf,
  draftDocumentOf,
  isDraftEmpty,
  publishedStateOf,
  referencesEqual,
  type DraftState,
  type PublishedState,
} from "./translation-state";

// **Publish and restore** (M14 W4 item 2; ADR 0188 R4, R5, security read S1 and S2).
//
// „Publică" stores the draft laid over the newest version as the next version, **complete** (never the delta), empties the
// draft and writes the audit row, in one transaction (the store's). It names the draft revision the dialog showed and the
// newest version it read, and changes nothing when either has moved (S1). An empty draft is refused (S2). It does not
// re-admit anything: a text whose base changed since the save is published as written, is stale against the deploy, and
// renders the file text (R5).
//
// „Restaurează în modificări" puts the changes that turn the newest version into version *n* into the draft, and never
// publishes. A draft that holds pending changes is replaced only when the request names how many it will drop.

const LOCALES: readonly AppLocale[] = routing.locales;

export type PublishServiceStore = SnapshotStore &
  Pick<TranslationStore, "publish">;

export type RestoreServiceStore = SnapshotStore &
  Pick<TranslationStore, "readVersion" | "restoreToDraft">;

export interface PublishRequest {
  readonly expectedDraftRevision: string;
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
  if (snapshot.draftRevision !== request.expectedDraftRevision) {
    return { kind: "changed-meanwhile" };
  }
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
  const snapshot = await readSnapshot(store);
  const isShown =
    snapshot.draftRevision === request.expectedDraftRevision &&
    snapshot.newest.sequenceNumber === request.expectedNewestSequenceNumber;
  if (!isShown) return { kind: "changed-meanwhile" };
  const pendingCount = countPublishableChanges(draftChangesOf(snapshot.draft));
  if (!isDropConfirmed(snapshot.draft, pendingCount, request.confirmDropped)) {
    return { kind: "confirm-required", pendingCount };
  }
  const restored = changesTurning(snapshot.published, target.version, {
    by: request.accountId,
    at: request.at.toISOString(),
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

function isDropConfirmed(
  draft: DraftState,
  pendingCount: number,
  confirmDropped: number | undefined,
): boolean {
  if (isDraftEmpty(draft)) {
    return confirmDropped === undefined || confirmDropped === 0;
  }
  return confirmDropped === pendingCount;
}

/**
 * The draft that turns the newest version into `target`: a `set` where the target has an entry the newest lacks or holds
 * differently, a `reset` where the newest has one and the target none, and the same for the references (a `clear` for one
 * the target lacks). For version 1, the empty document, these are exactly `changesRestoringTheFiles` (§4 rule 11).
 */
function changesTurning(
  newest: PublishedState,
  target: { readonly texts: unknown; readonly reviews: unknown },
  authorship: Authorship,
): DraftState {
  const wanted = publishedStateOf(target.texts, target.reviews);
  const texts = Object.fromEntries(
    LOCALES.map((locale) => [
      locale,
      textChangesTurning(
        newest.texts[locale],
        wanted.texts[locale],
        authorship,
      ),
    ]),
  ) as Record<AppLocale, ReadonlyMap<string, DraftTextChange>>;
  return {
    texts,
    reviews: reviewChangesTurning(newest.reviews, wanted.reviews, authorship),
  };
}

function textChangesTurning(
  newest: PublishedState["texts"][AppLocale],
  wanted: PublishedState["texts"][AppLocale],
  authorship: Authorship,
): ReadonlyMap<string, DraftTextChange> {
  const changes = new Map<string, DraftTextChange>();
  for (const [key, entry] of wanted) {
    const held = newest.get(key);
    const isHeld =
      held !== undefined &&
      held.text === entry.text &&
      held.base === entry.base;
    if (!isHeld) {
      changes.set(key, {
        kind: "set",
        text: entry.text,
        base: entry.base,
        ...authorship,
      });
    }
  }
  for (const key of newest.keys()) {
    if (!wanted.has(key)) changes.set(key, { kind: "reset", ...authorship });
  }
  return changes;
}

function reviewChangesTurning(
  newest: PublishedState["reviews"],
  wanted: PublishedState["reviews"],
  authorship: Authorship,
): ReadonlyMap<string, DraftReviewChange> {
  const changes = new Map<string, DraftReviewChange>();
  for (const [key, reference] of wanted) {
    if (!referencesEqual(newest.get(key) ?? null, reference)) {
      changes.set(key, { ro: reference.ro, ru: reference.ru, ...authorship });
    }
  }
  for (const key of newest.keys()) {
    if (!wanted.has(key)) changes.set(key, { kind: "clear", ...authorship });
  }
  return changes;
}

function isTooLarge(failure: unknown): boolean {
  return (
    failure instanceof TranslationStoreError && failure.failure === "too-large"
  );
}
