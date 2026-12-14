import "server-only";

import { NextResponse, type NextRequest } from "next/server";

import { isDesignId, type Design } from "@lemnaria/configurator-domain";
import {
  StaffPresetStoreError,
  type BindWorkingCopyResult,
  type OrganizationId,
} from "@lemnaria/persistence";

import { answerUnavailableOnFailure } from "@/lib/server/account/account-request";
import {
  reportAccountEvent,
  type AccountEvent,
} from "@/lib/server/account/account-log";
import {
  ACCOUNT_RESPONSE_HEADERS,
  unavailableResponse,
} from "@/lib/server/account/account-responses";
import { getRepository } from "@/lib/server/repository";
import { actingSessionOf } from "@/lib/server/staff/staff-acting-session";
import { admitStaffUnder } from "@/lib/server/staff/staff-admission";
import { answeringStaffPresetStoreErrors } from "@/lib/server/staff/staff-preset-store-failures";
import { getStaffPresetStore } from "@/lib/server/staff/staff-preset-store-instance";
import {
  presetNotFoundResponse,
  refusalOfBucket,
} from "@/lib/server/staff/staff-preset-request";
import { resolveVisitorForMint, setVisitorCookie } from "@/lib/server/visitor";
import { mintWriteToken, setWriteTokenCookie } from "@/lib/server/write-token";
import type { StaffPresetWorkingCopyWire } from "@/staff/staff-preset-wire";

/** The log event of the route, defined once: the route names its failure wrapper by it too. */
export const STAFF_PRESET_WORKING_COPY_EVENT =
  "staff-preset-working-copy" as const satisfies AccountEvent;

export interface StaffPresetWorkingCopyRequest {
  readonly organization: OrganizationId;
  /** Read for its cookies and headers only, never its body. */
  readonly request: NextRequest;
  /** The URL segment as it arrived: its shape is judged here. */
  readonly presetId: string;
}

/** What this request's own mint returned and stored. */
interface MintedWorkingCopy {
  readonly designId: string;
  readonly writeToken: string;
  readonly visitorValue: string;
}

/** The visitor cookie goes out after every committed mint, the write token only on a bind; see the M13 W5d rulings. */
export async function startWorkingCopyAsStaff(
  input: StaffPresetWorkingCopyRequest,
): Promise<NextResponse> {
  const { organization, request, presetId } = input;
  const event = STAFF_PRESET_WORKING_COPY_EVENT;
  const admission = await admitStaffUnder({
    organization,
    request: {
      cookies: request.cookies,
      event,
      capability: "preset.manage",
    },
  });
  if (admission.kind === "refused") return admission.response;
  if (!isDesignId(presetId)) return refusal(presetNotFoundResponse());
  const limited = await refusalOfBucket(
    organization,
    "staff-preset-working-copy",
    admission.session,
    request.headers,
  );
  if (limited !== undefined) return limited;
  return answeringStaffPresetStoreErrors(event, () => mintAndBind(input));
}

async function mintAndBind(
  input: StaffPresetWorkingCopyRequest,
): Promise<NextResponse> {
  const { organization, request, presetId } = input;
  const store = getStaffPresetStore(organization);
  const lookup = await store.loadLiveContent(presetId);
  if (lookup.kind === "none") return refusal(presetNotFoundResponse());
  const minted = await mintPrivateDesign({
    organization,
    request,
    design: lookup.content.design,
  });
  const response = await answerUnavailableOnFailure(
    STAFF_PRESET_WORKING_COPY_EVENT,
    () =>
      answeringStaffPresetStoreErrors(STAFF_PRESET_WORKING_COPY_EVENT, () =>
        bindAndAnswer(input, minted),
      ),
  );
  // A rotating mint has already moved this browser's designs to the new hash: without the cookie a failed bind would
  // lock it out of them.
  setVisitorCookie(response, minted.visitorValue);
  return response;
}

async function bindAndAnswer(
  { organization, request, presetId }: StaffPresetWorkingCopyRequest,
  minted: MintedWorkingCopy,
): Promise<NextResponse> {
  try {
    const result = await getStaffPresetStore(organization).bindWorkingCopy({
      session: actingSessionOf(request.cookies),
      designId: minted.designId,
      presetId,
    });
    return answerOfBinding(result, minted);
  } catch (error) {
    // The ids are server-made, so a refused request here is a fault of this route, never the caller's `400`.
    if (isRefusedRequest(error)) return unavailable();
    throw error;
  }
}

function isRefusedRequest(error: unknown): boolean {
  return (
    error instanceof StaffPresetStoreError &&
    error.failure === "invalid-request"
  );
}

/** No `accountId`: a working copy has no owner account, and an administrator is signed in. */
async function mintPrivateDesign({
  organization,
  request,
  design,
}: {
  organization: OrganizationId;
  request: NextRequest;
  design: Design;
}): Promise<MintedWorkingCopy> {
  const writeToken = mintWriteToken();
  const visitor = resolveVisitorForMint(request);
  const { id } = await getRepository(organization).mint({
    design,
    writeTokenHash: writeToken.hash,
    visitor: visitor.mintVisitor,
  });
  return {
    designId: id,
    writeToken: writeToken.token,
    visitorValue: visitor.value,
  };
}

/** `already-bound` can only be an id collision, since the design was minted a moment ago. */
function answerOfBinding(
  result: BindWorkingCopyResult,
  minted: MintedWorkingCopy,
): NextResponse {
  switch (result.kind) {
    case "bound":
      return boundResponse(minted);
    case "preset-not-found":
      return refusal(presetNotFoundResponse());
    case "already-bound":
      return unavailable();
    default:
      return unavailableForUnknownBinding(result);
  }
}

/** A result this route does not know is never taken for a bound copy. */
function unavailableForUnknownBinding(unknownResult: never): NextResponse {
  void unknownResult;
  return unavailable();
}

function boundResponse(minted: MintedWorkingCopy): NextResponse {
  const body: StaffPresetWorkingCopyWire = { id: minted.designId };
  const response = NextResponse.json(body, {
    status: 200,
    headers: ACCOUNT_RESPONSE_HEADERS,
  });
  setWriteTokenCookie(response, {
    designId: minted.designId,
    token: minted.writeToken,
  });
  reportAccountEvent({
    event: STAFF_PRESET_WORKING_COPY_EVENT,
    outcome: "succeeded",
  });
  return response;
}

function refusal(response: NextResponse): NextResponse {
  reportAccountEvent({
    event: STAFF_PRESET_WORKING_COPY_EVENT,
    outcome: "refused",
  });
  return response;
}

function unavailable(): NextResponse {
  reportAccountEvent({
    event: STAFF_PRESET_WORKING_COPY_EVENT,
    outcome: "unavailable",
  });
  return unavailableResponse();
}
