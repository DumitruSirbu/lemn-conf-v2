import { nanoid } from "nanoid";

import { isMintedId } from "./dashboard-store-shapes.js";
import { FakeRevisionHead } from "./fake-dashboard-support.js";
import { SessionStoreError } from "./session-store.js";
import type { SessionStore } from "./session-store.js";
import {
  CHANGED_MEANWHILE,
  NEWEST_VERSION_COLUMNS,
  REVIEWS_COLUMNS,
  TEXTS_COLUMNS,
  TRANSLATION_VERSION_ONE_ID,
  TRANSLATION_VERSION_PAGE_SIZE,
  TranslationStoreError,
  VERSION_NOT_FOUND,
  isListableTranslationPage,
  judgedDraftWriteOf,
  judgedPublishOf,
  judgedRestoreOf,
} from "./translation-store.js";
import type {
  NewestTranslationVersion,
  PublishTranslationsRequest,
  PublishTranslationsResult,
  ReadTranslationReviewsResult,
  ReadTranslationTextsResult,
  ReadTranslationVersionResult,
  RestoreTranslationsRequest,
  RestoreTranslationsResult,
  StoredTranslationVersion,
  TranslationAuditRecord,
  TranslationDraft,
  TranslationStore,
  TranslationStoreOperation,
  TranslationVersionPage,
  TranslationVersionPageRequest,
  WriteTranslationDraftRequest,
  WriteTranslationDraftResult,
} from "./translation-store.js";

interface HeldVersion {
  readonly versionId: string;
  readonly sequenceNumber: number;
  readonly texts: unknown;
  readonly reviews: unknown;
  readonly changeCount: number;
  readonly publishedAt: Date;
  readonly publishedByAccountId: string | undefined;
}

/** A row of the audit log as held: the entry as the caller prepared it, plus what only the store knows. */
export interface HeldTranslationAuditEvent {
  readonly id: string;
  readonly actorAccountId: string;
  readonly action: string;
  readonly detail: Readonly<Record<string, unknown>>;
}

/** What a read touched, so a test can prove the customer path reads no `reviews` (A2-5), as the statements' text does. */
export interface RecordedTranslationRead {
  readonly operation: TranslationStoreOperation;
  readonly columns: readonly string[];
}

export interface FakeTranslationStoreOptions {
  /** The database's clock, for `published_at`. */
  readonly now?: () => Date;
  /** The session table the actor is taken from, by the liveness test the real statements repeat. */
  readonly sessions: SessionStore;
}

/**
 * In-memory `TranslationStore` (ADR 0188). It starts as the migrations leave the tables: version 1 (empty, no publisher) and
 * a draft at revision 0 holding nothing. The invariants a reader would not guess: a publish and a restore each name the
 * draft revision they were shown, and a publish or a restore also the newest sequence number, and write nothing when either
 * moved (S1); every write checks that its session is a live administrator's **after** its last await and writes in the same
 * turn, so two concurrent publishes give one version; a write whose audit row cannot be committed (its id is taken) leaves
 * the version and the draft as they were. It keeps its own audit log, because the dashboard ledger reads actions through
 * the domain, which learns the translation actions in W4.
 */
export class FakeTranslationStore implements TranslationStore {
  private readonly versions: HeldVersion[];
  private readonly draftRevision = new FakeRevisionHead();
  private draftChanges: unknown = {};
  private draftBaseSequenceNumber: number | undefined;
  private readonly auditEvents: HeldTranslationAuditEvent[] = [];
  private readonly reads: RecordedTranslationRead[] = [];
  private readonly now: () => Date;
  private readonly sessions: SessionStore;

  constructor({
    now = () => new Date(),
    sessions,
  }: FakeTranslationStoreOptions) {
    this.now = now;
    this.sessions = sessions;
    this.versions = [
      {
        versionId: TRANSLATION_VERSION_ONE_ID,
        sequenceNumber: 1,
        texts: {},
        reviews: {},
        changeCount: 0,
        publishedAt: now(),
        publishedByAccountId: undefined,
      },
    ];
  }

  /** The audit log, oldest first. */
  heldAuditEvents(): readonly HeldTranslationAuditEvent[] {
    return this.auditEvents.map((event) => ({ ...event }));
  }

  /** Every read so far, with the columns it selected. */
  recordedReads(): readonly RecordedTranslationRead[] {
    return this.reads.map((read) => ({ ...read }));
  }

  readNewestVersionId(): Promise<NewestTranslationVersion> {
    return this.settled("read the newest translation version", () => {
      this.record(
        "read the newest translation version",
        NEWEST_VERSION_COLUMNS,
      );
      const newest = this.newest();
      return {
        versionId: newest.versionId,
        sequenceNumber: newest.sequenceNumber,
      };
    });
  }

  readTexts(versionId: string): Promise<ReadTranslationTextsResult> {
    return this.settled("read the texts of a translation version", () => {
      this.record("read the texts of a translation version", TEXTS_COLUMNS);
      const held = this.find(versionId);
      if (held === undefined) return VERSION_NOT_FOUND;
      return { kind: "found", texts: structuredClone(held.texts) };
    });
  }

  readReviews(versionId: string): Promise<ReadTranslationReviewsResult> {
    return this.settled("read the reviews of a translation version", () => {
      this.record("read the reviews of a translation version", REVIEWS_COLUMNS);
      const held = this.find(versionId);
      if (held === undefined) return VERSION_NOT_FOUND;
      return { kind: "found", reviews: structuredClone(held.reviews) };
    });
  }

  listVersions({
    page,
  }: TranslationVersionPageRequest): Promise<TranslationVersionPage> {
    return this.settled("list the translation versions", () => {
      if (!isListableTranslationPage(page)) {
        throw new TranslationStoreError(
          "list the translation versions",
          "invalid-request",
        );
      }
      const newestFirst = [...this.versions].reverse();
      const first = (page - 1) * TRANSLATION_VERSION_PAGE_SIZE;
      return {
        total: this.versions.length,
        page,
        pageSize: TRANSLATION_VERSION_PAGE_SIZE,
        versions: newestFirst
          .slice(first, first + TRANSLATION_VERSION_PAGE_SIZE)
          .map((held) => this.summaryOf(held)),
      };
    });
  }

  readVersion(versionId: string): Promise<ReadTranslationVersionResult> {
    return this.settled("read a translation version", () => {
      const held = this.find(versionId);
      if (held === undefined) return VERSION_NOT_FOUND;
      return { kind: "found", version: this.storedVersionOf(held) };
    });
  }

  readDraft(): Promise<TranslationDraft> {
    return this.settled("read the translation draft", () => ({
      draftRevision: this.draftRevision.current(),
      changes: structuredClone(this.draftChanges),
      ...(this.draftBaseSequenceNumber === undefined
        ? {}
        : { baseSequenceNumber: this.draftBaseSequenceNumber }),
    }));
  }

  async writeDraft(
    request: WriteTranslationDraftRequest,
  ): Promise<WriteTranslationDraftResult> {
    const operation = "write the translation draft";
    const judged = judgedDraftWriteOf(request);
    const actorAccountId = await this.liveAdministratorOf(
      operation,
      judged.audit,
    );
    if (judged.expectedDraftRevision !== this.draftRevision.current()) {
      return CHANGED_MEANWHILE;
    }
    this.requireFreeAuditId(operation, judged.audit);
    this.draftChanges = JSON.parse(judged.changesJson) as unknown;
    const draftRevision = this.draftRevision.advance();
    this.commitAudit(judged.audit, actorAccountId, {});
    return { kind: "ok", draftRevision };
  }

  async publish(
    request: PublishTranslationsRequest,
  ): Promise<PublishTranslationsResult> {
    const operation = "publish the translations";
    const judged = judgedPublishOf(request);
    const actorAccountId = await this.liveAdministratorOf(
      operation,
      judged.audit,
    );
    const isDraftShown =
      judged.expectedDraftRevision === this.draftRevision.current();
    const isNewestShown =
      judged.expectedSequenceNumber === this.newest().sequenceNumber;
    if (!isDraftShown || !isNewestShown) return CHANGED_MEANWHILE;
    this.requireFreeAuditId(operation, judged.audit);
    const held: HeldVersion = {
      versionId: nanoid(),
      sequenceNumber: judged.expectedSequenceNumber + 1,
      texts: JSON.parse(judged.textsJson) as unknown,
      reviews: JSON.parse(judged.reviewsJson) as unknown,
      changeCount: judged.changeCount,
      publishedAt: this.now(),
      publishedByAccountId: actorAccountId,
    };
    this.versions.push(held);
    this.draftChanges = {};
    this.draftBaseSequenceNumber = held.sequenceNumber;
    this.draftRevision.advance();
    this.commitAudit(judged.audit, actorAccountId, {
      sequenceNumber: held.sequenceNumber,
      changeCount: held.changeCount,
    });
    return {
      kind: "ok",
      versionId: held.versionId,
      sequenceNumber: held.sequenceNumber,
    };
  }

  async restoreToDraft(
    request: RestoreTranslationsRequest,
  ): Promise<RestoreTranslationsResult> {
    const operation = "restore a translation version to the draft";
    const judged = judgedRestoreOf(request);
    const actorAccountId = await this.liveAdministratorOf(
      operation,
      judged.audit,
    );
    const isDraftShown =
      judged.expectedDraftRevision === this.draftRevision.current();
    const isNewestShown =
      judged.expectedNewestSequenceNumber === this.newest().sequenceNumber;
    if (!isDraftShown || !isNewestShown) return CHANGED_MEANWHILE;
    this.requireFreeAuditId(operation, judged.audit);
    this.draftChanges = JSON.parse(judged.changesJson) as unknown;
    this.draftBaseSequenceNumber = judged.expectedNewestSequenceNumber;
    const draftRevision = this.draftRevision.advance();
    this.commitAudit(judged.audit, actorAccountId, {});
    return { kind: "ok", draftRevision };
  }

  private settled<Answer>(
    operation: TranslationStoreOperation,
    judge: () => Answer,
  ): Promise<Answer> {
    try {
      return Promise.resolve(judge());
    } catch (failure) {
      return Promise.reject(
        failure instanceof TranslationStoreError
          ? failure
          : new TranslationStoreError(operation, "database", {
              cause: failure,
            }),
      );
    }
  }

  private record(
    operation: TranslationStoreOperation,
    columns: readonly string[],
  ): void {
    this.reads.push({ operation, columns: [...columns] });
  }

  private newest(): HeldVersion {
    const newest = this.versions.at(-1);
    if (newest === undefined) {
      throw new TranslationStoreError(
        "read the newest translation version",
        "unexpected-answer",
      );
    }
    return newest;
  }

  private find(versionId: string): HeldVersion | undefined {
    if (!isMintedId(versionId)) return undefined;
    return this.versions.find((version) => version.versionId === versionId);
  }

  private summaryOf(held: HeldVersion) {
    return {
      versionId: held.versionId,
      sequenceNumber: held.sequenceNumber,
      publishedAt: new Date(held.publishedAt),
      ...(held.publishedByAccountId === undefined
        ? {}
        : { publishedByAccountId: held.publishedByAccountId }),
      changeCount: held.changeCount,
      isNewest: held === this.newest(),
    };
  }

  private storedVersionOf(held: HeldVersion): StoredTranslationVersion {
    return {
      ...this.summaryOf(held),
      texts: structuredClone(held.texts),
      reviews: structuredClone(held.reviews),
    };
  }

  /** The account of the session, when it is a live administrator's, as the statements' actor test finds it. */
  private async liveAdministratorOf(
    operation: TranslationStoreOperation,
    audit: TranslationAuditRecord,
  ): Promise<string> {
    const lookup = await this.findLive(operation, audit);
    const isActor =
      lookup.kind !== "none" && lookup.account.role === "administrator";
    if (!isActor) throw new TranslationStoreError(operation, "not-recorded");
    return lookup.account.id;
  }

  private async findLive(
    operation: TranslationStoreOperation,
    audit: TranslationAuditRecord,
  ) {
    try {
      return await this.sessions.findLive({
        tokenHash: audit.sessionTokenHash,
        idleLifetimeSeconds: audit.idleLifetimeSeconds,
      });
    } catch (failure) {
      const isStoreFailure = failure instanceof SessionStoreError;
      throw new TranslationStoreError(
        operation,
        isStoreFailure ? "database" : "invalid-request",
        { cause: failure },
      );
    }
  }

  /** The audit insert fails at its primary key when the id is taken, and then the whole statement rolls back. */
  private requireFreeAuditId(
    operation: TranslationStoreOperation,
    audit: TranslationAuditRecord,
  ): void {
    if (this.auditEvents.some((event) => event.id === audit.id)) {
      throw new TranslationStoreError(operation, "database");
    }
  }

  private commitAudit(
    audit: TranslationAuditRecord,
    actorAccountId: string,
    stamped: Readonly<Record<string, unknown>>,
  ): void {
    this.auditEvents.push({
      id: audit.id,
      actorAccountId,
      action: audit.entry.action,
      detail: { ...(audit.entry.detail ?? {}), ...stamped },
    });
  }
}
