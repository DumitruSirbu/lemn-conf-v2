import "server-only";

import { NextResponse } from "next/server";

import {
  isDesignId,
  isPresetThumbnailType,
} from "@lemnaria/configurator-domain";
import type { OrganizationId } from "@lemnaria/persistence";

import {
  reportAccountEvent,
  type AccountEvent,
} from "@/lib/server/account/account-log";
import {
  ACCOUNT_RESPONSE_HEADERS,
  unavailableResponse,
} from "@/lib/server/account/account-responses";
import { reportStaffPresetListTooManyOnce } from "@/lib/server/design-failure-log";
import { presetImageResponse } from "@/lib/server/preset/preset-image-response";
import { admitStaff } from "@/lib/server/staff/staff-admission";
import { answeringStaffPresetStoreErrors } from "@/lib/server/staff/staff-preset-store-failures";
import { getStaffPresetStore } from "@/lib/server/staff/staff-preset-store-instance";
import {
  presetNotFoundResponse,
  refusalOfBucket,
  type StaffPresetRequest,
  type StaffPresetTargetRequest,
} from "@/lib/server/staff/staff-preset-request";
import { staffPresetWireOf } from "@/lib/server/staff/staff-preset-wire-of";
import type { StaffPresetListWire } from "@/staff/staff-preset-wire";

// `preset.manage`, then the account's own bucket, which fails closed and is not lifted by `rate-limit.exempt` (ADR 0187
// decision 5). The writes are `staff-preset-writes.ts`.

const LIST_EVENT = "staff-presets" as const satisfies AccountEvent;
const IMAGE_EVENT = "staff-preset-image" as const satisfies AccountEvent;

/**
 * Every live preset, published or hidden, in Step 1's order, each with its contiguous `#n`. The session and
 * `preset.manage` come first, then the account's list bucket, then the store. A library past the store's ceiling is a
 * `503` and a log line of its own, never part of a list.
 */
export async function listPresetsForStaff({
  organization,
  cookies,
  headers,
}: StaffPresetRequest): Promise<NextResponse> {
  const admission = await admitStaff({
    cookies,
    event: LIST_EVENT,
    capability: "preset.manage",
  });
  if (admission.kind === "refused") return admission.response;
  const limited = await refusalOfBucket(
    organization,
    "staff-presets-list",
    admission.session,
    headers,
  );
  if (limited !== undefined) return limited;
  return answeringStaffPresetStoreErrors(
    { organization, event: LIST_EVENT },
    () => serveList(organization),
  );
}

/**
 * One live preset's image, a hidden preset's included (the public route answers `404` for it). A malformed id is a
 * `404` that counts no bucket and asks no store. An unknown id, a deleted preset and a stored type outside the closed
 * list get the same `404`.
 */
export async function loadPresetImageForStaff({
  organization,
  cookies,
  headers,
  presetId,
}: StaffPresetTargetRequest): Promise<NextResponse> {
  const admission = await admitStaff({
    cookies,
    event: IMAGE_EVENT,
    capability: "preset.manage",
  });
  if (admission.kind === "refused") return admission.response;
  if (!isDesignId(presetId)) return presetNotFoundResponse();
  const limited = await refusalOfBucket(
    organization,
    "staff-preset-image",
    admission.session,
    headers,
  );
  if (limited !== undefined) return limited;
  return answeringStaffPresetStoreErrors(
    { organization, event: IMAGE_EVENT },
    () => serveImage(organization, presetId),
  );
}

async function serveList(organization: OrganizationId): Promise<NextResponse> {
  const listing = await getStaffPresetStore(organization).listLive();
  if (listing.kind === "too-many") {
    reportStaffPresetListTooManyOnce({ organizationId: organization });
    reportAccountEvent({
      organizationId: organization,
      event: LIST_EVENT,
      outcome: "unavailable",
    });
    return unavailableResponse();
  }
  const body: StaffPresetListWire = {
    presets: listing.presets.map(staffPresetWireOf),
  };
  reportAccountEvent({
    organizationId: organization,
    event: LIST_EVENT,
    outcome: "succeeded",
  });
  return NextResponse.json(body, {
    status: 200,
    headers: ACCOUNT_RESPONSE_HEADERS,
  });
}

async function serveImage(
  organization: OrganizationId,
  presetId: string,
): Promise<NextResponse> {
  const lookup = await getStaffPresetStore(organization).loadImage(presetId);
  // A stored type outside the closed list, however it got there, is never sent as another `Content-Type`.
  if (lookup.kind === "none" || !isPresetThumbnailType(lookup.type)) {
    return presetNotFoundResponse();
  }
  // No `succeeded` line: a grid loads one image per card, and a line each would be the log's volume.
  return presetImageResponse(
    lookup.bytes,
    lookup.type,
    ACCOUNT_RESPONSE_HEADERS["Cache-Control"],
  );
}
