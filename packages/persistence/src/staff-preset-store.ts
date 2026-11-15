import {
  FinishSchema,
  ROLES,
  presetNameFactsOf,
  presetRoomOf,
} from "@lemnaria/configurator-domain";
import type {
  Design,
  PresetAuditEntry,
  PresetRoom,
} from "@lemnaria/configurator-domain";

import type {
  PresetImageLookup,
  PresetShape,
  PresetStatus,
  PresetThumbnailType,
  PresetWalls,
} from "./preset-repository.js";
import { isPresetId, requireValidPresetToRecord } from "./preset-validation.js";
import { requireValidSessionLookupRequest } from "./session-store.js";
import type { IdleLifetimeSecondsByRole } from "./session-store.js";
import { MAX_STAFF_AUDIT_IDLE_LIFETIME_SECONDS } from "./staff-audit-store.js";
import type { StaffActingSession } from "./staff-kitchen-actions-store.js";

export type StaffPresetOperation =
  | "list live presets"
  | "set a preset's visibility"
  | "move a preset"
  | "replace a preset's content"
  | "load a live preset's image";

export const REPLACE_PRESET_CONTENT: StaffPresetOperation =
  "replace a preset's content";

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
  | "STATUS_NOT_LISTED"
  | "ORDER_NOT_WELL_FORMED"
  | "ORDER_TOO_LONG"
  | "PRESET_NOT_IN_ORDER"
  | "POSITION_NOT_IN_ORDER"
  | "REVISION_NOT_WELL_FORMED"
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

/** The most live presets the staff list answers, and so the longest order a move names. A provisional bound. */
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

/**
 * The staff arm for reading and arranging presets, apart from `PresetRepository` so no public predicate is shared or
 * loosened: its reads cover every live preset (published or hidden), where the public ones cover published rows only.
 *
 * Every write commits its audit row in the same `sql.transaction` as the change, takes the actor from the live session
 * in the same statement, writes nothing when no live session stands behind the call, and is never retried: the audit
 * event's id is minted once, and a repeat after a lost acknowledgement would insert a second row or hit the primary key.
 * A visibility change writes `status` alone and a move `sort_position` alone; `replaceContent` writes the content columns
 * and the revision (`0032`'s grant), never a room column, `id` or `created_at`.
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
   * Throws `StaffPresetStoreError`. Replaces a preset's document, typed name, image and finish and moves its revision up by
   * one, in one batch, only while the preset's room is the design's room and its revision is `expectedRevision`. A cleared
   * name is stored as null. Never changes the order or the status. The room it compares is the room columns only
   * (shape, walls, height): `cornerDirection` and any other room fact are the caller's to compare (P-12a).
   */
  replaceContent(
    request: ReplacePresetContentRequest,
  ): Promise<ReplacePresetContentResult>;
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
  const session = requireActingSession("move a preset", request.session);
  requireWellFormedId("move a preset", presetId);
  const expectedOrder = requireWellFormedOrder(orderSeen);
  const from = expectedOrder.indexOf(presetId) + 1;
  if (from === 0) throw refusedRequest("move a preset", "PRESET_NOT_IN_ORDER");
  const isPositionInOrder =
    Number.isSafeInteger(toPosition) &&
    toPosition >= 1 &&
    toPosition <= expectedOrder.length;
  if (!isPositionInOrder) {
    throw refusedRequest("move a preset", "POSITION_NOT_IN_ORDER");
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
    finishJson: finishJsonOf(design),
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

/** The design's resolved finish as stored beside it: `null` when its material declares none. */
function finishJsonOf(design: Design): string | null {
  const { finish } = presetNameFactsOf(design);
  if (finish === undefined) return null;
  const parsed = FinishSchema.safeParse(finish);
  if (!parsed.success) {
    throw refusedRequest(REPLACE_PRESET_CONTENT, "CONTENT_NOT_STORABLE");
  }
  return JSON.stringify(parsed.data);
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
  if (!isPresetId(presetId)) {
    throw refusedRequest(operation, "PRESET_ID_NOT_WELL_FORMED");
  }
}

function requireWellFormedOrder(order: unknown): readonly string[] {
  if (!Array.isArray(order)) {
    throw refusedRequest("move a preset", "ORDER_NOT_WELL_FORMED");
  }
  if (order.length > STAFF_PRESET_LIST_CEILING) {
    throw refusedRequest("move a preset", "ORDER_TOO_LONG");
  }
  const ids = Array.from<unknown>(order);
  if (!isListOfDistinctPresetIds(ids)) {
    throw refusedRequest("move a preset", "ORDER_NOT_WELL_FORMED");
  }
  return Object.freeze(ids);
}

function isListOfDistinctPresetIds(ids: readonly unknown[]): ids is string[] {
  return ids.every(isPresetId) && new Set(ids).size === ids.length;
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
