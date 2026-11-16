import "server-only";

import { NextResponse } from "next/server";

import { isDesignId } from "@lemnaria/configurator-domain";
import type {
  MovePresetResult,
  SetPresetVisibilityResult,
  StaffActingSession,
  StaffPresetStore,
} from "@lemnaria/persistence";

import {
  reportAccountEvent,
  type AccountEvent,
} from "@/lib/server/account/account-log";
import { ACCOUNT_RESPONSE_HEADERS } from "@/lib/server/account/account-responses";
import { actingSessionOf } from "@/lib/server/staff/staff-acting-session";
import { admitStaff } from "@/lib/server/staff/staff-admission";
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

interface StaffPresetWrite<Input, Result> {
  readonly event: StaffPresetWriteEvent;
  readonly purpose: PurposeOfBucket;
  readonly judge: (bodyText: string) => Judged<Input>;
  readonly call: (
    store: StaffPresetStore,
    target: StorePresetTarget,
    input: Input,
  ) => Promise<Result>;
  readonly answer: (
    result: Result,
    input: Input,
    presetId: string,
  ) => NextResponse;
}

const VISIBILITY_WRITE: StaffPresetWrite<
  StaffPresetVisibilityRequestWire,
  SetPresetVisibilityResult
> = {
  event: STAFF_PRESET_WRITE_EVENTS.visibility,
  purpose: "staff-preset-visibility",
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
  judge: judgedMove,
  call: (store, target, input) => store.moveTo({ ...target, ...input }),
  answer: answerOfMove,
};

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

async function runStaffPresetWrite<Input, Result>(
  write: StaffPresetWrite<Input, Result>,
  { cookies, headers, presetId, bodyText }: StaffPresetWriteRequest,
): Promise<NextResponse> {
  const { event } = write;
  const admission = await admitStaff({
    cookies,
    event,
    capability: "preset.manage",
  });
  if (admission.kind === "refused") return admission.response;
  if (!isDesignId(presetId)) return refusal(event, presetNotFoundResponse());
  const judged = write.judge(bodyText);
  if (judged.kind === "refused") return refusal(event, judged.response);
  const limited = await refusalOfBucket(
    write.purpose,
    admission.session,
    headers,
  );
  if (limited !== undefined) return limited;
  return answeringStaffPresetStoreErrors(event, async () => {
    const target = { session: actingSessionOf(cookies), presetId };
    const result = await write.call(
      getStaffPresetStore(),
      target,
      judged.value,
    );
    return write.answer(result, judged.value, presetId);
  });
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

function isListOfText(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) &&
    value.every((member): member is string => typeof member === "string")
  );
}

function answerOfVisibility(
  result: SetPresetVisibilityResult,
  { status }: StaffPresetVisibilityRequestWire,
  presetId: string,
): NextResponse {
  const event = STAFF_PRESET_WRITE_EVENTS.visibility;
  if (result.kind === "preset-not-found") {
    return refusal(event, presetNotFoundResponse());
  }
  const body: StaffPresetVisibilityWire = { id: presetId, status };
  return succeeded(event, body);
}

/**
 * `unchanged` carries no order, so the request's `expectedOrder` is echoed. That is the live order only because the
 * port answers `unchanged` solely after `expectedOrder` matched it; a port that skipped that check would make this a lie.
 */
function answerOfMove(
  result: MovePresetResult,
  { expectedOrder }: StaffPresetMoveRequestWire,
): NextResponse {
  const event = STAFF_PRESET_WRITE_EVENTS.move;
  if (result.kind === "order-changed") {
    const body: StaffPresetOrderChangedWire = { status: ORDER_CHANGED_STATUS };
    return refusal(event, jsonOf(body, 409));
  }
  const body: StaffPresetOrderWire = {
    order: result.kind === "moved" ? result.order : expectedOrder,
  };
  return succeeded(event, body);
}

function refusal(
  event: StaffPresetWriteEvent,
  response: NextResponse,
): NextResponse {
  reportAccountEvent({ event, outcome: "refused" });
  return response;
}

function succeeded(
  event: StaffPresetWriteEvent,
  body: Exclude<StaffPresetWriteWire, StaffPresetOrderChangedWire>,
): NextResponse {
  reportAccountEvent({ event, outcome: "succeeded" });
  return jsonOf(body, 200);
}

function jsonOf(body: StaffPresetWriteWire, status: number): NextResponse {
  return NextResponse.json(body, { status, headers: ACCOUNT_RESPONSE_HEADERS });
}
