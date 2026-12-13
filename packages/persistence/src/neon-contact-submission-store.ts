import {
  ContactSubmissionStoreError,
  MAX_REFERENCE_PROPOSALS,
  requireValidClientRequestId,
  requireValidLookup,
  requireValidReference,
  requireValidSentReferenceRequest,
  judgeSubmission,
} from "./contact-submission-store.js";
import type {
  ContactSubmissionOperation,
  ContactSubmissionStore,
  ContactSubmissionToRecord,
  SentReferenceLookup,
  SentReferenceReader,
  SentReferenceRequest,
  SubmissionLookup,
  SubmissionLookupRequest,
  SubmissionRecording,
} from "./contact-submission-store.js";
import {
  contactSubmissionByClientRequestIdStatement,
  latestSentReferenceStatement,
  markNotifiedStatement,
  upsertContactSubmissionStatement,
} from "./contact-submission-statements.js";
import type { ProposedRecord } from "./contact-submission-statements.js";
import { reducedCauseOptionsOf } from "./executor-failure-cause.js";
import { generateSubmissionReference } from "./generate-submission-reference.js";
import type { ReducedCause } from "./migration-errors.js";
import type { Row } from "./neon-row-guards.js";
import { ScopedExecutorError } from "./scoped-executor.js";
import type {
  NeonStatement,
  StatementBuilder,
  ScopedExecutor,
} from "./scoped-executor.js";

export interface NeonContactSubmissionStoreOptions {
  /** Where each reference proposal comes from. Only a test passes one, to force a collision; production wiring passes
   *  none. A proposer never repeats a reference: `isNew` is the stored reference being this call's proposal, so a
   *  proposer that repeats itself makes a later call read as new. */
  readonly proposeReference?: () => string;
}

/** What `record` and the lookup read back: only columns the application role may `SELECT`. */
interface StoredRow {
  readonly reference: string;
  readonly is_same_payload: boolean;
  readonly is_notified: boolean;
}

interface RecordedRow extends StoredRow {
  readonly is_new: boolean;
}

/** What the sent-reference read answers: the reference alone. */
interface SentReferenceRow {
  readonly reference: string;
}

const LOOKUP_ROW_KEYS = ["is_notified", "is_same_payload", "reference"];
const SENT_REFERENCE_ROW_KEYS = ["reference"];
const RECORD_ROW_KEYS = ["is_new", ...LOOKUP_ROW_KEYS];

const UNIQUE_VIOLATION = "23505";

/** The two unique indexes over a reference: the global one stays until `0052` drops it, and `0045`'s per-organization
 *  one is what holds afterwards. Either one met is another request's reference, so the draw is made again. */
const REFERENCE_UNIQUENESS_NAMES: readonly string[] = [
  "contact_submissions_reference_is_unique",
  "contact_submissions_organization_reference_unique",
];

/**
 * `0045`'s per-organization unique index over `(organization_id, client_request_id)`. It exists in this module only for
 * the expand window: until `0052` the upsert's conflict target is the old primary key, so this index is not the
 * arbiter, and a concurrent record of the same id in the same organization meets it as a plain 23505 instead of the
 * do-update. The upsert is idempotent per (organization, id), so one send again answers the replay. W8a's `0052`
 * removes this constant and its use, and switches the statement's target back to
 * `(organization_id, client_request_id)`.
 */
const EXPAND_WINDOW_NON_ARBITER_NAME =
  "contact_submissions_organization_client_request_id_unique";

/** What a send that lost a same-id race to a concurrent record answers, so `record` sends it once more. */
const LOST_SAME_ID_RACE = Symbol("lost same-id race");

/** What a draw that met another request's reference answers, so the loop draws again. */
const REFERENCE_COLLISION = Symbol("reference collision");

/** What the upsert answers: its rows, or one of its two expected failures as a value. */
type UpsertOutcome =
  | object[]
  | typeof REFERENCE_COLLISION
  | typeof LOST_SAME_ID_RACE;

/** What one send of a proposal comes to: the recording, or one of the upsert's expected failures. */
type RecordingOutcome =
  | SubmissionRecording
  | typeof REFERENCE_COLLISION
  | typeof LOST_SAME_ID_RACE;

/**
 * `ContactSubmissionStore` on Neon Postgres, storing in `contact_submissions` (migration `0008`), for the one
 * organization its executor is bound to (ADR 0197): a request, a reference and a mark of another organization are not
 * found, conflicted with or marked. It holds no secret and reads no variable, and it logs nothing.
 *
 * Every call is one executor transaction with the executor's default repeat policy (ADR 0145): a look-up, a mark and a
 * sent-reference read are safe to send again, and so is the upsert, whose proposal is drawn once before the call and is
 * the same on a repeat, so a statement that landed still answers new. No call asks for an isolation level, as none did
 * before the executor.
 */
export class NeonContactSubmissionStore
  implements ContactSubmissionStore, SentReferenceReader
{
  private readonly executor: ScopedExecutor<NeonStatement>;
  private readonly proposeReference: () => string;

  constructor(
    executor: ScopedExecutor<NeonStatement>,
    {
      proposeReference = generateSubmissionReference,
    }: NeonContactSubmissionStoreOptions = {},
  ) {
    this.executor = executor;
    this.proposeReference = proposeReference;
  }

  async lookUp(request: SubmissionLookupRequest): Promise<SubmissionLookup> {
    requireValidLookup(request);
    const rows = await this.queryRows("look up a request", (scope) =>
      contactSubmissionByClientRequestIdStatement(scope, request),
    );
    const [row, ...others] = rows;
    if (row === undefined) return { kind: "absent" };
    return storedOrConflict(requireStoredRow(row, others, "look up a request"));
  }

  /**
   * One statement answers a new request, a replay and a conflict: the update changes nothing, so a replay returns the
   * stored row. A reference that is another request's is the only failure drawn again, with a new proposal; a repeated
   * statement after a lost reply re-sends the same one, so a statement that landed still answers new (ADR 0145). The
   * document the statement carries is the text handed in, which the shared check refused unless it is exactly what
   * `JSON.stringify` makes of its own parsed value; the priced design is walked as a value and then encoded once.
   */
  async record(
    submission: ContactSubmissionToRecord,
  ): Promise<SubmissionRecording> {
    const { snapshotJson } = judgeSubmission(submission);
    let hasResentAfterRace = false;
    for (let proposal = 0; proposal < MAX_REFERENCE_PROPOSALS; proposal += 1) {
      const reference = this.proposeReference();
      requireValidReference(reference);
      const proposed = { submission, snapshotJson, reference };
      let outcome = await this.recordProposing(proposed);
      if (outcome === LOST_SAME_ID_RACE && !hasResentAfterRace) {
        hasResentAfterRace = true;
        outcome = await this.recordProposing(proposed);
      }
      if (outcome === LOST_SAME_ID_RACE) break;
      if (outcome !== REFERENCE_COLLISION) return outcome;
    }
    throw new ContactSubmissionStoreError("record a request");
  }

  /**
   * Sets the mark once: a second mark keeps the first instant, and the row is found by its organization and request id.
   */
  async markNotified(clientRequestId: string): Promise<void> {
    requireValidClientRequestId(clientRequestId);
    const rows = await this.queryRows("mark a request notified", (scope) =>
      markNotifiedStatement(scope, clientRequestId),
    );
    if (rows.length !== 1) {
      throw new ContactSubmissionStoreError("mark a request notified");
    }
  }

  async findSentReference(
    request: SentReferenceRequest,
  ): Promise<SentReferenceLookup> {
    requireValidSentReferenceRequest(request);
    const rows = await this.queryRows("find a sent reference", (scope) =>
      latestSentReferenceStatement(scope, request),
    );
    const [row, ...others] = rows;
    if (row === undefined) return { kind: "none" };
    return {
      kind: "sent",
      reference: requireSentReferenceRow(row, others).reference,
    };
  }

  private async recordProposing(
    proposed: ProposedRecord,
  ): Promise<RecordingOutcome> {
    const outcome = await this.queryUpsertOutcome("record a request", (scope) =>
      upsertContactSubmissionStatement(scope, proposed),
    );
    return typeof outcome === "symbol" ? outcome : recordedFrom(outcome);
  }

  /** The rows of one statement, or the store error: nothing the driver threw or answered leaves this module. */
  private async queryRows(
    operation: ContactSubmissionOperation,
    build: StatementBuilder<NeonStatement>,
  ): Promise<object[]> {
    const reply = await this.executor
      .queryOne(build)
      .catch((failure: unknown) => {
        throw storeErrorFrom(operation, failure);
      });
    return rowsOf(reply, operation);
  }

  /** {@link queryRows} for the upsert, whose two expected failures are answered as values for `record` to act on: the
   *  reference's collision (draw again) and a lost same-id race (send once more). */
  private async queryUpsertOutcome(
    operation: ContactSubmissionOperation,
    build: StatementBuilder<NeonStatement>,
  ): Promise<UpsertOutcome> {
    let reply: readonly Row[];
    try {
      reply = await this.executor.queryOne(build);
    } catch (failure) {
      if (isReferenceCollision(failure)) return REFERENCE_COLLISION;
      if (isLostSameIdRace(failure)) return LOST_SAME_ID_RACE;
      throw storeErrorFrom(operation, failure);
    }
    return rowsOf(reply, operation);
  }
}

/** Whether a failure is the reference's collision: the executor kept the SQLSTATE in its cause and the violated
 *  index's name beside it, both plain values. */
function isReferenceCollision(failure: unknown): boolean {
  return (
    isUniqueViolation(failure) &&
    REFERENCE_UNIQUENESS_NAMES.includes(failure.constraint ?? "")
  );
}

/** Whether a failure is the non-arbiter per-organization index met by a concurrent record of the same id. */
function isLostSameIdRace(failure: unknown): boolean {
  return (
    isUniqueViolation(failure) &&
    failure.constraint === EXPAND_WINDOW_NON_ARBITER_NAME
  );
}

function isUniqueViolation(failure: unknown): failure is ScopedExecutorError {
  return (
    failure instanceof ScopedExecutorError &&
    failure.failure === "database" &&
    (failure.cause as ReducedCause | undefined)?.code === UNIQUE_VIOLATION
  );
}

/**
 * The store error for a failure of the executor, holding the `ReducedCause` it kept (ADR 0146 B3). A failure that is
 * not the executor's (a reply whose rows throw when read) or whose reply was not the shape asked for is a reply this
 * store cannot read, and no word of it is kept.
 */
function storeErrorFrom(
  operation: ContactSubmissionOperation,
  failure: unknown,
): ContactSubmissionStoreError {
  if (
    !(failure instanceof ScopedExecutorError) ||
    failure.failure === "unexpected-answer"
  ) {
    return new ContactSubmissionStoreError(operation);
  }
  return new ContactSubmissionStoreError(
    operation,
    reducedCauseOptionsOf(failure),
  );
}

/** A reply is copied row by row in one guarded step, so a row that throws when read is the store error with no cause,
 *  and everything after reads plain data. */
function rowsOf(
  reply: readonly Row[],
  operation: ContactSubmissionOperation,
): object[] {
  try {
    return Array.from(reply, (row) => ({ ...row }));
  } catch {
    throw new ContactSubmissionStoreError(operation);
  }
}

function recordedFrom(rows: readonly object[]): SubmissionRecording {
  const [row, ...others] = rows;
  const recorded = requireRecordedRow(row, others);
  if (!recorded.is_same_payload) return { kind: "conflict" };
  return {
    kind: "stored",
    reference: recorded.reference,
    isNew: recorded.is_new,
    isNotified: recorded.is_notified,
  };
}

function storedOrConflict(row: StoredRow): SubmissionLookup {
  if (!row.is_same_payload) return { kind: "conflict" };
  return {
    kind: "stored",
    reference: row.reference,
    isNotified: row.is_notified,
  };
}

function requireRecordedRow(
  row: object | undefined,
  others: readonly object[],
): RecordedRow {
  if (row === undefined || others.length > 0 || !isRecordedRow(row)) {
    throw new ContactSubmissionStoreError("record a request");
  }
  return row;
}

function requireStoredRow(
  row: object,
  others: readonly object[],
  operation: ContactSubmissionOperation,
): StoredRow {
  if (others.length > 0 || !isStoredRow(row)) {
    throw new ContactSubmissionStoreError(operation);
  }
  return row;
}

function requireSentReferenceRow(
  row: object,
  others: readonly object[],
): SentReferenceRow {
  if (others.length > 0 || !isSentReferenceRow(row)) {
    throw new ContactSubmissionStoreError("find a sent reference");
  }
  return row;
}

function isSentReferenceRow(row: object): row is SentReferenceRow {
  return (
    hasExactlyKeys(row, SENT_REFERENCE_ROW_KEYS) &&
    isReference((row as SentReferenceRow).reference)
  );
}

function isRecordedRow(row: object): row is RecordedRow {
  return (
    hasExactlyKeys(row, RECORD_ROW_KEYS) &&
    hasStoredColumns(row) &&
    typeof (row as RecordedRow).is_new === "boolean"
  );
}

function isStoredRow(row: object): row is StoredRow {
  return hasExactlyKeys(row, LOOKUP_ROW_KEYS) && hasStoredColumns(row);
}

function hasStoredColumns(row: object): boolean {
  const { reference, is_same_payload, is_notified } = row as StoredRow;
  return (
    isReference(reference) &&
    typeof is_same_payload === "boolean" &&
    typeof is_notified === "boolean"
  );
}

function isReference(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    requireValidReference(value);
    return true;
  } catch {
    return false;
  }
}

function hasExactlyKeys(row: object, keys: readonly string[]): boolean {
  return Object.keys(row).sort().join() === [...keys].sort().join();
}
