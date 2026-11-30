import {
  isRevisionShape,
  isStorableJsonText,
} from "./dashboard-store-shapes.js";
import { CHANGED_MEANWHILE, VERSION_NOT_FOUND } from "./m10-ports.js";
import type { ChangedMeanwhile, VersionNotFound } from "./m10-ports.js";
import { isPreparedStaffAuditRecord } from "./staff-audit-store.js";
import type { PreparedStaffAuditRecord } from "./staff-audit-store.js";

export { CHANGED_MEANWHILE, VERSION_NOT_FOUND };
export type { ChangedMeanwhile, VersionNotFound };

// The port of M14's translation store (plan `docs/milestones/M14-translations-management.md` section 8, W2; ADR 0188 D2, R4,
// R5 and the security read: S1, S9, N4). The store keeps and returns `jsonb` documents and knows no ICU and no status: the
// pure rules are the web app's.
//
// A revision is an opaque string, compared only for equality. Every write names what its caller was shown (the draft
// revision, and for a publish or a restore the newest sequence number) and changes nothing when either has moved (S1). Every
// write takes the audit row of a live administrator session and commits it in the same statement as the change, taking the
// actor from the session in SQL (S9): a refused write leaves no audit row.

/**
 * The seeded first version (`0034`): the empty overlay, "the files of the running deploy". The migration's literal is this
 * constant, and a text test compares the two.
 */
export const TRANSLATION_VERSION_ONE_ID = "translationVersion001";

/**
 * The largest `sequence_number` the table holds (`0034`, security note N4). It is also what a `number` reads back exactly,
 * so no stored version can be a sequence the store cannot name.
 */
export const MAX_TRANSLATION_SEQUENCE_NUMBER = 1_000_000;

/** How many versions the versions dialog lists on a page. */
export const TRANSLATION_VERSION_PAGE_SIZE = 20;

/**
 * The most compact JSON the application sends for `texts`, `reviews` or a draft's `changes`: 2 MiB (the plan's section 3).
 * The tables check 4 MiB of `jsonb` text (`0034`, `0035`), `0023`'s ceiling and reason.
 */
export const MAX_TRANSLATION_DOCUMENT_BYTES = 2_097_152;

/** The most a version's `change_count` holds: the widest `integer`. */
const MAX_CHANGE_COUNT = 2_147_483_647;

/** The three audit actions the store accepts; the domain learns them in W4, so the store keeps its own closed list. */
export const TRANSLATION_AUDIT_ACTIONS = Object.freeze({
  draftChanged: "translation-draft-changed",
  published: "translation-published",
  restoredToDraft: "translation-restored-to-draft",
} as const);

/** The columns each read selects, which the statements and the fake both state: the customer path reads no `reviews`. */
export const NEWEST_VERSION_COLUMNS = Object.freeze([
  "id",
  "sequence_number",
] as const);
export const TEXTS_COLUMNS = Object.freeze(["texts"] as const);
export const REVIEWS_COLUMNS = Object.freeze(["reviews"] as const);

export type TranslationStoreOperation =
  | "read the newest translation version"
  | "read the texts of a translation version"
  | "read the reviews of a translation version"
  | "list the translation versions"
  | "read a translation version"
  | "read the translation draft"
  | "write the translation draft"
  | "publish the translations"
  | "restore a translation version to the draft";

/**
 * Why a call failed, in the few kinds a route acts on:
 * - `unavailable`: a table is missing or the application role lacks a grant;
 * - `not-recorded`: no live administrator session stood behind a write, so nothing was written;
 * - `invalid-request`: code refused the request before any statement;
 * - `too-large`: a document is over 2 MiB of compact JSON, refused before any statement;
 * - `unexpected-answer`: the database answered with something this port does not read;
 * - `database`: any other refusal or failure.
 */
export type TranslationStoreFailure =
  | "unavailable"
  | "not-recorded"
  | "invalid-request"
  | "too-large"
  | "unexpected-answer"
  | "database";

/** Its message is fixed text and holds no value: no id, key, text or driver text. */
export class TranslationStoreError extends Error {
  readonly operation: TranslationStoreOperation;
  readonly failure: TranslationStoreFailure;

  constructor(
    operation: TranslationStoreOperation,
    failure: TranslationStoreFailure,
    options?: ErrorOptions,
  ) {
    super(
      `The translation store could not ${operation}: ${failure}.`,
      options?.cause === undefined ? undefined : { cause: options.cause },
    );
    this.name = "TranslationStoreError";
    this.operation = operation;
    this.failure = failure;
  }
}

/** The version the loader reads first: its id and number, and nothing else of the row. */
export interface NewestTranslationVersion {
  readonly versionId: string;
  readonly sequenceNumber: number;
}

export type ReadTranslationTextsResult =
  | { readonly kind: "found"; readonly texts: unknown }
  | VersionNotFound;

export type ReadTranslationReviewsResult =
  | { readonly kind: "found"; readonly reviews: unknown }
  | VersionNotFound;

/** A version as the versions dialog lists it. `publishedByAccountId` is absent for the seeded version 1 alone. */
export interface TranslationVersionSummary {
  readonly versionId: string;
  readonly sequenceNumber: number;
  readonly publishedAt: Date;
  readonly publishedByAccountId?: string;
  readonly changeCount: number;
  /** Derived, never stored: the newest row is live. */
  readonly isNewest: boolean;
}

/** A version with its complete documents, which a restore reads. */
export interface StoredTranslationVersion extends TranslationVersionSummary {
  readonly texts: unknown;
  readonly reviews: unknown;
}

export interface TranslationVersionPageRequest {
  /** From 1. */
  readonly page: number;
}

export interface TranslationVersionPage {
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  /** Newest first. */
  readonly versions: readonly TranslationVersionSummary[];
}

export type ReadTranslationVersionResult =
  | { readonly kind: "found"; readonly version: StoredTranslationVersion }
  | VersionNotFound;

/** The pending changes. `changes` is the stored object, which the web app's rules parse. */
export interface TranslationDraft {
  readonly draftRevision: string;
  readonly changes: unknown;
  /** The version the draft last started from: absent until a publish or a restore has set it. */
  readonly baseSequenceNumber?: number;
}

/** The audit row a write commits: prepared by `prepareStaffAuditRecord`, so it carries the session the actor is read from. */
export type TranslationAuditRecord = PreparedStaffAuditRecord;

export interface WriteTranslationDraftRequest {
  readonly expectedDraftRevision: string;
  readonly changes: unknown;
  readonly audit: TranslationAuditRecord;
}

export type WriteTranslationDraftResult =
  | { readonly kind: "ok"; readonly draftRevision: string }
  | ChangedMeanwhile;

export interface PublishTranslationsRequest {
  /** The draft revision the dialog showed (S1): a publish never publishes edits it did not show. */
  readonly expectedDraftRevision: string;
  /** The newest sequence number the caller read; the new version is the next one. */
  readonly expectedSequenceNumber: number;
  /** The complete documents of the new version. */
  readonly texts: unknown;
  readonly reviews: unknown;
  /** The draft's change count, which the caller computed; stored with the version. */
  readonly changeCount: number;
  readonly audit: TranslationAuditRecord;
}

export type PublishTranslationsResult =
  | {
      readonly kind: "ok";
      readonly versionId: string;
      readonly sequenceNumber: number;
    }
  | ChangedMeanwhile;

export interface RestoreTranslationsRequest {
  readonly expectedDraftRevision: string;
  /** The newest sequence number the caller showed (S1): a restore never lands over a version it did not show. */
  readonly expectedNewestSequenceNumber: number;
  /** The draft's new changes: the ones that turn the newest version into the restored one. */
  readonly changes: unknown;
  readonly audit: TranslationAuditRecord;
}

export type RestoreTranslationsResult =
  | { readonly kind: "ok"; readonly draftRevision: string }
  | ChangedMeanwhile;

export interface TranslationStore {
  /** Selects `id` and `sequence_number` alone (A2-5). */
  readNewestVersionId(): Promise<NewestTranslationVersion>;
  /** Selects `texts` alone: the customer path never reads `reviews` (A2-5). */
  readTexts(versionId: string): Promise<ReadTranslationTextsResult>;
  readReviews(versionId: string): Promise<ReadTranslationReviewsResult>;
  listVersions(
    request: TranslationVersionPageRequest,
  ): Promise<TranslationVersionPage>;
  readVersion(versionId: string): Promise<ReadTranslationVersionResult>;
  readDraft(): Promise<TranslationDraft>;
  writeDraft(
    request: WriteTranslationDraftRequest,
  ): Promise<WriteTranslationDraftResult>;
  /**
   * Inserts the next version, empties the draft and commits the audit row, in one transaction. `changed-meanwhile` when the
   * draft revision or the newest sequence number is no longer the one named: nothing is written then.
   */
  publish(
    request: PublishTranslationsRequest,
  ): Promise<PublishTranslationsResult>;
  restoreToDraft(
    request: RestoreTranslationsRequest,
  ): Promise<RestoreTranslationsResult>;
}

// ---------------------------------------------------------------------------------------------------------------------
// What both stores judge before any statement, so the fake and the Neon store turn away the same request.

/** The JSON text of a document the table takes and reads back as it was sent; `too-large` before any other refusal. */
export function storableDocumentJsonOf(
  document: unknown,
  operation: TranslationStoreOperation,
): string {
  const jsonText = objectJsonTextOf(document);
  if (jsonText === undefined) {
    throw new TranslationStoreError(operation, "invalid-request");
  }
  if (utf8LengthOf(jsonText) > MAX_TRANSLATION_DOCUMENT_BYTES) {
    throw new TranslationStoreError(operation, "too-large");
  }
  if (!isStorableJsonText(jsonText)) {
    throw new TranslationStoreError(operation, "invalid-request");
  }
  return jsonText;
}

function objectJsonTextOf(document: unknown): string | undefined {
  try {
    // `JSON.stringify` answers `undefined` for a value JSON has no text for, which its signature does not say.
    const text = JSON.stringify(document) as string | undefined;
    return text?.startsWith("{") ? text : undefined;
  } catch {
    return undefined;
  }
}

function utf8LengthOf(text: string): number {
  return new TextEncoder().encode(text).length;
}

/** What a draft write sends, once judged. */
export interface JudgedDraftWrite {
  readonly expectedDraftRevision: string;
  readonly changesJson: string;
  readonly audit: TranslationAuditRecord;
}

export function judgedDraftWriteOf(
  request: WriteTranslationDraftRequest,
): JudgedDraftWrite {
  const operation = "write the translation draft";
  requireRevision(request.expectedDraftRevision, operation);
  requireAuditAction(
    request.audit,
    TRANSLATION_AUDIT_ACTIONS.draftChanged,
    operation,
  );
  return {
    expectedDraftRevision: request.expectedDraftRevision,
    changesJson: storableDocumentJsonOf(request.changes, operation),
    audit: request.audit,
  };
}

/** What a publish sends, once judged. */
export interface JudgedPublish {
  readonly expectedDraftRevision: string;
  readonly expectedSequenceNumber: number;
  readonly textsJson: string;
  readonly reviewsJson: string;
  readonly changeCount: number;
  readonly audit: TranslationAuditRecord;
}

export function judgedPublishOf(
  request: PublishTranslationsRequest,
): JudgedPublish {
  const operation = "publish the translations";
  requireRevision(request.expectedDraftRevision, operation);
  requireSequenceBelowTheBound(request.expectedSequenceNumber, operation);
  requireChangeCount(request.changeCount, operation);
  requireAuditAction(
    request.audit,
    TRANSLATION_AUDIT_ACTIONS.published,
    operation,
  );
  return {
    expectedDraftRevision: request.expectedDraftRevision,
    expectedSequenceNumber: request.expectedSequenceNumber,
    textsJson: storableDocumentJsonOf(request.texts, operation),
    reviewsJson: storableDocumentJsonOf(request.reviews, operation),
    changeCount: request.changeCount,
    audit: request.audit,
  };
}

/** What a restore sends, once judged. */
export interface JudgedRestore {
  readonly expectedDraftRevision: string;
  readonly expectedNewestSequenceNumber: number;
  readonly changesJson: string;
  readonly audit: TranslationAuditRecord;
}

export function judgedRestoreOf(
  request: RestoreTranslationsRequest,
): JudgedRestore {
  const operation = "restore a translation version to the draft";
  requireRevision(request.expectedDraftRevision, operation);
  requireSequenceAtOrBelowTheBound(
    request.expectedNewestSequenceNumber,
    operation,
  );
  requireAuditAction(
    request.audit,
    TRANSLATION_AUDIT_ACTIONS.restoredToDraft,
    operation,
  );
  return {
    expectedDraftRevision: request.expectedDraftRevision,
    expectedNewestSequenceNumber: request.expectedNewestSequenceNumber,
    changesJson: storableDocumentJsonOf(request.changes, operation),
    audit: request.audit,
  };
}

/** A page a request may name; the same judgement as the price book's history. */
export function isListableTranslationPage(page: number): boolean {
  return Number.isSafeInteger(page) && page >= 1 && page <= MAX_LISTABLE_PAGE;
}

const MAX_LISTABLE_PAGE = 100_000;

function requireRevision(
  revision: string,
  operation: TranslationStoreOperation,
): void {
  if (!isRevisionShape(revision)) {
    throw new TranslationStoreError(operation, "invalid-request");
  }
}

/** A publish takes the next number, so the number it expects must leave room below the table's bound (`0034`, N4). */
function requireSequenceBelowTheBound(
  sequenceNumber: number,
  operation: TranslationStoreOperation,
): void {
  if (
    !Number.isSafeInteger(sequenceNumber) ||
    sequenceNumber < 1 ||
    sequenceNumber >= MAX_TRANSLATION_SEQUENCE_NUMBER
  ) {
    throw new TranslationStoreError(operation, "invalid-request");
  }
}

function requireSequenceAtOrBelowTheBound(
  sequenceNumber: number,
  operation: TranslationStoreOperation,
): void {
  if (
    !Number.isSafeInteger(sequenceNumber) ||
    sequenceNumber < 1 ||
    sequenceNumber > MAX_TRANSLATION_SEQUENCE_NUMBER
  ) {
    throw new TranslationStoreError(operation, "invalid-request");
  }
}

function requireChangeCount(
  changeCount: number,
  operation: TranslationStoreOperation,
): void {
  if (
    !Number.isSafeInteger(changeCount) ||
    changeCount < 0 ||
    changeCount > MAX_CHANGE_COUNT
  ) {
    throw new TranslationStoreError(operation, "invalid-request");
  }
}

/** The audit row is one `prepareStaffAuditRecord` made, and records the action this write may record and no other. */
function requireAuditAction(
  audit: TranslationAuditRecord,
  action: string,
  operation: TranslationStoreOperation,
): void {
  if (!isPreparedStaffAuditRecord(audit) || audit.entry.action !== action) {
    throw new TranslationStoreError(operation, "invalid-request");
  }
}
