import { nanoid } from "nanoid";

import { isMintedId, sequenceNumberOf } from "./dashboard-store-shapes.js";
import { detailJsonWithout } from "./neon-dashboard-store-support.js";
import {
  instantFromEpochMilliseconds,
  isCount,
  isMissingGrantOrTable,
  isRecord,
  pagedRowsFrom,
} from "./neon-row-guards.js";
import type { Row } from "./neon-row-guards.js";
import { ScopedExecutorError } from "./scoped-executor.js";
import type {
  ExecutionOptions,
  NeonStatement,
  ScopedExecutor,
  StatementBuilder,
} from "./scoped-executor.js";
import { failureFactsOf } from "./scoped-failure-facts.js";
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
  TRANSLATION_ORGANIZATION_SEQUENCE_NUMBER_IS_UNIQUE,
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
import type { PublishStatementInput } from "./translation-statements.js";

const READ_NEWEST = "read the newest translation version";
const READ_TEXTS = "read the texts of a translation version";
const READ_REVIEWS = "read the reviews of a translation version";
const LIST_VERSIONS = "list the translation versions";
const READ_VERSION = "read a translation version";
const READ_DRAFT = "read the translation draft";
const WRITE_DRAFT = "write the translation draft";
const PUBLISH = "publish the translations";
const RESTORE = "restore a translation version to the draft";

/**
 * A write is sent once: a repeat after a lost acknowledgement could write twice. It names no isolation level: each write is
 * one statement, so the level the server gives it is the one that holds for it (ADR 0142 d1's explicit level is the staff
 * preset batch's, which reads and then writes).
 */
const WRITE_OPTIONS = { repeat: "never" } as const satisfies ExecutionOptions;

const UNIQUE_VIOLATION = "23505";

/** Both keys a second publish at one sequence number can meet, whichever Postgres checks first (ADR 0197). */
const SEQUENCE_NUMBER_CONSTRAINTS: readonly string[] = [
  TRANSLATION_SEQUENCE_NUMBER_IS_UNIQUE,
  TRANSLATION_ORGANIZATION_SEQUENCE_NUMBER_IS_UNIQUE,
];

/** The members of the `translation-published` detail the statement stamps from the version row it inserted. */
const STAMPED_PUBLISH_KEYS = ["sequenceNumber", "changeCount"] as const;

/**
 * `TranslationStore` on Neon Postgres (migrations `0034` and `0035`, ADR 0188), for the one organization its executor is
 * bound to. Each write is one statement, so it and its audit row commit together or not at all, and none is retried
 * (`WRITE_OPTIONS`). A revision is opaque text: the compare-and-set is in SQL.
 */
export class NeonTranslationStore implements TranslationStore {
  private readonly executor: ScopedExecutor<NeonStatement>;

  constructor(executor: ScopedExecutor<NeonStatement>) {
    this.executor = executor;
  }

  async readNewestVersionId(): Promise<NewestTranslationVersion> {
    const rows = await this.readRows(READ_NEWEST, readNewestVersionIdStatement);
    const row = onlyRow(rows, READ_NEWEST);
    return {
      versionId: requiredText(row["id"], READ_NEWEST),
      sequenceNumber: requiredSequence(row["sequence_number"], READ_NEWEST),
    };
  }

  async readTexts(versionId: string): Promise<ReadTranslationTextsResult> {
    if (!isMintedId(versionId)) return VERSION_NOT_FOUND;
    const rows = await this.readRows(READ_TEXTS, (scope) =>
      readTextsStatement(scope, versionId),
    );
    const [row] = zeroOrOneRow(rows, READ_TEXTS);
    if (row === undefined) return VERSION_NOT_FOUND;
    return { kind: "found", texts: requiredObject(row["texts"], READ_TEXTS) };
  }

  async readReviews(versionId: string): Promise<ReadTranslationReviewsResult> {
    if (!isMintedId(versionId)) return VERSION_NOT_FOUND;
    const rows = await this.readRows(READ_REVIEWS, (scope) =>
      readReviewsStatement(scope, versionId),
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
    const rows = await this.readRows(LIST_VERSIONS, (scope) =>
      listVersionsStatement(scope, {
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
    const rows = await this.readRows(READ_VERSION, (scope) =>
      readVersionStatement(scope, versionId),
    );
    const [row] = zeroOrOneRow(rows, READ_VERSION);
    if (row === undefined) return VERSION_NOT_FOUND;
    return { kind: "found", version: storedVersionFrom(row) };
  }

  async readDraft(): Promise<TranslationDraft> {
    const rows = await this.readRows(READ_DRAFT, readDraftStatement);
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
    const rows = await this.writeRows(WRITE_DRAFT, (scope) =>
      writeDraftStatement(scope, {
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
   * `changed-meanwhile`; so is a publish whose draft revision or newest sequence number is no longer the one it names,
   * with no version inserted and no audit row written. The answers are the ones the port documents.
   */
  async publish(
    request: PublishTranslationsRequest,
  ): Promise<PublishTranslationsResult> {
    const judged = judgedPublishOf(request);
    const versionId = nanoid();
    const outcome = await this.publishRows((scope) =>
      publishStatement(scope, publishInputOf(judged, versionId)),
    );
    if (isRefusal(outcome)) return outcome;
    return publishResultFrom(outcome, versionId);
  }

  async restoreToDraft(
    request: RestoreTranslationsRequest,
  ): Promise<RestoreTranslationsResult> {
    const judged = judgedRestoreOf(request);
    const rows = await this.writeRows(RESTORE, (scope) =>
      restoreToDraftStatement(scope, {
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

  /** A read, repeated by the executor on a transient failure. */
  private async readRows(
    operation: TranslationStoreOperation,
    build: StatementBuilder<NeonStatement>,
  ): Promise<readonly Row[]> {
    try {
      return await this.executor.queryOne(build);
    } catch (failure) {
      throw failureFrom(operation, failure);
    }
  }

  /** A write, sent once (`WRITE_OPTIONS`). A failure is the store error with a built cause. */
  private async writeRows(
    operation: TranslationStoreOperation,
    build: StatementBuilder<NeonStatement>,
  ): Promise<readonly Row[]> {
    try {
      return await this.executor.queryOne(build, WRITE_OPTIONS);
    } catch (failure) {
      throw failureFrom(operation, failure);
    }
  }

  /** The publish, sent once: a failure that is a race lost inside the statement is the refusal in place of rows. */
  private async publishRows(
    build: StatementBuilder<NeonStatement>,
  ): Promise<readonly Row[] | typeof CHANGED_MEANWHILE> {
    try {
      return await this.executor.queryOne(build, WRITE_OPTIONS);
    } catch (failure) {
      return publishRefusalOf(failure);
    }
  }
}

function isRefusal(outcome: unknown): outcome is typeof CHANGED_MEANWHILE {
  return outcome === CHANGED_MEANWHILE;
}

function publishInputOf(
  judged: JudgedPublish,
  versionId: string,
): PublishStatementInput {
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
  const { code, constraint } = failureFactsOf(failure);
  const isRaced = code === TRANSLATION_PUBLISH_RACED;
  const isSequenceTaken =
    code === UNIQUE_VIOLATION &&
    constraint !== undefined &&
    SEQUENCE_NUMBER_CONSTRAINTS.includes(constraint);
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
// Reading a failure.

/**
 * The failure with a built cause (type name, SQLSTATE, constraint name): 42501 and 42P01 become `unavailable`, anything
 * else `database`. The executor's own refusal of a reply it cannot read, and anything else that is not the executor's
 * failure (a row that throws when read, which escapes it), is `unexpected-answer`.
 */
function failureFrom(
  operation: TranslationStoreOperation,
  failure: unknown,
): TranslationStoreError {
  if (!(failure instanceof ScopedExecutorError)) {
    return unexpectedAnswer(operation);
  }
  if (failure.failure === "unexpected-answer") {
    return unexpectedAnswer(operation);
  }
  const { cause, code } = failureFactsOf(failure);
  const kind = isMissingGrantOrTable(code) ? "unavailable" : "database";
  return new TranslationStoreError(operation, kind, { cause });
}

function unexpectedAnswer(
  operation: TranslationStoreOperation,
): TranslationStoreError {
  return new TranslationStoreError(operation, "unexpected-answer");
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
