import { isRequestStatus } from "@lemnaria/configurator-domain";
import type {
  RequestStatus,
  StaffAuditEntry,
} from "@lemnaria/configurator-domain";
import { nanoid } from "nanoid";

import { reducedCauseOf } from "./migration-errors.js";
import type { ReducedCause } from "./migration-errors.js";
import { instantFromEpochMilliseconds } from "./neon-row-guards.js";
import type { Row } from "./neon-row-guards.js";
import {
  requireOneAuditRowInserted,
  staffAuditInsertStatement,
  staffAuditStoreErrorFrom,
} from "./neon-staff-audit-store.js";
import { ScopedExecutorError } from "./scoped-executor.js";
import type {
  NeonStatement,
  ScopedExecutor,
  StatementBuilder,
} from "./scoped-executor.js";
import {
  StaffAuditStoreError,
  prepareStaffAuditRecord,
} from "./staff-audit-store.js";
import type {
  PreparedStaffAuditRecord,
  StaffAuditAccountRef,
} from "./staff-audit-store.js";
import {
  KITCHEN_NOT_IN_STATE,
  KITCHEN_NOT_VISIBLE,
  STATUS_MOVED,
  addNoteStatement,
  saveStatusStatement,
  sessionStatementInputOf,
  statusFactsStatement,
  unhideStatement,
} from "./staff-kitchen-actions-statements.js";
import {
  StaffKitchenActionError,
  actionErrorFromAudit,
  decideStatusSave,
  isActionableDesignId,
  requireJudgedNoteText,
  requireListedRequestStatus,
  requireListedSeenStatus,
} from "./staff-kitchen-actions-store.js";
import type {
  AddStaffNoteRequest,
  AddStaffNoteResult,
  SavedRequestStatus,
  SetRequestStatusRequest,
  SetRequestStatusResult,
  StaffActingSession,
  StaffKitchenActionOperation,
  StaffKitchenActionsStore,
  UnhideKitchenRequest,
  UnhideKitchenResult,
} from "./staff-kitchen-actions-store.js";
import type { StaffKitchenNote } from "./staff-kitchen-reader.js";

const ADD_NOTE = "add a staff note";
const SET_STATUS = "set a request status";
const UNHIDE = "unhide a kitchen";

type WriteRefusal = "kitchen-not-found" | "wrong-state" | "changed-meanwhile";

const WRITE_REFUSAL_BY_SQLSTATE: Readonly<Record<string, WriteRefusal>> = {
  [KITCHEN_NOT_VISIBLE]: "kitchen-not-found",
  [KITCHEN_NOT_IN_STATE]: "wrong-state",
  [STATUS_MOVED]: "changed-meanwhile",
};

/** The refusals each write can raise; a SQLSTATE of another write's is not read as a refusal here, only as a failure. */
const REFUSALS_OF: Readonly<
  Record<StaffKitchenActionOperation, readonly WriteRefusal[]>
> = {
  [ADD_NOTE]: ["kitchen-not-found"],
  [SET_STATUS]: ["kitchen-not-found", "wrong-state", "changed-meanwhile"],
  [UNHIDE]: ["kitchen-not-found", "wrong-state"],
};

/** Never repeated (the event id is minted once), and in READ COMMITTED, which the batch asked before the executor. */
const BATCH_OPTIONS = { repeat: "never", isolation: "ReadCommitted" } as const;

type BatchOutcome =
  | { readonly kind: "committed"; readonly writeRows: readonly Row[] }
  | { readonly kind: "refused"; readonly refusal: WriteRefusal };

/**
 * `StaffKitchenActionsStore` on Neon Postgres, over `design_notes`, `design_request_states` and `designs`, with the audit
 * row of `staff_audit_events` (migrations `0020`-`0022`), for the one organization its executor is bound to. Every
 * statement is a tagged-template `sql`, which parameterises values, built over the executor's scope.
 *
 * Each write is **one executor transaction of two statements**: the audit insert (`staffAuditInsertStatement`, which
 * takes the actor from the live session and raises 22012 when there is none) and the staff write. The batch is never
 * retried: the event id is minted once and the repeat of a batch whose acknowledgement was lost would insert a second
 * row or hit the primary key. A plain read before a write (the status read) may be retried, because it writes nothing.
 *
 * The note and status writes take the author or the changing account from the same live session in their own statement,
 * insert nothing unless that session, a kitchen staff can see and (for a status) a sent kitchen are all found, and raise
 * a SQLSTATE of their own when one is missing. The unhide names no account, so it does not repeat the session test: the
 * audit statement, taken first in the same transaction, has proved the actor live or aborted the batch. In every write the
 * audit row never commits for a change that was not made. It writes the columns the
 * application role is granted, none other (no `created_at` of a note; `changed_at` is the literal `now()`, never a
 * bound value). The visibility test is the reader's, written out again: a kitchen its client did not delete that is
 * sent or owned by an account.
 */
export class NeonStaffKitchenActionsStore implements StaffKitchenActionsStore {
  private readonly executor: ScopedExecutor<NeonStatement>;

  constructor(executor: ScopedExecutor<NeonStatement>) {
    this.executor = executor;
  }

  async addNote(request: AddStaffNoteRequest): Promise<AddStaffNoteResult> {
    const { session, designId, text } = request;
    requireJudgedNoteText(text);
    if (!isActionableDesignId(designId)) return { kind: "kitchen-not-found" };
    const audit = prepareAudit(ADD_NOTE, session, designId, {
      action: "note-added",
      detail: null,
    });
    const noteId = nanoid();
    const outcome = await this.commit(ADD_NOTE, audit, (scope) =>
      addNoteStatement(scope, { noteId, designId, text, session: audit }),
    );
    if (outcome.kind === "refused") return { kind: "kitchen-not-found" };
    return { kind: "added", note: noteFrom(outcome.writeRows, noteId, text) };
  }

  /**
   * Reads the kitchen's status first (a plain read, retried like any other), decides on it, and then writes with the
   * status it read as a condition of the write, so the audit row's `from` is the status the write replaced and not one
   * a concurrent save changed in between: a save that finds the status moved writes nothing and answers
   * `changed-meanwhile`. So does a save made against a status (`seenStatus`) other than the one it read, which is a
   * change made since the page read the kitchen. A save of the status the kitchen already shows writes nothing and no
   * audit row.
   */
  async setStatus(
    request: SetRequestStatusRequest,
  ): Promise<SetRequestStatusResult> {
    const { session, designId, status, seenStatus } = request;
    requireListedRequestStatus(status);
    requireListedSeenStatus(seenStatus);
    if (!isActionableDesignId(designId)) return { kind: "kitchen-not-found" };
    const checked = prepareAudit(SET_STATUS, session, designId, {
      action: "status-changed",
      detail: { from: "new", to: status },
    });
    const found = await this.readStatusFacts(designId, checked);
    const decision = decideStatusSave({
      kitchen: found.kitchen,
      requested: status,
      seen: seenStatus,
    });
    if (decision.kind === "unchanged") {
      return { kind: "unchanged", current: found.current };
    }
    if (decision.kind !== "write") return { kind: decision.kind };
    const audit = prepareAudit(SET_STATUS, session, designId, {
      action: "status-changed",
      detail: { from: decision.from, to: status },
    });
    const outcome = await this.commit(SET_STATUS, audit, (scope) =>
      saveStatusStatement(scope, {
        designId,
        status,
        expectedStored: decision.expectedStored,
        session: audit,
      }),
    );
    return savedOrRefused(outcome, status);
  }

  async unhide(request: UnhideKitchenRequest): Promise<UnhideKitchenResult> {
    const { session, designId } = request;
    if (!isActionableDesignId(designId)) return { kind: "kitchen-not-found" };
    const audit = prepareAudit(UNHIDE, session, designId, {
      action: "kitchen-unhidden",
      detail: null,
    });
    const outcome = await this.commit(UNHIDE, audit, (scope) =>
      unhideStatement(scope, designId),
    );
    if (outcome.kind === "committed") {
      requireUnhiddenRow(outcome.writeRows, designId);
      return { kind: "unhidden" };
    }
    return outcome.refusal === "wrong-state"
      ? { kind: "not-hidden" }
      : { kind: "kitchen-not-found" };
  }

  /** The kitchen's side of a status save, with the session test the write repeats: a call with no live session is
   *  refused here before it learns anything of the kitchen. */
  private async readStatusFacts(
    designId: string,
    session: StaffActingSession,
  ): Promise<StatusFacts> {
    const input = sessionStatementInputOf(session);
    const rows = await this.queryRows(SET_STATUS, (scope) =>
      statusFactsStatement(scope, designId, input),
    );
    return statusFactsFrom(rows);
  }

  /**
   * The audit insert first, then the write, in one transaction, never retried. The audit statement reads the session, so
   * a call with no live session raises 22012 before the write is looked at. A SQLSTATE the write raised on purpose is a
   * refusal; anything else is a failure with a built cause.
   */
  private async commit(
    operation: StaffKitchenActionOperation,
    audit: PreparedStaffAuditRecord,
    writeStatement: StatementBuilder<NeonStatement>,
  ): Promise<BatchOutcome> {
    let replies: readonly (readonly Row[])[];
    try {
      replies = await this.executor.queryAll(
        (scope) => [
          staffAuditInsertStatement(scope, audit),
          writeStatement(scope),
        ],
        BATCH_OPTIONS,
      );
    } catch (failure) {
      return refusalOrFailure(operation, failure);
    }
    return committedFrom(operation, replies);
  }

  private async queryRows(
    operation: StaffKitchenActionOperation,
    statement: StatementBuilder<NeonStatement>,
  ): Promise<readonly Row[]> {
    try {
      return await this.executor.queryOne(statement);
    } catch (failure) {
      throw failureFrom(operation, failure);
    }
  }
}

function prepareAudit(
  operation: StaffKitchenActionOperation,
  session: StaffActingSession,
  designId: string,
  entry: StaffAuditEntry,
): PreparedStaffAuditRecord {
  try {
    return prepareStaffAuditRecord({
      sessionTokenHash: session.sessionTokenHash,
      idleLifetimeSeconds: session.idleLifetimeSeconds,
      entry,
      designId,
      subjectAccountId: null,
    });
  } catch (refusal) {
    if (refusal instanceof StaffAuditStoreError) {
      throw actionErrorFromAudit(operation, refusal);
    }
    throw refusal;
  }
}

function refusalOrFailure(
  operation: StaffKitchenActionOperation,
  failure: unknown,
): BatchOutcome {
  const refusal = writeRefusalOf(failure);
  if (refusal !== undefined && REFUSALS_OF[operation].includes(refusal)) {
    return { kind: "refused", refusal };
  }
  throw failureFrom(operation, failure);
}

function writeRefusalOf(failure: unknown): WriteRefusal | undefined {
  const code = sqlStateOf(failure);
  return code === undefined ? undefined : WRITE_REFUSAL_BY_SQLSTATE[code];
}

/** The executor keeps the driver's SQLSTATE in its error's `cause` (ADR 0146); any other failure is reduced here. */
function sqlStateOf(failure: unknown): string | undefined {
  const cause =
    failure instanceof ScopedExecutorError
      ? (failure.cause as ReducedCause | undefined)
      : (reducedCauseOf(failure).cause as ReducedCause);
  return cause?.code;
}

/** The failure with a built cause (type name, SQLSTATE, constraint name): the audit store's reading of a driver error,
 *  which is also how 42501 and 42P01 become `unavailable` and 22012 `not-recorded`. */
function failureFrom(
  operation: StaffKitchenActionOperation,
  failure: unknown,
): StaffKitchenActionError {
  return actionErrorFromAudit(
    operation,
    staffAuditStoreErrorFrom("record a staff audit event", failure),
  );
}

function committedFrom(
  operation: StaffKitchenActionOperation,
  replies: readonly (readonly Row[])[],
): BatchOutcome {
  const [auditRows, writeRows, ...rest] = replies;
  if (auditRows === undefined || writeRows === undefined || rest.length > 0) {
    throw unexpectedAnswer(operation);
  }
  requireAuditRow(operation, auditRows);
  return { kind: "committed", writeRows };
}

/** The audit statement's own element of the batch reply, as the audit store's helper reads it. */
function requireAuditRow(
  operation: StaffKitchenActionOperation,
  auditReply: readonly Row[],
): void {
  try {
    requireOneAuditRowInserted(auditReply);
  } catch (failure) {
    if (failure instanceof StaffAuditStoreError) {
      throw actionErrorFromAudit(operation, failure);
    }
    throw failure;
  }
}

function unexpectedAnswer(
  operation: StaffKitchenActionOperation,
): StaffKitchenActionError {
  return new StaffKitchenActionError(operation, "unexpected-answer");
}

function noteFrom(
  rows: readonly Row[],
  noteId: string,
  text: string,
): StaffKitchenNote {
  const row = onlyRow(rows, ADD_NOTE);
  if (row["id"] !== noteId || row["body"] !== text) {
    throw unexpectedAnswer(ADD_NOTE);
  }
  return {
    id: noteId,
    text,
    createdAt: instantOf(row["created_ms"], ADD_NOTE),
    author: accountRefFrom(
      requiredText(row["author_account_id"], ADD_NOTE),
      row["author_email"],
      row["author_name"],
      ADD_NOTE,
    ),
  };
}

function requireUnhiddenRow(rows: readonly Row[], designId: string): void {
  if (onlyRow(rows, UNHIDE)["id"] !== designId) throw unexpectedAnswer(UNHIDE);
}

function savedOrRefused(
  outcome: BatchOutcome,
  requested: RequestStatus,
): SetRequestStatusResult {
  if (outcome.kind === "refused") return resultOfRefusedSave(outcome.refusal);
  const row = onlyRow(outcome.writeRows, SET_STATUS);
  const saved = savedStatusFrom(row, row["status"]);
  if (saved?.value !== requested) throw unexpectedAnswer(SET_STATUS);
  return { kind: "saved", saved };
}

function resultOfRefusedSave(refusal: WriteRefusal): SetRequestStatusResult {
  if (refusal === "changed-meanwhile") return { kind: "changed-meanwhile" };
  return refusal === "wrong-state"
    ? { kind: "not-sent" }
    : { kind: "kitchen-not-found" };
}

interface StatusFacts {
  readonly kitchen: {
    readonly isSent: boolean;
    readonly storedStatus: string | null;
  } | null;
  readonly current: SavedRequestStatus | null;
}

function statusFactsFrom(rows: readonly Row[]): StatusFacts {
  const row = onlyRow(rows, SET_STATUS);
  if (row["is_session_live"] !== true) {
    throw new StaffKitchenActionError(SET_STATUS, "not-recorded");
  }
  const isSent = row["is_sent"];
  if (isSent === null) return { kitchen: null, current: null };
  if (typeof isSent !== "boolean") throw unexpectedAnswer(SET_STATUS);
  const storedStatus = optionalText(row["stored_status"], SET_STATUS);
  return {
    kitchen: { isSent, storedStatus },
    current: savedStatusFrom(row, storedStatus),
  };
}

/** The saved status of a row that holds one, or `null` for a row without or for a stored text outside the list (which
 *  `decideStatusSave` answers on its own, and which is not read as any status). */
function savedStatusFrom(row: Row, value: unknown): SavedRequestStatus | null {
  if (!isRequestStatus(value)) return null;
  return {
    value,
    by: accountRefFrom(
      requiredText(row["changed_by_account_id"], SET_STATUS),
      row["changed_by_email"],
      row["changed_by_name"],
      SET_STATUS,
    ),
    at: instantOf(row["changed_ms"], SET_STATUS),
  };
}

function onlyRow(
  rows: readonly Row[],
  operation: StaffKitchenActionOperation,
): Row {
  const [row, ...others] = rows;
  if (row === undefined || others.length > 0) throw unexpectedAnswer(operation);
  return row;
}

function accountRefFrom(
  id: string,
  email: unknown,
  name: unknown,
  operation: StaffKitchenActionOperation,
): StaffAuditAccountRef {
  return {
    id,
    email: optionalText(email, operation),
    name: optionalText(name, operation),
  };
}

function requiredText(
  value: unknown,
  operation: StaffKitchenActionOperation,
): string {
  if (typeof value !== "string") throw unexpectedAnswer(operation);
  return value;
}

/** A text column, or `null`. Any other type is not this statement's reply. */
function optionalText(
  value: unknown,
  operation: StaffKitchenActionOperation,
): string | null {
  return value === null ? null : requiredText(value, operation);
}

function instantOf(
  epochMilliseconds: unknown,
  operation: StaffKitchenActionOperation,
): Date {
  const instant = instantFromEpochMilliseconds(epochMilliseconds);
  if (instant === undefined) throw unexpectedAnswer(operation);
  return instant;
}
