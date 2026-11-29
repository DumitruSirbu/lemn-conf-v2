import {
  CURRENT_SCHEMA_VERSION,
  InvalidDesignError,
  migrateDesign,
} from "@lemnaria/configurator-domain";
import type {
  Design,
  Finish,
  PresetAuditEntry,
  PresetRoom,
} from "@lemnaria/configurator-domain";

import { nanoid } from "nanoid";

import { POSTGRES_INTEGER_MAX } from "./fake-preset-repository.js";
import { generateDesignId } from "./generate-design-id.js";
import type { FakeStaffAuditStore } from "./fake-staff-audit-store.js";
import { PresetLibraryFullError } from "./preset-repository.js";
import type {
  PresetImageLookup,
  PresetShape,
  PresetStatus,
  PresetThumbnailType,
  PresetWalls,
} from "./preset-repository.js";
import { PRESET_LIBRARY_BOUND } from "./preset-statements.js";
import { finishOfStoredColumn, isIdShape } from "./preset-validation.js";
import type { SessionStore } from "./session-store.js";
import type { StaffActingSession } from "./staff-kitchen-actions-store.js";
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
  LivePresetContentLookup,
  MovePresetRequest,
  MovePresetResult,
  PlannedKitchenPreset,
  PlannedReplacement,
  RecordPresetFromKitchenRequest,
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

/**
 * A row of `presets` as the fake holds it. `sortPosition` is `null` while the preset was never placed. The three members
 * after it are the columns `0032` and the content update added: a row planted without them is a row written before them
 * (revision 1, no finish, no document the fake has read).
 */
export interface HeldStaffPreset {
  readonly id: string;
  readonly shape: PresetShape;
  readonly walls: PresetWalls;
  readonly heightMm: number;
  readonly typedName?: string;
  readonly thumbnail: Uint8Array;
  readonly thumbnailType: PresetThumbnailType;
  readonly status: PresetStatus;
  readonly sortPosition: number | null;
  readonly createdAt: Date;
  /** The stored document. Absent until a content update writes one. */
  readonly design?: Design;
  /** `content_revision`: 1 when not planted with one. */
  readonly contentRevision?: number;
  /** The finish stored beside the document, for the generated name. Absent is SQL NULL. */
  readonly finish?: Finish;
}

/** A row as the fake reports it: the revision is always there. */
export interface HeldStaffPresetRow extends HeldStaffPreset {
  readonly contentRevision: number;
}

/** A row of `staff_audit_events` this store wrote. `detail` is the entry's own detail. */
export interface HeldPresetAuditEvent {
  readonly occurredAt: Date;
  readonly actorAccountId: string;
  readonly entry: PresetAuditEntry;
}

/** A row of `preset_working_copies` as the fake holds it. `createdByAccountId` is the live session's account. */
export interface HeldWorkingCopy {
  readonly designId: string;
  readonly presetId: string;
  readonly createdByAccountId: string;
  readonly createdAt: Date;
}

export interface FakeStaffPresetStoreOptions {
  /** The database's clock, for `occurred_at`. */
  readonly now?: () => Date;
  /** The session table the actor is taken from, by the same liveness test the real statements repeat. */
  readonly sessions: SessionStore;
  /** The audit log the page reads: every audit row this store writes is committed to it too, with the change. */
  readonly audit?: FakeStaffAuditStore;
}

/**
 * In-memory `StaffPresetStore` with `NeonStaffPresetStore`'s contract: the actor is the account of the live session, a
 * call with no live session writes nothing and throws `not-recorded`, every live preset (published or hidden) is read
 * in `PRESET_ORDER_SQL`'s order, a change that changes nothing writes no audit row, a move compares the live order with
 * the one the caller saw before it writes, and the audit row is committed only together with the change. A delete decides
 * as a move does and keeps every binding.
 *
 * The decision after the session lookup is synchronous, so two concurrent moves from the same order give one `moved`
 * and one `order-changed`, as the lock does in the database. It cannot stand for the database's text collation (ties on
 * `created_at` break by code-unit order of `id`), for its microsecond clock, or for a retry after a lost acknowledgement.
 * A move renumbers in two passes, as the database does: the first sets the listed presets' positions to null, the second
 * writes 1..n and checks each against the unique index, so a stray position anywhere is healed by the next move, and a
 * first pass that left a position behind would make the second throw `database` and write nothing, as 23505 does. It
 * holds its audit rows itself, and writes each to the `audit` store it is given, when it is given one, so the audit page
 * reads what the preset screen did.
 *
 * A read that returns a stored document goes through `migrateDesign`, as the database's does (ADR 0099 d6): a finish the
 * material does not offer reads back as the material's default, and a document the domain refuses reads as no content,
 * as `NeonStaffPresetStore.loadLiveContent` answers. `migrateDesign` builds a new document, so the read is still a copy.
 *
 * `replaceContent` decides as the statement does: the live session first, then a preset that is there, a revision that is
 * the expected one, a room that is the design's, and only then it writes the content, one more revision and the audit row
 * together. A cleared name is no name. It writes no room column, status or position.
 *
 * `recordPresetFromKitchen` decides as the statement does: the live session first, then room in the library (a full
 * library throws `PresetLibraryFullError` and writes nothing, no audit row either), then the new published preset and
 * its `preset-made-from-kitchen` row together or not at all: an audit row the log would refuse leaves no preset.
 *
 * `bindWorkingCopy` takes the account of the binding from the live session and from nothing the caller passes, binds a
 * design once, and only to a preset that is there; it writes no audit row. `bindingOf` reads none for a binding whose
 * preset was removed (`unplant`), as the statement's join does.
 */
export class FakeStaffPresetStore implements StaffPresetStore {
  private readonly rows = new Map<string, HeldStaffPresetRow>();
  private readonly auditEvents: HeldPresetAuditEvent[] = [];
  private readonly bindings = new Map<string, HeldWorkingCopy>();
  private readonly now: () => Date;
  private readonly sessions: SessionStore;
  private readonly audit: FakeStaffAuditStore | undefined;
  private isNextAuditRowRefused = false;

  constructor({
    now = () => new Date(),
    sessions,
    audit,
  }: FakeStaffPresetStoreOptions) {
    this.now = now;
    this.sessions = sessions;
    this.audit = audit;
  }

  /** Writes a row the way a script around the store would. The table's checks apply: a position is a whole number
   *  from 1, and no two rows share one. */
  plant(preset: HeldStaffPreset): void {
    if (!isIdShape(preset.id) || this.rows.has(preset.id)) {
      throw new Error("The table would refuse this planted preset's id.");
    }
    if (preset.sortPosition !== null) {
      this.requireFreePosition(preset.id, preset.sortPosition);
    }
    if (preset.contentRevision !== undefined && preset.contentRevision < 1) {
      throw new Error("The table would refuse a content_revision below 1.");
    }
    this.rows.set(preset.id, copyOf(preset));
  }

  /** The owner's console delete: no audit row, no renumber, and a binding outlives its preset. */
  unplant(presetId: string): void {
    this.rows.delete(presetId);
  }

  /** Every binding held, in the order made. Copies. */
  heldWorkingCopies(): readonly HeldWorkingCopy[] {
    return [...this.bindings.values()].map((held) => ({ ...held }));
  }

  /** Copies, so a test cannot change what the fake holds through what it read. Oldest first. */
  heldPresets(): readonly HeldStaffPresetRow[] {
    return [...this.rows.values()]
      .sort(byOldestFirst)
      .map((held) => copyOf(held));
  }

  /** Every audit row written, in the order written. */
  heldAuditEvents(): readonly HeldPresetAuditEvent[] {
    return this.auditEvents.map((event) => ({ ...event }));
  }

  /** The next change's audit row is refused, as a primary-key collision refuses it: the change is not made. */
  refuseNextAuditRow(): void {
    this.isNextAuditRowRefused = true;
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- a failure rejects, as the Neon store's does.
  async listLive(): Promise<StaffPresetListing> {
    const live = this.liveInListingOrder();
    if (live.length > STAFF_PRESET_LIST_CEILING) return { kind: "too-many" };
    return {
      kind: "listed",
      presets: live.map((held, index) => staffPresetOf(held, index + 1)),
    };
  }

  async setVisibility(
    request: SetPresetVisibilityRequest,
  ): Promise<SetPresetVisibilityResult> {
    const { session, presetId, status } = judgeVisibilityRequest(request);
    const actorAccountId = await this.liveActorOf(
      "set a preset's visibility",
      session,
    );
    const held = this.rows.get(presetId);
    if (held === undefined) return { kind: "preset-not-found" };
    if (held.status === status) return { kind: "unchanged" };
    this.commit("set a preset's visibility", actorAccountId, {
      entry: visibilityEntryOf(presetId, status),
      apply: () => this.rows.set(presetId, { ...held, status }),
    });
    return { kind: "changed" };
  }

  async moveTo(request: MovePresetRequest): Promise<MovePresetResult> {
    const plan = planMove(request);
    const actorAccountId = await this.liveActorOf(MOVE_PRESET, plan.session);
    const liveOrder = this.liveInListingOrder().map(({ id }) => id);
    if (!isSameOrder(liveOrder, plan.expectedOrder)) {
      return { kind: "order-changed" };
    }
    if (isSameOrder(plan.expectedOrder, plan.nextOrder)) {
      return { kind: "unchanged" };
    }
    this.commit(MOVE_PRESET, actorAccountId, {
      entry: {
        action: "preset-moved",
        detail: { presetId: plan.presetId, from: plan.from, to: plan.to },
      },
      apply: () => {
        this.replaceRows(
          renumberedRows(this.rows, plan.nextOrder, MOVE_PRESET),
        );
      },
    });
    return { kind: "moved", order: plan.nextOrder };
  }

  /** The session first, then the preset, then the order; the removal, renumber and audit row together. Bindings stay. */
  async deletePreset(
    request: DeletePresetRequest,
  ): Promise<DeletePresetResult> {
    const plan = planDeletion(request);
    const actorAccountId = await this.liveActorOf(DELETE_PRESET, plan.session);
    if (!this.rows.has(plan.presetId)) return { kind: "preset-not-found" };
    const liveOrder = this.liveInListingOrder().map(({ id }) => id);
    if (!isSameOrder(liveOrder, plan.expectedOrder)) {
      return { kind: "order-changed" };
    }
    this.commit(DELETE_PRESET, actorAccountId, {
      entry: deletedEntryOf(plan.presetId, plan.from),
      apply: () => {
        const others = new Map(this.rows);
        others.delete(plan.presetId);
        this.replaceRows(renumberedRows(others, plan.remaining, DELETE_PRESET));
      },
    });
    return { kind: "deleted", order: plan.remaining };
  }

  async replaceContent(
    request: ReplacePresetContentRequest,
  ): Promise<ReplacePresetContentResult> {
    const plan = planReplacement(request);
    const actorAccountId = await this.liveActorOf(
      REPLACE_PRESET_CONTENT,
      plan.session,
    );
    const held = this.rows.get(plan.presetId);
    if (held === undefined) return { kind: "preset-not-found" };
    if (held.contentRevision !== plan.expectedRevision) {
      return { kind: "revision-changed" };
    }
    if (!isRoomOf(held, plan.room)) return { kind: "room-differs" };
    this.commit(REPLACE_PRESET_CONTENT, actorAccountId, {
      entry: editedEntryOf(plan.presetId),
      apply: () => this.rows.set(plan.presetId, contentReplaced(held, plan)),
    });
    return { kind: "replaced", revision: held.contentRevision + 1 };
  }

  /** As the statement decides: the live session, then room in the library, then the preset and its audit row
   *  together. */
  async recordPresetFromKitchen(
    request: RecordPresetFromKitchenRequest,
  ): Promise<{ readonly id: string }> {
    const plan = planKitchenPreset(request);
    const actorAccountId = await this.liveActorOf(
      RECORD_PRESET_FROM_KITCHEN,
      plan.session,
    );
    if (this.rows.size >= PRESET_LIBRARY_BOUND) {
      throw new PresetLibraryFullError();
    }
    const id = generateDesignId();
    this.commit(RECORD_PRESET_FROM_KITCHEN, actorAccountId, {
      entry: madeFromKitchenEntryOf(id),
      kitchen: plan.kitchen,
      apply: () => this.rows.set(id, keptRowOf(id, plan, this.now())),
    });
    return { id };
  }

  /** As the statement decides: the live session first, then a live preset, then a design that is not yet bound. */
  async bindWorkingCopy(
    request: BindWorkingCopyRequest,
  ): Promise<BindWorkingCopyResult> {
    const { session, designId, presetId } = judgeBindingRequest(request);
    const createdByAccountId = await this.liveActorOf(
      BIND_WORKING_COPY,
      session,
    );
    const result = bindWorkingCopyResultOf({
      boundCount: this.canBind(designId, presetId) ? 1 : 0,
      isPresetLive: this.rows.has(presetId),
    });
    if (result.kind === "bound") {
      this.bindings.set(designId, {
        designId,
        presetId,
        createdByAccountId,
        createdAt: this.now(),
      });
    }
    return result;
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- see listLive.
  async bindingOf(designId: string): Promise<WorkingCopyBinding> {
    const binding = isIdShape(designId)
      ? this.bindings.get(designId)
      : undefined;
    if (binding === undefined || !this.rows.has(binding.presetId)) {
      return { kind: "none" };
    }
    return { kind: "bound", presetId: binding.presetId };
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- see listLive.
  async loadLiveContent(presetId: string): Promise<LivePresetContentLookup> {
    const held = isIdShape(presetId) ? this.rows.get(presetId) : undefined;
    if (held?.design === undefined) return { kind: "none" };
    const design = readableDesignOrUndefined(held.design);
    if (design === undefined) return { kind: "none" };
    const position = this.liveInListingOrder().findIndex(
      ({ id }) => id === presetId,
    );
    return {
      kind: "found",
      content: {
        position: position + 1,
        ...(held.typedName === undefined ? {} : { typedName: held.typedName }),
        contentRevision: held.contentRevision,
        design,
      },
    };
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- see listLive.
  async loadImage(presetId: string): Promise<PresetImageLookup> {
    const held = isIdShape(presetId) ? this.rows.get(presetId) : undefined;
    if (held === undefined) return { kind: "none" };
    return {
      kind: "found",
      bytes: Uint8Array.from(held.thumbnail),
      type: held.thumbnailType,
    };
  }

  /** The change and its audit row, together or not at all: the audit row is checked before the change, written after it. */
  private commit(
    operation: StaffPresetOperation,
    actorAccountId: string,
    change: {
      readonly entry: PresetAuditEntry;
      readonly apply: () => void;
      /** The kitchen the row names, for a preset made from one; every other change names no design and no account. */
      readonly kitchen?: PlannedKitchenPreset["kitchen"];
    },
  ): void {
    if (this.isNextAuditRowRefused) {
      this.isNextAuditRowRefused = false;
      throw new StaffPresetStoreError(operation, "database");
    }
    const occurredAt = this.now();
    const writeToAuditLog = this.audit?.checkedForPlanting({
      id: nanoid(),
      occurredAt,
      actorAccountId,
      action: change.entry.action,
      designId: change.kitchen?.designId ?? null,
      subjectAccountId: change.kitchen?.subjectAccountId ?? null,
      detail: { ...change.entry.detail },
    });
    change.apply();
    writeToAuditLog?.();
    this.auditEvents.push({ occurredAt, actorAccountId, entry: change.entry });
  }

  /** The rows after the change, all or nothing: they replace what is held only once the change has been built. */
  private replaceRows(rows: ReadonlyMap<string, HeldStaffPresetRow>): void {
    const next = new Map(rows);
    this.rows.clear();
    for (const [id, held] of next) this.rows.set(id, held);
  }

  private async liveActorOf(
    operation: StaffPresetOperation,
    session: StaffActingSession,
  ): Promise<string> {
    const lookup = await this.sessions.findLive({
      tokenHash: session.sessionTokenHash,
      idleLifetimeSeconds: session.idleLifetimeSeconds,
    });
    if (lookup.kind === "none") {
      throw new StaffPresetStoreError(operation, "not-recorded");
    }
    return lookup.account.id;
  }

  /** The insert's rows: a live preset to bind, and a design that no binding holds (the table's primary key). */
  private canBind(designId: string, presetId: string): boolean {
    return this.rows.has(presetId) && !this.bindings.has(designId);
  }

  private requireFreePosition(id: string, position: number): void {
    if (
      !Number.isInteger(position) ||
      position < 1 ||
      position > POSTGRES_INTEGER_MAX
    ) {
      throw new Error(`sort_position ${String(position)} is refused`);
    }
    if (isPositionHeld(this.rows, id, position)) {
      throw new Error(`sort_position ${String(position)} is already held`);
    }
  }

  private liveInListingOrder(): HeldStaffPreset[] {
    return [...this.rows.values()].sort(byListingOrder);
  }
}

/**
 * Two passes over a copy of the rows, as the statements do: the listed presets' positions are set to null, then written
 * 1..n. The copy is kept only if the second pass never meets a position another row holds, which throws `database` and
 * writes nothing, as 23505 does.
 */
function renumberedRows(
  rows: ReadonlyMap<string, HeldStaffPresetRow>,
  order: readonly string[],
  operation: StaffPresetOperation,
): Map<string, HeldStaffPresetRow> {
  const renumbered = new Map(rows);
  for (const id of order) {
    const held = renumbered.get(id);
    if (held !== undefined) {
      renumbered.set(id, { ...held, sortPosition: null });
    }
  }
  order.forEach((id, index) => {
    const held = renumbered.get(id);
    if (held === undefined) return;
    if (isPositionHeld(renumbered, id, index + 1)) {
      throw new StaffPresetStoreError(operation, "database");
    }
    renumbered.set(id, { ...held, sortPosition: index + 1 });
  });
  return renumbered;
}

/** The unique index on `sort_position`: another row already holds the position. */
function isPositionHeld(
  rows: ReadonlyMap<string, HeldStaffPreset>,
  id: string,
  position: number,
): boolean {
  return [...rows.values()].some(
    (other) => other.id !== id && other.sortPosition === position,
  );
}

function copyOf(held: HeldStaffPreset): HeldStaffPresetRow {
  return {
    ...held,
    contentRevision: held.contentRevision ?? 1,
    walls: { ...held.walls },
    thumbnail: Uint8Array.from(held.thumbnail),
    ...(held.design === undefined
      ? {}
      : { design: structuredClone(held.design) }),
    ...(held.finish === undefined ? {} : { finish: { ...held.finish } }),
  };
}

/** The row a preset made from a kitchen is: published, never placed, at its first revision, as an insert leaves it. */
function keptRowOf(
  id: string,
  { preset, documentJson, finishJson }: PlannedKitchenPreset,
  createdAt: Date,
): HeldStaffPresetRow {
  return {
    id,
    shape: preset.shape,
    walls: { ...preset.walls },
    heightMm: preset.heightMm,
    ...(preset.typedName === undefined ? {} : { typedName: preset.typedName }),
    thumbnail: Uint8Array.from(preset.thumbnail),
    thumbnailType: preset.thumbnailType,
    status: "published",
    sortPosition: null,
    createdAt,
    design: JSON.parse(documentJson) as Design,
    contentRevision: 1,
    ...(finishJson === null
      ? {}
      : { finish: JSON.parse(finishJson) as Finish }),
  };
}

/** The room columns equal the document's room: a wall the shape lacks is null in the table and absent here. */
function isRoomOf(held: HeldStaffPreset, room: PresetRoom): boolean {
  return (
    held.shape === room.shape &&
    held.walls.aMm === room.walls.aMm &&
    held.walls.bMm === room.walls.bMm &&
    held.walls.cMm === room.walls.cMm &&
    held.heightMm === room.heightMm
  );
}

/** The row after the update: the content columns and one more revision, and nothing else changed. A null name is absent. */
function contentReplaced(
  held: HeldStaffPresetRow,
  plan: PlannedReplacement,
): HeldStaffPresetRow {
  const replaced: {
    -readonly [Column in keyof HeldStaffPresetRow]: HeldStaffPresetRow[Column];
  } = {
    ...held,
    thumbnail: Uint8Array.from(Buffer.from(plan.thumbnailHex, "hex")),
    thumbnailType: plan.thumbnailType,
    design: JSON.parse(plan.documentJson) as Design,
    contentRevision: held.contentRevision + 1,
  };
  if (plan.typedName === null) delete replaced.typedName;
  else replaced.typedName = plan.typedName;
  if (plan.finishJson === null) delete replaced.finish;
  else replaced.finish = JSON.parse(plan.finishJson) as Finish;
  return replaced;
}

/** `NeonStaffPresetStore`'s `readableDesignOrUndefined`: a document the domain refuses (`InvalidDesignError`) is unread. */
function readableDesignOrUndefined(document: Design): Design | undefined {
  try {
    return migrateDesign(CURRENT_SCHEMA_VERSION, document);
  } catch (failure) {
    if (failure instanceof InvalidDesignError) return undefined;
    throw failure;
  }
}

function staffPresetOf(held: HeldStaffPreset, position: number): StaffPreset {
  const finish = finishOfStoredColumn(held.finish);
  return {
    id: held.id,
    position,
    status: held.status,
    shape: held.shape,
    walls: { ...held.walls },
    heightMm: held.heightMm,
    ...(held.typedName === undefined ? {} : { typedName: held.typedName }),
    thumbnailType: held.thumbnailType,
    ...(finish === undefined ? {} : { finish }),
  };
}

function isSameOrder(
  left: readonly string[],
  right: readonly string[],
): boolean {
  return (
    left.length === right.length &&
    left.every((id, index) => id === right[index])
  );
}

/** `sort_position asc nulls last, created_at desc, id`. */
function byListingOrder(left: HeldStaffPreset, right: HeldStaffPreset): number {
  if (left.sortPosition !== right.sortPosition) {
    if (left.sortPosition === null) return 1;
    if (right.sortPosition === null) return -1;
    return left.sortPosition - right.sortPosition;
  }
  const byNewest = right.createdAt.getTime() - left.createdAt.getTime();
  if (byNewest !== 0) return byNewest;
  return left.id < right.id ? -1 : 1;
}

function byOldestFirst(left: HeldStaffPreset, right: HeldStaffPreset): number {
  const byAge = left.createdAt.getTime() - right.createdAt.getTime();
  if (byAge !== 0) return byAge;
  return left.id < right.id ? -1 : 1;
}
