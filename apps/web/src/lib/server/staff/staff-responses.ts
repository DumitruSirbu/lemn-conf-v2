import "server-only";

import { NextResponse } from "next/server";

import {
  DASHBOARD_DETAIL_KEYS,
  isPresetAuditEntry,
  type DashboardAuditEntry,
  type PresetAuditAction,
  type StaffKitchenQueryIssue,
} from "@lemnaria/configurator-domain";
import type {
  SavedRequestStatus,
  StaffAuditAccountRef,
  StaffAuditDesignRef,
  StaffAuditPage,
  StaffAuditPageRow,
  StaffAuditPresetRef,
  StaffKitchenClient,
  StaffKitchenDetail,
  StaffKitchenDetailClient,
  StaffKitchenNote,
  StaffKitchenPage,
  StaffKitchenRequest,
  StaffKitchenSentCabinetLine,
  StaffKitchenStatus,
  StaffListedKitchen,
} from "@lemnaria/persistence";

import { ACCOUNT_RESPONSE_HEADERS } from "@/lib/server/account/account-responses";
import type { StaffAuditQueryIssue } from "@/lib/server/staff/staff-audit-query";
import { finishWireOf } from "@/lib/server/staff/staff-preset-wire-of";
import type { ShownDesign } from "@/staff/shown-design";
import type {
  StaffAuditActorWire,
  StaffAuditClientWire,
  StaffAuditEntryWire,
  StaffAuditEventWire,
  StaffAuditInvalidQueryWire,
  StaffAuditKitchenWire,
  StaffAuditPageWire,
  StaffAuditPresetWire,
  StaffClientWire,
  StaffConflictWire,
  StaffInvalidInputWire,
  StaffInvalidQueryWire,
  StaffChangedCountWire,
  StaffKitchen3dInvalidVersionWire,
  StaffKitchen3dWire,
  StaffKitchenClientWire,
  StaffKitchenEstimatesWire,
  StaffKitchenMarkedListWire,
  StaffKitchenNoteWire,
  StaffKitchenOpenedWire,
  StaffKitchenRequestWire,
  StaffKitchenStatusWire,
  StaffKitchenUnreadableWire,
  StaffKitchenWire,
  StaffListedKitchenMarkedWire,
  StaffNoteAddedWire,
  StaffPersonWire,
  StaffSentCabinetLineWire,
  StaffSeenConflictWire,
  StaffSeenInvalidWire,
  StaffSeenMarkedWire,
  StaffSeenRefusalCode,
  StaffStatusSavedWire,
  StaffThumbnailDesign,
  StaffWriteConflict,
  StaffWriteIssue,
} from "@/staff/staff-kitchens-wire-contract";

export type { StaffWriteConflict, StaffWriteIssue };

// The answers of the staff kitchen read and write routes that the account routes do not already give. The refusals
// (401, 403, 404, 429, 503) are `account-responses.ts`'s and `design-errors.ts`'s own, so a staff route words them as
// every other does. Every body here is shaped member by member from what the reader or the store returned: such an
// object is never spread, so a column it later gains reaches no response until it is named here. The audit actor's id is
// the only account id that leaves the server (ADR 0173, the audit page's residuals).

/** `400`: the query's members that the person can correct, as the member and a code. Never the value that was refused:
 *  the search text is a client's name or address. */
export function staffInvalidQueryResponse(
  issues: readonly StaffKitchenQueryIssue[],
): NextResponse {
  const body: StaffInvalidQueryWire = {
    status: "invalid-input",
    issues: issues.map(({ field, code }) => ({ field, code })),
  };
  return jsonResponse(body, 400);
}

/** `400` of the audit page: the query's members that the person can correct, as the member and a code. */
export function staffAuditInvalidQueryResponse(
  issues: readonly StaffAuditQueryIssue[],
): NextResponse {
  const body: StaffAuditInvalidQueryWire = {
    status: "invalid-input",
    issues: issues.map(({ field, code }) => ({ field, code })),
  };
  return jsonResponse(body, 400);
}

/** `405`: the answer to `HEAD` on a staff read. The framework would otherwise run `GET` for it, with its audit row and
 *  its bucket, and send no body; this runs nothing. `Allow` names every method the route supports (RFC 9110, 15.5.6). */
export function staffHeadRefusedResponse(allowedMethods = "GET"): NextResponse {
  return new NextResponse(null, {
    status: 405,
    headers: { ...ACCOUNT_RESPONSE_HEADERS, Allow: allowedMethods },
  });
}

/** `400`: the member the person can correct, as the member and a code. Never the value that was refused: a note is a
 *  client's personal data. */
export function staffInvalidInputResponse(
  issues: readonly StaffWriteIssue[],
): NextResponse {
  const body: StaffInvalidInputWire = {
    status: "invalid-input",
    issues: issues.map((issue) => ({ ...issue })),
  };
  return jsonResponse(body, 400);
}

/** `201`: the note as it was stored, the one place its text is answered. Its author is named by address and name, never
 *  by account id. */
export function staffNoteAddedResponse(note: StaffKitchenNote): NextResponse {
  const body: StaffNoteAddedWire = { note: noteWireOf(note) };
  return jsonResponse(body, 201);
}

/** `200`: the status the kitchen shows after the save, with who set it and when. `null` is a kitchen that shows `new`
 *  because no status was ever saved: it has no last change. */
export function staffStatusResponse(
  saved: SavedRequestStatus | null,
): NextResponse {
  return jsonResponse(statusSavedWireOf(saved), 200);
}

/** `409`: the write is not one the kitchen's state allows. Nothing was written. */
export function staffConflictResponse(word: StaffWriteConflict): NextResponse {
  const body: StaffConflictWire = { status: word };
  return jsonResponse(body, 409);
}

/** `204`: the kitchen is no longer hidden from its client. */
export function staffUnhiddenResponse(): NextResponse {
  return new NextResponse(null, {
    status: 204,
    headers: ACCOUNT_RESPONSE_HEADERS,
  });
}

/** `400` of a seen mark: the code for the displayed revision. Never the value that was refused. */
export function staffSeenInvalidResponse(
  code: StaffSeenRefusalCode,
): NextResponse {
  const body: StaffSeenInvalidWire = {
    status: "invalid-input",
    issues: [{ field: "displayedRevision", code }],
  };
  return jsonResponse(body, 400);
}

/** `200`: the mark is stored, or an equal or later one already was. It carries the store's own answer to whether the
 *  kitchen still shows as changed, so a save that landed between the page's load and its mark is not read as seen. */
export function staffSeenMarkedResponse(
  changedAfterSeen: boolean,
): NextResponse {
  const body: StaffSeenMarkedWire = { changedAfterSeen };
  return jsonResponse(body, 200);
}

/** `409`: the page claims to have shown a revision ahead of the kitchen's own. Nothing was written. */
export function staffSeenConflictResponse(): NextResponse {
  const body: StaffSeenConflictWire = { status: "displayed-revision-ahead" };
  return jsonResponse(body, 409);
}

/** `200`: one page of the staff kitchens list. Built before the audit row is written and sent only after it commits. */
export function staffKitchenListResponse(page: StaffKitchenPage): NextResponse {
  return jsonResponse(staffKitchenListWireOf(page), 200);
}

/** `200`: one kitchen with its client, request, status and notes, its mark and revision, and its two estimates. Built
 *  before the audit row is written and sent only after it commits. */
export function staffKitchenResponse(
  kitchen: StaffKitchenDetail,
  estimates: StaffKitchenEstimatesWire,
): NextResponse {
  return jsonResponse(staffKitchenOpenedWireOf(kitchen, estimates), 200);
}

/** `200`: the copy of one kitchen the 3D view shows, and which copy it is: the design and its source, never the client, the
 *  request, the notes or the estimates. Built before the audit row is written and sent only after it commits. */
export function staffKitchen3dResponse({
  design,
  source,
}: ShownDesign): NextResponse {
  const body: StaffKitchen3dWire = { design, source };
  return jsonResponse(body, 200);
}

/** `400` of the 3D view: `version` is neither `sent`, `current` nor absent. Never the value that was refused. */
export function staffInvalidVersionResponse(): NextResponse {
  const body: StaffKitchen3dInvalidVersionWire = {
    status: "invalid-input",
    issues: [{ field: "version", code: "UNKNOWN_VALUE" }],
  };
  return jsonResponse(body, 400);
}

/** `422`: the kitchen is there to be read and no copy of it is one this build can read. Nothing was shown, so no audit row
 *  was written. */
export function staffKitchenUnreadableResponse(): NextResponse {
  const body: StaffKitchenUnreadableWire = { code: "STAFF_KITCHEN_UNREADABLE" };
  return jsonResponse(body, 422);
}

/** `200`: how many sent kitchens changed after staff saw them, and nothing else. It writes no audit row. */
export function staffChangedCountResponse(count: number): NextResponse {
  const body: StaffChangedCountWire = { count };
  return jsonResponse(body, 200);
}

/** `200`: one page of the audit log. Built before the audit row is written and sent only after it commits. */
export function staffAuditPageResponse(page: StaffAuditPage): NextResponse {
  return jsonResponse(staffAuditPageWireOf(page), 200);
}

type StaffWireBody =
  | StaffInvalidQueryWire
  | StaffAuditInvalidQueryWire
  | StaffAuditPageWire
  | StaffInvalidInputWire
  | StaffNoteAddedWire
  | StaffStatusSavedWire
  | StaffConflictWire
  | StaffKitchenMarkedListWire
  | StaffKitchenOpenedWire
  | StaffKitchen3dWire
  | StaffKitchen3dInvalidVersionWire
  | StaffKitchenUnreadableWire
  | StaffSeenInvalidWire
  | StaffSeenConflictWire
  | StaffSeenMarkedWire
  | StaffChangedCountWire;

function jsonResponse(body: StaffWireBody, status: number): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: ACCOUNT_RESPONSE_HEADERS,
  });
}

function statusSavedWireOf(
  saved: SavedRequestStatus | null,
): StaffStatusSavedWire {
  if (saved === null) {
    return { status: "new", changedBy: null, changedAt: null };
  }
  return {
    status: saved.value,
    changedBy: personWireOf(saved.by),
    changedAt: saved.at.toISOString(),
  };
}

function staffKitchenListWireOf(
  page: StaffKitchenPage,
): StaffKitchenMarkedListWire {
  return {
    total: page.total,
    changedCount: page.changedCount,
    page: page.page,
    pageSize: page.pageSize,
    kitchens: page.kitchens.map(listedKitchenWireOf),
  };
}

function listedKitchenWireOf(
  kitchen: StaffListedKitchen,
): StaffListedKitchenMarkedWire {
  return {
    changedAfterSeen: kitchen.isChangedSinceSeen,
    seenAt: isoOrNull(kitchen.seenAt),
    id: kitchen.id,
    name: kitchen.name,
    design: kitchen.design === null ? null : thumbnailDesignOf(kitchen.design),
    client: clientWireOf(kitchen.client),
    isSent: kitchen.isSent,
    isHidden: kitchen.isHidden,
    sentAt: isoOrNull(kitchen.sentAt),
    updatedAt: kitchen.updatedAt.toISOString(),
    requestStatus: kitchen.requestStatus,
  };
}

function thumbnailDesignOf(
  design: NonNullable<StaffListedKitchen["design"]>,
): StaffThumbnailDesign {
  const { room, placements, emptyColumns, columnExtents, settings } = design;
  return {
    room,
    placements,
    ...(emptyColumns === undefined ? {} : { emptyColumns }),
    ...(columnExtents === undefined ? {} : { columnExtents }),
    ...(settings === undefined ? {} : { settings }),
  };
}

function staffKitchenOpenedWireOf(
  kitchen: StaffKitchenDetail,
  estimates: StaffKitchenEstimatesWire,
): StaffKitchenOpenedWire {
  return {
    ...staffKitchenWireOf(kitchen),
    changedAfterSeen: kitchen.isChangedSinceSeen,
    displayedRevision: kitchen.revision,
    sentEstimate: estimates.sentEstimate,
    currentEstimate: estimates.currentEstimate,
  };
}

function staffKitchenWireOf(kitchen: StaffKitchenDetail): StaffKitchenWire {
  return {
    kitchen: {
      id: kitchen.id,
      name: kitchen.name,
      design: kitchen.design,
      asSent: kitchen.asSent,
      isSent: kitchen.isSent,
      isHidden: kitchen.isHidden,
      sentAt: isoOrNull(kitchen.sentAt),
      updatedAt: kitchen.updatedAt.toISOString(),
    },
    client: kitchenClientWireOf(kitchen.client),
    sentCabinetLines: kitchen.sentCabinetLines.map(sentCabinetLineWireOf),
    request: requestWireOf(kitchen.request),
    status: statusWireOf(kitchen.status),
    notes: kitchen.notes.map(noteWireOf),
    notesTruncated: kitchen.notesTruncated,
  };
}

function staffAuditPageWireOf(page: StaffAuditPage): StaffAuditPageWire {
  return {
    total: page.total,
    page: page.page,
    pageSize: page.pageSize,
    events: page.events.map(auditEventWireOf),
  };
}

// An audit row is shaped member by member, and the actor's account id is the only account id that leaves with it (the
// page offers actors from the rows it shows; see `StaffAuditActorWire`). One client address leaves with a row, the
// subject's. A row the build's domain refuses carries its action code and nothing of its stored detail.
function auditEventWireOf(row: StaffAuditPageRow): StaffAuditEventWire {
  return {
    id: row.id,
    occurredAt: row.occurredAt.toISOString(),
    entry: auditEntryWireOf(row),
    actor: auditActorWireOf(row.actor),
    subject: row.subject === null ? null : auditClientWireOf(row.subject),
    kitchen: row.design === null ? null : auditKitchenWireOf(row.design),
  };
}

function auditEntryWireOf({
  reading,
  preset,
}: StaffAuditPageRow): StaffAuditEntryWire {
  if (reading.kind === "unrecognised") {
    return { kind: "unrecognised", action: reading.action };
  }
  const { entry } = reading;
  if (isPresetAuditEntry(entry)) return presetEntryWireOf(entry.action, preset);
  switch (entry.action) {
    case "status-changed":
      return {
        kind: "recognised",
        action: entry.action,
        detail: { from: entry.detail.from, to: entry.detail.to },
      };
    case "kitchens-listed":
      return {
        kind: "recognised",
        action: entry.action,
        detail: {
          segment: entry.detail.segment,
          status: entry.detail.status,
          page: entry.detail.page,
          rowCount: entry.detail.rowCount,
          hasSearch: entry.detail.hasSearch,
          ...(entry.detail.onlyChanged === undefined
            ? {}
            : { onlyChanged: entry.detail.onlyChanged }),
        },
      };
    case "audit-viewed":
      return {
        kind: "recognised",
        action: entry.action,
        detail: {
          page: entry.detail.page,
          rowCount: entry.detail.rowCount,
          hasActorFilter: entry.detail.hasActorFilter,
          hasActionFilter: entry.detail.hasActionFilter,
          hasDateFilter: entry.detail.hasDateFilter,
        },
      };
    case "kitchen-viewed-3d":
      return {
        kind: "recognised",
        action: entry.action,
        detail: { version: entry.detail.version },
      };
    case "kitchen-opened":
    case "note-added":
    case "kitchen-unhidden":
      return { kind: "recognised", action: entry.action, detail: null };
    case "price-draft-changed":
    case "price-draft-reverted":
    case "price-bulk-changed":
    case "price-published":
    case "price-restored-to-draft":
    case "catalogue-item-active-changed":
    case "kitchen-defaults-saved":
    case "kitchen-seen":
    case "price-catalogue-viewed":
    case "translation-draft-changed":
    case "translation-published":
    case "translation-restored-to-draft":
      return { kind: "recognised", ...dashboardEntryWireOf(entry) };
    default:
      return degradedEntryOf(entry);
  }
}

// A preset row carries the preset by name or by the facts of its generated name, or marks it gone. Neither the preset's
// id nor the row's positions leave with it. A recognised preset row the store gave no ref (a store and a domain that
// disagree) degrades to unrecognised, as any row this build cannot draw does.
function presetEntryWireOf(
  action: PresetAuditAction,
  preset: StaffAuditPresetRef | null,
): StaffAuditEntryWire {
  if (preset === null) return { kind: "unrecognised", action };
  return {
    kind: "recognised",
    action,
    detail: null,
    preset: presetWireOf(preset),
  };
}

function presetWireOf(preset: StaffAuditPresetRef): StaffAuditPresetWire {
  if (preset.name !== null) return { kind: "named", name: preset.name };
  if (preset.nameFacts === null) return { kind: "gone" };
  const { shape, wallsMm, finish } = preset.nameFacts;
  return {
    kind: "generated",
    nameFacts: {
      shape,
      wallsMm: [...wallsMm],
      finish: finishWireOf(finish),
    },
  };
}

// A dashboard action's detail is copied key by key from the domain's closed list for that action, so a member beyond
// the declared shape never leaves the server. An optional key is copied only when present, and a list is copied as a
// new array.
function dashboardEntryWireOf(entry: DashboardAuditEntry): DashboardAuditEntry {
  const source: Readonly<Record<string, unknown>> = { ...entry.detail };
  const detail = Object.fromEntries(
    DASHBOARD_DETAIL_KEYS[entry.action]
      .filter((key) => source[key] !== undefined)
      .map((key) => [key, copiedValueOf(source[key])]),
  );
  return { action: entry.action, detail } as DashboardAuditEntry;
}

function copiedValueOf(value: unknown): unknown {
  return Array.isArray(value) ? Array.from<unknown>(value) : value;
}

// `entry` is `never` here while the switch names every action the domain lists, so a new domain action is a compile
// error until its arm is written. At run time a reading under a code the switch does not name (a build whose domain
// and store disagree) still degrades: the row is kept as unrecognised, with its action and no detail, never dropped
// and never a reason to fail the page.
function degradedEntryOf(entry: never): StaffAuditEntryWire {
  const { action } = entry as { readonly action: unknown };
  return { kind: "unrecognised", action: String(action) };
}

function auditKitchenWireOf(
  design: StaffAuditDesignRef,
): StaffAuditKitchenWire {
  return {
    id: design.id,
    name: design.name,
  };
}

function auditActorWireOf(account: StaffAuditAccountRef): StaffAuditActorWire {
  return { id: account.id, email: account.email };
}

function auditClientWireOf(
  account: StaffAuditAccountRef,
): StaffAuditClientWire {
  return { email: account.email };
}

function clientWireOf(
  client: StaffKitchenClient | null,
): StaffClientWire | null {
  return client === null ? null : clientMembersWireOf(client);
}

function clientMembersWireOf(client: StaffKitchenClient): StaffClientWire {
  return { email: client.email, name: client.name, phone: client.phone };
}

/** The page's client alone carries the postal address; `clientWireOf`, the list's, never does. */
function kitchenClientWireOf(
  client: StaffKitchenDetailClient | null,
): StaffKitchenClientWire | null {
  if (client === null) return null;
  return { ...clientMembersWireOf(client), address: client.address };
}

function sentCabinetLineWireOf(
  line: StaffKitchenSentCabinetLine,
): StaffSentCabinetLineWire {
  return { placementId: line.placementId, amountMinor: line.amountMinor };
}

function requestWireOf(
  request: StaffKitchenRequest | null,
): StaffKitchenRequestWire | null {
  if (request === null) return null;
  return { sentAt: request.sentAt.toISOString() };
}

function statusWireOf(
  status: StaffKitchenStatus | null,
): StaffKitchenStatusWire | null {
  if (status === null) return null;
  const { change } = status;
  return {
    value: status.value,
    changedBy: change === null ? null : personWireOf(change.by),
    changedAt: change === null ? null : change.at.toISOString(),
  };
}

function noteWireOf(note: StaffKitchenNote): StaffKitchenNoteWire {
  return {
    id: note.id,
    text: note.text,
    createdAt: note.createdAt.toISOString(),
    author: personWireOf(note.author),
  };
}

function personWireOf(person: StaffAuditAccountRef): StaffPersonWire {
  return { email: person.email, name: person.name };
}

function isoOrNull(instant: Date | null): string | null {
  return instant === null ? null : instant.toISOString();
}
