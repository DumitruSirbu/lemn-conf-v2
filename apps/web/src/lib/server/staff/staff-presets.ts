import "server-only";

import { NextResponse } from "next/server";

import {
  isDesignId,
  isPresetThumbnailType,
} from "@lemnaria/configurator-domain";

import {
  reportAccountEvent,
  type AccountEvent,
} from "@/lib/server/account/account-log";
import {
  ACCOUNT_RESPONSE_HEADERS,
  answerOfJudgement,
  unavailableResponse,
} from "@/lib/server/account/account-responses";
import type { SignedInSession } from "@/lib/server/account/current-session";
import type { SessionCookieReader } from "@/lib/server/account/session-cookie";
import { reportStaffPresetListTooManyOnce } from "@/lib/server/design-failure-log";
import { presetImageResponse } from "@/lib/server/preset/preset-image-response";
import { judgeAccountSubject } from "@/lib/server/rate-limit/judge-account-request";
import type { HeaderReader } from "@/lib/server/rate-limit/network-source";
import { admitStaff } from "@/lib/server/staff/staff-admission";
import { answeringStaffPresetStoreErrors } from "@/lib/server/staff/staff-preset-store-failures";
import { getStaffPresetStore } from "@/lib/server/staff/staff-preset-store-instance";
import { staffPresetWireOf } from "@/lib/server/staff/staff-preset-wire-of";
import type { StaffPresetListWire } from "@/staff/staff-preset-wire";

// What a staff member reads of the presets: `preset.manage`, no audit row, and the account's own bucket, which fails
// closed and is not lifted by `rate-limit.exempt` (ADR 0187 decision 5).

const LIST_EVENT = "staff-presets" as const satisfies AccountEvent;
const IMAGE_EVENT = "staff-preset-image" as const satisfies AccountEvent;

interface StaffPresetReadRequest {
  readonly cookies: SessionCookieReader;
  readonly headers: HeaderReader;
}

export interface StaffPresetImageRequest extends StaffPresetReadRequest {
  /** The URL segment as it arrived: its shape is judged here. */
  readonly presetId: string;
}

/**
 * Every live preset, published or hidden, in Step 1's order, each with its contiguous `#n`. The session and
 * `preset.manage` come first, then the account's list bucket, then the store. A library past the store's ceiling is a
 * `503` and a log line of its own, never part of a list.
 */
export async function listPresetsForStaff({
  cookies,
  headers,
}: StaffPresetReadRequest): Promise<NextResponse> {
  const admission = await admitStaff({
    cookies,
    event: LIST_EVENT,
    capability: "preset.manage",
  });
  if (admission.kind === "refused") return admission.response;
  const limited = await refusalOfBucket(
    "staff-presets-list",
    admission.session,
    headers,
  );
  if (limited !== undefined) return limited;
  return answeringStaffPresetStoreErrors(LIST_EVENT, serveList);
}

/**
 * One live preset's image, a hidden preset's included (the public route answers `404` for it). A malformed id is a
 * `404` that counts no bucket and asks no store. An unknown id, a deleted preset and a stored type outside the closed
 * list get the same `404`.
 */
export async function loadPresetImageForStaff({
  cookies,
  headers,
  presetId,
}: StaffPresetImageRequest): Promise<NextResponse> {
  const admission = await admitStaff({
    cookies,
    event: IMAGE_EVENT,
    capability: "preset.manage",
  });
  if (admission.kind === "refused") return admission.response;
  if (!isDesignId(presetId)) return imageNotFoundResponse();
  const limited = await refusalOfBucket(
    "staff-preset-image",
    admission.session,
    headers,
  );
  if (limited !== undefined) return limited;
  return answeringStaffPresetStoreErrors(IMAGE_EVENT, () =>
    serveImage(presetId),
  );
}

async function serveList(): Promise<NextResponse> {
  const listing = await getStaffPresetStore().listLive();
  if (listing.kind === "too-many") {
    reportStaffPresetListTooManyOnce();
    reportAccountEvent({ event: LIST_EVENT, outcome: "unavailable" });
    return unavailableResponse();
  }
  const body: StaffPresetListWire = {
    presets: listing.presets.map(staffPresetWireOf),
  };
  reportAccountEvent({ event: LIST_EVENT, outcome: "succeeded" });
  return NextResponse.json(body, {
    status: 200,
    headers: ACCOUNT_RESPONSE_HEADERS,
  });
}

async function serveImage(presetId: string): Promise<NextResponse> {
  const lookup = await getStaffPresetStore().loadImage(presetId);
  // A stored type outside the closed list, however it got there, is never sent as another `Content-Type`.
  if (lookup.kind === "none" || !isPresetThumbnailType(lookup.type)) {
    return imageNotFoundResponse();
  }
  // No `succeeded` line: a grid loads one image per card, and a line each would be the log's volume.
  return presetImageResponse(
    lookup.bytes,
    lookup.type,
    ACCOUNT_RESPONSE_HEADERS["Cache-Control"],
  );
}

/** One body and one set of headers for every cause, so the answer says nothing of which it was. */
function imageNotFoundResponse(): NextResponse {
  return NextResponse.json(
    { status: "not-found" },
    { status: 404, headers: ACCOUNT_RESPONSE_HEADERS },
  );
}

type PurposeOfBucket = "staff-presets-list" | "staff-preset-image";

/** One request counted in the account's own bucket, once, before the store is asked. A bucket that cannot be counted
 *  is `503` and serves nothing. */
async function refusalOfBucket(
  purpose: PurposeOfBucket,
  session: SignedInSession,
  headers: HeaderReader,
): Promise<NextResponse | undefined> {
  return answerOfJudgement(
    await judgeAccountSubject({
      purpose,
      headers,
      accountId: session.accountId,
    }),
  );
}
