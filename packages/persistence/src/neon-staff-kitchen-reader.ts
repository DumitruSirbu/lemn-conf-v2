import {
  PRICE_BOOK_CURRENCY,
  STAFF_KITCHEN_PAGE_SIZE,
  migrateDesign,
} from "@lemnaria/configurator-domain";
import type {
  Design,
  StaffKitchenQuery,
  StaffKitchenVisibility,
} from "@lemnaria/configurator-domain";

import { isDesignRevision } from "./design-revision.js";
import type { DesignRevision } from "./design-revision.js";
import { reducedCauseOptionsOf } from "./executor-failure-cause.js";
import {
  instantFromEpochMilliseconds,
  isCount,
  isMissingGrantOrTable,
  pagedRowsFrom,
} from "./neon-row-guards.js";
import type { Row } from "./neon-row-guards.js";
import { ScopedExecutorError } from "./scoped-executor.js";
import type {
  NeonStatement,
  ScopedExecutor,
  StatementListBuilder,
} from "./scoped-executor.js";
import type { StaffAuditAccountRef } from "./staff-audit-store.js";
import {
  NOTES_READ_LIMIT,
  StaffKitchenReaderError,
  isWellFormedDesignId,
  requireValidStaffKitchenQuery,
  sentCabinetLinesFrom,
  shownStaffStatusOf,
} from "./staff-kitchen-reader.js";
import type {
  StaffKitchenClient,
  StaffKitchenDetail,
  StaffKitchenDetailClient,
  StaffKitchenNote,
  StaffKitchenPage,
  StaffKitchenReader,
  StaffKitchenReaderFailure,
  StaffKitchenReaderOperation,
  StaffKitchenReading,
  StaffKitchenRequest,
  StaffKitchenSentTotal,
  StaffKitchenStatus,
  StaffListedKitchen,
} from "./staff-kitchen-reader.js";
import {
  staffChangedCountStatement,
  staffKitchenListStatement,
  staffKitchenNotesStatement,
  staffKitchenStatement,
} from "./staff-kitchen-statements.js";

const LIST_OPERATION = "list staff kitchens";
const COUNT_OPERATION = "count changed staff kitchens";
const READ_OPERATION = "read a staff kitchen";

/** The text of a stored total: a whole number, no sign and no fraction, as `jsonb` prints an integer. */
const WHOLE_NUMBER_TEXT = /^(0|[1-9][0-9]*)$/;

/**
 * `StaffKitchenReader` on Neon Postgres, over `designs`, joined to `accounts`, `design_request_states`,
 * `design_staff_seen`, `contact_submissions` and `contact_submission_views`, and reading `design_notes` (migrations
 * `0008`, `0010`, `0012`, `0015`-`0017`, `0021`, `0022`, `0026`). Every statement is a read, written in
 * `staff-kitchen-statements.ts`, and each reads only the organization its executor is bound to: the kitchens, requests,
 * statuses, notes and seen marks of another organization are not found, listed or counted.
 *
 * Every call is one executor transaction with the executor's default repeat policy: a read is safe to send again, and a
 * transient failure is repeated by the executor and not here. The reader asks for no isolation level, as it asked for
 * none before the executor.
 *
 * A kitchen its client deleted is excluded by every statement; one it hid is not. The `contact_submissions` clause
 * names only the seven columns the application role may select (the reader uses `client_request_id`, `design_id`,
 * `design_revision` and `created_at`, and never `reference`) and `priced`, the one column `0026`'s grant adds, of which it
 * takes the total, the currency and the cabinet lines, never a column the client typed; `accounts` is read for its
 * e-mail, name and phone, and for its postal address by the kitchen's statement alone. Whether a kitchen changed after
 * staff saw it is judged in SQL, and the revision stays opaque here.
 */
export class NeonStaffKitchenReader implements StaffKitchenReader {
  private readonly executor: ScopedExecutor<NeonStatement>;

  constructor(executor: ScopedExecutor<NeonStatement>) {
    this.executor = executor;
  }

  /** One statement carries the page and the count, so `total` and the kitchens come from one snapshot. */
  async listPage(
    query: StaffKitchenQuery,
    visibility: StaffKitchenVisibility,
  ): Promise<StaffKitchenPage> {
    requireValidStaffKitchenQuery(query);
    const [rows] = await this.readStatements(LIST_OPERATION, (scope) => [
      staffKitchenListStatement(scope, query, visibility),
    ]);
    return pageFrom(rowsOf(rows, LIST_OPERATION), query.page);
  }

  async countChanged(): Promise<number> {
    const [rows] = await this.readStatements(COUNT_OPERATION, (scope) => [
      staffChangedCountStatement(scope),
    ]);
    return changedCountFrom(rowsOf(rows, COUNT_OPERATION));
  }

  /**
   * The kitchen and its notes are asked in one transaction, so a read is one round trip long (the two statements take
   * their own snapshots under READ COMMITTED, as the two reads did before the executor); the notes of an id that finds
   * no kitchen are dropped unread. A malformed id sends no statement.
   */
  async readOne(
    designId: string,
    visibility: StaffKitchenVisibility,
  ): Promise<StaffKitchenReading> {
    if (!isWellFormedDesignId(designId)) return { kind: "none" };
    const [kitchenRows, noteRows] = await this.readStatements(
      READ_OPERATION,
      (scope) => [
        staffKitchenStatement(scope, designId, visibility),
        staffKitchenNotesStatement(scope, designId),
      ],
    );
    const row = oneRowOrNone(rowsOf(kitchenRows, READ_OPERATION));
    if (row === undefined) return { kind: "none" };
    return {
      kind: "found",
      kitchen: detailFrom(row, rowsOf(noteRows, READ_OPERATION)),
    };
  }

  /** The rows of each statement, or the store error holding a built cause: nothing the driver threw or answered leaves
   *  this module (ADR 0146 B3). */
  private async readStatements(
    operation: StaffKitchenReaderOperation,
    build: StatementListBuilder<NeonStatement>,
  ): Promise<readonly (readonly Row[])[]> {
    try {
      return await this.executor.queryAll(build);
    } catch (failure) {
      throw readerErrorFrom(operation, failure);
    }
  }
}

/** An executor that answers fewer statements than were sent is a reply this reader cannot read. */
function rowsOf(
  rows: readonly Row[] | undefined,
  operation: StaffKitchenReaderOperation,
): readonly Row[] {
  if (rows === undefined) throw unexpectedAnswer(operation);
  return rows;
}

/**
 * A failure the executor wrapped holds the driver's SQLSTATE in its `cause` (ADR 0146). Anything else was thrown while
 * a reply was read (a row whose field throws), so it is a reply this reader cannot read, and no word of it is kept.
 */
function readerErrorFrom(
  operation: StaffKitchenReaderOperation,
  failure: unknown,
): StaffKitchenReaderError {
  if (!(failure instanceof ScopedExecutorError)) {
    return unexpectedAnswer(operation);
  }
  if (failure.failure === "unexpected-answer")
    return unexpectedAnswer(operation);
  const options = reducedCauseOptionsOf(failure);
  return new StaffKitchenReaderError(
    operation,
    failureKindOf(options.cause?.code),
    options,
  );
}

function failureKindOf(
  sqlState: string | undefined,
): StaffKitchenReaderFailure {
  return isMissingGrantOrTable(sqlState) ? "unavailable" : "database";
}

function unexpectedAnswer(
  operation: StaffKitchenReaderOperation,
): StaffKitchenReaderError {
  return new StaffKitchenReaderError(operation, "unexpected-answer");
}

function pageFrom(rows: readonly Row[], page: number): StaffKitchenPage {
  const paged = pagedRowsFrom(rows, STAFF_KITCHEN_PAGE_SIZE);
  const changedCount = rows[0]?.["changed_count"];
  if (paged === undefined || !isCount(changedCount)) {
    throw unexpectedAnswer(LIST_OPERATION);
  }
  return {
    total: paged.total,
    changedCount,
    page,
    pageSize: STAFF_KITCHEN_PAGE_SIZE,
    kitchens: paged.found.map(listedKitchenFrom),
  };
}

function changedCountFrom(rows: readonly Row[]): number {
  const [row, ...others] = rows;
  const changedCount = row?.["changed_count"];
  if (others.length > 0 || !isCount(changedCount)) {
    throw unexpectedAnswer(COUNT_OPERATION);
  }
  return changedCount;
}

function listedKitchenFrom(row: Row): StaffListedKitchen {
  const operation = LIST_OPERATION;
  const isSent = requiredBoolean(row["is_sent"], operation);
  return {
    id: requiredText(row["id"], operation),
    name: optionalText(row["name"], operation),
    design: readableDesignOrNull(row["schema_version"], row["document"]),
    client: clientFrom(row, operation),
    isSent,
    isHidden: requiredBoolean(row["is_hidden"], operation),
    sentAt: optionalInstant(row["sent_ms"], operation),
    updatedAt: requiredInstant(row["updated_ms"], operation),
    requestStatus: shownStaffStatusOf({
      isSent,
      storedStatus: optionalText(row["stored_status"], operation),
    }),
    isChangedSinceSeen: requiredBoolean(row["is_changed"], operation),
    seenAt: optionalInstant(row["seen_ms"], operation),
  };
}

function oneRowOrNone(rows: readonly Row[]): Row | undefined {
  const [row, ...others] = rows;
  if (others.length > 0) throw unexpectedAnswer(READ_OPERATION);
  return row;
}

/** The statement asks for one note more than the limit; that extra row only says that some were left out. */
function detailFrom(row: Row, noteRows: readonly Row[]): StaffKitchenDetail {
  const operation = READ_OPERATION;
  const isSent = requiredBoolean(row["is_sent"], operation);
  return {
    id: requiredText(row["id"], operation),
    name: optionalText(row["name"], operation),
    revision: revisionFrom(row["revision"], operation),
    isChangedSinceSeen: requiredBoolean(
      row["is_changed_since_seen"],
      operation,
    ),
    design: readableDesignOrNull(row["schema_version"], row["document"]),
    isSent,
    isHidden: requiredBoolean(row["is_hidden"], operation),
    sentAt: optionalInstant(row["sent_ms"], operation),
    updatedAt: requiredInstant(row["updated_ms"], operation),
    client: detailClientFrom(row, operation),
    request: requestFrom(row, operation),
    sentTotal: sentTotalFrom(row, operation),
    sentCabinetLines: sentCabinetLinesFrom(row["priced_cabinet_lines"]),
    asSent: readableDesignOrNull(
      row["sent_schema_version"],
      row["sent_document"],
    ),
    status: statusFrom(row, isSent, operation),
    notes: noteRows.slice(0, NOTES_READ_LIMIT).map(noteFrom),
    notesTruncated: noteRows.length > NOTES_READ_LIMIT,
  };
}

function clientFrom(
  row: Row,
  operation: StaffKitchenReaderOperation,
): StaffKitchenClient | null {
  const id = optionalText(row["client_id"], operation);
  if (id === null) return null;
  return {
    id,
    email: requiredText(row["client_email"], operation),
    name: optionalText(row["client_name"], operation),
    phone: optionalText(row["client_phone"], operation),
  };
}

function detailClientFrom(
  row: Row,
  operation: StaffKitchenReaderOperation,
): StaffKitchenDetailClient | null {
  const client = clientFrom(row, operation);
  if (client === null) return null;
  return { ...client, address: optionalText(row["client_address"], operation) };
}

function requestFrom(
  row: Row,
  operation: StaffKitchenReaderOperation,
): StaffKitchenRequest | null {
  const sentAt = optionalInstant(row["request_ms"], operation);
  return sentAt === null ? null : { sentAt };
}

/** The revision as `designs.revision::text` prints it: a digit run that is a revision, and opaque from here on. */
function revisionFrom(
  value: unknown,
  operation: StaffKitchenReaderOperation,
): DesignRevision {
  const revision = requiredText(value, operation);
  if (!isDesignRevision(revision)) throw unexpectedAnswer(operation);
  return revision;
}

/**
 * The total stored with the latest request, from the two members of its snapshot the statement selects. A request
 * without a snapshot, and a snapshot whose total this build cannot read (not a whole number a `number` holds exactly,
 * or a currency it does not price in), show no total: `null`, as a sent copy this build cannot read shows none.
 */
function sentTotalFrom(
  row: Row,
  operation: StaffKitchenReaderOperation,
): StaffKitchenSentTotal | null {
  const totalText = optionalText(row["priced_total_minor"], operation);
  const currency = optionalText(row["priced_currency"], operation);
  if (totalText === null || !WHOLE_NUMBER_TEXT.test(totalText)) return null;
  const totalMinor = Number(totalText);
  if (!Number.isSafeInteger(totalMinor) || currency !== PRICE_BOOK_CURRENCY) {
    return null;
  }
  return { totalMinor, currency };
}

function statusFrom(
  row: Row,
  isSent: boolean,
  operation: StaffKitchenReaderOperation,
): StaffKitchenStatus | null {
  const storedStatus = optionalText(row["stored_status"], operation);
  const value = shownStaffStatusOf({ isSent, storedStatus });
  if (value === null) return null;
  return {
    value,
    change:
      storedStatus === null
        ? null
        : {
            by: accountRefFrom(row, "changed_by", operation),
            at: requiredInstant(row["changed_ms"], operation),
          },
  };
}

function noteFrom(row: Row): StaffKitchenNote {
  const operation = READ_OPERATION;
  return {
    id: requiredText(row["id"], operation),
    text: requiredText(row["body"], operation),
    createdAt: requiredInstant(row["created_ms"], operation),
    author: accountRefFrom(row, "author", operation),
  };
}

/** The account named by the row's `<prefix>_id`, `<prefix>_email` and `<prefix>_name`; the id is always there. */
function accountRefFrom(
  row: Row,
  prefix: string,
  operation: StaffKitchenReaderOperation,
): StaffAuditAccountRef {
  return {
    id: requiredText(row[`${prefix}_id`], operation),
    email: optionalText(row[`${prefix}_email`], operation),
    name: optionalText(row[`${prefix}_name`], operation),
  };
}

/** The failure is dropped whole: `InvalidDesignError` and a schema error can quote document text. */
function readableDesignOrNull(
  schemaVersion: unknown,
  document: unknown,
): Design | null {
  if (typeof schemaVersion !== "number") return null;
  try {
    return migrateDesign(schemaVersion, document);
  } catch {
    return null;
  }
}

function requiredText(
  value: unknown,
  operation: StaffKitchenReaderOperation,
): string {
  if (typeof value !== "string") throw unexpectedAnswer(operation);
  return value;
}

/** A text column, or `null`. Any other type is not this statement's reply. */
function optionalText(
  value: unknown,
  operation: StaffKitchenReaderOperation,
): string | null {
  return value === null ? null : requiredText(value, operation);
}

function requiredBoolean(
  value: unknown,
  operation: StaffKitchenReaderOperation,
): boolean {
  if (typeof value !== "boolean") throw unexpectedAnswer(operation);
  return value;
}

function optionalInstant(
  epochMilliseconds: unknown,
  operation: StaffKitchenReaderOperation,
): Date | null {
  return epochMilliseconds === null
    ? null
    : requiredInstant(epochMilliseconds, operation);
}

function requiredInstant(
  epochMilliseconds: unknown,
  operation: StaffKitchenReaderOperation,
): Date {
  const instant = instantFromEpochMilliseconds(epochMilliseconds);
  if (instant === undefined) throw unexpectedAnswer(operation);
  return instant;
}
