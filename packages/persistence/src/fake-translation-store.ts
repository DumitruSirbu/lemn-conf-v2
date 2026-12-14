import { nanoid } from "nanoid";

import { isMintedId } from "./dashboard-store-shapes.js";
import { FakeRevisionHead } from "./fake-dashboard-support.js";
import type { OrganizationId } from "./organization-directory.js";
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
  TranslationVersionSummary,
  WriteTranslationDraftRequest,
  WriteTranslationDraftResult,
} from "./translation-store.js";

/** A row of `translation_versions`, stamped with its organization; the sequence number is the organization's own. */
export interface HeldTranslationVersion {
  readonly organizationId: OrganizationId;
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

/** An audit row as the shared table holds it, which names its organization. */
export interface StampedTranslationAuditEvent
  extends HeldTranslationAuditEvent {
  readonly organizationId: OrganizationId;
}

/** The one `translation_draft` row an organization holds, once it has one. */
interface HeldDraft {
  readonly revision: FakeRevisionHead;
  changes: unknown;
  baseSequenceNumber: number | undefined;
}

/**
 * `translation_versions`, `translation_draft` and the audit rows a store writes, each row stamped with its organization:
 * stores over one instance share one database. An organization starts with **no** version and **no** draft, as Postgres
 * holds them for every organization but Lemnaria's until one is onboarded; a test seeds what it needs.
 */
export class FakeTranslationTables {
  private readonly versions: HeldTranslationVersion[] = [];
  private readonly draftByOrganization = new Map<OrganizationId, HeldDraft>();
  private readonly auditEvents: StampedTranslationAuditEvent[] = [];

  /** Version 1 (empty, no publisher) and an empty draft at revision 0, which is what `0034` and `0035` leave Lemnaria. */
  seedLemnariaLikeOrganization(
    organizationId: OrganizationId,
    publishedAt: Date,
  ): void {
    this.appendVersion({
      organizationId,
      versionId: TRANSLATION_VERSION_ONE_ID,
      sequenceNumber: 1,
      texts: {},
      reviews: {},
      changeCount: 0,
      publishedAt,
      publishedByAccountId: undefined,
    });
    this.draftByOrganization.set(organizationId, {
      revision: new FakeRevisionHead(),
      changes: {},
      baseSequenceNumber: undefined,
    });
  }

  appendVersion(version: HeldTranslationVersion): void {
    this.versions.push(version);
  }

  /** The organization's versions, newest first, by the number each holds and not by the order they were added. */
  versionsOf(organizationId: OrganizationId): HeldTranslationVersion[] {
    return this.versions
      .filter((row) => row.organizationId === organizationId)
      .sort((first, second) => second.sequenceNumber - first.sequenceNumber);
  }

  /** The organization's draft row, or none: an organization nobody seeded holds none. */
  draftOf(organizationId: OrganizationId): HeldDraft | undefined {
    return this.draftByOrganization.get(organizationId);
  }

  isAuditIdTaken(id: string): boolean {
    return this.auditEvents.some((event) => event.id === id);
  }

  appendAuditEvent(event: StampedTranslationAuditEvent): void {
    this.auditEvents.push(event);
  }

  /** Test reading, as the owner credential could read it: every organization's audit rows, oldest first. */
  rawAuditEvents(): readonly StampedTranslationAuditEvent[] {
    return this.auditEvents.map((event) => ({ ...event }));
  }
}

/** What a read touched, so a test can prove the customer path reads no `reviews`, as the statements' text does. */
export interface RecordedTranslationRead {
  readonly operation: TranslationStoreOperation;
  readonly columns: readonly string[];
}

export interface FakeTranslationStoreOptions {
  /** The database's clock, for `published_at`. */
  readonly now?: () => Date;
  /** The session table the actor is taken from, by the liveness test the real statements repeat; this organization's. */
  readonly sessions: SessionStore;
  /** Pass another store's `tables` to be a second organization of the same database. */
  readonly tables?: FakeTranslationTables;
}

/**
 * In-memory `TranslationStore` for one organization (ADR 0188). It reads and writes only that organization's versions and
 * draft, and its sequence numbers and revisions count from its own. It starts with **neither**: a test calls
 * `seedLemnariaLikeOrganization` for the version 1 and the draft at revision 0 that the migrations leave Lemnaria, and
 * until then it answers what Neon answers for an organization with no rows (`unexpected-answer` for the newest version
 * and the draft, `changed-meanwhile` for a write whose session is live). A session of another organization is not live
 * under it, because the `sessions` it is given are that organization's own. The invariants a reader would not guess: a
 * publish and a restore each name the draft revision they were shown, and a publish or a restore also the newest
 * sequence number, and write nothing when either moved; every write checks that its session is a live administrator's
 * **after** its last await and writes in the same turn, so two concurrent publishes give one version; a write whose audit
 * row cannot be committed (its id is taken) leaves the version and the draft as they were. It keeps its own audit log,
 * because the dashboard ledger reads actions through the domain, which learns the translation actions separately.
 */
export class FakeTranslationStore implements TranslationStore {
  readonly organizationId: OrganizationId;
  readonly tables: FakeTranslationTables;
  private readonly reads: RecordedTranslationRead[] = [];
  private readonly now: () => Date;
  private readonly sessions: SessionStore;

  constructor(
    organizationId: OrganizationId,
    {
      now = () => new Date(),
      sessions,
      tables = new FakeTranslationTables(),
    }: FakeTranslationStoreOptions,
  ) {
    this.organizationId = organizationId;
    this.now = now;
    this.sessions = sessions;
    this.tables = tables;
  }

  /** Gives this organization version 1 and an empty draft, as the migrations leave Lemnaria's. */
  seedLemnariaLikeOrganization(): void {
    this.tables.seedLemnariaLikeOrganization(this.organizationId, this.now());
  }

  /** This organization's audit log, oldest first. */
  heldAuditEvents(): readonly HeldTranslationAuditEvent[] {
    return this.tables
      .rawAuditEvents()
      .filter((event) => event.organizationId === this.organizationId)
      .map(heldEventOf);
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
      const newestFirst = this.versions();
      const first = (page - 1) * TRANSLATION_VERSION_PAGE_SIZE;
      return {
        total: newestFirst.length,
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
    return this.settled("read the translation draft", () => {
      const draft = this.draft("read the translation draft");
      return {
        draftRevision: draft.revision.current(),
        changes: structuredClone(draft.changes),
        ...(draft.baseSequenceNumber === undefined
          ? {}
          : { baseSequenceNumber: draft.baseSequenceNumber }),
      };
    });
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
    const draft = this.tables.draftOf(this.organizationId);
    if (
      draft === undefined ||
      judged.expectedDraftRevision !== draft.revision.current()
    ) {
      return CHANGED_MEANWHILE;
    }
    this.requireFreeAuditId(operation, judged.audit);
    draft.changes = JSON.parse(judged.changesJson) as unknown;
    const draftRevision = draft.revision.advance();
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
    const draft = this.tables.draftOf(this.organizationId);
    if (
      draft === undefined ||
      !this.isShown({
        draft,
        draftRevision: judged.expectedDraftRevision,
        newestSequenceNumber: judged.expectedSequenceNumber,
      })
    ) {
      return CHANGED_MEANWHILE;
    }
    this.requireFreeAuditId(operation, judged.audit);
    const held: HeldTranslationVersion = {
      organizationId: this.organizationId,
      versionId: nanoid(),
      sequenceNumber: judged.expectedSequenceNumber + 1,
      texts: JSON.parse(judged.textsJson) as unknown,
      reviews: JSON.parse(judged.reviewsJson) as unknown,
      changeCount: judged.changeCount,
      publishedAt: this.now(),
      publishedByAccountId: actorAccountId,
    };
    this.tables.appendVersion(held);
    draft.changes = {};
    draft.baseSequenceNumber = held.sequenceNumber;
    draft.revision.advance();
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
    const draft = this.tables.draftOf(this.organizationId);
    if (
      draft === undefined ||
      !this.isShown({
        draft,
        draftRevision: judged.expectedDraftRevision,
        newestSequenceNumber: judged.expectedNewestSequenceNumber,
      })
    ) {
      return CHANGED_MEANWHILE;
    }
    this.requireFreeAuditId(operation, judged.audit);
    draft.changes = JSON.parse(judged.changesJson) as unknown;
    draft.baseSequenceNumber = judged.expectedNewestSequenceNumber;
    const draftRevision = draft.revision.advance();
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

  /** This organization's versions, newest first. */
  private versions(): HeldTranslationVersion[] {
    return this.tables.versionsOf(this.organizationId);
  }

  private newest(): HeldTranslationVersion {
    const [newest] = this.versions();
    if (newest === undefined) {
      throw new TranslationStoreError(
        "read the newest translation version",
        "unexpected-answer",
      );
    }
    return newest;
  }

  /** The newest number the organization holds, 0 for none: `coalesce(max(sequence_number), 0)` in the statements. */
  private newestSequenceNumber(): number {
    return this.versions()[0]?.sequenceNumber ?? 0;
  }

  private draft(operation: TranslationStoreOperation): HeldDraft {
    const draft = this.tables.draftOf(this.organizationId);
    if (draft === undefined) {
      throw new TranslationStoreError(operation, "unexpected-answer");
    }
    return draft;
  }

  /** Whether the draft and the newest version are still the ones the caller was shown. */
  private isShown(shown: {
    readonly draft: HeldDraft;
    readonly draftRevision: string;
    readonly newestSequenceNumber: number;
  }): boolean {
    return (
      shown.draftRevision === shown.draft.revision.current() &&
      shown.newestSequenceNumber === this.newestSequenceNumber()
    );
  }

  private find(versionId: string): HeldTranslationVersion | undefined {
    if (!isMintedId(versionId)) return undefined;
    return this.versions().find((version) => version.versionId === versionId);
  }

  private summaryOf(held: HeldTranslationVersion): TranslationVersionSummary {
    return {
      versionId: held.versionId,
      sequenceNumber: held.sequenceNumber,
      publishedAt: new Date(held.publishedAt),
      ...(held.publishedByAccountId === undefined
        ? {}
        : { publishedByAccountId: held.publishedByAccountId }),
      changeCount: held.changeCount,
      isNewest: held.sequenceNumber === this.newestSequenceNumber(),
    };
  }

  private storedVersionOf(
    held: HeldTranslationVersion,
  ): StoredTranslationVersion {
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
    if (this.tables.isAuditIdTaken(audit.id)) {
      throw new TranslationStoreError(operation, "database");
    }
  }

  private commitAudit(
    audit: TranslationAuditRecord,
    actorAccountId: string,
    stamped: Readonly<Record<string, unknown>>,
  ): void {
    this.tables.appendAuditEvent({
      organizationId: this.organizationId,
      id: audit.id,
      actorAccountId,
      action: audit.entry.action,
      detail: { ...(audit.entry.detail ?? {}), ...stamped },
    });
  }
}

/** The event without the organization it was stamped with. */
function heldEventOf({
  id,
  actorAccountId,
  action,
  detail,
}: StampedTranslationAuditEvent): HeldTranslationAuditEvent {
  return { id, actorAccountId, action, detail };
}
