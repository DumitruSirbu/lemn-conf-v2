import type { Design, DesignId } from "@lemnaria/configurator-domain";
import { migrateDesign } from "@lemnaria/configurator-domain";

import { requireAccountIdShape } from "./account-id-shape.js";
import {
  countListedStatement,
  deleteKitchenStatement,
  duplicateStatement,
  exportAllStatement,
  hideKitchenStatement,
  listFirstPageStatement,
  listPageAfterStatement,
  lockKitchenStatement,
  markSentStatement,
  measureExportStatement,
  renameStatement,
} from "./account-kitchen-statements.js";
import type { MarkInput } from "./account-kitchen-statements.js";
import {
  AccountKitchenStoreError,
  MAX_EXPORTED_KITCHENS,
  MAX_EXPORTED_NOTES_PER_KITCHEN,
  instantOfCursorText,
  isKitchenCursor,
  requireValidKitchenIdsForExport,
  requireValidKitchenName,
  requireValidKitchenPageRequest,
} from "./account-kitchen-store.js";
import type {
  AccountKitchenStore,
  AccountKitchenStoreOperation,
  ExportedKitchen,
  ExportedKitchenNotes,
  ExportedNote,
  ExportSize,
  KitchenCursor,
  KitchenDeleteOutcome,
  KitchenDuplication,
  KitchenDuplicationOutcome,
  KitchenExport,
  KitchenHideOutcome,
  KitchenMark,
  KitchenPage,
  KitchenPageRequest,
  KitchenRename,
  KitchenRenameOutcome,
  ListedKitchen,
  SentMarkStore,
} from "./account-kitchen-store.js";
import {
  exportedKitchenNotesRowBound,
  exportedKitchenNotesStatement,
} from "./account-kitchen-notes-statement.js";
import { generateDesignId } from "./generate-design-id.js";
import { reducedCauseOf } from "./migration-errors.js";
import type { Row } from "./neon-row-guards.js";
import { ScopedExecutorError } from "./scoped-executor.js";
import type {
  NeonStatement,
  ScopedExecutor,
  StatementBuilder,
  StatementScope,
} from "./scoped-executor.js";

/** What a mark statement reports. `isSent` is `null` when the account has no listed kitchen under that id. */
interface MarkReport {
  readonly isMarked: boolean;
  readonly isSent: boolean | null;
  readonly isAlreadyMarked: boolean;
}

type MarkVerdict = "marked" | "conflict" | "none";

/**
 * `AccountKitchenStore` on Neon Postgres, over `designs` and `design_share_links` (migrations `0001`, `0006`, `0015`,
 * `0016`), for the one organization its executor is bound to. Every statement names that organization and
 * `account_id` in its own predicate (`account-kitchen-statements.ts`), and a listed kitchen is one whose
 * `hidden_by_client_at` and `deleted_by_client_at` are both null.
 *
 * `exportAll` reads, and also lists a hidden kitchen, which every other read leaves out. The statements write only
 * `name` (rename), the two marks, `design_share_links.revoked_at`, and a new row
 * (duplicate). None writes `document`, `revision`, `updated_at`, `write_token_hash`, `visitor_hash` or `account_id` of
 * an existing row. Only `markDeleted` deletes, and only the deleted kitchen's `design_thumbnails` row.
 */
export class NeonAccountKitchenStore implements AccountKitchenStore {
  private readonly executor: ScopedExecutor<NeonStatement>;

  constructor(executor: ScopedExecutor<NeonStatement>) {
    this.executor = executor;
  }

  /** The keyset walk is `designs_account_id_updated_at_idx` (`0015`). */
  async listPage(request: KitchenPageRequest): Promise<KitchenPage> {
    requireValidKitchenPageRequest(request);
    const { accountId, limit, after } = request;
    const rows = await this.rowsOf("list kitchens", (scope) =>
      after === undefined
        ? listFirstPageStatement(scope, { accountId, limit })
        : listPageAfterStatement(scope, { accountId, limit, after }),
    );
    return kitchenPageFrom(rows, limit);
  }

  async countListed(accountId: string): Promise<number> {
    requireAccountIdShape(accountId, "count kitchens");
    const rows = await this.rowsOf("count kitchens", (scope) =>
      countListedStatement(scope, { accountId }),
    );
    return totalOf(rows, "count kitchens");
  }

  async measureExport(accountId: string): Promise<ExportSize> {
    requireAccountIdShape(accountId, "measure an export");
    const rows = await this.rowsOf("measure an export", (scope) =>
      measureExportStatement(scope, { accountId }),
    );
    return totalOf(rows, "measure an export") > MAX_EXPORTED_KITCHENS
      ? { kind: "too-many" }
      : { kind: "within-bound" };
  }

  async exportAll(accountId: string): Promise<KitchenExport> {
    requireAccountIdShape(accountId, "export kitchens");
    const rows = await this.rowsOf("export kitchens", (scope) =>
      exportAllStatement(scope, { accountId }),
    );
    return kitchenExportFrom(rows);
  }

  /**
   * One statement for all the export's kitchens (`exportedKitchenNotesStatement`): ownership by the organization and
   * the account's own predicate, no author or account column read. A reply that is not that statement's (a kitchen not
   * asked for, more rows than its windows yield, a row of the wrong shape) is the store error, never a download.
   */
  async exportNotes(
    accountId: string,
    designIds: readonly DesignId[],
  ): Promise<ReadonlyMap<DesignId, ExportedKitchenNotes>> {
    requireAccountIdShape(accountId, "export kitchen notes");
    requireValidKitchenIdsForExport(designIds);
    const kitchenIds = [...new Set(designIds)];
    if (kitchenIds.length === 0) return new Map();
    const rowBound = exportedKitchenNotesRowBound(kitchenIds);
    const rows = await this.rowsOf("export kitchen notes", (scope) =>
      exportedKitchenNotesStatement(scope, { accountId, kitchenIds }),
    );
    return kitchenNotesExportFrom(rows, { kitchenIds, rowBound });
  }

  /** Idempotent, so a repeat after a lost acknowledgement ends in the same row and the same answer. */
  async rename({
    accountId,
    designId,
    name,
  }: KitchenRename): Promise<KitchenRenameOutcome> {
    requireAccountIdShape(accountId, "rename a kitchen");
    requireValidKitchenName(name, "rename a kitchen");
    const rows = await this.rowsOf("rename a kitchen", (scope) =>
      renameStatement(scope, { accountId, designId, name }),
    );
    return rows.length > 0 ? { kind: "renamed" } : { kind: "none" };
  }

  /**
   * One statement (`duplicateStatement`). The id is drawn before the executor's retried callback, as `mint` does it, so
   * a repeat after a transient failure finds the row its own earlier attempt inserted.
   */
  async duplicate({
    accountId,
    designId,
    name,
  }: KitchenDuplication): Promise<KitchenDuplicationOutcome> {
    requireAccountIdShape(accountId, "duplicate a kitchen");
    requireValidKitchenName(name, "duplicate a kitchen");
    const copyId = generateDesignId();
    const rows = await this.rowsOf("duplicate a kitchen", (scope) =>
      duplicateStatement(scope, { accountId, designId, name, copyId }),
    );
    return rows.length > 0
      ? { kind: "duplicated", id: copyId }
      : { kind: "none" };
  }

  /**
   * Hides a sent kitchen and revokes its active share link in one atomic step (see `markAndRevoke`). Only a sent
   * kitchen can be hidden; an unsent one answers `not-sent`, to its owner only.
   */
  async hide({
    accountId,
    designId,
  }: KitchenMark): Promise<KitchenHideOutcome> {
    requireAccountIdShape(accountId, "hide a kitchen");
    const report = await this.markAndRevoke("hide a kitchen", {
      mark: { accountId, designId },
      markStatement: hideKitchenStatement,
    });
    const verdict = verdictOf(report, "hide a kitchen", {
      conflictingSentState: false,
    });
    return verdict === "marked"
      ? { kind: "hidden" }
      : outcomeOfRefusal(verdict, "not-sent");
  }

  /**
   * Deletes an unsent kitchen from its owner's list, revokes its active share link and deletes its card thumbnail in one
   * atomic step (see `markAndRevoke`). Only an unsent kitchen can be deleted; a sent one answers `sent`, to its owner
   * only, and keeps its picture. The design row stays: the application role holds no `DELETE` on `designs`. Needs the
   * `design_thumbnails` table and its `DELETE` grant (migration `0030`): without them every delete fails.
   */
  async markDeleted({
    accountId,
    designId,
  }: KitchenMark): Promise<KitchenDeleteOutcome> {
    requireAccountIdShape(accountId, "delete a kitchen");
    const report = await this.markAndRevoke("delete a kitchen", {
      mark: { accountId, designId },
      markStatement: deleteKitchenStatement,
    });
    const verdict = verdictOf(report, "delete a kitchen", {
      conflictingSentState: true,
    });
    return verdict === "marked"
      ? { kind: "deleted" }
      : outcomeOfRefusal(verdict, "sent");
  }

  /**
   * The shape of every mark: a transaction of two statements, so the share-link revoke is atomic with the mark and
   * waits on the same row lock that a share `issue` takes. (1) `select … for update` locks the design row, queuing
   * behind an `issue` in flight. (2) The statement then takes a snapshot that already holds whatever that `issue`
   * committed, and in one statement marks the row under its full predicate and revokes the links of the rows it marked.
   * A refused mark therefore revokes nothing, and a link minted just before the lock was granted is revoked with the
   * rest. A one-statement version would revoke from a snapshot older than the lock wait and miss that link.
   *
   * READ COMMITTED is named through the executor's `isolation` option, for the reason `NeonShareLinkRepository.issue`
   * pins it: the driver sends no level of its own, and a snapshot taken before the lock wait is the race above.
   *
   * A repeat after a lost acknowledgement finds the mark already set: `is_already_marked` reads it on a retry only
   * (`scope.isRetry`), so a first attempt that finds an already-marked row still gets the refusal every other caller
   * gets.
   */
  private async markAndRevoke(
    operation: AccountKitchenStoreOperation,
    {
      mark,
      markStatement,
    }: {
      mark: MarkInput;
      markStatement: MarkStatementBuilder;
    },
  ): Promise<MarkReport> {
    const results = await guarded(operation, () =>
      this.executor.queryAll(
        (scope) => [
          lockKitchenStatement(scope, mark),
          markStatement(scope, mark),
        ],
        { isolation: "ReadCommitted" },
      ),
    );
    const [, markRows] = results;
    if (markRows === undefined) throw new AccountKitchenStoreError(operation);
    return markReportFrom(markRows, operation);
  }

  private rowsOf(
    operation: AccountKitchenStoreOperation,
    build: StatementBuilder<NeonStatement>,
  ): Promise<readonly Row[]> {
    return guarded(operation, () => this.executor.queryOne(build));
  }
}

/** A mark's second statement: built from the scope and the mark it is for. */
type MarkStatementBuilder = (
  scope: StatementScope<NeonStatement>,
  mark: MarkInput,
) => NeonStatement;

/**
 * `SentMarkStore` on Neon Postgres, over `designs` (`0016`), for the one organization its executor is bound to. The one
 * statement names no account, because the contact flow also sends designs no account owns; it is for a route that has
 * already verified the id.
 */
export class NeonSentMarkStore implements SentMarkStore {
  private readonly executor: ScopedExecutor<NeonStatement>;

  constructor(executor: ScopedExecutor<NeonStatement>) {
    this.executor = executor;
  }

  /**
   * A no-op when `sent_at` is already set, so the first instant stands and a repeat after a lost acknowledgement
   * changes nothing. A hidden or deleted draft is never marked. Writes no other column, so `updated_at` and resume
   * order stay.
   */
  async markSent(designId: DesignId): Promise<void> {
    await guarded("mark a kitchen sent", () =>
      this.executor.queryOne((scope) => markSentStatement(scope, designId)),
    );
  }
}

/** The rows of a statement, or the store error. A failure leaves as a store error holding a built cause (ADR 0146 B3),
 *  and the driver's own error is thrown by nothing here. */
async function guarded<Reply>(
  operation: AccountKitchenStoreOperation,
  runQuery: () => PromiseLike<Reply>,
): Promise<Reply> {
  try {
    return await runQuery();
  } catch (failure) {
    throw storeErrorOf(operation, failure);
  }
}

/** The executor's failure keeps its built cause; any other failure gets one built here (ADR 0146 B3). The driver's own
 *  error is thrown by nothing here. */
function storeErrorOf(
  operation: AccountKitchenStoreOperation,
  failure: unknown,
): AccountKitchenStoreError {
  if (failure instanceof ScopedExecutorError) {
    const options = failure.cause === undefined ? {} : { cause: failure.cause };
    return new AccountKitchenStoreError(operation, options);
  }
  return new AccountKitchenStoreError(operation, reducedCauseOf(failure));
}

function totalOf(
  rows: readonly Row[],
  operation: AccountKitchenStoreOperation,
): number {
  const total = rows[0]?.["total"];
  if (rows.length !== 1 || !isCount(total)) {
    throw new AccountKitchenStoreError(operation);
  }
  return total;
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

/**
 * The page's rows, newest first: the lateral join's kitchens, or one row with no kitchen when there are none. A kitchen
 * whose document `migrateDesign` refuses is counted in `skippedCount` and left out of `kitchens`; `nextCursor` still
 * comes from the last row consumed, so the walk moves past it.
 */
function kitchenPageFrom(rows: readonly Row[], limit: number): KitchenPage {
  const total = rows[0]?.["total"];
  if (rows.length === 0 || !isCount(total)) {
    throw new AccountKitchenStoreError("list kitchens");
  }
  const found = rows.filter((row) => row["id"] !== null);
  if (rows.length > 1 && found.length !== rows.length) {
    throw new AccountKitchenStoreError("list kitchens");
  }
  const kept = found.slice(0, limit);
  const kitchens = kept.flatMap(readableKitchenFrom);
  return {
    kitchens,
    nextCursor: found.length > limit ? cursorOf(kept[kept.length - 1]) : null,
    total,
    skippedCount: kept.length - kitchens.length,
  };
}

/** The export's rows: the account's total, then one row per kitchen, or one row with no kitchen when there are none or
 *  when the total is over the bound. A row count that differs from the total is a statement that did not answer as it
 *  was written, and is the store error. */
function kitchenExportFrom(rows: readonly Row[]): KitchenExport {
  const total = rows[0]?.["total"];
  if (rows.length === 0 || !isCount(total)) {
    throw new AccountKitchenStoreError("export kitchens");
  }
  if (total > MAX_EXPORTED_KITCHENS) return { kind: "too-many" };
  const found = rows.filter((row) => row["id"] !== null);
  if (found.length !== total) {
    throw new AccountKitchenStoreError("export kitchens");
  }
  return { kind: "exported", kitchens: found.map(exportedKitchenFrom) };
}

function exportedKitchenFrom(row: Row): ExportedKitchen {
  const { name, is_sent, is_hidden, schema_version, document } = row;
  const cursor = { updatedAt: row["cursor_updated_at"], id: row["id"] };
  if (
    !isKitchenCursor(cursor) ||
    (typeof name !== "string" && name !== null) ||
    typeof is_sent !== "boolean" ||
    typeof is_hidden !== "boolean" ||
    typeof schema_version !== "number"
  ) {
    throw new AccountKitchenStoreError("export kitchens");
  }
  return {
    id: cursor.id,
    name,
    updatedAt: instantOfCursorText(cursor.updatedAt),
    isSent: is_sent,
    isHidden: is_hidden,
    design: migratedDesignOrUndefined(schema_version, document) ?? null,
  };
}

const EPOCH_MILLISECONDS_SHAPE = /^-?\d{1,16}$/;

/**
 * The notes of each kitchen from the statement's rows, which arrive newest first over all kitchens. A row naming a
 * kitchen that was not asked for, more rows than the statement can yield, or a row of the wrong shape is the store
 * error: a reply that is not the statement's is never turned into a download.
 */
function kitchenNotesExportFrom(
  rows: readonly Row[],
  { kitchenIds, rowBound }: { kitchenIds: readonly string[]; rowBound: number },
): ReadonlyMap<DesignId, ExportedKitchenNotes> {
  if (rows.length > rowBound) {
    throw new AccountKitchenStoreError("export kitchen notes");
  }
  const asked = new Set(kitchenIds);
  const rowsOfKitchen = new Map<DesignId, Row[]>();
  for (const row of rows) {
    const designId = row["design_id"];
    if (typeof designId !== "string" || !asked.has(designId)) {
      throw new AccountKitchenStoreError("export kitchen notes");
    }
    const held = rowsOfKitchen.get(designId) ?? [];
    held.push(row);
    rowsOfKitchen.set(designId, held);
  }
  return new Map(
    [...rowsOfKitchen].map(([designId, held]) => [
      designId,
      exportedKitchenNotesFrom(held),
    ]),
  );
}

function exportedKitchenNotesFrom(rows: readonly Row[]): ExportedKitchenNotes {
  const hasMore = rows.some(({ has_more }) => has_more === true);
  if (rows.some(({ has_more }) => typeof has_more !== "boolean")) {
    throw new AccountKitchenStoreError("export kitchen notes");
  }
  const readable = rows.flatMap(exportedNoteFrom);
  const notes = readable.slice(0, MAX_EXPORTED_NOTES_PER_KITCHEN);
  return { notes, isTruncated: hasMore || notes.length < rows.length };
}

/** The note of a row, or none for a row whose text the total or the byte bound withheld. A half-withheld row is the store error. */
function exportedNoteFrom(row: Row): readonly ExportedNote[] {
  const { body, created_ms } = row;
  if (body === null && created_ms === null) return [];
  if (
    typeof body !== "string" ||
    typeof created_ms !== "string" ||
    !EPOCH_MILLISECONDS_SHAPE.test(created_ms)
  ) {
    throw new AccountKitchenStoreError("export kitchen notes");
  }
  return [{ text: body, createdAt: new Date(Number(created_ms)) }];
}

/** The kitchen of a row, or none when its document is unreadable. A row of the wrong shape is the store error. */
function readableKitchenFrom(row: Row): readonly ListedKitchen[] {
  const { name, is_sent, schema_version, document } = row;
  const { id, updatedAt } = cursorOf(row);
  if (
    (typeof name !== "string" && name !== null) ||
    typeof is_sent !== "boolean" ||
    typeof schema_version !== "number"
  ) {
    throw new AccountKitchenStoreError("list kitchens");
  }
  const design = migratedDesignOrUndefined(schema_version, document);
  if (design === undefined) return [];
  return [
    {
      id,
      name,
      updatedAt: instantOfCursorText(updatedAt),
      isSent: is_sent,
      design,
    },
  ];
}

/** The failure is dropped whole: `InvalidDesignError` and a schema error can quote document text. */
function migratedDesignOrUndefined(
  schemaVersion: number,
  document: unknown,
): Design | undefined {
  try {
    return migrateDesign(schemaVersion, document);
  } catch {
    return undefined;
  }
}

function cursorOf(row: Row | undefined): KitchenCursor {
  const cursor = { updatedAt: row?.["cursor_updated_at"], id: row?.["id"] };
  if (!isKitchenCursor(cursor))
    throw new AccountKitchenStoreError("list kitchens");
  return cursor;
}

function markReportFrom(
  rows: readonly Row[],
  operation: AccountKitchenStoreOperation,
): MarkReport {
  const row = rows[0];
  const isSent = row?.["is_sent"];
  if (
    rows.length !== 1 ||
    typeof row?.["is_marked"] !== "boolean" ||
    typeof row["is_already_marked"] !== "boolean" ||
    (typeof isSent !== "boolean" && isSent !== null)
  ) {
    throw new AccountKitchenStoreError(operation);
  }
  return {
    isMarked: row["is_marked"],
    isSent,
    isAlreadyMarked: row["is_already_marked"],
  };
}

/**
 * What the mark statement's report means. `conflict` is the owner's own kitchen in the sent state this mark refuses,
 * so it is answered only after the ownership predicate matched. A kitchen in the other state that the statement still
 * did not mark cannot occur while the row is locked, and is the store error rather than a guess.
 */
function verdictOf(
  { isMarked, isSent, isAlreadyMarked }: MarkReport,
  operation: AccountKitchenStoreOperation,
  { conflictingSentState }: { conflictingSentState: boolean },
): MarkVerdict {
  if (isMarked || isAlreadyMarked) return "marked";
  if (isSent === null) return "none";
  if (isSent === conflictingSentState) return "conflict";
  throw new AccountKitchenStoreError(operation);
}

function outcomeOfRefusal<Conflict extends string>(
  verdict: Exclude<MarkVerdict, "marked">,
  conflictKind: Conflict,
): { readonly kind: Conflict } | { readonly kind: "none" } {
  return verdict === "conflict" ? { kind: conflictKind } : { kind: "none" };
}
