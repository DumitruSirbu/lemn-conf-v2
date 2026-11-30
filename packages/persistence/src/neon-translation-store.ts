import type { NeonQueryFunction } from "@neondatabase/serverless";
import { nanoid } from "nanoid";

import { isMintedId, sequenceNumberOf } from "./dashboard-store-shapes.js";
import {
  detailJsonWithout,
  sqlFactsOf,
} from "./neon-dashboard-store-support.js";
import {
  instantFromEpochMilliseconds,
  isCount,
  isRecord,
  pagedRowsFrom,
} from "./neon-row-guards.js";
import type { Row } from "./neon-row-guards.js";
import { staffAuditStoreErrorFrom } from "./neon-staff-audit-store.js";
import { openApplicationDatabase } from "./open-application-database.js";
import { retryOnTransientFailure } from "./retry-on-transient-failure.js";
import {
  CHANGED_MEANWHILE,
  TRANSLATION_VERSION_PAGE_SIZE,
  TranslationStoreError,
  VERSION_NOT_FOUND,
  isListableTranslationPage,
  judgedDraftWriteOf,
  judgedPublishOf,
  judgedRestoreOf,
} from "./translation-store.js";
import type {
  JudgedPublish,
  NewestTranslationVersion,
  PublishTranslationsRequest,
  PublishTranslationsResult,
  ReadTranslationReviewsResult,
  ReadTranslationTextsResult,
  ReadTranslationVersionResult,
  RestoreTranslationsRequest,
  RestoreTranslationsResult,
  StoredTranslationVersion,
  TranslationDraft,
  TranslationStore,
  TranslationStoreOperation,
  TranslationVersionPage,
  TranslationVersionPageRequest,
  TranslationVersionSummary,
  WriteTranslationDraftRequest,
  WriteTranslationDraftResult,
} from "./translation-store.js";
import {
  TRANSLATION_PUBLISH_RACED,
  TRANSLATION_SEQUENCE_NUMBER_IS_UNIQUE,
  listVersionsStatement,
  publishStatement,
  readDraftStatement,
  readNewestVersionIdStatement,
  readReviewsStatement,
  readTextsStatement,
  readVersionStatement,
  restoreToDraftStatement,
  writeDraftStatement,
} from "./translation-statements.js";

type ApplicationSql = NeonQueryFunction<false, false>;

const READ_NEWEST = "read the newest translation version";
const READ_TEXTS = "read the texts of a translation version";
const READ_REVIEWS = "read the reviews of a translation version";
const LIST_VERSIONS = "list the translation versions";
const READ_VERSION = "read a translation version";
const READ_DRAFT = "read the translation draft";
const WRITE_DRAFT = "write the translation draft";
const PUBLISH = "publish the translations";
const RESTORE = "restore a translation version to the draft";

/** The members of the `translation-published` detail the statement stamps from the version row it inserted. */
const STAMPED_PUBLISH_KEYS = ["sequenceNumber", "changeCount"] as const;

/**
 * `TranslationStore` on Neon Postgres (migrations `0034` and `0035`, ADR 0188). Each write is one statement, so it and its
 * audit row commit together or not at all, and none is retried. A revision is opaque text: the compare-and-set is in SQL.
 */
export class NeonTranslationStore implements TranslationStore {
  private readonly sql: ApplicationSql;

  /** `connectionUrl` defaults to `DATABASE_URL`; only the live tests pass it, to target their own database. */
  constructor(connectionUrl?: string) {
    this.sql = openApplicationDatabase(connectionUrl);
  }

  async readNewestVersionId(): Promise<NewestTranslationVersion> {
    const rows = await readRows(READ_NEWEST, () =>
      readNewestVersionIdStatement(this.sql),
    );
    const row = onlyRow(rows, READ_NEWEST);
    return {
      versionId: requiredText(row["id"], READ_NEWEST),
      sequenceNumber: requiredSequence(row["sequence_number"], READ_NEWEST),
    };
  }

  async readTexts(versionId: string): Promise<ReadTranslationTextsResult> {
    if (!isMintedId(versionId)) return VERSION_NOT_FOUND;
    const rows = await readRows(READ_TEXTS, () =>
      readTextsStatement(this.sql, versionId),
    );
    const [row] = zeroOrOneRow(rows, READ_TEXTS);
    if (row === undefined) return VERSION_NOT_FOUND;
    return { kind: "found", texts: requiredObject(row["texts"], READ_TEXTS) };
  }

  async readReviews(versionId: string): Promise<ReadTranslationReviewsResult> {
    if (!isMintedId(versionId)) return VERSION_NOT_FOUND;
    const rows = await readRows(READ_REVIEWS, () =>
      readReviewsStatement(this.sql, versionId),
    );
    const [row] = zeroOrOneRow(rows, READ_REVIEWS);
    if (row === undefined) return VERSION_NOT_FOUND;
    return {
      kind: "found",
      reviews: requiredObject(row["reviews"], READ_REVIEWS),
    };
  }

  async listVersions({
    page,
  }: TranslationVersionPageRequest): Promise<TranslationVersionPage> {
    if (!isListableTranslationPage(page)) {
      throw new TranslationStoreError(LIST_VERSIONS, "invalid-request");
    }
    const offset = (page - 1) * TRANSLATION_VERSION_PAGE_SIZE;
    const rows = await readRows(LIST_VERSIONS, () =>
      listVersionsStatement(this.sql, {
        offset,
        limit: TRANSLATION_VERSION_PAGE_SIZE,
      }),
    );
    const paged = pagedRowsFrom(rows, TRANSLATION_VERSION_PAGE_SIZE);
    if (paged === undefined) throw unexpectedAnswer(LIST_VERSIONS);
    return {
      total: paged.total,
      page,
      pageSize: TRANSLATION_VERSION_PAGE_SIZE,
      versions: paged.found.map((row) => summaryFrom(row, LIST_VERSIONS)),
    };
  }

  async readVersion(versionId: string): Promise<ReadTranslationVersionResult> {
    if (!isMintedId(versionId)) return VERSION_NOT_FOUND;
    const rows = await readRows(READ_VERSION, () =>
      readVersionStatement(this.sql, versionId),
    );
    const [row] = zeroOrOneRow(rows, READ_VERSION);
    if (row === undefined) return VERSION_NOT_FOUND;
    return { kind: "found", version: storedVersionFrom(row) };
  }

  async readDraft(): Promise<TranslationDraft> {
    const rows = await readRows(READ_DRAFT, () => readDraftStatement(this.sql));
    const row = onlyRow(rows, READ_DRAFT);
    const draftRevision = requiredText(row["revision"], READ_DRAFT);
    const base = row["base_sequence_number"];
    const baseSequenceNumber =
      base === null ? undefined : requiredSequence(base, READ_DRAFT);
    return {
      draftRevision,
      changes: requiredObject(row["changes"], READ_DRAFT),
      ...(baseSequenceNumber === undefined ? {} : { baseSequenceNumber }),
    };
  }

  async writeDraft(
    request: WriteTranslationDraftRequest,
  ): Promise<WriteTranslationDraftResult> {
    const { expectedDraftRevision, changesJson, audit } =
      judgedDraftWriteOf(request);
    const rows = await writeRows(WRITE_DRAFT, () =>
      writeDraftStatement(this.sql, {
        expectedRevision: expectedDraftRevision,
        changesJson,
        detailJson: detailJsonWithout(audit, []),
        audit,
      }),
    );
    return draftMovedFrom(onlyRow(rows, WRITE_DRAFT), WRITE_DRAFT);
  }

  /**
   * Of two publishes at one draft revision the second finds the draft locked by the first and then moved, and is
   * `changed-meanwhile`; so is a publish whose draft revision or newest sequence number is no longer the one it names (S1),
   * with no version inserted and no audit row written. The answers are the ones the port documents.
   */
  async publish(
    request: PublishTranslationsRequest,
  ): Promise<PublishTranslationsResult> {
    const judged = judgedPublishOf(request);
    const versionId = nanoid();
    const outcome = await writeRows(
      PUBLISH,
      () => publishStatement(this.sql, publishInputOf(judged, versionId)),
      publishRefusalOf,
    );
    if (isRefusal(outcome)) return outcome;
    return publishResultFrom(outcome, versionId);
  }

  async restoreToDraft(
    request: RestoreTranslationsRequest,
  ): Promise<RestoreTranslationsResult> {
    const judged = judgedRestoreOf(request);
    const rows = await writeRows(RESTORE, () =>
      restoreToDraftStatement(this.sql, {
        expectedDraftRevision: judged.expectedDraftRevision,
        expectedNewestSequenceNumber: String(
          judged.expectedNewestSequenceNumber,
        ),
        changesJson: judged.changesJson,
        detailJson: detailJsonWithout(judged.audit, []),
        audit: judged.audit,
      }),
    );
    return draftMovedFrom(onlyRow(rows, RESTORE), RESTORE);
  }
}

function isRefusal(outcome: unknown): outcome is typeof CHANGED_MEANWHILE {
  return outcome === CHANGED_MEANWHILE;
}

function publishInputOf(judged: JudgedPublish, versionId: string) {
  return {
    expectedDraftRevision: judged.expectedDraftRevision,
    expectedSequenceNumber: String(judged.expectedSequenceNumber),
    versionId,
    textsJson: judged.textsJson,
    reviewsJson: judged.reviewsJson,
    changeCount: judged.changeCount,
    detailJson: detailJsonWithout(judged.audit, STAMPED_PUBLISH_KEYS),
    audit: judged.audit,
  };
}

/** A race lost inside the statement is the refusal `changed-meanwhile`; any other failure is a failure to answer. */
function publishRefusalOf(failure: unknown): typeof CHANGED_MEANWHILE {
  const { code, constraint } = sqlFactsOf(failure);
  const isRaced = code === TRANSLATION_PUBLISH_RACED;
  const isSequenceTaken =
    code === "23505" && constraint === TRANSLATION_SEQUENCE_NUMBER_IS_UNIQUE;
  if (isRaced || isSequenceTaken) return CHANGED_MEANWHILE;
  throw failureFrom(PUBLISH, failure);
}

function publishResultFrom(
  rows: readonly Row[],
  mintedVersionId: string,
): PublishTranslationsResult {
  const row = onlyRow(rows, PUBLISH);
  const versionId = nullableText(row["version_id"], PUBLISH);
  if (versionId !== null) {
    if (versionId !== mintedVersionId) throw unexpectedAnswer(PUBLISH);
    return {
      kind: "ok",
      versionId,
      sequenceNumber: requiredSequence(row["sequence_number"], PUBLISH),
    };
  }
  if (!requiredBoolean(row["is_session_live"], PUBLISH)) {
    throw new TranslationStoreError(PUBLISH, "not-recorded");
  }
  return CHANGED_MEANWHILE;
}

/** The draft write's and the restore's answer: no live session, a stale compare-and-set, or the new revision. */
function draftMovedFrom(
  row: Row,
  operation: typeof WRITE_DRAFT | typeof RESTORE,
): WriteTranslationDraftResult {
  if (!requiredBoolean(row["is_session_live"], operation)) {
    throw new TranslationStoreError(operation, "not-recorded");
  }
  const draftRevision = nullableText(row["revision"], operation);
  if (draftRevision === null) return CHANGED_MEANWHILE;
  const isOneAuditRow = requiredCount(row["audited_rows"], operation) === 1;
  if (draftRevision === "" || !isOneAuditRow) throw unexpectedAnswer(operation);
  return { kind: "ok", draftRevision };
}

function summaryFrom(
  row: Row,
  operation: TranslationStoreOperation,
): TranslationVersionSummary {
  const publisher = nullableText(row["published_by_account_id"], operation);
  const instant = instantFromEpochMilliseconds(row["published_ms"]);
  if (instant === undefined) throw unexpectedAnswer(operation);
  return {
    versionId: requiredText(row["id"], operation),
    sequenceNumber: requiredSequence(row["sequence_number"], operation),
    publishedAt: instant,
    ...(publisher === null ? {} : { publishedByAccountId: publisher }),
    changeCount: requiredCount(row["change_count"], operation),
    isNewest: requiredBoolean(row["is_newest"], operation),
  };
}

function storedVersionFrom(row: Row): StoredTranslationVersion {
  return {
    ...summaryFrom(row, READ_VERSION),
    texts: requiredObject(row["texts"], READ_VERSION),
    reviews: requiredObject(row["reviews"], READ_VERSION),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Sending a statement and reading its reply.

/** A read, retried on a transient failure, whose rows are plain copies. A write is never given this. */
async function readRows(
  operation: TranslationStoreOperation,
  runQuery: () => PromiseLike<unknown>,
): Promise<readonly Row[]> {
  let reply: unknown;
  try {
    reply = await retryOnTransientFailure(() => Promise.resolve(runQuery()));
  } catch (failure) {
    throw failureFrom(operation, failure);
  }
  return plainRowsOf(reply, operation);
}

/**
 * A write, sent once and never retried: a repeat after a lost acknowledgement could write twice. A failure is the store
 * error with a built cause, unless `refusalOf` reads it as a refusal the caller answers, which is returned in place of rows.
 */
async function writeRows<Refusal = never>(
  operation: TranslationStoreOperation,
  send: () => PromiseLike<unknown>,
  refusalOf?: (failure: unknown) => Refusal,
): Promise<readonly Row[] | Refusal> {
  let reply: unknown;
  try {
    reply = await send();
  } catch (failure) {
    if (refusalOf === undefined) throw failureFrom(operation, failure);
    return refusalOf(failure);
  }
  return plainRowsOf(reply, operation);
}

/** The audit store's reading of a driver error: a missing table or grant is `unavailable`, anything else `database`. */
function failureFrom(
  operation: TranslationStoreOperation,
  failure: unknown,
): TranslationStoreError {
  if (failure instanceof TranslationStoreError) return failure;
  const read = staffAuditStoreErrorFrom("record a staff audit event", failure);
  const kind = read.failure === "unavailable" ? "unavailable" : "database";
  return new TranslationStoreError(operation, kind, { cause: read.cause });
}

function unexpectedAnswer(
  operation: TranslationStoreOperation,
): TranslationStoreError {
  return new TranslationStoreError(operation, "unexpected-answer");
}

/** Each row is copied in one guarded step, so a row that throws when read is the store error with no cause. */
function plainRowsOf(
  reply: unknown,
  operation: TranslationStoreOperation,
): readonly Row[] {
  try {
    if (!Array.isArray(reply) || !reply.every(isRecord)) {
      throw unexpectedAnswer(operation);
    }
    return Array.from(reply, (row) => ({ ...row }));
  } catch {
    throw unexpectedAnswer(operation);
  }
}

function onlyRow(
  rows: readonly Row[],
  operation: TranslationStoreOperation,
): Row {
  const [row, ...others] = rows;
  if (row === undefined || others.length > 0) throw unexpectedAnswer(operation);
  return row;
}

/** No row, or exactly one: a primary key answers no more. */
function zeroOrOneRow(
  rows: readonly Row[],
  operation: TranslationStoreOperation,
): readonly Row[] {
  if (rows.length > 1) throw unexpectedAnswer(operation);
  return rows;
}

function requiredText(
  value: unknown,
  operation: TranslationStoreOperation,
): string {
  if (typeof value !== "string") throw unexpectedAnswer(operation);
  return value;
}

function nullableText(
  value: unknown,
  operation: TranslationStoreOperation,
): string | null {
  return value === null ? null : requiredText(value, operation);
}

function requiredBoolean(
  value: unknown,
  operation: TranslationStoreOperation,
): boolean {
  if (typeof value !== "boolean") throw unexpectedAnswer(operation);
  return value;
}

/** A whole, non-negative count as a statement reports it (`count(*)::int`). */
function requiredCount(
  value: unknown,
  operation: TranslationStoreOperation,
): number {
  if (!isCount(value) || !Number.isSafeInteger(value)) {
    throw unexpectedAnswer(operation);
  }
  return value;
}

function requiredSequence(
  value: unknown,
  operation: TranslationStoreOperation,
): number {
  const sequence = sequenceNumberOf(value);
  if (sequence === undefined) throw unexpectedAnswer(operation);
  return sequence;
}

/** A stored document: the `jsonb` object the table's check guarantees. */
function requiredObject(
  value: unknown,
  operation: TranslationStoreOperation,
): unknown {
  if (!isRecord(value)) throw unexpectedAnswer(operation);
  return value;
}
