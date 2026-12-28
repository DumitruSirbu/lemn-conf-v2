import "server-only";

import type { NextResponse } from "next/server";

import {
  isDesignId,
  judgeNoteText,
  judgeRequestStatus,
  staffKitchenVisibilityOf,
  type Capability,
  type RequestStatus,
  type StaffKitchenVisibility,
} from "@lemnaria/configurator-domain";
import {
  StaffKitchenActionError,
  type AddStaffNoteResult,
  type OrganizationId,
  type SetRequestStatusResult,
  type StaffActingSession,
  type StaffKitchenActionRefusal,
  type StaffKitchenActionsStore,
  type UnhideKitchenResult,
} from "@lemnaria/persistence";

import {
  reportAccountEvent,
  type AccountEvent,
} from "@/lib/server/account/account-log";
import { unauthenticatedResponse } from "@/lib/server/account/account-responses";
import type { SessionCookieReader } from "@/lib/server/account/session-cookie";
import { designNotFoundResponse } from "@/lib/server/design-errors";
import { actingSessionOf } from "@/lib/server/staff/staff-acting-session";
import { admitStaff } from "@/lib/server/staff/staff-admission";
import {
  onlyMembersOf,
  type Judged,
} from "@/lib/server/staff/staff-body-judgement";
import { getStaffKitchenActionsStore } from "@/lib/server/staff/staff-kitchen-actions-store-instance";
import {
  staffConflictResponse,
  staffInvalidInputResponse,
  staffNoteAddedResponse,
  staffStatusResponse,
  staffUnhiddenResponse,
  type StaffWriteIssue,
} from "@/lib/server/staff/staff-responses";

// What a staff member writes on a client's kitchen (ADR 0173). The route has checked the origin, the media type and the
// body's size. From there the order is the same for every write: the session, the capability the write names, the id's
// shape and the body's members, and only then the store, which commits the change and its audit row together or
// neither. A live session is not an authorised one, so the capability is checked before any store method: a client's
// session reaches no store and leaves no row. Everything here runs inside the route's `answerUnavailableOnFailure`, so
// anything thrown that this file does not map is a `503` that carries no cause, no note text and no kitchen data.

/** The log event of each write, defined once: the routes name their failure wrapper by it too. */
export const STAFF_WRITE_EVENTS = {
  note: "staff-note",
  status: "staff-status",
  unhide: "staff-unhide",
} as const satisfies Record<string, AccountEvent>;

type StaffWriteEvent =
  (typeof STAFF_WRITE_EVENTS)[keyof typeof STAFF_WRITE_EVENTS];

interface StaffActionRequest {
  /** The organization of the request's host, which the route resolved before it read anything else. */
  readonly organization: OrganizationId;
  readonly cookies: SessionCookieReader;
  /** The URL segment as it arrived: its shape is judged here. */
  readonly designId: string;
}

export interface StaffBodyActionRequest extends StaffActionRequest {
  /** The body's text, already read to its bound by the route. */
  readonly bodyText: string;
}

/** Where an answer is written down: the organization it was given in, and the write's event. */
interface WriteScope {
  readonly organization: OrganizationId;
  readonly event: StaffWriteEvent;
}

/** What an answer is made of: the organization the write ran in, and the kitchen it was about. */
interface AnsweredKitchen {
  readonly organization: OrganizationId;
  readonly designId: string;
}

interface StoreTarget {
  readonly session: StaffActingSession;
  readonly designId: string;
  readonly visibility: StaffKitchenVisibility;
}

/** A refusal of its input a store may throw for this write, and the field it is answered under. Each means the
 *  domain and the store disagree about what was judged, which is a defect of ours; the store's documented mapping
 *  still answers them `400` naming the field. */
interface StoreRefusalAnswer {
  readonly refusal: StaffKitchenActionRefusal;
  readonly issue: StaffWriteIssue;
}

/** What a status save takes from the body: the status asked for, and the one the page last saw (`from` on the wire),
 *  which the store compares with the status now stored. */
interface StatusSaveInput {
  readonly status: RequestStatus;
  readonly seenStatus: RequestStatus;
}

interface StaffWrite<Input, Result> {
  readonly event: StaffWriteEvent;
  readonly capability: Capability;
  readonly judge: (bodyText: string) => Judged<Input>;
  readonly call: (
    store: StaffKitchenActionsStore,
    target: StoreTarget,
    input: Input,
  ) => Promise<Result>;
  readonly answer: (result: Result, answered: AnsweredKitchen) => NextResponse;
  /** The refusals of its input this write's store may throw, each answered under its own field. */
  readonly storeRefusals: readonly StoreRefusalAnswer[];
}

const NOTE_WRITE: StaffWrite<string, AddStaffNoteResult> = {
  event: STAFF_WRITE_EVENTS.note,
  capability: "note.write",
  judge: judgedNoteText,
  call: (store, target, text) => store.addNote({ ...target, text }),
  answer: answerOfNote,
  storeRefusals: [
    {
      refusal: "NOTE_TEXT_NOT_JUDGED",
      issue: { field: "text", code: "NOTE_TEXT_NOT_JUDGED" },
    },
  ],
};

const STATUS_WRITE: StaffWrite<StatusSaveInput, SetRequestStatusResult> = {
  event: STAFF_WRITE_EVENTS.status,
  capability: "contact.update-status",
  judge: judgedStatusSave,
  call: (store, target, input) => store.setStatus({ ...target, ...input }),
  answer: answerOfStatus,
  storeRefusals: [
    {
      refusal: "STATUS_NOT_IN_LIST",
      issue: { field: "status", code: "STATUS_NOT_IN_LIST" },
    },
    {
      refusal: "SEEN_STATUS_NOT_IN_LIST",
      issue: { field: "from", code: "STATUS_NOT_IN_LIST" },
    },
  ],
};

const UNHIDE_WRITE: StaffWrite<undefined, UnhideKitchenResult> = {
  event: STAFF_WRITE_EVENTS.unhide,
  capability: "design.unhide",
  judge: () => ({ kind: "judged", value: undefined }),
  call: (store, target) => store.unhide(target),
  answer: answerOfUnhide,
  storeRefusals: [],
};

/** The text is judged by the domain (NFC, trimmed, 1 to 2000 characters, no control or bidi-override character) and the
 *  judged form is what the store writes and the `201` answers. */
export function addNoteAsStaff(
  request: StaffBodyActionRequest,
): Promise<NextResponse> {
  return runStaffWrite(NOTE_WRITE, request, request.bodyText);
}

/** Any listed status may follow any, made against the status the page last saw (`from`); the store decides sent,
 *  unchanged, and moved since the page read the kitchen. */
export function setStatusAsStaff(
  request: StaffBodyActionRequest,
): Promise<NextResponse> {
  return runStaffWrite(STATUS_WRITE, request, request.bodyText);
}

/** It takes no body: the request's body is never read. */
export function unhideKitchenAsStaff(
  request: StaffActionRequest,
): Promise<NextResponse> {
  return runStaffWrite(UNHIDE_WRITE, request, "");
}

async function runStaffWrite<Input, Result>(
  write: StaffWrite<Input, Result>,
  request: StaffActionRequest,
  bodyText: string,
): Promise<NextResponse> {
  const { organization, cookies, designId } = request;
  const { event, capability } = write;
  const admission = await admitStaff({ cookies, event, capability });
  if (admission.kind === "refused") return admission.response;
  if (!isDesignId(designId)) return notFound({ organization, event }, designId);
  try {
    return await performWrite(
      write,
      request,
      bodyText,
      staffKitchenVisibilityOf(admission.organizationKind),
    );
  } catch (failure) {
    return answerOfStoreFailure({ ...write, organization }, failure);
  }
}

async function performWrite<Input, Result>(
  write: StaffWrite<Input, Result>,
  { organization, cookies, designId }: StaffActionRequest,
  bodyText: string,
  visibility: StaffKitchenVisibility,
): Promise<NextResponse> {
  const judged = write.judge(bodyText);
  if (judged.kind === "refused") {
    return refusal({ organization, event: write.event }, judged.response);
  }
  const target = { session: actingSessionOf(cookies), designId, visibility };
  const result = await write.call(
    getStaffKitchenActionsStore(organization),
    target,
    judged.value,
  );
  return write.answer(result, { organization, designId });
}

// ---------------------------------------------------------------------------------------------------------------------
// The body

function judgedNoteText(bodyText: string): Judged<string> {
  const members = onlyMembersOf(bodyText, ["text"]);
  if (members.kind === "refused") return members;
  const judgement = judgeNoteText(members.value.text);
  if (judgement.ok) return { kind: "judged", value: judgement.text };
  return refusedInput({ field: "text", code: judgement.code });
}

/** Both members are judged and every refusal is answered at once, so a person who sent two bad members is told both. */
function judgedStatusSave(bodyText: string): Judged<StatusSaveInput> {
  const members = onlyMembersOf(bodyText, ["status", "from"]);
  if (members.kind === "refused") return members;
  const status = judgeRequestStatus(members.value.status);
  const seen = judgeRequestStatus(members.value.from);
  if (status.ok && seen.ok) {
    return {
      kind: "judged",
      value: { status: status.status, seenStatus: seen.status },
    };
  }
  return refusedInputs([
    ...(status.ok ? [] : [{ field: "status", code: status.code } as const]),
    ...(seen.ok ? [] : [{ field: "from", code: seen.code } as const]),
  ]);
}

function refusedInput(issue: StaffWriteIssue): Judged<never> {
  return refusedInputs([issue]);
}

function refusedInputs(issues: readonly StaffWriteIssue[]): Judged<never> {
  return { kind: "refused", response: staffInvalidInputResponse(issues) };
}

// ---------------------------------------------------------------------------------------------------------------------
// The answers

function answerOfNote(
  result: AddStaffNoteResult,
  { organization, designId }: AnsweredKitchen,
): NextResponse {
  const scope = { organization, event: STAFF_WRITE_EVENTS.note };
  if (result.kind === "kitchen-not-found") return notFound(scope, designId);
  return succeeded(scope, staffNoteAddedResponse(result.note));
}

function answerOfStatus(
  result: SetRequestStatusResult,
  { organization, designId }: AnsweredKitchen,
): NextResponse {
  const scope = { organization, event: STAFF_WRITE_EVENTS.status };
  switch (result.kind) {
    case "saved":
      return succeeded(scope, staffStatusResponse(result.saved));
    case "unchanged":
      return succeeded(scope, staffStatusResponse(result.current));
    case "kitchen-not-found":
      return notFound(scope, designId);
    case "not-sent":
    case "status-not-recognised":
    case "changed-meanwhile":
      return refusal(scope, staffConflictResponse(result.kind));
  }
}

function answerOfUnhide(
  result: UnhideKitchenResult,
  { organization, designId }: AnsweredKitchen,
): NextResponse {
  const scope = { organization, event: STAFF_WRITE_EVENTS.unhide };
  switch (result.kind) {
    case "unhidden":
      return succeeded(scope, staffUnhiddenResponse());
    case "not-hidden":
      return refusal(scope, staffConflictResponse("not-hidden"));
    case "kitchen-not-found":
      return notFound(scope, designId);
  }
}

/**
 * What a thrown store error becomes (the port's documented mapping): no live session behind the call is `401`, and a
 * refusal of its input that this write's store can make is `400` naming that field. Every other failure, a refusal
 * that belongs to another write included, and anything that is not a store error, is thrown on to the route's wrapper,
 * which answers `503` with no detail. A refusal of the audit record (a malformed session hash, say) is a defect of ours
 * and not a field a person can correct, so it is a `503` too.
 */
function answerOfStoreFailure(
  {
    organization,
    event,
    storeRefusals,
  }: Pick<StaffWrite<unknown, unknown>, "event" | "storeRefusals"> &
    Pick<WriteScope, "organization">,
  failure: unknown,
): NextResponse {
  if (!(failure instanceof StaffKitchenActionError)) throw failure;
  if (failure.failure === "not-recorded") {
    return refusal({ organization, event }, unauthenticatedResponse());
  }
  const own = storeRefusals.find(
    (candidate) =>
      failure.failure === "invalid-request" &&
      failure.refusal === candidate.refusal,
  );
  if (own === undefined) throw failure;
  return refusal(
    { organization, event },
    staffInvalidInputResponse([own.issue]),
  );
}

function notFound(
  { organization, event }: WriteScope,
  designId: string,
): NextResponse {
  reportAccountEvent({
    organizationId: organization,
    event,
    outcome: "refused",
  });
  return designNotFoundResponse(designId);
}

function refusal(
  { organization, event }: WriteScope,
  response: NextResponse,
): NextResponse {
  reportAccountEvent({
    organizationId: organization,
    event,
    outcome: "refused",
  });
  return response;
}

function succeeded(
  { organization, event }: WriteScope,
  response: NextResponse,
): NextResponse {
  reportAccountEvent({
    organizationId: organization,
    event,
    outcome: "succeeded",
  });
  return response;
}
