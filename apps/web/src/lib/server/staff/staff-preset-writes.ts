import "server-only";

import { NextResponse } from "next/server";

import { isDesignId } from "@lemnaria/configurator-domain";
import {
  STAFF_PRESET_LIST_CEILING,
  type DeletePresetResult,
  type MovePresetResult,
  type OrganizationId,
  type SetPresetVisibilityResult,
  type StaffActingSession,
  type StaffPresetStore,
} from "@lemnaria/persistence";

import {
  reportAccountEvent,
  type AccountEvent,
} from "@/lib/server/account/account-log";
import {
  ACCOUNT_RESPONSE_HEADERS,
  unavailableResponse,
} from "@/lib/server/account/account-responses";
import type { SignedInSession } from "@/lib/server/account/current-session";
import { actingSessionOf } from "@/lib/server/staff/staff-acting-session";
import {
  admitStaff,
  type StaffAdmission,
} from "@/lib/server/staff/staff-admission";
import {
  onlyMembersOf,
  refusedRequest,
  type Judged,
} from "@/lib/server/staff/staff-body-judgement";
import { answeringStaffPresetStoreErrors } from "@/lib/server/staff/staff-preset-store-failures";
import { getStaffPresetStore } from "@/lib/server/staff/staff-preset-store-instance";
import {
  presetNotFoundResponse,
  refusalOfBucket,
  type PurposeOfBucket,
  type StaffPresetTargetRequest,
} from "@/lib/server/staff/staff-preset-request";
import {
  ORDER_CHANGED_STATUS,
  type StaffPresetDeleteRequestWire,
  type StaffPresetMoveRequestWire,
  type StaffPresetOrderChangedWire,
  type StaffPresetOrderWire,
  type StaffPresetVisibilityRequestWire,
  type StaffPresetVisibilityWire,
  type StaffPresetWriteWire,
} from "@/staff/staff-preset-wire";

// `preset.manage`, then the account's own bucket, which fails closed and is not lifted by `rate-limit.exempt` (ADR 0187
// decision 5). The route has checked the origin, the media type and the body's size.

/** The log event of each write, defined once: the routes name their failure wrapper by it too. */
export const STAFF_PRESET_WRITE_EVENTS = {
  visibility: "staff-preset-visibility",
  move: "staff-preset-move",
  delete: "staff-preset-delete",
} as const satisfies Record<string, AccountEvent>;

type StaffPresetWriteEvent =
  (typeof STAFF_PRESET_WRITE_EVENTS)[keyof typeof STAFF_PRESET_WRITE_EVENTS];

export interface StaffPresetWriteRequest extends StaffPresetTargetRequest {
  /** The body's text, already read to its bound by the route. */
  readonly bodyText: string;
}

interface StorePresetTarget {
  readonly session: StaffActingSession;
  readonly presetId: string;
}

/** What an answer is made of besides the result: the organization the write ran in, and the preset it was about. */
interface AnsweredPreset {
  readonly organization: OrganizationId;
  readonly presetId: string;
}

/** Where a line is written down: the organization the write ran in, and the write's event. */
interface WriteScope {
  readonly organization: OrganizationId;
  readonly event: StaffPresetWriteEvent;
}

interface StaffPresetWrite<Input, Result> {
  readonly event: StaffPresetWriteEvent;
  readonly purpose: PurposeOfBucket;
  /** Whether the account's bucket is counted before the body is judged, so a refused body spends one request. */
  readonly bucketBeforeBody: boolean;
  readonly judge: (bodyText: string) => Judged<Input>;
  readonly call: (
    store: StaffPresetStore,
    target: StorePresetTarget,
    input: Input,
  ) => Promise<Result>;
  readonly answer: (
    result: Result,
    input: Input,
    answered: AnsweredPreset,
  ) => NextResponse;
}

const VISIBILITY_WRITE: StaffPresetWrite<
  StaffPresetVisibilityRequestWire,
  SetPresetVisibilityResult
> = {
  event: STAFF_PRESET_WRITE_EVENTS.visibility,
  purpose: "staff-preset-visibility",
  bucketBeforeBody: false,
  judge: judgedVisibility,
  call: (store, target, { status }) =>
    store.setVisibility({ ...target, status }),
  answer: answerOfVisibility,
};

const MOVE_WRITE: StaffPresetWrite<
  StaffPresetMoveRequestWire,
  MovePresetResult
> = {
  event: STAFF_PRESET_WRITE_EVENTS.move,
  purpose: "staff-preset-move",
  bucketBeforeBody: false,
  judge: judgedMove,
  call: (store, target, input) => store.moveTo({ ...input, ...target }),
  answer: answerOfMove,
};

function deleteWriteOf(
  presetId: string,
): StaffPresetWrite<StaffPresetDeleteRequestWire, DeletePresetResult> {
  return {
    event: STAFF_PRESET_WRITE_EVENTS.delete,
    purpose: "staff-preset-delete",
    bucketBeforeBody: true,
    judge: (bodyText) => judgedDeletion(bodyText, presetId),
    call: (store, target, input) => store.deletePreset({ ...input, ...target }),
    answer: answerOfDeletion,
  };
}

/**
 * Hides or shows one live preset. The order is the session and `preset.manage`; the id's shape (a malformed id is a
 * `404` that counts no bucket); the body; the account's visibility bucket; then the store, which writes the status and
 * its audit row together or neither, and writes nothing for a preset that already has the status.
 */
export function setPresetVisibilityAsStaff(
  request: StaffPresetWriteRequest,
): Promise<NextResponse> {
  return runStaffPresetWrite(VISIBILITY_WRITE, request);
}

/**
 * Moves one live preset to a new `#n`, against the order the person saw. Its checks run in the visibility write's
 * sequence. The body's shape is judged here; the length, the ids and the target's place in the order are the store's,
 * so a body that is too long counts the bucket and is a `400`. A live order that is no longer the one shown is `409`.
 */
export function movePresetAsStaff(
  request: StaffPresetWriteRequest,
): Promise<NextResponse> {
  return runStaffPresetWrite(MOVE_WRITE, request);
}

/**
 * Deletes one live preset against the order the person saw. The body is judged after the bucket, so a refused body
 * spends a delete.
 */
export function deletePresetAsStaff(
  request: StaffPresetWriteRequest,
): Promise<NextResponse> {
  return runStaffPresetWrite(deleteWriteOf(request.presetId), request);
}

async function runStaffPresetWrite<Input, Result>(
  write: StaffPresetWrite<Input, Result>,
  request: StaffPresetWriteRequest,
): Promise<NextResponse> {
  const admitted = await admittedToPreset(write.event, request);
  if (admitted.kind === "refused") return admitted.response;
  const checked = write.bucketBeforeBody
    ? await countedThenJudged(write, request, admitted.session)
    : await judgedThenCounted(write, request, admitted.session);
  if (checked.kind === "refused") return checked.response;
  return askedOfStore(write, request, checked.value);
}

async function countedThenJudged<Input, Result>(
  write: StaffPresetWrite<Input, Result>,
  { organization, headers, bodyText }: StaffPresetWriteRequest,
  session: SignedInSession,
): Promise<Judged<Input>> {
  const limited = await refusalOfBucket(
    organization,
    write.purpose,
    session,
    headers,
  );
  if (limited !== undefined) return { kind: "refused", response: limited };
  return judgedBody(write, organization, bodyText);
}

async function judgedThenCounted<Input, Result>(
  write: StaffPresetWrite<Input, Result>,
  { organization, headers, bodyText }: StaffPresetWriteRequest,
  session: SignedInSession,
): Promise<Judged<Input>> {
  const judged = judgedBody(write, organization, bodyText);
  if (judged.kind === "refused") return judged;
  const limited = await refusalOfBucket(
    organization,
    write.purpose,
    session,
    headers,
  );
  return limited === undefined
    ? judged
    : { kind: "refused", response: limited };
}

function judgedBody<Input, Result>(
  write: StaffPresetWrite<Input, Result>,
  organization: OrganizationId,
  bodyText: string,
): Judged<Input> {
  const judged = write.judge(bodyText);
  if (judged.kind === "judged") return judged;
  return {
    kind: "refused",
    response: refusal({ organization, event: write.event }, judged.response),
  };
}

/** `preset.manage`, then the id's shape: a malformed id is the one `404` of a preset that is not there. */
async function admittedToPreset(
  event: StaffPresetWriteEvent,
  { organization, cookies, presetId }: StaffPresetTargetRequest,
): Promise<StaffAdmission> {
  const admission = await admitStaff({
    cookies,
    event,
    capability: "preset.manage",
  });
  if (admission.kind === "refused") return admission;
  if (isDesignId(presetId)) return admission;
  return {
    kind: "refused",
    response: refusal({ organization, event }, presetNotFoundResponse()),
  };
}

function askedOfStore<Input, Result>(
  write: StaffPresetWrite<Input, Result>,
  { organization, cookies, presetId }: StaffPresetTargetRequest,
  input: Input,
): Promise<NextResponse> {
  return answeringStaffPresetStoreErrors(
    { organization, event: write.event },
    async () => {
      const target = { session: actingSessionOf(cookies), presetId };
      const store = getStaffPresetStore(organization);
      const result = await write.call(store, target, input);
      return write.answer(result, input, { organization, presetId });
    },
  );
}

function judgedVisibility(
  bodyText: string,
): Judged<StaffPresetVisibilityRequestWire> {
  const members = onlyMembersOf(bodyText, ["status"]);
  if (members.kind === "refused") return members;
  const { status } = members.value;
  if (status !== "published" && status !== "hidden") return refusedRequest();
  return { kind: "judged", value: { status } };
}

function judgedMove(bodyText: string): Judged<StaffPresetMoveRequestWire> {
  const members = onlyMembersOf(bodyText, ["toPosition", "expectedOrder"]);
  if (members.kind === "refused") return members;
  const { toPosition, expectedOrder } = members.value;
  if (typeof toPosition !== "number" || !isListOfText(expectedOrder)) {
    return refusedRequest();
  }
  return { kind: "judged", value: { toPosition, expectedOrder } };
}

function judgedDeletion(
  bodyText: string,
  presetId: string,
): Judged<StaffPresetDeleteRequestWire> {
  const members = onlyMembersOf(bodyText, ["expectedOrder"]);
  if (members.kind === "refused") return members;
  const { expectedOrder } = members.value;
  if (!isListOfText(expectedOrder)) return refusedRequest();
  if (!isOrderNamingThePreset(expectedOrder, presetId)) return refusedRequest();
  return { kind: "judged", value: { expectedOrder } };
}

/** At most the list ceiling of distinct, well-formed ids, the target among them; the store judges the same again. */
function isOrderNamingThePreset(
  order: readonly string[],
  presetId: string,
): boolean {
  return (
    order.length <= STAFF_PRESET_LIST_CEILING &&
    new Set(order).size === order.length &&
    order.every(isDesignId) &&
    order.includes(presetId)
  );
}

function isListOfText(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) &&
    value.every((member): member is string => typeof member === "string")
  );
}

function answerOfVisibility(
  result: SetPresetVisibilityResult,
  { status }: StaffPresetVisibilityRequestWire,
  { organization, presetId }: AnsweredPreset,
): NextResponse {
  const scope = { organization, event: STAFF_PRESET_WRITE_EVENTS.visibility };
  if (result.kind === "preset-not-found") {
    return refusal(scope, presetNotFoundResponse());
  }
  const body: StaffPresetVisibilityWire = { id: presetId, status };
  return succeeded(scope, body);
}

/**
 * `unchanged` carries no order, so the request's `expectedOrder` is echoed. That is the live order only because the
 * port answers `unchanged` solely after `expectedOrder` matched it; a port that skipped that check would make this a lie.
 */
function answerOfMove(
  result: MovePresetResult,
  { expectedOrder }: StaffPresetMoveRequestWire,
  { organization }: AnsweredPreset,
): NextResponse {
  const scope = { organization, event: STAFF_PRESET_WRITE_EVENTS.move };
  if (result.kind === "order-changed") {
    return refusal(scope, orderChangedResponse());
  }
  const body: StaffPresetOrderWire = {
    order: result.kind === "moved" ? result.order : expectedOrder,
  };
  return succeeded(scope, body);
}

function answerOfDeletion(
  result: DeletePresetResult,
  _input: unknown,
  { organization }: AnsweredPreset,
): NextResponse {
  const scope = { organization, event: STAFF_PRESET_WRITE_EVENTS.delete };
  switch (result.kind) {
    case "deleted": {
      const body: StaffPresetOrderWire = { order: result.order };
      return succeeded(scope, body);
    }
    case "preset-not-found":
      return refusal(scope, presetNotFoundResponse());
    case "order-changed":
      return refusal(scope, orderChangedResponse());
    default:
      return unavailableForUnknownDeletion(result, organization);
  }
}

/** An outcome this route does not know is never taken for a deletion: it is the `503` of every other failure. */
function unavailableForUnknownDeletion(
  unknownResult: never,
  organization: OrganizationId,
): NextResponse {
  void unknownResult;
  reportAccountEvent({
    organizationId: organization,
    event: STAFF_PRESET_WRITE_EVENTS.delete,
    outcome: "unavailable",
  });
  return unavailableResponse();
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
  body: Exclude<StaffPresetWriteWire, StaffPresetOrderChangedWire>,
): NextResponse {
  reportAccountEvent({
    organizationId: organization,
    event,
    outcome: "succeeded",
  });
  return jsonOf(body, 200);
}

function orderChangedResponse(): NextResponse {
  const body: StaffPresetOrderChangedWire = { status: ORDER_CHANGED_STATUS };
  return jsonOf(body, 409);
}

function jsonOf(body: StaffPresetWriteWire, status: number): NextResponse {
  return NextResponse.json(body, { status, headers: ACCOUNT_RESPONSE_HEADERS });
}
