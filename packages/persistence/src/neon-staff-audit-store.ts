import { reducedCauseOf } from "./migration-errors.js";
import type { ReducedCause } from "./migration-errors.js";
import {
  isMissingGrantOrTable,
  isRecord,
  pagedRowsFrom,
} from "./neon-row-guards.js";
import type { Row } from "./neon-row-guards.js";
import { ScopedExecutorError } from "./scoped-executor.js";
import type {
  NeonStatement,
  ScopedExecutor,
  StatementScope,
} from "./scoped-executor.js";
import { staffAuditPageStatement } from "./staff-audit-statements.js";
import {
  STAFF_AUDIT_PAGE_SIZE,
  StaffAuditStoreError,
  detailTextOf,
  isPreparedStaffAuditRecord,
  prepareStaffAuditRecord,
  presetIdNamedBy,
  presetRefOf,
  readingOfStoredEvent,
  requireValidPageRequest,
  wallsInColumnOrder,
} from "./staff-audit-store.js";
import type {
  PreparedStaffAuditRecord,
  StaffAuditAccountRef,
  StaffAuditDesignRef,
  StaffAuditPage,
  StaffAuditPageRequest,
  StaffAuditPageRow,
  StaffAuditPresetRef,
  StaffAuditReading,
  StaffAuditRecord,
  StaffAuditStore,
  StaffAuditStoreFailure,
  StaffAuditStoreOperation,
  StoredPresetNameColumns,
} from "./staff-audit-store.js";

/** Raised by `staffAuditInsertStatement` itself, and by nothing else in it, when it inserted no row. */
const DIVISION_BY_ZERO = "22012";

/** The latest and earliest instants a `Date` holds, in epoch milliseconds. The page reads a stamp beyond them (a year
 *  past 275760, which the server holds up to 294276, or `infinity`) as the nearest one. The SQL repeats the figure. */
const MAX_DATE_EPOCH_MS = 8.64e15;

const RECORD_OPERATION = "record a staff audit event";
const READ_OPERATION = "read the staff audit log";

/** A constraint's name is a schema identifier, not data; anything of another shape is left off the cause. */
const CONSTRAINT_NAME_SHAPE = /^[a-z][a-z0-9_]{0,62}$/;

/**
 * `StaffAuditStore` on Neon Postgres, over `staff_audit_events` (migration `0020`) joined, on read only, to `accounts`,
 * `designs` and `presets`, for the one organization its executor is bound to: it writes and lists that organization's
 * events and resolves only that organization's accounts, kitchens and presets.
 *
 * The statements write only the columns the application role is granted. None names `occurred_at`, updates, or deletes.
 * The insert has no `on conflict`: a row that cannot be written is a failure to answer, never a skipped row.
 */
export class NeonStaffAuditStore implements StaffAuditStore {
  private readonly executor: ScopedExecutor<NeonStatement>;

  constructor(executor: ScopedExecutor<NeonStatement>) {
    this.executor = executor;
  }

  /**
   * Not repeated. A repeat after a lost acknowledgement would either insert a second row for one action (a fresh id) or
   * hit the primary key (the same id, and no `on conflict`); the first over-states what was done and the second fails
   * an answer the log already holds, so the call fails closed once and the caller decides.
   */
  async record(record: StaffAuditRecord): Promise<void> {
    const prepared = prepareStaffAuditRecord(record);
    const rows = await guarded(RECORD_OPERATION, () =>
      this.executor.queryOne(
        (scope) => staffAuditInsertStatement(scope, prepared),
        { repeat: "never" },
      ),
    );
    requireOneAuditRowInserted(rows);
  }

  /** A read, so a transient failure is repeated (the executor's default). The statement is `staffAuditPageStatement`. */
  async page(request: StaffAuditPageRequest): Promise<StaffAuditPage> {
    requireValidPageRequest(request);
    const rows = await guarded(READ_OPERATION, () =>
      this.executor.queryOne((scope) =>
        staffAuditPageStatement(scope, request),
      ),
    );
    return pageFrom(rows, request.page);
  }
}

/**
 * The audit insert as one statement, for a caller's own `sql.transaction([...])` batch (a staff write commits its row
 * with the change) and for `NeonStaffAuditStore.record`. It is a builder over the executor's scope, so the row is
 * stamped with the scope's organization.
 *
 * The actor is not an argument: the row is inserted **from a select of the live session** the hash names, so the
 * session's account is the actor, and a session that is not live inserts nothing. The liveness test is the one
 * `NeonSessionStore.findLive` applies, written out here because a tagged template cannot be interpolated into another;
 * the two must change together (a statements test compares them). The session and its account must both belong to the
 * scope's organization, so another organization's session is not live here.
 *
 * A batch cannot branch on a row count between its statements, so the statement raises when it inserted anything but
 * one row: the final select divides by zero exactly then (SQLSTATE 22012), and that aborts the whole batch, the
 * caller's write included. The divisor reads the insert's own result, so the failure cannot be decided before the
 * statement runs. `staffAuditStoreErrorFrom` reads that SQLSTATE as `not-recorded`; `requireOneAuditRowInserted` checks
 * the reply of the batch that survived.
 */
export function staffAuditInsertStatement<Statement>(
  scope: StatementScope<Statement>,
  prepared: PreparedStaffAuditRecord,
): Statement {
  if (!isPreparedStaffAuditRecord(prepared)) {
    throw new StaffAuditStoreError(RECORD_OPERATION, "invalid-record", {
      refusal: "RECORD_NOT_PREPARED",
    });
  }
  const { id, sessionTokenHash, entry, designId, subjectAccountId } = prepared;
  const { organizationId } = scope;
  const lifetimes = JSON.stringify(prepared.idleLifetimeSeconds);
  return scope.sql`
    with inserted as (
      insert into staff_audit_events (id, actor_account_id, action, design_id, subject_account_id, detail, organization_id)
      select ${id}::text, s.account_id, ${entry.action}::text, ${designId}::text, ${subjectAccountId}::text,
        ${detailTextOf(entry)}::jsonb, ${organizationId}::bigint
      from account_sessions s
      join accounts a on a.id = s.account_id
      where s.token_hash = ${sessionTokenHash}
        and s.revoked_at is null
        and s.absolute_expires_at > now()
        and s.created_at >= a.password_changed_at
        and s.last_seen_at
          + ((${lifetimes}::jsonb ->> a.role)::double precision * interval '1 second') > now()
        and s.organization_id = ${organizationId}::bigint and a.organization_id = ${organizationId}::bigint
      returning id
    )
    select 1 / (select case when count(*) = 1 then 1 else 0 end from inserted) as recorded
  `;
}

/** The reply of a batch whose audit statement ran: exactly the one row the statement answers. */
export function requireOneAuditRowInserted(reply: unknown): void {
  const isTheOneRow =
    Array.isArray(reply) &&
    reply.length === 1 &&
    isRecord(reply[0]) &&
    reply[0]["recorded"] === 1;
  if (!isTheOneRow) {
    throw new StaffAuditStoreError(RECORD_OPERATION, "unexpected-answer");
  }
}

/**
 * A failure of the audit statement, or of a batch that held it, as the store error a route acts on. The failure is the
 * driver's own error or a `ScopedExecutorError` (which holds the driver's SQLSTATE in its `cause` and a violated
 * constraint's name beside it). It is read for its SQLSTATE and constraint name only and is thrown by nothing here.
 */
export function staffAuditStoreErrorFrom(
  operation: StaffAuditStoreOperation,
  failure: unknown,
): StaffAuditStoreError {
  if (isExecutorReplyNotRead(failure)) {
    return new StaffAuditStoreError(operation, "unexpected-answer");
  }
  const cause = causeOf(failure);
  return new StaffAuditStoreError(operation, failureKindOf(cause.code), {
    cause,
  });
}

function failureKindOf(sqlState: string | undefined): StaffAuditStoreFailure {
  if (isMissingGrantOrTable(sqlState)) return "unavailable";
  return sqlState === DIVISION_BY_ZERO ? "not-recorded" : "database";
}

function isExecutorReplyNotRead(failure: unknown): boolean {
  return (
    failure instanceof ScopedExecutorError &&
    failure.failure === "unexpected-answer"
  );
}

function causeOf(failure: unknown): ReducedCause & { constraint?: string } {
  const reduced =
    failure instanceof ScopedExecutorError
      ? executorCauseOf(failure)
      : (reducedCauseOf(failure).cause as ReducedCause);
  const constraint = constraintNameOf(failure);
  return constraint === undefined ? reduced : { ...reduced, constraint };
}

/** The executor built its cause already (ADR 0146); one it did not give is the executor's own type name alone. */
function executorCauseOf(failure: ScopedExecutorError): ReducedCause {
  return (
    (failure.cause as ReducedCause | undefined) ??
    (reducedCauseOf(failure).cause as ReducedCause)
  );
}

function constraintNameOf(failure: unknown): string | undefined {
  try {
    const name = (failure as { constraint?: unknown }).constraint;
    return typeof name === "string" && CONSTRAINT_NAME_SHAPE.test(name)
      ? name
      : undefined;
  } catch {
    return undefined;
  }
}

async function guarded<Result>(
  operation: StaffAuditStoreOperation,
  runQuery: () => PromiseLike<Result>,
): Promise<Result> {
  try {
    return await runQuery();
  } catch (failure) {
    throw staffAuditStoreErrorFrom(operation, failure);
  }
}

/**
 * The statement's rows: the filtered total, then one row per event, or one row with no event when the page is empty. A
 * row count above a page, or an empty reply, is a statement that did not answer as it was written.
 */
function pageFrom(rows: readonly Row[], page: number): StaffAuditPage {
  const paged = pagedRowsFrom(rows, STAFF_AUDIT_PAGE_SIZE);
  if (paged === undefined) throw unexpectedAnswer();
  return {
    total: paged.total,
    page,
    pageSize: STAFF_AUDIT_PAGE_SIZE,
    events: paged.found.map(eventFrom),
  };
}

function eventFrom(row: Row): StaffAuditPageRow {
  const id = textOf(row["id"]);
  const actorId = textOf(row["actor_account_id"]);
  if (id === null || actorId === null) throw unexpectedAnswer();
  const reading = readingOfStoredEvent(row["action"], row["detail"]);
  return {
    id,
    occurredAt: instantOf(row["occurred_ms"]),
    actor: accountRefFrom(actorId, row["actor_email"], row["actor_name"]),
    subject: optionalAccountRefFrom(
      row["subject_account_id"],
      row["subject_email"],
      row["subject_name"],
    ),
    design: designRefFrom(row),
    preset: presetRefFrom(row, reading),
    reading,
  };
}

function presetRefFrom(
  row: Row,
  reading: StaffAuditReading,
): StaffAuditPresetRef | null {
  const presetId = presetIdNamedBy(reading);
  if (presetId === null) return null;
  return presetRefOf(presetId, joinedPresetFrom(row, presetId));
}

/**
 * The columns of the preset the join found for `presetId`, or `undefined` when no row of `presets` has that id. Their
 * values are not checked here: `presetRefOf` reads a shape or a wall it cannot use as a preset with no name.
 */
function joinedPresetFrom(
  row: Row,
  presetId: string,
): StoredPresetNameColumns | undefined {
  const joinedId = textOf(row["preset_id"]);
  if (joinedId === null) return undefined;
  if (joinedId !== presetId) throw unexpectedAnswer();
  return {
    typedName: textOf(row["preset_typed_name"]),
    shape: row["preset_shape"],
    wallsMm: wallsMmFrom(row),
    finish: row["preset_finish"],
  };
}

/** Wall A, then B and C when the room has them, by position. */
function wallsMmFrom(row: Row): readonly unknown[] {
  return wallsInColumnOrder([
    row["preset_wall_a_mm"],
    row["preset_wall_b_mm"],
    row["preset_wall_c_mm"],
  ]);
}

function designRefFrom(row: Row): StaffAuditDesignRef | null {
  const id = textOf(row["design_id"]);
  if (id === null) return null;
  return {
    id,
    name: textOf(row["design_name"]),
    client: optionalAccountRefFrom(
      row["client_account_id"],
      row["client_email"],
      row["client_name"],
    ),
  };
}

function optionalAccountRefFrom(
  id: unknown,
  email: unknown,
  name: unknown,
): StaffAuditAccountRef | null {
  const accountId = textOf(id);
  return accountId === null ? null : accountRefFrom(accountId, email, name);
}

function accountRefFrom(
  id: string,
  email: unknown,
  name: unknown,
): StaffAuditAccountRef {
  return { id, email: textOf(email), name: textOf(name) };
}

/** A text column, or `null`. Any other type is not this statement's reply. */
function textOf(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== "string") throw unexpectedAnswer();
  return value;
}

/**
 * The row's instant, from epoch milliseconds in text, with a minus sign for an instant before 1970, and no further
 * from 1970 than a `Date` holds. At most 16 digits: the statement's own clamp is 8640000000000000, which has 16. Any
 * other text is not this statement's reply.
 */
function instantOf(epochMilliseconds: unknown): Date {
  if (
    typeof epochMilliseconds !== "string" ||
    !/^-?[0-9]{1,16}$/.test(epochMilliseconds)
  ) {
    throw unexpectedAnswer();
  }
  const milliseconds = Number(epochMilliseconds);
  const clamped = Math.min(
    Math.max(milliseconds, -MAX_DATE_EPOCH_MS),
    MAX_DATE_EPOCH_MS,
  );
  return new Date(clamped);
}

function unexpectedAnswer(): StaffAuditStoreError {
  return new StaffAuditStoreError(READ_OPERATION, "unexpected-answer");
}
