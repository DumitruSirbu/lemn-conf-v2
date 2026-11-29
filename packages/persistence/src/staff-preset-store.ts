import { ROLES, presetRoomOf } from "@lemnaria/configurator-domain";
import type {
  Design,
  Finish,
  PresetAuditEntry,
  PresetRoom,
} from "@lemnaria/configurator-domain";

import type {
  PresetImageLookup,
  PresetShape,
  PresetStatus,
  PresetThumbnailType,
  PresetToRecord,
  PresetWalls,
} from "./preset-repository.js";
import {
  isIdShape,
  requireValidPresetToRecord,
  storedFinishJsonOf,
} from "./preset-validation.js";
import { requireValidSessionLookupRequest } from "./session-store.js";
import type { IdleLifetimeSecondsByRole } from "./session-store.js";
import { MAX_STAFF_AUDIT_IDLE_LIFETIME_SECONDS } from "./staff-audit-store.js";
import type { StaffActingSession } from "./staff-kitchen-actions-store.js";

export type StaffPresetOperation =
  | "list live presets"
  | "set a preset's visibility"
  | "move a preset"
  | "delete a preset"
  | "replace a preset's content"
  | "bind a working copy"
  | "record a preset from a kitchen"
  | "read a working copy's binding"
  | "load a live preset's content"
  | "load a live preset's image";

export const MOVE_PRESET: StaffPresetOperation = "move a preset";

export const DELETE_PRESET: StaffPresetOperation = "delete a preset";

export const REPLACE_PRESET_CONTENT: StaffPresetOperation =
  "replace a preset's content";

export const BIND_WORKING_COPY: StaffPresetOperation = "bind a working copy";

export const RECORD_PRESET_FROM_KITCHEN: StaffPresetOperation =
  "record a preset from a kitchen";

/**
 * Why a call failed, in the few kinds a route acts on:
 * - `unavailable`: a table is missing (42P01) or the application role lacks a grant (42501). The route answers 503.
 * - `not-recorded`: no live session stood behind the call, or a change would have committed without its audit row;
 *   nothing was written. The route answers 401.
 * - `invalid-request`: code refused the request before any statement (see `StaffPresetRefusal`).
 * - `unexpected-answer`: the database answered with something that is not the row this port reads.
 * - `database`: any other refusal or failure.
 *
 * A stale order, a preset that is not there and a change that changes nothing are **outcomes**, not failures.
 */
export type StaffPresetFailure =
  | "unavailable"
  | "not-recorded"
  | "invalid-request"
  | "unexpected-answer"
  | "database";

/** What an `invalid-request` was refused for. A code, never the value. */
export type StaffPresetRefusal =
  | "SESSION_NOT_WELL_FORMED"
  | "PRESET_ID_NOT_WELL_FORMED"
  | "DESIGN_ID_NOT_WELL_FORMED"
  | "STATUS_NOT_LISTED"
  | "ORDER_NOT_WELL_FORMED"
  | "ORDER_TOO_LONG"
  | "PRESET_NOT_IN_ORDER"
  | "POSITION_NOT_IN_ORDER"
  | "REVISION_NOT_WELL_FORMED"
  | "ACCOUNT_ID_NOT_WELL_FORMED"
  | "CONTENT_NOT_STORABLE";

const FAILURE_REASON: Readonly<Record<StaffPresetFailure, string>> = {
  unavailable: "a table it uses, or the grant to write it, is not in place",
  "not-recorded":
    "no live session stood behind the call, or the audit row could not be written with the change, so it wrote nothing",
  "invalid-request": "the request is not one this store acts on",
  "unexpected-answer":
    "the database answered with something this port does not read",
  database: "the database gave no trustworthy answer",
};

/**
 * Its message is built from fixed text and holds no value: no id, name or driver text. A cause, when there is one, is
 * either the audit store's reading of a driver error (its type name, SQLSTATE and constraint name) or, for a refusal of
 * a content replacement's content, the error the judging call threw. The second may name what the call read, so a route
 * never answers it. The store logs nothing.
 */
export class StaffPresetStoreError extends Error {
  readonly operation: StaffPresetOperation;
  readonly failure: StaffPresetFailure;
  /** Set for `invalid-request` only. */
  readonly refusal: StaffPresetRefusal | undefined;

  constructor(
    operation: StaffPresetOperation,
    failure: StaffPresetFailure,
    options?: ErrorOptions & { readonly refusal?: StaffPresetRefusal },
  ) {
    super(
      `The staff preset store could not ${operation}: ${FAILURE_REASON[failure]}${
        options?.refusal === undefined ? "" : ` (${options.refusal})`
      }.`,
      options?.cause === undefined ? undefined : { cause: options.cause },
    );
    this.name = "StaffPresetStoreError";
    this.operation = operation;
    this.failure = failure;
    this.refusal = options?.refusal;
  }
}

/** The most live presets the staff list answers, and so the longest order a move or a delete names. A provisional bound. */
export const STAFF_PRESET_LIST_CEILING = 250;

/** One row of the staff list: never the document or the image bytes. */
export interface StaffPreset {
  readonly id: string;
  /** The `#n` the screen shows: the preset's place among every live preset in `PRESET_ORDER_SQL`'s order, from 1. */
  readonly position: number;
  readonly status: PresetStatus;
  readonly shape: PresetShape;
  readonly walls: PresetWalls;
  readonly heightMm: number;
  readonly typedName?: string;
  readonly thumbnailType: PresetThumbnailType;
  /** The finish of the preset's generated name, as stored. Absent: none stored (a preset saved before `0032`, a design
   *  whose material declares none) or a stored value that is not a finish. */
  readonly finish?: Finish;
}

/** `too-many`: more live presets than `STAFF_PRESET_LIST_CEILING`; the list is not answered in part. */
export type StaffPresetListing =
  | { readonly kind: "listed"; readonly presets: readonly StaffPreset[] }
  | { readonly kind: "too-many" };

export interface SetPresetVisibilityRequest {
  readonly session: StaffActingSession;
  readonly presetId: string;
  /** `hidden` takes the preset off Step 1, `published` puts it back. */
  readonly status: PresetStatus;
}

/**
 * - `changed`: the status was written and its audit row committed with it.
 * - `unchanged`: the preset already has this status. Nothing was written and no audit row either.
 * - `preset-not-found`: no live preset has this id.
 */
export type SetPresetVisibilityResult =
  | { readonly kind: "changed" }
  | { readonly kind: "unchanged" }
  | { readonly kind: "preset-not-found" };

export interface MovePresetRequest {
  readonly session: StaffActingSession;
  readonly presetId: string;
  /** The preset's new `#n`, from 1 up to the length of `expectedOrder`. */
  readonly toPosition: number;
  /** Every live preset's id in the order the person sees, `StaffPreset.position` ascending. */
  readonly expectedOrder: readonly string[];
}

/**
 * - `moved`: the order was renumbered 1..n and its audit row committed with it. `order` is the new order.
 * - `unchanged`: the order is the one shown and the preset already stands where it was asked to. Nothing was written.
 * - `order-changed`: the live order is no longer `expectedOrder`. Nothing was written, and neither was any audit row.
 */
export type MovePresetResult =
  | { readonly kind: "moved"; readonly order: readonly string[] }
  | { readonly kind: "unchanged" }
  | { readonly kind: "order-changed" };

export interface DeletePresetRequest {
  readonly session: StaffActingSession;
  readonly presetId: string;
  /** Every live preset's id in the order the person sees, `StaffPreset.position` ascending, the preset included. */
  readonly expectedOrder: readonly string[];
}

/**
 * Judged in this order, after the session:
 * - `deleted`: the row is gone, the others are numbered 1..n-1 and the audit row committed. `order` is what remains.
 * - `preset-not-found`: no live preset has this id, whatever the order; a repeated delete answers this.
 * - `order-changed`: the live order is not `expectedOrder`. Nothing was written.
 */
export type DeletePresetResult =
  | { readonly kind: "deleted"; readonly order: readonly string[] }
  | { readonly kind: "preset-not-found" }
  | { readonly kind: "order-changed" };

export interface ReplacePresetContentRequest {
  readonly session: StaffActingSession;
  readonly presetId: string;
  /** The `content_revision` the editor was built from. The update changes a row only while it is still this. */
  readonly expectedRevision: number;
  /** The design as this build reads it. Its own room is the room the preset must still have: a preset is defined by its
   *  room (owner ruling O-10), so the room is never a separate argument and is never written. */
  readonly design: Design;
  /** The one name typed, 1 to `MAX_PRESET_NAME_CHARACTERS` characters. Absent clears it: the name is generated again. */
  readonly typedName?: string;
  readonly thumbnail: Uint8Array;
  readonly thumbnailType: PresetThumbnailType;
}

/**
 * Judged in the order of ADR 0186 decision 7's gate (a stale revision, then a different room):
 * - `replaced`: the content was written, the revision is now `revision` (one more), and its audit row committed with it.
 * - `preset-not-found`: no live preset has this id. Nothing was written.
 * - `revision-changed`: the preset's revision is not `expectedRevision`, or another edit landed while this one waited.
 * - `room-differs`: the preset's room is not the design's room. Nothing was written.
 */
export type ReplacePresetContentResult =
  | { readonly kind: "replaced"; readonly revision: number }
  | { readonly kind: "preset-not-found" }
  | { readonly kind: "revision-changed" }
  | { readonly kind: "room-differs" };

/** The kitchen a preset is made from, as its audit row names it. The store reads nothing of the kitchen. */
export interface KitchenOfAPreset {
  readonly designId: string;
  /** The kitchen's client account, or `null` for a kitchen with none. */
  readonly subjectAccountId: string | null;
}

export interface RecordPresetFromKitchenRequest {
  readonly session: StaffActingSession;
  /** The preset to keep, judged by the rules that judge any preset being saved (`requireValidPresetToRecord`). */
  readonly preset: PresetToRecord;
  readonly kitchen: KitchenOfAPreset;
}

/** There is no account here: the actor is the account of the live session, taken in the statement. */
export interface BindWorkingCopyRequest {
  readonly session: StaffActingSession;
  /** The design the server just minted for the preset. */
  readonly designId: string;
  readonly presetId: string;
}

/**
 * Judged in this order, so a call that fits two kinds is the first:
 * - `bound`: the binding was written, once, for the preset's design.
 * - `preset-not-found`: no live preset has this id. Nothing was written, even where the design is already bound.
 * - `already-bound`: the design already has a binding, to this preset or another, and it is unchanged. A design is bound
 *   once, so a second attempt is refused and never repeated.
 */
export type BindWorkingCopyResult =
  | { readonly kind: "bound" }
  | { readonly kind: "preset-not-found" }
  | { readonly kind: "already-bound" };

/** `bound`: the design is the working copy of the live preset `presetId`. `none`: it is not, or that preset is gone. */
export type WorkingCopyBinding =
  | { readonly kind: "bound"; readonly presetId: string }
  | { readonly kind: "none" };

/**
 * What a route needs of one live preset to decide an update: the preset's document as this build reads it, and the
 * revision the update's `WHERE` is held to, read together so the two are one moment's. `position` is its `#n` in the
 * list and `typedName` the name as stored, for the label an editor shows.
 */
export interface LivePresetContent {
  readonly position: number;
  readonly typedName?: string;
  /** `content_revision`, from 1. */
  readonly contentRevision: number;
  readonly design: Design;
}

/** `none`: no live preset has this id, or its document is one this build cannot read (the listing drops such a row). */
export type LivePresetContentLookup =
  | { readonly kind: "found"; readonly content: LivePresetContent }
  | { readonly kind: "none" };

/**
 * The staff arm for reading and arranging presets, apart from `PresetRepository` so no public predicate is shared or
 * loosened: its reads cover every live preset (published or hidden), where the public ones cover published rows only.
 *
 * Every write commits its audit row in the same `sql.transaction` as the change, takes the actor from the live session
 * in the same statement, writes nothing when no live session stands behind the call, and is never retried: the audit
 * event's id is minted once, and a repeat after a lost acknowledgement would insert a second row or hit the primary key.
 * A visibility change writes `status` alone and a move `sort_position` alone; `replaceContent` writes the content columns
 * and the revision (`0032`'s grant), never a room column, `id` or `created_at`. A delete removes one row and then writes
 * `sort_position` alone, and needs `DELETE` on `presets`, which is a runbook-only grant (runbook: *Granting DELETE on
 * presets*): without it the call throws `unavailable`, and nothing is deleted.
 *
 * **A session that is not live fails every write with `not-recorded`, whatever the call would otherwise have decided**,
 * a stale order, a no-op or an absent preset included.
 *
 * **A live session is not an authorised one.** A route must hold `preset.manage` before it calls any method here.
 *
 * What a thrown `StaffPresetStoreError` becomes at a route, by `failure`: `not-recorded` is `401`; `invalid-request` is
 * `400`; `unavailable`, `unexpected-answer` and `database` are `503` with no detail.
 */
export interface StaffPresetStore {
  /** Throws `StaffPresetStoreError`. In `PRESET_ORDER_SQL`'s order, so `#n` is the order Step 1 uses. */
  listLive(): Promise<StaffPresetListing>;
  /** Throws `StaffPresetStoreError`. Writes `status` alone. */
  setVisibility(
    request: SetPresetVisibilityRequest,
  ): Promise<SetPresetVisibilityResult>;
  /** Throws `StaffPresetStoreError`. Renumbers every live preset 1..n when `expectedOrder` is still the live order. */
  moveTo(request: MovePresetRequest): Promise<MovePresetResult>;
  /**
   * Throws `StaffPresetStoreError`. Removes one preset and renumbers every other live preset 1..n-1, when `expectedOrder`
   * is still the live order, in one batch with its `preset-deleted {presetId, from}` audit row. It removes no design, no
   * binding and no other audit row: a binding to the preset stays in `preset_working_copies`, and `bindingOf` answers none
   * for it. The application cannot restore it.
   */
  deletePreset(request: DeletePresetRequest): Promise<DeletePresetResult>;
  /**
   * Throws `StaffPresetStoreError`. Replaces a preset's document, typed name, image and finish and moves its revision up by
   * one, in one batch, only while the preset's room is the design's room and its revision is `expectedRevision`. A cleared
   * name is stored as null. Never changes the order or the status. The room it compares is the room columns only
   * (shape, walls, height): `cornerDirection` and any other room fact are the caller's to compare (P-12a).
   */
  replaceContent(
    request: ReplacePresetContentRequest,
  ): Promise<ReplacePresetContentResult>;
  /**
   * Throws `StaffPresetStoreError`, and `PresetLibraryFullError` when the library already holds `PRESET_LIBRARY_BOUND`
   * live presets (nothing is written). Inserts a preset made from a customer's kitchen and its
   * `preset-made-from-kitchen {presetId}` audit row, whose `design_id` is the kitchen, **in one batch, never retried**:
   * the insert is gated on the live session and on room in the library, the audit row's actor is that session's account
   * and is written only for an inserted row, and the batch ends with the count-equality divide, so a session revoked
   * between a route's admission and the batch writes nothing. Answers the new preset's id. The preset is published, as
   * any saved preset is, so a row without its audit row is a state this method cannot produce.
   */
  recordPresetFromKitchen(
    request: RecordPresetFromKitchenRequest,
  ): Promise<{ readonly id: string }>;
  /**
   * Throws `StaffPresetStoreError`. Records that a design is the working copy of a live preset (`0033`), in one statement,
   * never retried. The row's account is the live session's, never the caller's. It writes no audit row (ADR 0186 d5 lists
   * no binding action). **The store does not check that the design exists or is the caller's:** the route binds only the
   * design it has just minted.
   */
  bindWorkingCopy(
    request: BindWorkingCopyRequest,
  ): Promise<BindWorkingCopyResult>;
  /**
   * The live preset a design is the working copy of. A malformed id has no binding, and no statement is sent. A binding
   * whose preset is not live reads as none. It asks no session: a route asks `preset.manage` first (plan P-12). Throws
   * `StaffPresetStoreError`.
   */
  bindingOf(designId: string): Promise<WorkingCopyBinding>;
  /**
   * The document, revision, `#n` and name of a live preset, published or hidden, in one read. A malformed id matches
   * nothing. It asks no session: a route asks `preset.manage` first. Throws `StaffPresetStoreError`.
   */
  loadLiveContent(presetId: string): Promise<LivePresetContentLookup>;
  /** The image of a live preset, published or hidden. A malformed id matches nothing. Throws `StaffPresetStoreError`. */
  loadImage(presetId: string): Promise<PresetImageLookup>;
}

/** What a move needs once the request has been judged: the checked session and preset, the order the person saw, the
 *  order asked for, and both `#n`. */
export interface PlannedMove {
  readonly session: StaffActingSession;
  readonly presetId: string;
  readonly expectedOrder: readonly string[];
  readonly nextOrder: readonly string[];
  readonly from: number;
  readonly to: number;
}

/** The order after `presetId` is taken out and put at `toPosition` (from 1); every other preset keeps its relative order. */
export function orderAfterMove(
  order: readonly string[],
  presetId: string,
  toPosition: number,
): readonly string[] {
  const others = order.filter((id) => id !== presetId);
  const index = toPosition - 1;
  return [...others.slice(0, index), presetId, ...others.slice(index)];
}

/** Judges a move before any statement. Reads each member of the request once, and the plan holds copies. */
export function planMove(request: MovePresetRequest): PlannedMove {
  const { presetId, toPosition } = request;
  const orderSeen: unknown = request.expectedOrder;
  const session = requireActingSession(MOVE_PRESET, request.session);
  requireWellFormedId(MOVE_PRESET, presetId);
  const expectedOrder = requireWellFormedOrder(MOVE_PRESET, orderSeen);
  const from = expectedOrder.indexOf(presetId) + 1;
  if (from === 0) throw refusedRequest(MOVE_PRESET, "PRESET_NOT_IN_ORDER");
  const isPositionInOrder =
    Number.isSafeInteger(toPosition) &&
    toPosition >= 1 &&
    toPosition <= expectedOrder.length;
  if (!isPositionInOrder) {
    throw refusedRequest(MOVE_PRESET, "POSITION_NOT_IN_ORDER");
  }
  return {
    session,
    presetId,
    expectedOrder,
    nextOrder: orderAfterMove(expectedOrder, presetId, toPosition),
    from,
    to: toPosition,
  };
}

/** What a delete needs once the request has been judged: the checked session and preset, the order the person saw, the
 *  order that remains and the preset's `#n` in the order seen. */
export interface PlannedDeletion {
  readonly session: StaffActingSession;
  readonly presetId: string;
  readonly expectedOrder: readonly string[];
  /** `expectedOrder` without the preset: what the other presets are renumbered by, 1..n-1. */
  readonly remaining: readonly string[];
  readonly from: number;
}

/** Judges a delete before any statement. Reads each member of the request once, and the plan holds copies. */
export function planDeletion(request: DeletePresetRequest): PlannedDeletion {
  const { presetId } = request;
  const orderSeen: unknown = request.expectedOrder;
  const session = requireActingSession(DELETE_PRESET, request.session);
  requireWellFormedId(DELETE_PRESET, presetId);
  const expectedOrder = requireWellFormedOrder(DELETE_PRESET, orderSeen);
  const from = expectedOrder.indexOf(presetId) + 1;
  if (from === 0) throw refusedRequest(DELETE_PRESET, "PRESET_NOT_IN_ORDER");
  return {
    session,
    presetId,
    expectedOrder,
    remaining: Object.freeze(expectedOrder.filter((id) => id !== presetId)),
    from,
  };
}

/** The audit entry of a delete: the preset, and the `#n` it had in the order the person confirmed. */
export function deletedEntryOf(
  presetId: string,
  from: number,
): PresetAuditEntry {
  return { action: "preset-deleted", detail: { presetId, from } };
}

/** The audit entry of a visibility change: a hide, or a show. */
export function visibilityEntryOf(
  presetId: string,
  status: PresetStatus,
): PresetAuditEntry {
  return {
    action: status === "hidden" ? "preset-hidden" : "preset-shown",
    detail: { presetId },
  };
}

/** A visibility change that has been judged: the checked session, preset and status. */
export interface JudgedVisibility {
  readonly session: StaffActingSession;
  readonly presetId: string;
  readonly status: PresetStatus;
}

/** Judges a visibility change before any statement, reading each member once; throws an `invalid-request` error. */
export function judgeVisibilityRequest(
  request: SetPresetVisibilityRequest,
): JudgedVisibility {
  const { presetId } = request;
  const status: unknown = request.status;
  const session = requireActingSession(
    "set a preset's visibility",
    request.session,
  );
  requireWellFormedId("set a preset's visibility", presetId);
  if (status !== "published" && status !== "hidden") {
    throw refusedRequest("set a preset's visibility", "STATUS_NOT_LISTED");
  }
  return { session, presetId, status };
}

/** A binding that has been judged: the checked session, design and preset. */
export interface JudgedBinding {
  readonly session: StaffActingSession;
  readonly designId: string;
  readonly presetId: string;
}

/** Judges a binding before any statement, reading each member once; throws an `invalid-request` error. */
export function judgeBindingRequest(
  request: BindWorkingCopyRequest,
): JudgedBinding {
  const { designId, presetId } = request;
  const session = requireActingSession(BIND_WORKING_COPY, request.session);
  requireWellFormedDesignId(BIND_WORKING_COPY, designId);
  requireWellFormedId(BIND_WORKING_COPY, presetId);
  return { session, designId, presetId };
}

/**
 * What one binding statement says, in the order `BindWorkingCopyResult` states: a row written is `bound`; no live preset
 * is `preset-not-found`; anything else (a binding already there, or one committed by another call during this one) is
 * `already-bound`.
 */
export function bindWorkingCopyResultOf(counts: {
  readonly boundCount: number;
  readonly isPresetLive: boolean;
}): BindWorkingCopyResult {
  if (counts.boundCount === 1) return { kind: "bound" };
  if (!counts.isPresetLive) return { kind: "preset-not-found" };
  return { kind: "already-bound" };
}

function requireWellFormedDesignId(
  operation: StaffPresetOperation,
  designId: unknown,
): asserts designId is string {
  if (!isIdShape(designId)) {
    throw refusedRequest(operation, "DESIGN_ID_NOT_WELL_FORMED");
  }
}

/** What a preset from a kitchen needs once the request has been judged: the checked session and kitchen, and the
 *  document's JSON text and stored finish, both derived from the design alone. */
export interface PlannedKitchenPreset {
  readonly session: StaffActingSession;
  readonly kitchen: KitchenOfAPreset;
  readonly preset: PresetToRecord;
  readonly documentJson: string;
  readonly finishJson: string | null;
}

/** Judges a preset from a kitchen before any statement, reading each member once; throws an `invalid-request` error. */
export function planKitchenPreset(
  request: RecordPresetFromKitchenRequest,
): PlannedKitchenPreset {
  const { preset } = request;
  const { designId, subjectAccountId } = request.kitchen;
  const session = requireActingSession(
    RECORD_PRESET_FROM_KITCHEN,
    request.session,
  );
  requireWellFormedDesignId(RECORD_PRESET_FROM_KITCHEN, designId);
  if (subjectAccountId !== null && !isIdShape(subjectAccountId)) {
    throw refusedRequest(
      RECORD_PRESET_FROM_KITCHEN,
      "ACCOUNT_ID_NOT_WELL_FORMED",
    );
  }
  const { documentJson, finishJson } = refusingUnstorablePreset(preset);
  return {
    session,
    kitchen: { designId, subjectAccountId },
    preset,
    documentJson,
    finishJson,
  };
}

function refusingUnstorablePreset(preset: PresetToRecord): {
  readonly documentJson: string;
  readonly finishJson: string | null;
} {
  try {
    return {
      documentJson: requireValidPresetToRecord(preset),
      finishJson: storedFinishJsonOf(preset.design),
    };
  } catch (failure) {
    if (failure instanceof Error) {
      throw refusedRequest(
        RECORD_PRESET_FROM_KITCHEN,
        "CONTENT_NOT_STORABLE",
        failure,
      );
    }
    throw failure;
  }
}

/** The audit entry of a preset made from a kitchen. The kitchen is the row's `design_id`, never part of the detail. */
export function madeFromKitchenEntryOf(presetId: string): PresetAuditEntry {
  return { action: "preset-made-from-kitchen", detail: { presetId } };
}

/** The audit entry of a content replacement. */
export function editedEntryOf(presetId: string): PresetAuditEntry {
  return { action: "preset-edited", detail: { presetId } };
}

/** One less than the widest `integer`, so the revision after an update still fits its column. */
const MAX_EXPECTED_REVISION = 2_147_483_646;

/**
 * What a content replacement needs once the request has been judged. Everything that can be read from the design is read
 * from it here, once: the room the `WHERE` names and the finish stored beside the document are the document's own, so
 * neither can be made to disagree with it by a caller.
 */
export interface PlannedReplacement {
  readonly session: StaffActingSession;
  readonly presetId: string;
  readonly expectedRevision: number;
  readonly room: PresetRoom;
  readonly documentJson: string;
  /** `null` stores SQL NULL: a cleared name is the generated name again, never the old one kept. */
  readonly typedName: string | null;
  readonly thumbnailHex: string;
  readonly thumbnailType: PresetThumbnailType;
  /** The design's resolved finish as JSON, or `null` when its material declares none. */
  readonly finishJson: string | null;
}

/**
 * Judges a content replacement before any statement, reading each member of the request once; throws an
 * `invalid-request` error. The content is judged by the rules that judge a preset being saved
 * (`requireValidPresetToRecord`), so an update cannot store what a save would refuse.
 */
export function planReplacement(
  request: ReplacePresetContentRequest,
): PlannedReplacement {
  const { presetId, design, typedName, thumbnail, thumbnailType } = request;
  const expectedRevision: unknown = request.expectedRevision;
  const session = requireActingSession(REPLACE_PRESET_CONTENT, request.session);
  requireWellFormedId(REPLACE_PRESET_CONTENT, presetId);
  if (!isWellFormedRevision(expectedRevision)) {
    throw refusedRequest(REPLACE_PRESET_CONTENT, "REVISION_NOT_WELL_FORMED");
  }
  const content = storableContentOf({
    design,
    typedName,
    thumbnail,
    thumbnailType,
  });
  return { session, presetId, expectedRevision, ...content };
}

function isWellFormedRevision(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= MAX_EXPECTED_REVISION
  );
}

type ReplacementContent = Omit<
  PlannedReplacement,
  "session" | "presetId" | "expectedRevision"
>;

/** The members of a request that are content, read once from it. */
type ReadContent = Pick<
  ReplacePresetContentRequest,
  "design" | "thumbnail" | "thumbnailType"
> & { readonly typedName: string | undefined };

function storableContentOf(content: ReadContent): ReplacementContent {
  const { design, typedName, thumbnail, thumbnailType } = content;
  const room = refusingUnstorableContent(() => presetRoomOf(design));
  const documentJson = refusingUnstorableContent(() =>
    requireValidPresetToRecord({
      shape: room.shape,
      walls: room.walls,
      heightMm: room.heightMm,
      design,
      ...(typedName === undefined ? {} : { typedName }),
      thumbnail,
      thumbnailType,
    }),
  );
  return {
    room,
    documentJson,
    typedName: typedName ?? null,
    thumbnailHex: Buffer.from(thumbnail).toString("hex"),
    thumbnailType,
    finishJson: refusingUnstorableContent(() => storedFinishJsonOf(design)),
  };
}

/**
 * Turns what one judging call throws for a design that is not storable (the domain's reading of its room, the rules
 * that judge a preset being saved) into a refusal. Each call is guarded alone, so a failure of any other step of the
 * plan is not taken for bad content, and a throw that is no `Error` is not either. The refusal carries the error as its
 * cause, so a fault of the code that judged is not lost behind a `400`.
 */
function refusingUnstorableContent<Result>(judge: () => Result): Result {
  try {
    return judge();
  } catch (failure) {
    if (failure instanceof Error) {
      throw refusedRequest(
        REPLACE_PRESET_CONTENT,
        "CONTENT_NOT_STORABLE",
        failure,
      );
    }
    throw failure;
  }
}

/**
 * The session the call acts for, checked as `NeonSessionStore.findLive` and the audit store check theirs: a hash of the
 * shape the table holds, a positive idle lifetime per role, none above the longest the audit store bounds. The returned
 * copy is what a statement is built from, so a getter or a later write by the caller cannot change a checked value.
 */
export function requireActingSession(
  operation: StaffPresetOperation,
  session: StaffActingSession,
): StaffActingSession {
  try {
    const sessionTokenHash = session.sessionTokenHash;
    const idleLifetimeSeconds = Object.fromEntries(
      Object.keys(ROLES).map((role) => [
        role,
        (session.idleLifetimeSeconds as unknown as Record<string, unknown>)[
          role
        ],
      ]),
    ) as unknown as IdleLifetimeSecondsByRole;
    requireValidSessionLookupRequest(
      { tokenHash: sessionTokenHash, idleLifetimeSeconds },
      "look up a session",
    );
    const isWithinBound = Object.values(idleLifetimeSeconds).every(
      (seconds) => seconds <= MAX_STAFF_AUDIT_IDLE_LIFETIME_SECONDS,
    );
    if (!isWithinBound) throw new Error("idle lifetime past the bound");
    return Object.freeze({
      sessionTokenHash,
      idleLifetimeSeconds: Object.freeze(idleLifetimeSeconds),
    });
  } catch {
    throw refusedRequest(operation, "SESSION_NOT_WELL_FORMED");
  }
}

export function requireWellFormedId(
  operation: StaffPresetOperation,
  presetId: unknown,
): asserts presetId is string {
  if (!isIdShape(presetId)) {
    throw refusedRequest(operation, "PRESET_ID_NOT_WELL_FORMED");
  }
}

function requireWellFormedOrder(
  operation: StaffPresetOperation,
  order: unknown,
): readonly string[] {
  if (!Array.isArray(order)) {
    throw refusedRequest(operation, "ORDER_NOT_WELL_FORMED");
  }
  if (order.length > STAFF_PRESET_LIST_CEILING) {
    throw refusedRequest(operation, "ORDER_TOO_LONG");
  }
  const ids = Array.from<unknown>(order);
  if (!isListOfDistinctPresetIds(ids)) {
    throw refusedRequest(operation, "ORDER_NOT_WELL_FORMED");
  }
  return Object.freeze(ids);
}

function isListOfDistinctPresetIds(ids: readonly unknown[]): ids is string[] {
  return ids.every(isIdShape) && new Set(ids).size === ids.length;
}

export function refusedRequest(
  operation: StaffPresetOperation,
  refusal: StaffPresetRefusal,
  cause?: Error,
): StaffPresetStoreError {
  return new StaffPresetStoreError(operation, "invalid-request", {
    refusal,
    ...(cause === undefined ? {} : { cause }),
  });
}
