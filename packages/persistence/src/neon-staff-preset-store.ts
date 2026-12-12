import {
  InvalidDesignError,
  isPresetShape,
  isPresetThumbnailType,
  migrateDesign,
} from "@lemnaria/configurator-domain";
import type { Design } from "@lemnaria/configurator-domain";
import type { PresetAuditEntry } from "@lemnaria/configurator-domain";
import { nanoid } from "nanoid";

import { generateDesignId } from "./generate-design-id.js";
import { isCount, isMissingGrantOrTable } from "./neon-row-guards.js";
import type { Row } from "./neon-row-guards.js";
import { PresetLibraryFullError } from "./preset-repository.js";
import type {
  PresetImageLookup,
  PresetStatus,
  PresetWalls,
} from "./preset-repository.js";
import {
  finishOfStoredColumn,
  isIdShape,
  isPositiveColumnInteger,
} from "./preset-validation.js";
import { ScopedExecutorError } from "./scoped-executor.js";
import type {
  ExecutionOptions,
  NeonStatement,
  ScopedExecutor,
  StatementBuilder,
  StatementListBuilder,
} from "./scoped-executor.js";
import { failureFactsOf } from "./scoped-failure-facts.js";
import {
  bindWorkingCopyStatement,
  bindingOfStatement,
  deleteAndClearStatement,
  listLiveStatement,
  loadLiveContentStatement,
  loadLiveImageStatement,
  lockLivePresetsStatement,
  moveSettleStatement,
  moveShiftStatement,
  recordFromKitchenStatement,
  replaceContentStatement,
  setVisibilityStatement,
} from "./staff-preset-statements.js";
import {
  BIND_WORKING_COPY,
  DELETE_PRESET,
  MOVE_PRESET,
  RECORD_PRESET_FROM_KITCHEN,
  REPLACE_PRESET_CONTENT,
  STAFF_PRESET_LIST_CEILING,
  StaffPresetStoreError,
  bindWorkingCopyResultOf,
  deletedEntryOf,
  editedEntryOf,
  judgeBindingRequest,
  judgeVisibilityRequest,
  madeFromKitchenEntryOf,
  planDeletion,
  planKitchenPreset,
  planMove,
  planReplacement,
  visibilityEntryOf,
} from "./staff-preset-store.js";
import type {
  BindWorkingCopyRequest,
  BindWorkingCopyResult,
  DeletePresetRequest,
  DeletePresetResult,
  MovePresetRequest,
  MovePresetResult,
  RecordPresetFromKitchenRequest,
  PlannedDeletion,
  PlannedMove,
  LivePresetContentLookup,
  ReplacePresetContentRequest,
  ReplacePresetContentResult,
  SetPresetVisibilityRequest,
  SetPresetVisibilityResult,
  StaffPreset,
  StaffPresetListing,
  StaffPresetOperation,
  StaffPresetStore,
  WorkingCopyBinding,
} from "./staff-preset-store.js";

const LIST = "list live presets";
const SET_VISIBILITY = "set a preset's visibility";
const LOAD_IMAGE = "load a live preset's image";
const LOAD_CONTENT = "load a live preset's content";
const READ_BINDING = "read a working copy's binding";

/**
 * Every write: read committed, as `BATCH_OPTIONS` named it before the executor (ADR 0142 d1), so a move that waited on
 * the lock re-reads the order and answers `order-changed`; and sent once, since the audit event's id is minted once and
 * a repeat after a lost acknowledgement would insert a second row or hit the primary key.
 */
const WRITE_OPTIONS = {
  isolation: "ReadCommitted",
  repeat: "never",
} as const satisfies ExecutionOptions;
/** The replies of a move and of a delete (the lock, the compare with its first pass, the settle) by statement. */
const COMPARE_REPLY_INDEX = 1;
const SETTLE_REPLY_INDEX = 2;

const EVEN_LENGTH_LOWERCASE_HEX = /^(?:[0-9a-f]{2})+$/;

/** SQLSTATE 22012, which the statements raise when no live session stands or a change would commit without its row. */
const DIVISION_BY_ZERO = "22012";

/**
 * `StaffPresetStore` on Neon Postgres, over `presets` and the audit row of `staff_audit_events`, for the one
 * organization its executor is bound to. Every statement is built by `staff-preset-statements.ts` under that
 * organization.
 *
 * Each write is **one transaction, never retried** (`WRITE_OPTIONS`): the audit event's id is minted once, and the
 * repeat of a batch whose acknowledgement was lost would insert a second row or hit the primary key. A move is three
 * statements: the lock on every live row of the organization, the compare and first renumbering pass with its audit
 * row, and the second pass. A delete is the same three, its second statement also removing the row; it fails closed
 * (`unavailable`) without the owner's `DELETE` grant. A visibility change and a content replacement are one each, and
 * so is a working-copy binding, which writes no audit row. A plain read may be repeated, because it writes nothing.
 *
 * The actor is the account of the live session of this organization in the statement that writes, so no caller can name
 * another account. A session that is not live raises 22012 in the statement, which rolls the batch back and reads as
 * `not-recorded`; so does a change whose audit row did not land with it.
 */
export class NeonStaffPresetStore implements StaffPresetStore {
  private readonly executor: ScopedExecutor<NeonStatement>;

  constructor(executor: ScopedExecutor<NeonStatement>) {
    this.executor = executor;
  }

  async listLive(): Promise<StaffPresetListing> {
    const rows = await this.readRows(LIST, (scope) => listLiveStatement(scope));
    if (rows.length > STAFF_PRESET_LIST_CEILING) return { kind: "too-many" };
    return {
      kind: "listed",
      presets: rows.map((row, index) => staffPresetFrom(row, index + 1)),
    };
  }

  async setVisibility(
    request: SetPresetVisibilityRequest,
  ): Promise<SetPresetVisibilityResult> {
    const { session, presetId, status } = judgeVisibilityRequest(request);
    const audit = {
      eventId: nanoid(),
      entry: visibilityEntryOf(presetId, status),
    };
    const [reply] = await this.write(SET_VISIBILITY, (scope) => [
      setVisibilityStatement(scope, { session, presetId, status, audit }),
    ]);
    return visibilityResultFrom(onlyRow(reply, SET_VISIBILITY));
  }

  async moveTo(request: MovePresetRequest): Promise<MovePresetResult> {
    const plan = planMove(request);
    const { session } = plan;
    const audit = { eventId: nanoid(), entry: movedEntryOf(plan) };
    const replies = await this.write(MOVE_PRESET, (scope) => [
      lockLivePresetsStatement(scope),
      moveShiftStatement(scope, {
        session,
        expectedOrder: plan.expectedOrder,
        nextOrder: plan.nextOrder,
        audit,
      }),
      moveSettleStatement(scope, {
        session,
        nextOrder: plan.nextOrder,
        eventId: audit.eventId,
      }),
    ]);
    return moveResultFrom(
      onlyRow(replies[COMPARE_REPLY_INDEX], MOVE_PRESET),
      onlyRow(replies[SETTLE_REPLY_INDEX], MOVE_PRESET),
      plan,
    );
  }

  async deletePreset(
    request: DeletePresetRequest,
  ): Promise<DeletePresetResult> {
    const plan = planDeletion(request);
    const { session, presetId, expectedOrder, remaining } = plan;
    const audit = {
      eventId: nanoid(),
      entry: deletedEntryOf(presetId, plan.from),
    };
    const replies = await this.write(DELETE_PRESET, (scope) => [
      lockLivePresetsStatement(scope),
      deleteAndClearStatement(scope, {
        session,
        presetId,
        expectedOrder,
        remaining,
        audit,
      }),
      moveSettleStatement(scope, {
        session,
        nextOrder: remaining,
        eventId: audit.eventId,
      }),
    ]);
    return deletionResultFrom(
      onlyRow(replies[COMPARE_REPLY_INDEX], DELETE_PRESET),
      onlyRow(replies[SETTLE_REPLY_INDEX], DELETE_PRESET),
      plan,
    );
  }

  async replaceContent(
    request: ReplacePresetContentRequest,
  ): Promise<ReplacePresetContentResult> {
    const plan = planReplacement(request);
    const audit = { eventId: nanoid(), entry: editedEntryOf(plan.presetId) };
    const [reply] = await this.write(REPLACE_PRESET_CONTENT, (scope) => [
      replaceContentStatement(scope, { plan, audit }),
    ]);
    return replacementResultFrom(onlyRow(reply, REPLACE_PRESET_CONTENT));
  }

  /**
   * One statement in one transaction, never retried: the preset's id and the audit event's id are made once, here, so a
   * repeat after a lost acknowledgement could not insert the preset twice, and it is never made. A library at its bound
   * is `PresetLibraryFullError`, which the statement says itself; nothing was written.
   */
  async recordPresetFromKitchen(
    request: RecordPresetFromKitchenRequest,
  ): Promise<{ readonly id: string }> {
    const plan = planKitchenPreset(request);
    const id = generateDesignId();
    const audit = { eventId: nanoid(), entry: madeFromKitchenEntryOf(id) };
    const [reply] = await this.write(RECORD_PRESET_FROM_KITCHEN, (scope) => [
      recordFromKitchenStatement(scope, {
        session: plan.session,
        presetId: id,
        preset: plan.preset,
        documentJson: plan.documentJson,
        finishJson: plan.finishJson,
        kitchen: plan.kitchen,
        audit,
      }),
    ]);
    const outcome = kitchenPresetOutcomeFrom(
      onlyRow(reply, RECORD_PRESET_FROM_KITCHEN),
    );
    if (outcome === "library-full") throw new PresetLibraryFullError();
    return { id };
  }

  async bindWorkingCopy(
    request: BindWorkingCopyRequest,
  ): Promise<BindWorkingCopyResult> {
    const judged = judgeBindingRequest(request);
    const [reply] = await this.write(BIND_WORKING_COPY, (scope) => [
      bindWorkingCopyStatement(scope, judged),
    ]);
    return bindingResultFrom(onlyRow(reply, BIND_WORKING_COPY));
  }

  async bindingOf(designId: string): Promise<WorkingCopyBinding> {
    if (!isIdShape(designId)) return { kind: "none" };
    const rows = await this.readRows(READ_BINDING, (scope) =>
      bindingOfStatement(scope, designId),
    );
    const [row, ...others] = rows;
    if (row === undefined) return { kind: "none" };
    if (others.length > 0) throw unexpectedAnswer(READ_BINDING);
    return bindingFrom(row);
  }

  async loadLiveContent(presetId: string): Promise<LivePresetContentLookup> {
    if (!isIdShape(presetId)) return { kind: "none" };
    const rows = await this.readRows(LOAD_CONTENT, (scope) =>
      loadLiveContentStatement(scope, presetId),
    );
    const [row, ...others] = rows;
    if (row === undefined) return { kind: "none" };
    if (others.length > 0) throw unexpectedAnswer(LOAD_CONTENT);
    return contentFrom(row);
  }

  async loadImage(presetId: string): Promise<PresetImageLookup> {
    if (!isIdShape(presetId)) return { kind: "none" };
    const rows = await this.readRows(LOAD_IMAGE, (scope) =>
      loadLiveImageStatement(scope, presetId),
    );
    const [row, ...others] = rows;
    if (row === undefined) return { kind: "none" };
    if (others.length > 0) throw unexpectedAnswer(LOAD_IMAGE);
    return imageFrom(row);
  }

  /** A plain read: repeated by the executor as ADR 0145 allows, and its failure built into the store's error. */
  private async readRows(
    operation: StaffPresetOperation,
    build: StatementBuilder<NeonStatement>,
  ): Promise<readonly Row[]> {
    try {
      return await this.executor.queryOne(build);
    } catch (failure) {
      throw failureFrom(operation, failure);
    }
  }

  /** The statements in one transaction, in order, sent once (`WRITE_OPTIONS`): the rows of each, without the context's. */
  private async write(
    operation: StaffPresetOperation,
    build: StatementListBuilder<NeonStatement>,
  ): Promise<readonly (readonly Row[])[]> {
    try {
      return await this.executor.queryAll(build, WRITE_OPTIONS);
    } catch (failure) {
      throw failureFrom(operation, failure);
    }
  }
}

function movedEntryOf(plan: PlannedMove): PresetAuditEntry {
  return {
    action: "preset-moved",
    detail: { presetId: plan.presetId, from: plan.from, to: plan.to },
  };
}

/**
 * The failure with a built cause (type name, SQLSTATE, constraint name): 42501 and 42P01 become `unavailable`, 22012
 * `not-recorded`, anything else `database`. The executor's own refusal of a reply it cannot read, and anything else
 * that is not the executor's failure (a row that throws when read, which escapes it), is `unexpected-answer`, as an
 * unreadable reply was before the executor.
 */
function failureFrom(
  operation: StaffPresetOperation,
  failure: unknown,
): StaffPresetStoreError {
  if (!(failure instanceof ScopedExecutorError)) {
    return unexpectedAnswer(operation);
  }
  if (failure.failure === "unexpected-answer")
    return unexpectedAnswer(operation);
  const { cause, code } = failureFactsOf(failure);
  return new StaffPresetStoreError(operation, failureKindOf(code), { cause });
}

function failureKindOf(
  sqlState: string | undefined,
): "unavailable" | "not-recorded" | "database" {
  if (isMissingGrantOrTable(sqlState)) return "unavailable";
  return sqlState === DIVISION_BY_ZERO ? "not-recorded" : "database";
}

function unexpectedAnswer(
  operation: StaffPresetOperation,
): StaffPresetStoreError {
  return new StaffPresetStoreError(operation, "unexpected-answer");
}

/** The one row a statement answers: no row, or more than one, is an answer the statement cannot give. */
function onlyRow(
  rows: readonly Row[] | undefined,
  operation: StaffPresetOperation,
): Row {
  const [row, ...others] = rows ?? [];
  if (row === undefined || others.length > 0) throw unexpectedAnswer(operation);
  return row;
}

/**
 * Detects, after the commit, an answer the statement cannot give (more than one preset changed). It cannot roll
 * anything back.
 */
function visibilityResultFrom(row: Row): SetPresetVisibilityResult {
  const changedCount = row["changed_count"];
  const isPresent = row["is_present"];
  if (!isCount(changedCount) || typeof isPresent !== "boolean") {
    throw unexpectedAnswer(SET_VISIBILITY);
  }
  if (changedCount === 1) return { kind: "changed" };
  if (changedCount > 1) throw unexpectedAnswer(SET_VISIBILITY);
  return isPresent ? { kind: "unchanged" } : { kind: "preset-not-found" };
}

/**
 * What the statement's one row says, in the order of the update's gate: a revision that is not the expected one before a
 * room that is not the document's. Zero rows changed with a present preset whose revision and room both match means
 * another edit committed while this one waited on the row, which is a changed revision. It detects, after the commit, an
 * answer the statement cannot give (more than one row changed, or one without a revision). It cannot roll anything back.
 */
function replacementResultFrom(row: Row): ReplacePresetContentResult {
  const changedCount = row["changed_count"];
  const newRevision = row["new_revision"];
  const {
    is_present: isPresent,
    is_revision_current: isRevisionCurrent,
    is_room_the_documents: isRoomTheDocuments,
  } = row;
  if (
    !isCount(changedCount) ||
    typeof isPresent !== "boolean" ||
    typeof isRevisionCurrent !== "boolean" ||
    typeof isRoomTheDocuments !== "boolean"
  ) {
    throw unexpectedAnswer(REPLACE_PRESET_CONTENT);
  }
  if (changedCount > 1) throw unexpectedAnswer(REPLACE_PRESET_CONTENT);
  if (changedCount === 1) {
    if (typeof newRevision !== "number" || !Number.isInteger(newRevision)) {
      throw unexpectedAnswer(REPLACE_PRESET_CONTENT);
    }
    return { kind: "replaced", revision: newRevision };
  }
  if (!isPresent) return { kind: "preset-not-found" };
  if (isRevisionCurrent && !isRoomTheDocuments) return { kind: "room-differs" };
  return { kind: "revision-changed" };
}

/**
 * What the statement's one row says: a preset and its audit row both written, or a library with no room and nothing
 * written. Anything else is an answer the statement cannot give (an id already held, or more than one row), read after
 * the commit: it cannot roll anything back.
 */
function kitchenPresetOutcomeFrom(row: Row): "recorded" | "library-full" {
  const inserted = row["inserted_count"];
  const audited = row["audited_count"];
  const isLibraryFull = row["is_library_full"];
  if (
    !isCount(inserted) ||
    !isCount(audited) ||
    typeof isLibraryFull !== "boolean"
  ) {
    throw unexpectedAnswer(RECORD_PRESET_FROM_KITCHEN);
  }
  if (inserted === 1 && audited === 1 && !isLibraryFull) return "recorded";
  if (inserted === 0 && audited === 0 && isLibraryFull) return "library-full";
  throw unexpectedAnswer(RECORD_PRESET_FROM_KITCHEN);
}

/** Detects, after the commit, an answer the statement cannot give (more than one row written). It cannot roll anything back. */
function bindingResultFrom(row: Row): BindWorkingCopyResult {
  const boundCount = row["bound_count"];
  const isPresetLive = row["is_preset_live"];
  if (
    !isCount(boundCount) ||
    boundCount > 1 ||
    typeof isPresetLive !== "boolean"
  ) {
    throw unexpectedAnswer(BIND_WORKING_COPY);
  }
  return bindWorkingCopyResultOf({ boundCount, isPresetLive });
}

function bindingFrom(row: Row): WorkingCopyBinding {
  const presetId = row["preset_id"];
  if (!isIdShape(presetId)) throw unexpectedAnswer(READ_BINDING);
  return { kind: "bound", presetId };
}

/**
 * Detects, after the commit, an answer the statements cannot give: a move that cleared or settled anything but every
 * listed preset, or that cleared when the order did not match. It is not a guard: the `1 / 0` terms in the statements
 * are what roll the batch back, and by the time this runs the batch has committed.
 */
function moveResultFrom(
  shiftRow: Row,
  settleRow: Row,
  plan: PlannedMove,
): MovePresetResult {
  const { is_current: isCurrent, is_move: isMove } = shiftRow;
  const shifted = shiftRow["shifted_count"];
  const settled = settleRow["settled_count"];
  if (
    typeof isCurrent !== "boolean" ||
    typeof isMove !== "boolean" ||
    !isCount(shifted) ||
    !isCount(settled)
  ) {
    throw unexpectedAnswer(MOVE_PRESET);
  }
  const listedCount = plan.nextOrder.length;
  if (!isCurrent) return noMoveOrThrow({ shifted, settled }, "order-changed");
  if (!isMove) return noMoveOrThrow({ shifted, settled }, "unchanged");
  if (shifted !== listedCount || settled !== listedCount) {
    throw unexpectedAnswer(MOVE_PRESET);
  }
  return { kind: "moved", order: plan.nextOrder };
}

/**
 * Detects, after the commit, a "nothing to do" answer that reports a row cleared or settled. It cannot roll anything
 * back.
 */
function noMoveOrThrow(
  counts: { readonly shifted: number; readonly settled: number },
  kind: "order-changed" | "unchanged",
): MovePresetResult {
  if (counts.shifted !== 0 || counts.settled !== 0) {
    throw unexpectedAnswer(MOVE_PRESET);
  }
  return { kind };
}

/** What the compare-and-delete statement and the settle statement counted, read from their two rows. */
interface DeletionCounts {
  readonly isCurrent: boolean;
  readonly isPresent: boolean;
  readonly deleted: number;
  readonly cleared: number;
  readonly audited: number;
  readonly settled: number;
}

function deletionCountsFrom(deleteRow: Row, settleRow: Row): DeletionCounts {
  const { is_current: isCurrent, is_present: isPresent } = deleteRow;
  const deleted = deleteRow["deleted_count"];
  const cleared = deleteRow["cleared_count"];
  const audited = deleteRow["audited_count"];
  const settled = settleRow["settled_count"];
  if (
    typeof isCurrent !== "boolean" ||
    typeof isPresent !== "boolean" ||
    !isCount(deleted) ||
    !isCount(cleared) ||
    !isCount(audited) ||
    !isCount(settled)
  ) {
    throw unexpectedAnswer(DELETE_PRESET);
  }
  return { isCurrent, isPresent, deleted, cleared, audited, settled };
}

/** Detects, after the commit, a count the statements cannot give. It cannot roll anything back. Not-found precedes stale. */
function deletionResultFrom(
  deleteRow: Row,
  settleRow: Row,
  plan: PlannedDeletion,
): DeletePresetResult {
  const counts = deletionCountsFrom(deleteRow, settleRow);
  const otherCount = plan.remaining.length;
  if (counts.deleted === 1) {
    const isWholeDelete =
      counts.isCurrent &&
      counts.cleared === otherCount &&
      counts.settled === otherCount &&
      counts.audited === 1;
    if (!isWholeDelete) throw unexpectedAnswer(DELETE_PRESET);
    return { kind: "deleted", order: plan.remaining };
  }
  const isNothingWritten =
    counts.deleted === 0 &&
    counts.cleared === 0 &&
    counts.audited === 0 &&
    counts.settled === 0;
  if (!isNothingWritten) throw unexpectedAnswer(DELETE_PRESET);
  if (!counts.isPresent) return { kind: "preset-not-found" };
  if (!counts.isCurrent) return { kind: "order-changed" };
  throw unexpectedAnswer(DELETE_PRESET);
}

function staffPresetFrom(row: Row, position: number): StaffPreset {
  const { id, shape, status, thumbnail_type: thumbnailType } = row;
  const heightMm = row["height_mm"];
  const typedName = row["typed_name"];
  const finish = finishOfStoredColumn(row["finish"]);
  if (
    typeof id !== "string" ||
    !isPresetShape(shape) ||
    !isPresetStatus(status) ||
    !isPresetThumbnailType(thumbnailType) ||
    typeof heightMm !== "number" ||
    !(typedName === null || typeof typedName === "string")
  ) {
    throw unexpectedAnswer(LIST);
  }
  return {
    id,
    position,
    status,
    shape,
    walls: wallsFrom(row),
    heightMm,
    ...(typedName === null ? {} : { typedName }),
    thumbnailType,
    ...(finish === undefined ? {} : { finish }),
  };
}

function wallsFrom(row: Row): PresetWalls {
  const aMm = row["wall_a_mm"];
  const bMm = row["wall_b_mm"];
  const cMm = row["wall_c_mm"];
  if (
    typeof aMm !== "number" ||
    !(bMm === null || typeof bMm === "number") ||
    !(cMm === null || typeof cMm === "number")
  ) {
    throw unexpectedAnswer(LIST);
  }
  return {
    aMm,
    ...(bMm === null ? {} : { bMm }),
    ...(cMm === null ? {} : { cMm }),
  };
}

function isPresetStatus(value: unknown): value is PresetStatus {
  return value === "published" || value === "hidden";
}

/**
 * A row of the right shape whose document this build cannot migrate reads as no preset, as the public listing drops it:
 * an update compares rooms and cannot, so it must not proceed. The error is not kept, since its message may carry
 * document content.
 */
function contentFrom(row: Row): LivePresetContentLookup {
  const {
    position,
    typed_name: typedName,
    content_revision: contentRevision,
    schema_version: schemaVersion,
    design_document: document,
  } = row;
  if (
    !isPositiveColumnInteger(position) ||
    !isPositiveColumnInteger(contentRevision) ||
    typeof schemaVersion !== "number" ||
    !Number.isInteger(schemaVersion) ||
    !(typedName === null || typeof typedName === "string") ||
    typeof document !== "object" ||
    document === null
  ) {
    throw unexpectedAnswer(LOAD_CONTENT);
  }
  const design = readableDesignOrUndefined(schemaVersion, document);
  if (design === undefined) return { kind: "none" };
  return {
    kind: "found",
    content: {
      position,
      ...(typedName === null ? {} : { typedName }),
      contentRevision,
      design,
    },
  };
}

/**
 * The design as the product reads it, or `undefined` when the domain refuses the document (`InvalidDesignError`, which
 * every refusal of a stored document is). Any other failure of the migration is a defect, not a missing preset, so it is
 * the store's unexpected answer. The refusal is dropped whole: it can quote the document.
 */
function readableDesignOrUndefined(
  schemaVersion: number,
  document: object,
): Design | undefined {
  try {
    return migrateDesign(schemaVersion, document);
  } catch (failure) {
    if (failure instanceof InvalidDesignError) return undefined;
    throw unexpectedAnswer(LOAD_CONTENT);
  }
}

function imageFrom(row: Row): PresetImageLookup {
  const hex = row["thumbnail_hex"];
  const type = row["thumbnail_type"];
  if (
    typeof hex !== "string" ||
    !EVEN_LENGTH_LOWERCASE_HEX.test(hex) ||
    !isPresetThumbnailType(type)
  ) {
    throw unexpectedAnswer(LOAD_IMAGE);
  }
  return {
    kind: "found",
    bytes: new Uint8Array(Buffer.from(hex, "hex")),
    type,
  };
}
