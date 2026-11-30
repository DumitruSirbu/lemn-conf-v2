import type {
  StaffActingSession,
  TranslationStore,
} from "@lemnaria/persistence";

import type { CreatedRow } from "@/translations/created-row-keys";

import { draftChangedAudit } from "./translation-audit";
import { keyCatalogueOf, type KeyCatalogue } from "./translation-deployed";
import {
  planDraftChange,
  type DraftCommand,
  type DraftPlanRefusal,
} from "./translation-draft-plan";
import {
  isSameSnapshot,
  rowStatusInputOf,
  snapshotOf,
  type KeySnapshot,
} from "./translation-key-state";
import {
  readSnapshot,
  type SnapshotStore,
  type TranslationSnapshot,
} from "./translation-snapshot";
import { draftDocumentOf } from "./translation-state";

// **The draft service** (M14 W4 item 1; ADR 0188 D2, R1 to R3, security read S9): one change to one language of one key,
// written into the singleton draft by compare-and-set.
//
// The unit of conflict is the key, across both languages and its reference. A save carries the state of the key it
// expected (`expected`); the service reads the draft and refuses the save when the key is no longer in that state. A
// refused compare-and-set (another key changed the draft in between) is retried **once**: the draft is read again, the
// key's state is checked again, and the change is **planned again from the fresh draft**, so the review reference is
// computed from what is there now and never from what was there when the person looked.

export type DraftServiceStore = SnapshotStore &
  Pick<TranslationStore, "writeDraft">;

export interface DraftServiceDependencies {
  readonly store: DraftServiceStore;
  readonly now: () => Date;
  /** The created rows of the active price book: the only Catalog rows a text may be written for (M14 W6). Throws when
   *  the book cannot be read, so a store that is down is never mistaken for a row that is gone. */
  readonly createdRows: () => Promise<readonly CreatedRow[]>;
}

export interface DraftSaveRequest {
  readonly command: DraftCommand;
  readonly expected: KeySnapshot;
  /** The account that acts: recorded as `by` on the change. */
  readonly accountId: string;
  readonly session: StaffActingSession;
}

export type DraftSaveResult =
  | { readonly kind: "saved"; readonly draftRevision: string }
  | { readonly kind: "unchanged"; readonly draftRevision: string }
  | { readonly kind: "refused"; readonly code: DraftPlanRefusal }
  | { readonly kind: "changed-meanwhile" };

/** The first read and the one retry the compare-and-set allows (ADR 0188 D2). */
const ATTEMPTS = 2;

export async function saveDraftChange(
  dependencies: DraftServiceDependencies,
  request: DraftSaveRequest,
): Promise<DraftSaveResult> {
  const catalogue = keyCatalogueOf(await dependencies.createdRows());
  // Before the key's state is compared: a row the active book no longer holds is not a row whose state moved.
  if (!catalogue.isEditableKey(request.command.key)) {
    return { kind: "refused", code: "unknown-key" };
  }
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    const outcome = await attemptSave(dependencies, catalogue, request);
    if (outcome !== "retry") return outcome;
  }
  return { kind: "changed-meanwhile" };
}

async function attemptSave(
  { store, now }: DraftServiceDependencies,
  catalogue: KeyCatalogue,
  request: DraftSaveRequest,
): Promise<DraftSaveResult | "retry"> {
  const snapshot = await readSnapshot(store);
  if (!isKeyAsExpected(snapshot, catalogue, request)) {
    return { kind: "changed-meanwhile" };
  }
  const plan = planDraftChange(
    {
      published: snapshot.published,
      draft: snapshot.draft,
      authorship: { by: request.accountId, at: now().toISOString() },
      catalogue,
    },
    request.command,
  );
  if (plan.kind === "refused") return plan;
  const document = draftDocumentOf(plan.draft);
  if (isSameDocument(document, draftDocumentOf(snapshot.draft))) {
    return { kind: "unchanged", draftRevision: snapshot.draftRevision };
  }
  const written = await store.writeDraft({
    expectedDraftRevision: snapshot.draftRevision,
    changes: document,
    audit: draftChangedAudit(request.session, {
      locale: request.command.locale,
      kind: request.command.kind,
      key: request.command.key,
    }),
  });
  return written.kind === "ok"
    ? { kind: "saved", draftRevision: written.draftRevision }
    : "retry";
}

function isKeyAsExpected(
  snapshot: TranslationSnapshot,
  catalogue: KeyCatalogue,
  { command, expected }: DraftSaveRequest,
): boolean {
  const current = snapshotOf(
    rowStatusInputOf(
      command.key,
      snapshot.published,
      snapshot.draft,
      catalogue,
    ),
  );
  return isSameSnapshot(current, expected);
}

function isSameDocument(
  first: Record<string, unknown>,
  second: Record<string, unknown>,
): boolean {
  return JSON.stringify(first) === JSON.stringify(second);
}
